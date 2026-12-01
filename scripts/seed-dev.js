#!/usr/bin/env node
/**
 * Seed dữ liệu test cho backend LOCAL qua API thật (không đụng code BE).
 * Chạy lại nhiều lần được: tài khoản đã có thì đăng nhập, quan hệ đã có thì giữ nguyên.
 *
 *   npm run seed:dev
 *   SEED_API_URL=http://localhost:3001/api/v1 node scripts/seed-dev.js
 *
 * Phạm vi: FE-01 (admin, tài khoản bị khóa), FE-02 (sở thích hồ sơ), FE-03 (đủ trạng thái bạn bè),
 *         FE-29 (mã QR kết bạn cố định cho vài tài khoản).
 *
 * Ngoại lệ duy nhất ghi thẳng DB: BE không có API cấp quyền admin → `UPDATE user_accounts SET role='admin'`
 * qua `docker exec` vào container Postgres local (SEED_PG_CONTAINER). Không có docker thì bỏ qua bước này.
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
  // FE-01: được nâng quyền admin bằng SQL (BE không có API cấp quyền)
  { key: 'admin', name: 'Quản Trị Viên' },
  // FE-01: bị admin khóa → đăng nhập thấy thông báo "tài khoản bị khóa" kèm lý do
  { key: 'khoa', name: 'Tài Khoản Bị Khóa' },
];
const ADMIN_KEY = 'admin';
const LOCKED_KEY = 'khoa';
const LOCK_REASON = 'Seed: tài khoản bị khóa để test FE-01';
const PG_CONTAINER = process.env.SEED_PG_CONTAINER || 'meet-up-mobile-app-be-postgres-1';

/**
 * FE-02: sở thích hồ sơ (PUT /auth/preferences thay toàn bộ). BE coi tag không gửi = 'normal'.
 * Ai không có trong bảng này giữ nguyên (người mới tạo → trạng thái "chưa chọn sở thích").
 */
const PROFILE_PREFERENCES = {
  an: [
    { tagCode: 'coffee', level: 'high' },
    { tagCode: 'food', level: 'high' },
    { tagCode: 'movie', level: 'avoid' },
  ],
  binh: [
    { tagCode: 'mall', level: 'high' },
    { tagCode: 'park', level: 'avoid' },
  ],
  // chi: cố ý không đặt → test màn hồ sơ trống sở thích
};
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

/**
 * FE-29: tài khoản mới chưa có mã QR cố định (GET /friends/public-handle → null) → bật sẵn cho:
 *   giang: chưa có quan hệ với An → An quét mã của Giang để gửi lời mời qua QR
 *   an:    để người khác quét mã của An, và test "đổi mã" / "tắt mã"
 *   binh:  đã là bạn của An → quét mã thấy "Đã là bạn"
 * Chi cố ý không bật → test trạng thái "chưa bật mã QR". QR tạm (qr-sessions) hết hạn sau vài phút nên không seed.
 */
const QR_HANDLE_USERS = ['giang', 'an', 'binh'];
const APP_SCHEME = 'mobile'; // app.json → expo.scheme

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
  // Đã bị khóa từ lần seed trước: không đăng nhập được nữa, cũng không cần làm gì thêm
  if (res.status === 403 && res.data?.code === 'ACCOUNT_LOCKED') {
    return { key, name, email, token: null, id: null, created: false, locked: true };
  }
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

async function ensurePreferences(user, tags) {
  const res = await api('PUT', '/auth/preferences', { token: user.token, body: { tags } });
  if (res.status >= 300) fail(`Sở thích ${user.key}`, res);
  const summary = tags.map((t) => `${t.tagCode}:${t.level}`).join(', ');
  console.log(`  ✓ ${user.name}: ${summary}`);
}

/** Giữ mã đang có (chạy lại không làm hỏng QR đã in/chụp); chưa có thì bật bằng rotate */
async function ensurePublicHandle(user) {
  const current = await api('GET', '/friends/public-handle', { token: user.token });
  if (current.status >= 300) fail(`Mã QR ${user.key}`, current);
  let handle = current.data.publicHandle;
  const created = !handle;
  if (created) {
    const res = await api('POST', '/friends/public-handle/rotate', { token: user.token });
    if (res.status >= 300) fail(`Bật mã QR ${user.key}`, res);
    handle = res.data.publicHandle;
  }
  console.log(`  ${created ? '+' : '='} ${user.name}: ${APP_SCHEME}://friend/add?handle=${handle}`);
}

