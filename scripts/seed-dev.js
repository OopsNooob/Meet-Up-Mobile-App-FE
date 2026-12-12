#!/usr/bin/env node
/**
 * Seed dữ liệu test cho backend LOCAL qua API thật (không đụng code BE).
 * Chạy lại nhiều lần được: tài khoản đã có thì đăng nhập, quan hệ đã có thì giữ nguyên.
 *
 *   npm run seed:dev
 *   SEED_API_URL=http://localhost:3001/api/v1 node scripts/seed-dev.js
 *
 * Phạm vi: FE-01 (admin, tài khoản bị khóa), FE-02 (sở thích hồ sơ), FE-03 (đủ trạng thái bạn bè),
 *         FE-29 (mã QR kết bạn cố định cho vài tài khoản), FE-18 (tài khoản để admin khóa/mở khóa),
 *         FE-07 (meetup để test rời meetup), FE-09 (meetup có sẵn sở thích + ngân sách của thành viên).
 *
 * Ngoại lệ dùng DB (qua `docker exec` vào container Postgres local SEED_PG_CONTAINER; không có docker thì bỏ qua):
 *   - BE không có API cấp quyền admin → `UPDATE user_accounts SET role='admin'`
 *   - Tài khoản đã bị khóa không đăng nhập được → chỉ ĐỌC id từ DB (để mở khóa lại / in ra cho test FE-18)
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
  // FE-18: admin tìm "Vi Phạm" để khóa/mở khóa. Mỗi lần seed được mở khóa lại → luôn bắt đầu ở trạng thái hoạt động
  { key: 'vipham', name: 'Người Dùng Vi Phạm' },
];
const ADMIN_KEY = 'admin';
const LOCKED_KEY = 'khoa';
const LOCK_TARGET_KEY = 'vipham';
/** reason = ghi chú nội bộ (chỉ admin) · publicMessage = lý do người bị khóa thấy khi đăng nhập */
const LOCK_REASON = 'Seed: tài khoản bị khóa để test FE-01';
const LOCK_PUBLIC_MESSAGE = 'Tài khoản vi phạm quy định cộng đồng (dữ liệu test)';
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
 * accept → bạn bè · reject → từ chối (chỉ người từ chối được gửi lại; người bị từ chối thì không) · undefined → để pending
 */
