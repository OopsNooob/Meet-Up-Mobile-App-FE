#!/usr/bin/env node
/**
 * Seed dữ liệu test cho backend LOCAL qua API thật (không ghi thẳng DB, không đụng code BE).
 * Chạy lại nhiều lần được: tài khoản đã có thì đăng nhập, quan hệ đã có thì giữ nguyên.
 *
 *   npm run seed:dev
 *   SEED_API_URL=http://localhost:3001/api/v1 node scripts/seed-dev.js
 *
 * Phạm vi hiện tại: FE-03 (tài khoản + đủ trạng thái bạn bè). Mở rộng dần theo từng hạng mục FE1.
 */

const API = (process.env.SEED_API_URL || 'http://localhost:3001/api/v1').replace(/\/$/, '');
const PASSWORD = 'Seed@123456';

// Chỉ cho chạy với backend local để không seed nhầm môi trường thật
if (!/^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?\//.test(API + '/')) {
  console.error(`[seed] Chỉ chạy với backend local. SEED_API_URL hiện tại: ${API}`);
  process.exit(1);
}

/** Tài khoản chính để đăng nhập test là `an` */
const USERS = [
  { key: 'an', name: 'Nguyễn Văn An' },
  { key: 'binh', name: 'Trần Thị Bình' },
  { key: 'chi', name: 'Lê Minh Chi' },
  { key: 'dung', name: 'Phạm Quốc Dũng' },
  { key: 'em', name: 'Võ Ngọc Em' },
  { key: 'giang', name: 'Đặng Thu Giang' },
  { key: 'hoa', name: 'Bùi Thanh Hoa' },
];
const emailOf = (key) => `${key}.seed@example.com`;

/**
 * Quan hệ cần có. `from` gửi lời mời cho `to`, `then` là hành động của `to`:
 * accept → bạn bè · reject → từ chối (cặp này không gửi lại được) · undefined → để pending
 */
const FRIENDSHIPS = [
  { from: 'binh', to: 'an', then: 'accept', note: 'An ↔ Bình: bạn bè' },
  { from: 'an', to: 'chi', then: 'accept', note: 'An ↔ Chi: bạn bè' },
  { from: 'binh', to: 'chi', then: 'accept', note: 'Bình ↔ Chi: bạn bè (bạn chung)' },
  { from: 'dung', to: 'an', note: 'Dũng → An: lời mời đến của An' },
  { from: 'an', to: 'em', note: 'An → Em: lời mời đã gửi của An' },
  { from: 'hoa', to: 'an', then: 'reject', note: 'Hoa → An bị từ chối: "Không thể kết bạn"' },
  // Giang: không có quan hệ với ai → dùng để test gửi lời mời mới
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, { token, body } = {}, attempt = 1) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new Error(`Không kết nối được ${API} (${err.cause?.code || err.message}). Backend đã chạy chưa?`);
  }
  // Auth bị giới hạn 10 request/phút → chờ rồi thử lại
  if (res.status === 429 && attempt <= 3) {
    const wait = (Number(res.headers.get('retry-after')) || 60) * 1000;
    console.log(`  … bị giới hạn tốc độ, chờ ${Math.round(wait / 1000)}s`);
    await sleep(wait);
    return api(method, path, { token, body }, attempt + 1);
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

function fail(label, res) {
  throw new Error(`${label}: HTTP ${res.status} ${JSON.stringify(res.data)}`);
}

async function ensureUser({ key, name }) {
  const email = emailOf(key);
  // Đăng nhập trước: lần chạy lại chỉ tốn 1 request/tài khoản (auth bị giới hạn 10 request/phút)
  let res = await api('POST', '/auth/login', { body: { email, password: PASSWORD } });
  let created = false;
  if (res.status === 401 || res.status === 404) {
    created = true;
    res = await api('POST', '/auth/register', { body: { email, password: PASSWORD, displayName: name } });
  }
  if (res.status >= 300) fail(`Tài khoản ${email}`, res);
  const token = res.data.accessToken ?? res.data.tokens?.accessToken;
  let id = res.data.user?.id;
  if (!id) {
    const me = await api('GET', '/auth/me', { token });
    if (me.status >= 300) fail(`/auth/me ${email}`, me);
    id = me.data.id;
  }
  return { key, name, email, token, id, created };
}

/** Bản ghi friendship giữa hai người (BE chỉ có một bản ghi cho mỗi cặp) */
async function findFriendship(viewer, other) {
  const res = await api('GET', `/friends/search?q=${encodeURIComponent(other.name)}&offset=0&limit=50`, {
    token: viewer.token,
  });
  if (res.status >= 300) fail(`Tìm ${other.name}`, res);
  return res.data.items.find((item) => item.id === other.id)?.friendship ?? null;
}

const expectedStatus = (then) => (then === 'accept' ? 'accepted' : then === 'reject' ? 'rejected' : 'pending');

async function ensureFriendship(users, { from, to, then, note }) {
  const a = users[from];
  const b = users[to];
  const want = expectedStatus(then);
  let friendship = await findFriendship(a, b);

  if (!friendship) {
    const res = await api('POST', '/friends/requests', { token: a.token, body: { recipientId: b.id } });
    if (res.status >= 300) fail(`Gửi lời mời ${a.key} → ${b.key}`, res);
    friendship = res.data;
  }

  if (friendship.status === 'pending' && then) {
    const recipient = friendship.requestedById.toLowerCase() === b.id.toLowerCase() ? a : b;
    const res = await api('POST', `/friends/requests/${friendship.id}/${then}`, { token: recipient.token });
    if (res.status >= 300) fail(`${then} ${a.key} ↔ ${b.key}`, res);
    friendship = res.data;
  }

  const ok = friendship.status === want;
  console.log(`  ${ok ? '✓' : '!'} ${note}${ok ? '' : `  (đang là "${friendship.status}", không đổi lại được qua API)`}`);
}

(async () => {
  console.log(`[seed] Backend: ${API}\n`);

  console.log('Tài khoản');
  const users = {};
  for (const spec of USERS) {
    const user = await ensureUser(spec);
    users[user.key] = user;
    console.log(`  ${user.created ? '+' : '='} ${user.email.padEnd(28)} ${user.name}`);
  }

  console.log('\nQuan hệ bạn bè (FE-03)');
  for (const spec of FRIENDSHIPS) await ensureFriendship(users, spec);

  console.log(`\nMật khẩu chung: ${PASSWORD}`);
  console.log('Đăng nhập an.seed@example.com để thấy: 2 bạn bè, 1 lời mời đến, 1 lời mời đã gửi,');
  console.log('Hoa hiện "Không thể kết bạn", Giang chưa có quan hệ (thử gửi lời mời mới).');
})().catch((err) => {
  console.error(`\n[seed] Lỗi: ${err.message}`);
  process.exit(1);
});