/**
 * BE không có API cấp quyền admin → UPDATE thẳng vào Postgres local qua docker (chỉ dữ liệu, không đụng code BE).
 * Trả true nếu tài khoản đã là admin. Role được BE đọc lại từ DB ở mỗi request → token đang có dùng được ngay.
 */
function ensureAdmin(user) {
  const { execFileSync } = require('node:child_process');
  // Email chỉ gồm [a-z.@] do script tự sinh → an toàn khi ghép vào SQL
  const sql = `UPDATE user_accounts SET role = 'admin' WHERE email = '${user.email}' AND role <> 'admin'; SELECT role FROM user_accounts WHERE email = '${user.email}';`;
  try {
    const out = execFileSync('docker', ['exec', PG_CONTAINER, 'psql', '-U', 'meetup', '-d', 'meetup', '-Atc', sql], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const ok = out.trim().split('\n').pop() === 'admin';
    console.log(`  ${ok ? '✓' : '!'} ${user.email} ${ok ? 'là admin' : 'chưa thành admin'}`);
    return ok;
  } catch (err) {
    console.log(`  ! Không nâng quyền admin được qua docker (${PG_CONTAINER}): ${String(err.stderr || err.message).trim()}`);
    console.log(`    Chạy tay: UPDATE user_accounts SET role = 'admin' WHERE email = '${user.email}';`);
    return false;
  }
}

async function ensureLocked(admin, target) {
  if (target.locked) {
    console.log(`  = ${target.email} đã bị khóa`);
    return;
  }
  const res = await api('POST', `/admin/accounts/${target.id}/lock`, { token: admin.token, body: { reason: LOCK_REASON } });
  if (res.status >= 300) fail(`Khóa ${target.email}`, res);
  console.log(`  ✓ ${target.email} bị khóa: "${LOCK_REASON}"`);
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

  console.log('\nSở thích hồ sơ (FE-02)');
  for (const [key, tags] of Object.entries(PROFILE_PREFERENCES)) await ensurePreferences(users[key], tags);

  console.log('\nMã QR kết bạn cố định (FE-29)');
  for (const key of QR_HANDLE_USERS) await ensurePublicHandle(users[key]);
  // BE giữ 1 bản ghi/cặp và không có API xóa → nếu đã test tay An ↔ Giang thì không gửi lời mời qua QR được nữa
  const anGiang = await findFriendship(users.an, users.giang);
  if (anGiang) {
    console.log(`  ! An ↔ Giang đã là "${anGiang.status}" → quét mã Giang sẽ không gửi được lời mời.`);
    console.log('    Muốn test lại: reset DB local, hoặc đổi `giang` trong USERS sang key mới (vd. giang2).');
  }

  console.log('\nAdmin + khóa tài khoản (FE-01)');
  const isAdmin = ensureAdmin(users[ADMIN_KEY]);
  if (isAdmin) await ensureLocked(users[ADMIN_KEY], users[LOCKED_KEY]);
  else console.log(`  - bỏ qua khóa ${emailOf(LOCKED_KEY)} (cần admin)`);

  console.log(`\nMật khẩu chung: ${PASSWORD}`);
  console.log('Đăng nhập an.seed@example.com để thấy: 2 bạn bè, 1 lời mời đến, 1 lời mời đã gửi,');
  console.log('Hoa hiện "Không thể kết bạn", Giang chưa có quan hệ (thử gửi lời mời mới).');
  console.log('Hồ sơ: An có sở thích (cà phê, ăn uống: thích · xem phim: tránh), Chi chưa chọn sở thích.');
  console.log('QR: An quét mã của Giang → gửi lời mời; quét mã của Bình → "Đã là bạn"; Chi chưa bật mã QR.');
  if (isAdmin) console.log(`${emailOf(ADMIN_KEY)} là admin · ${emailOf(LOCKED_KEY)} bị khóa (đăng nhập → báo bị khóa).`);
})().catch((err) => {
  console.error(`\n[seed] Lỗi: ${err.message}`);
  process.exit(1);
});