const FRIENDSHIPS = [
  { from: 'binh', to: 'an', then: 'accept', note: 'An ↔ Bình: bạn bè' },
  { from: 'an', to: 'chi', then: 'accept', note: 'An ↔ Chi: bạn bè' },
  { from: 'binh', to: 'chi', then: 'accept', note: 'Bình ↔ Chi: bạn bè (bạn chung)' },
  { from: 'dung', to: 'an', note: 'Dũng → An: lời mời đến của An' },
  { from: 'an', to: 'em', note: 'An → Em: lời mời đã gửi của An' },
  { from: 'hoa', to: 'an', then: 'reject', note: 'Hoa → An bị từ chối: Hoa thấy "Không thể kết bạn", An vẫn gửi lại được' },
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

/**
 * FE-07: meetup để test rời / kết thúc. Tạo qua API (người mời phải là bạn bè của người tạo).
 * `accept` = ai chấp nhận lời mời (chỉ accepted mới rời được). Chạy lại: ai đã rời/từ chối thì được mời lại rồi chấp nhận.
 * Meetup hết hạn nhận lời mời, đã chốt/hủy/kết thúc thì tạo cái mới cùng tên.
 *
 * Không seed được meetup "đã chốt + đã qua giờ hẹn" để test Kết thúc: chốt cần chạy gợi ý (Google Maps key + vị trí thành viên),
 * và BE không cho tạo meetup có giờ hẹn trong quá khứ. Sửa thẳng DB thì /meetups/history sẽ lỗi 500 vì thiếu snapshot địa điểm.
 */
const MEETUPS = [
  {
    organizer: 'chi',
    title: 'Seed FE-07: Cà phê (An rời được)',
    invitees: ['an', 'binh'],
    accept: ['an', 'binh'],
    note: 'Chi tạo, An + Bình đã tham gia → đăng nhập An: nút "Rời meetup"',
  },
  {
    organizer: 'an',
    title: 'Seed FE-07: Ăn tối (An là người tạo)',
    invitees: ['chi', 'binh'],
    accept: ['chi'],
    note: 'An tạo, Chi đã tham gia → An chỉ thấy Sửa/Hủy (không có Rời); đăng nhập Chi để rời',
  },
];
/**
 * FE-09: meetup riêng để test sở thích + ngân sách + AI draft (tách khỏi FE-07 vì meetup đó sẽ bị "Rời").
 * Mỗi lần seed: An được reset về "chưa chọn riêng" (dùng mặc định hồ sơ, không ngân sách) để test lần lưu đầu;
 * Bình có sở thích riêng + ngân sách → tóm tắt nhóm hiện "1/3 thành viên đã chọn riêng".
 */
const PREFERENCE_MEETUP = {
  organizer: 'chi',
  title: 'Seed FE-09: Sở thích nhóm',
  invitees: ['an', 'binh'],
  accept: ['an', 'binh'],
  note: 'Chi tạo, An + Bình đã tham gia → đăng nhập An: Chọn sở thích (ngân sách, nhờ AI điền)',
};
const MEETUP_PREFERENCES = {
  an: { tags: [], budgetVnd: null },
  binh: {
    tags: [
      { tagCode: 'mall', level: 'high' },
      { tagCode: 'coffee', level: 'normal' },
    ],
    budgetVnd: 200000,
  },
};
const MEETUP_DAYS_AHEAD = 7;
const OPEN_MEETUP_STATUSES = ['inviting', 'choosing'];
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

/** Meetup còn dùng được để test: cùng tên, người tạo đúng, còn mở và còn hạn nhận lời mời (để mời lại được) */
async function findOpenMeetup(organizer, title) {
  const res = await api('GET', '/meetups?offset=0&limit=100', { token: organizer.token });
  if (res.status >= 300) fail(`Danh sách meetup của ${organizer.key}`, res);
  const now = Date.now();
  return (
    res.data.items.find(
      (m) =>
        m.title === title &&
        m.organizerId.toLowerCase() === organizer.id.toLowerCase() &&
        OPEN_MEETUP_STATUSES.includes(m.status) &&
        new Date(m.invitationDeadlineAt).getTime() > now,
    ) ?? null
  );
}

async function createMeetup(organizer, title, inviteeIds) {
  const scheduledAt = new Date(Date.now() + MEETUP_DAYS_AHEAD * 24 * 3600 * 1000);
  scheduledAt.setMinutes(0, 0, 0);
  const res = await api('POST', '/meetups', {
    token: organizer.token,
    body: {
      title,
      scheduledAt: scheduledAt.toISOString(),
      invitationDeadlineAt: new Date(scheduledAt.getTime() - 30 * 60 * 1000).toISOString(),
      searchRadiusM: 2000,
      placeType: 'cafe',
      inviteeIds,
    },
  });
  if (res.status >= 300) fail(`Tạo meetup "${title}"`, res);
  return res.data.id;
}

async function ensureMeetup(users, spec) {
  const organizer = users[spec.organizer];
  // BE chỉ cho mời bạn bè đang accepted; quan hệ có thể đã đổi do test tay (vd. hủy kết bạn) → bỏ qua người đó
  const invitees = [];
  for (const key of spec.invitees) {
    const friendship = await findFriendship(organizer, users[key]);
    if (friendship?.status === 'accepted') invitees.push(users[key]);
    else console.log(`  ! ${organizer.key} ↔ ${key} không còn là bạn bè ("${friendship?.status ?? 'chưa có'}") → không mời ${key}`);
  }
  if (invitees.length === 0) {
    console.log(`  - bỏ qua "${spec.title}" (không còn ai để mời)`);
    return null;
  }
  let created = false;
  let meetupId = (await findOpenMeetup(organizer, spec.title))?.id;
  if (!meetupId) {
    meetupId = await createMeetup(organizer, spec.title, invitees.map((u) => u.id));
    created = true;
  }

  const detail = await api('GET', `/meetups/${meetupId}`, { token: organizer.token });
  if (detail.status >= 300) fail(`Meetup "${spec.title}"`, detail);
  const statusOf = (user) =>
    detail.data.participants.find((p) => p.userId.toLowerCase() === user.id.toLowerCase())?.status ?? null;

  // Ai đã rời / từ chối / bị gỡ (hoặc chưa có trong meetup) → người tạo mời lại
  const reinvite = invitees.filter((u) => !['invited', 'accepted'].includes(statusOf(u)));
  if (reinvite.length > 0) {
    const res = await api('POST', `/meetups/${meetupId}/invitations`, {
      token: organizer.token,
      body: { inviteeIds: reinvite.map((u) => u.id) },
    });
    if (res.status >= 300) fail(`Mời lại ${reinvite.map((u) => u.key).join(', ')}`, res);
  }

  for (const user of invitees.filter((u) => spec.accept.includes(u.key))) {
    const key = user.key;
    if (statusOf(user) === 'accepted') continue;
    const res = await api('POST', `/meetups/${meetupId}/invitations/accept`, { token: user.token });
    if (res.status >= 300) fail(`${key} chấp nhận "${spec.title}"`, res);
  }

  const again = reinvite.length > 0 ? ` (mời lại: ${reinvite.map((u) => u.key).join(', ')})` : '';
  console.log(`  ${created ? '+' : '='} ${spec.note}${again}`);
  return meetupId;
}

/**
 * FE-09: sở thích riêng trong meetup (PUT thay toàn bộ). `tags: []` = xóa lựa chọn riêng → quay về mặc định hồ sơ.
 * BE nhận activityTagId → tra id từ GET /auth/activity-tags theo tagCode.
 */
async function ensureMeetupPreferences(users, meetupId) {
  const tagsRes = await api('GET', '/auth/activity-tags');
  if (tagsRes.status >= 300) fail('Danh sách activity tag', tagsRes);
  const idByCode = new Map(tagsRes.data.filter((t) => t.isActive !== false).map((t) => [t.code, t.id]));

  for (const [key, spec] of Object.entries(MEETUP_PREFERENCES)) {
    const user = users[key];
    const preferences = spec.tags.flatMap(({ tagCode, level }) => {
      const activityTagId = idByCode.get(tagCode);
      if (activityTagId === undefined) console.log(`  ! tag "${tagCode}" không có/không bật ở BE → bỏ qua cho ${key}`);
      return activityTagId === undefined ? [] : [{ activityTagId, level }];
    });
    const res = await api('PUT', `/meetups/${meetupId}/preferences`, {
      token: user.token,
      body: { preferences, budgetVnd: spec.budgetVnd },
    });
    if (res.status >= 300) fail(`Sở thích meetup của ${key}`, res);
    const tags = spec.tags.length ? spec.tags.map((t) => `${t.tagCode}:${t.level}`).join(', ') : 'mặc định hồ sơ';
    const budget = spec.budgetVnd === null ? 'không ngân sách' : `ngân sách ${spec.budgetVnd.toLocaleString('vi-VN')}đ`;
    console.log(`  ✓ ${user.name}: ${tags} · ${budget}`);
  }
}

/** Chạy SQL trên Postgres local qua docker. Trả các dòng kết quả (psql -At), lỗi thì ném. */
function pgQuery(sql) {
  const { execFileSync } = require('node:child_process');
  const out = execFileSync('docker', ['exec', PG_CONTAINER, 'psql', '-U', 'meetup', '-d', 'meetup', '-Atc', sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return out.trim().split('\n').filter(Boolean);
}

/**
 * BE không có API cấp quyền admin → UPDATE thẳng vào Postgres local qua docker (chỉ dữ liệu, không đụng code BE).
 * Trả true nếu tài khoản đã là admin. Role được BE đọc lại từ DB ở mỗi request → token đang có dùng được ngay.
 */
function ensureAdmin(user) {
  // Email chỉ gồm [a-z.@] do script tự sinh → an toàn khi ghép vào SQL
  const sql = `UPDATE user_accounts SET role = 'admin' WHERE email = '${user.email}' AND role <> 'admin'; SELECT role FROM user_accounts WHERE email = '${user.email}';`;
  try {
    const ok = pgQuery(sql).pop() === 'admin';
    console.log(`  ${ok ? '✓' : '!'} ${user.email} ${ok ? 'là admin' : 'chưa thành admin'}`);
    return ok;
  } catch (err) {
    console.log(`  ! Không nâng quyền admin được qua docker (${PG_CONTAINER}): ${String(err.stderr || err.message).trim()}`);
    console.log(`    Chạy tay: UPDATE user_accounts SET role = 'admin' WHERE email = '${user.email}';`);
    return false;
  }
}

/** Id của tài khoản đã bị khóa (không đăng nhập được để hỏi /auth/me) → chỉ đọc từ DB */
function resolveId(user) {
  if (user.id) return user.id;
  try {
    user.id = pgQuery(`SELECT id FROM user_accounts WHERE email = '${user.email}';`)[0] ?? null;
  } catch {
    user.id = null;
  }
  return user.id;
}

async function ensureLocked(admin, target) {
  // Khóa lại cả khi đã khóa → cập nhật lý do công khai (bản khóa cũ không có publicMessage)
  const id = resolveId(target);
  if (!id) {
    console.log(`  ! ${target.email} đã bị khóa nhưng không đọc được id từ DB → không cập nhật được lý do`);
    return;
  }
  const body = { reason: LOCK_REASON, publicMessage: LOCK_PUBLIC_MESSAGE };
  const res = await api('POST', `/admin/accounts/${id}/lock`, { token: admin.token, body });
  if (res.status >= 300) fail(`Khóa ${target.email}`, res);
  target.locked = true;
  console.log(`  ✓ ${target.email} bị khóa, người dùng thấy: "${LOCK_PUBLIC_MESSAGE}"`);
}

/** FE-18: đưa tài khoản test về trạng thái hoạt động (lần test trước có thể đã khóa) */
async function ensureUnlocked(admin, target) {
  if (!target.locked) {
    console.log(`  = ${target.email} đang hoạt động`);
    return;
  }
  const id = resolveId(target);
  if (!id) {
    console.log(`  ! ${target.email} đang bị khóa nhưng không đọc được id từ DB → mở khóa tay trong app (Mở khóa bằng ID)`);
    return;
  }
  const res = await api('DELETE', `/admin/accounts/${id}/lock`, { token: admin.token });
  if (res.status >= 300) fail(`Mở khóa ${target.email}`, res);
  target.locked = false;
  console.log(`  ✓ ${target.email} được mở khóa lại`);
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

  console.log('\nMeetup rời / kết thúc (FE-07)');
  for (const spec of MEETUPS) await ensureMeetup(users, spec);

  console.log('\nSở thích + ngân sách trong meetup (FE-09)');
  const preferenceMeetupId = await ensureMeetup(users, PREFERENCE_MEETUP);
  if (preferenceMeetupId) await ensureMeetupPreferences(users, preferenceMeetupId);

  console.log('\nAdmin + khóa tài khoản (FE-01)');
  const isAdmin = ensureAdmin(users[ADMIN_KEY]);
  if (isAdmin) await ensureLocked(users[ADMIN_KEY], users[LOCKED_KEY]);
  else console.log(`  - bỏ qua khóa ${emailOf(LOCKED_KEY)} (cần admin)`);

  console.log('\nQuản trị tài khoản (FE-18)');
  if (isAdmin) await ensureUnlocked(users[ADMIN_KEY], users[LOCK_TARGET_KEY]);
  else console.log(`  - bỏ qua mở khóa ${emailOf(LOCK_TARGET_KEY)} (cần admin)`);
  const lockedId = isAdmin ? resolveId(users[LOCKED_KEY]) : null;

  console.log(`\nMật khẩu chung: ${PASSWORD}`);
  console.log('Đăng nhập an.seed@example.com để thấy: 2 bạn bè, 1 lời mời đến, 1 lời mời đã gửi,');
  console.log('An đã từ chối Hoa nên An vẫn gửi lại được cho Hoa; đăng nhập hoa.seed@example.com tìm "An" → "Không thể kết bạn".');
  console.log('Giang chưa có quan hệ (thử gửi lời mời mới).');
  console.log('Hồ sơ: An có sở thích (cà phê, ăn uống: thích · xem phim: tránh), Chi chưa chọn sở thích.');
  console.log('QR: An quét mã của Giang → gửi lời mời; quét mã của Bình → "Đã là bạn"; Chi chưa bật mã QR.');
  console.log('Meetup (FE-07): mở "Seed FE-07: Cà phê" → Rời meetup → meetup biến khỏi danh sách (chạy lại seed để vào lại).');
  console.log('  Kết thúc meetup: tự tạo meetup giờ hẹn gần, chạy gợi ý + chốt (cần Google Maps key ở BE), qua giờ hẹn thì bấm Kết thúc.');
  console.log('Sở thích (FE-09): mở "Seed FE-09: Sở thích nhóm" → Chọn sở thích → nhập ngân sách / "Bắt đầu với AI" → Lưu.');
  console.log('  AI chỉ chạy khi BE bật MEETUP_PREFERENCE_AI_ENABLED=true + có GEMINI_API_KEY; tắt thì app báo "Trợ lý AI chưa được bật".');
  if (isAdmin) {
    console.log(`${emailOf(ADMIN_KEY)} là admin · ${emailOf(LOCKED_KEY)} bị khóa (đăng nhập → báo bị khóa).`);
    console.log(`Admin (FE-18): Hồ sơ → Quản lý tài khoản → tìm "Vi Phạm" → Khóa → đăng nhập ${emailOf(LOCK_TARGET_KEY)} bị chặn → Mở khóa.`);
    if (lockedId) console.log(`  Test "Mở khóa bằng ID": ${lockedId} (${emailOf(LOCKED_KEY)} — mở xong chạy lại seed để khóa lại).`);
  }
})().catch((err) => {
  console.error(`\n[seed] Lỗi: ${err.message}`);
  process.exit(1);
});
