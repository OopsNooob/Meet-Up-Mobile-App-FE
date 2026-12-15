import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { UserDto } from '@/services/authService';
import type {
  FriendSearchItemDto,
  FriendshipDto,
  FriendshipListItemDto,
  FriendUserDto,
  PageDto,
} from '@/services/friendshipService';

/**
 * Mock backend BE-03 (bạn bè). Được gọi từ adapter trong mockAuthServer.ts để dùng chung xác thực token mock.
 * Bám theo contract thật (services/friendshipService.ts): phân trang, 1 bản ghi/cặp, rejected không gửi lại được.
 *
 * Dữ liệu nằm trong bộ nhớ (mất khi reload JS) nhưng sống qua đăng xuất/đăng nhập → test 2 tài khoản
 * user@meetup.dev, lan@meetup.dev và admin@meetup.dev trên cùng máy. Người "demo" còn lại (Minh, Hoa...) không
 * đăng nhập được; hành động của họ giả lập bằng mockFriendDebug (màn dev/auth).
 */

type DirectoryEntry = { user: UserDto; locked: boolean };
type Status = 'pending' | 'accepted' | 'rejected';
/** Giống bảng friendships: 1 dòng cho mỗi cặp, userA < userB */
type Row = { id: string; userA: string; userB: string; requestedBy: string; status: Status; requestedAt: string; respondedAt?: string };

const demoPeople: DirectoryEntry[] = [
  ['u-lan', 'lan@meetup.dev', 'Trần Thị Lan'],
  ['u-minh', 'minh@meetup.dev', 'Lê Văn Minh'],
  ['u-hoa', 'hoa@meetup.dev', 'Phạm Thu Hoa'],
  ['u-khoa', 'khoa@meetup.dev', 'Nguyễn Đăng Khoa'],
  ['u-thu', 'thu@meetup.dev', 'Võ Minh Thư'],
].map(([id, email, displayName]) => ({
  user: { id, email, displayName, avatarUrl: null, role: 'user' as const },
  locked: false,
}));

let seq = 0;
const nextId = () => `fr-${Date.now()}-${(seq += 1)}`;
const pairKey = (x: string, y: string) => (x < y ? [x, y] : [y, x]) as [string, string];

function seedRow(from: string, to: string, status: Status): Row {
  const [userA, userB] = pairKey(from, to);
  const at = new Date(Date.now() - 86_400_000).toISOString();
  return { id: nextId(), userA, userB, requestedBy: from, status, requestedAt: at, respondedAt: status === 'pending' ? undefined : at };
}

let rows: Row[] = [seedRow('u-lan', 'u1', 'accepted'), seedRow('u-minh', 'u1', 'pending'), seedRow('u1', 'u-hoa', 'pending')];

// ─── Giả lập lỗi + hành động của người demo (màn dev/auth) ───────────────────

export type MockFriendFailure = 'none' | 'offline' | 'server';
let failure: MockFriendFailure = 'none';

export const mockFriendDebug = {
  getFailure: () => failure,
  setFailure(next: MockFriendFailure) {
    failure = next;
  },
  /** Một người demo chưa có quan hệ gửi lời mời cho `userId`. Trả tên người gửi hoặc null nếu hết người. */
  simulateIncomingRequest(userId: string): string | null {
    const sender = demoPeople.find((p) => !p.locked && !findRow(p.user.id, userId));
    if (!sender) return null;
    rows.push({ ...seedRow(sender.user.id, userId, 'pending'), requestedAt: new Date().toISOString() });
    return sender.user.displayName;
  },
  /** Người demo rút lại mọi lời mời đang gửi cho `userId` (test "Lời mời không còn tồn tại") */
  cancelIncomingRequests(userId: string): number {
    const before = rows.length;
    rows = rows.filter((r) => !(r.status === 'pending' && isMember(r, userId) && r.requestedBy !== userId && isDemo(r.requestedBy)));
    return before - rows.length;
  },
  /** Khóa/mở khóa người demo "Khoa" (test gửi lời mời tới tài khoản vừa bị khóa) */
  toggleDemoLock(): boolean {
    const khoa = demoPeople.find((p) => p.user.id === 'u-khoa')!;
    khoa.locked = !khoa.locked;
    return khoa.locked;
  },
};

// ─── Helpers ────────────────────────────────────────────────────────────────

const isDemo = (userId: string) => demoPeople.some((p) => p.user.id === userId);
const isMember = (row: Row, userId: string) => row.userA === userId || row.userB === userId;
const otherOf = (row: Row, userId: string) => (row.userA === userId ? row.userB : row.userA);

function findRow(x: string, y: string) {
  const [userA, userB] = pairKey(x, y);
  return rows.find((r) => r.userA === userA && r.userB === userB);
}

const toUserDto = (user: UserDto): FriendUserDto => ({ id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl });

/** Bỏ dấu tiếng Việt để tìm "lan" ra "Trần Thị Lan" */
const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

type Fail = (status: number, code: string) => unknown;

// ─── FE-29: QR kết bạn (public handle + phiên QR tạm) ─────────────────────────

const QR_SESSION_TTL_MS = 3 * 60_000;
const QR_RATE_LIMIT = 5;
const QR_RATE_WINDOW_MS = 60_000;

/** Handle/token của BE luôn là 43 ký tự [A-Za-z0-9_-] → mock giữ đúng định dạng để bắt lỗi validate sớm */
const QR_ID_LENGTH = 43;
const demoHandle = (name: string) => `demo-${name}-`.padEnd(QR_ID_LENGTH, '0');

/** userId → public handle (thiếu = đang tắt). Lan có sẵn mã để test: mobile://friend/add?handle=demo-lan-000… (43 ký tự) */
const publicHandles = new Map<string, string>([
  ['u-lan', demoHandle('lan')],
  ['u-minh', demoHandle('minh')],
  ['u-khoa', demoHandle('khoa')],
]);
type QrSession = { sessionId: string; token: string; userId: string; expiresAt: number; revoked: boolean };
const qrSessions = new Map<string, QrSession>();
const qrHits = new Map<string, number[]>();

function checkQrRate(userId: string, fail: Fail) {
  const now = Date.now();
  const hits = (qrHits.get(userId) ?? []).filter((at) => now - at < QR_RATE_WINDOW_MS);
  if (hits.length >= QR_RATE_LIMIT) throw fail(429, 'RATE_LIMITED');
  qrHits.set(userId, [...hits, now]);
}

const randomPart = () => Math.random().toString(36).slice(2, 10);
const randomQrId = () => {
  let id = '';
  while (id.length < QR_ID_LENGTH) id += randomPart();
  return id.slice(0, QR_ID_LENGTH);
};
/** BE trả 404 FRIEND_USER_NOT_FOUND cho mọi trường hợp mã/phiên không dùng được (không lộ lý do) */
const QR_UNAVAILABLE = 'FRIEND_USER_NOT_FOUND';

function userIdByHandle(handle: string) {
  return [...publicHandles].find(([, h]) => h === handle)?.[0];
}

function liveSession(token: string) {
  const session = qrSessions.get(token);
  return session && !session.revoked && session.expiresAt > Date.now() ? session : undefined;
}

export const isMockFriendPath = (path: string) => path === '/friends' || path.startsWith('/friends/');

export function handleFriendRequest(
  method: string,
  path: string,
  body: Record<string, unknown>,
  me: UserDto,
  authAccounts: DirectoryEntry[],
  config: InternalAxiosRequestConfig,
  fail: Fail,
): { status: number; data: unknown } | null {
  if (failure === 'offline') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
  if (failure === 'server') throw fail(500, 'INTERNAL_SERVER_ERROR');

  // Người demo đã có tài khoản đăng nhập được (vd. Lan) → chỉ giữ 1 bản để tìm kiếm không bị trùng
  const directory = [...authAccounts, ...demoPeople.filter((p) => !authAccounts.some((a) => a.user.id === p.user.id))];
  const entryOf = (userId: string) => directory.find((e) => e.user.id === userId);
  const toFriendshipDto = (row: Row): FriendshipDto => ({
    id: row.id,
    userAId: row.userA,
    userBId: row.userB,
    requestedById: row.requestedBy,
    status: row.status,
    requestedAt: row.requestedAt,
    respondedAt: row.respondedAt ?? null,
    updatedAt: row.respondedAt ?? row.requestedAt,
  });
  const toListItem = (row: Row): FriendshipListItemDto => {
    const other = entryOf(otherOf(row, me.id));
    return { ...toFriendshipDto(row), user: other && !other.locked ? toUserDto(other.user) : null };
  };
  const params = (config.params ?? {}) as Record<string, string>;
  const offset = Number(params.offset) || 0;
  const limit = Number(params.limit) || 20;
  const page = <T,>(all: T[]): PageDto<T> => ({ items: all.slice(offset, offset + limit), total: all.length, offset, limit });

  // ── FE-29: QR ──
  const relationOf = (otherId: string) => {
    const row = findRow(me.id, otherId);
    return row ? (row.status as 'pending' | 'accepted' | 'rejected') : null;
  };

  if (path === '/friends/public-handle') {
    if (method === 'get') return { status: 200, data: { publicHandle: publicHandles.get(me.id) ?? null } };
    if (method === 'delete') {
      publicHandles.delete(me.id);
      return { status: 204, data: undefined };
    }
  }

  if (path === '/friends/public-handle/rotate' && method === 'post') {
    checkQrRate(me.id, fail);
    const handle = randomQrId();
    publicHandles.set(me.id, handle);
    return { status: 200, data: { publicHandle: handle } };
  }

  // Giống BE: xem trước mã của chính mình vẫn trả 200 (friendship null) — chỉ báo SELF_FRIENDSHIP lúc gửi
  const handleMatch = /^\/friends\/qr-profiles\/([^/]+)$/.exec(path);
  if (handleMatch && method === 'get') {
    checkQrRate(me.id, fail);
    const handle = decodeURIComponent(handleMatch[1]);
    const ownerId = userIdByHandle(handle);
    const owner = ownerId ? entryOf(ownerId) : undefined;
    if (!owner || owner.locked) throw fail(404, QR_UNAVAILABLE);
    return {
      status: 200,
      data: { publicHandle: handle, displayName: owner.user.displayName, avatarUrl: owner.user.avatarUrl, friendship: relationOf(owner.user.id) },
    };
  }

  if (path === '/friends/qr-sessions' && method === 'post') {
    checkQrRate(me.id, fail);
    const session: QrSession = {
      sessionId: `qs-${randomPart()}`,
      token: randomQrId(),
      userId: me.id,
      expiresAt: Date.now() + QR_SESSION_TTL_MS,
      revoked: false,
    };
    qrSessions.set(session.token, session);
    return {
      status: 201,
      data: { sessionId: session.sessionId, qrUrl: `https://app.example.com/friends/qr-sessions/${session.token}`, expiresAt: new Date(session.expiresAt).toISOString() },
    };
  }

  // Cùng path: GET dùng token (xem trước), DELETE dùng sessionId (thu hồi)
  const sessionMatch = /^\/friends\/qr-sessions\/([^/]+)$/.exec(path);
  if (sessionMatch && method === 'get') {
    checkQrRate(me.id, fail);
    const session = liveSession(decodeURIComponent(sessionMatch[1]));
    const owner = session ? entryOf(session.userId) : undefined;
    if (!session || !owner || owner.locked) throw fail(404, QR_UNAVAILABLE);
    return { status: 200, data: { displayName: owner.user.displayName, avatarUrl: owner.user.avatarUrl, friendship: relationOf(owner.user.id) } };
  }

  if (sessionMatch && method === 'delete') {
    const session = [...qrSessions.values()].find((q) => q.sessionId === decodeURIComponent(sessionMatch[1]) && q.userId === me.id);
    if (!session) throw fail(404, QR_UNAVAILABLE);
    session.revoked = true;
    return { status: 204, data: undefined };
  }

  // Gửi lời mời qua QR: KHÔNG tự kết bạn kể cả khi người kia đã gửi cho mình trước
  if (method === 'post' && path === '/friends/requests' && (body.recipientPublicHandle || body.qrSessionToken)) {
    checkQrRate(me.id, fail);
    const targetId = body.recipientPublicHandle
      ? userIdByHandle(String(body.recipientPublicHandle))
      : liveSession(String(body.qrSessionToken))?.userId;
    if (!targetId) throw fail(404, QR_UNAVAILABLE);
    if (targetId === me.id) throw fail(400, 'SELF_FRIENDSHIP');
    const target = entryOf(targetId);
    if (!target || target.locked) throw fail(404, QR_UNAVAILABLE);
    const row = findRow(me.id, targetId);
    // Giống BE: 1 bản ghi/cặp, kể cả rejected → không gửi lại được
    if (row) throw fail(409, 'FRIENDSHIP_ALREADY_EXISTS');
    const now = new Date().toISOString();
    rows.push({ id: nextId(), ...seedPair(me.id, targetId), requestedBy: me.id, status: 'pending', requestedAt: now });
    return { status: 201, data: { status: 'pending', requestedAt: now } };
  }

  if (method === 'get' && path === '/friends/search') {
    const q = normalize(String(params.q ?? '').trim());
    const matches = directory
      .filter((e) => e.user.id !== me.id && !e.locked)
      .filter((e) => q.length > 0 && (normalize(e.user.displayName).includes(q) || e.user.email.toLowerCase().includes(q)))
      .map((e): FriendSearchItemDto => {
        const row = findRow(me.id, e.user.id);
        return { ...toUserDto(e.user), friendship: row ? toFriendshipDto(row) : null };
      });
    return { status: 200, data: page(matches) };
  }

  if (method === 'get' && path === '/friends/discover') {
    const matches = directory
      .filter((e) => e.user.id !== me.id && !e.locked)
      .filter((e) => {
        const row = findRow(me.id, e.user.id);
        return !row || row.status !== 'accepted';
      })
      .sort((a, b) => a.user.displayName.localeCompare(b.user.displayName))
      .map((e): FriendSearchItemDto => {
        const row = findRow(me.id, e.user.id);
        return { ...toUserDto(e.user), friendship: row ? toFriendshipDto(row) : null };
      });
    return { status: 200, data: page(matches) };
  }

  if (method === 'get' && path === '/friends') {
    return { status: 200, data: page(rows.filter((r) => r.status === 'accepted' && isMember(r, me.id)).map(toListItem)) };
  }

  if (method === 'get' && path === '/friends/requests') {
    const received = (params.direction ?? 'received') === 'received';
    const list = rows.filter(
      (r) => r.status === 'pending' && isMember(r, me.id) && (r.requestedBy === me.id) !== received,
    );
    return { status: 200, data: page(list.map(toListItem)) };
  }

  if (method === 'post' && path === '/friends/requests') {
    const targetId = String(body.recipientId ?? '');
    if (targetId === me.id) throw fail(400, 'SELF_FRIENDSHIP');
    const target = entryOf(targetId);
    // BE coi tài khoản bị khóa như không tồn tại
    if (!target || target.locked) throw fail(404, 'FRIEND_USER_NOT_FOUND');
    // 1 bản ghi/cặp: đang chờ, đã là bạn, hay từng bị từ chối/hủy đều không tạo lại được
    if (findRow(me.id, targetId)) throw fail(409, 'FRIENDSHIP_ALREADY_EXISTS');
    const next: Row = { id: nextId(), ...seedPair(me.id, targetId), requestedBy: me.id, status: 'pending', requestedAt: new Date().toISOString() };
    rows.push(next);
    return { status: 201, data: toFriendshipDto(next) };
  }

  const requestMatch = /^\/friends\/requests\/([^/]+)\/(accept|reject)$/.exec(path);
  if (requestMatch && method === 'post') {
    const [, requestId, action] = requestMatch;
    const row = rows.find((r) => r.id === decodeURIComponent(requestId) && isMember(r, me.id));
    if (!row) throw fail(404, 'FRIENDSHIP_NOT_FOUND');
    if (row.requestedBy === me.id) throw fail(403, 'FRIENDSHIP_RESPONSE_FORBIDDEN');
    if (row.status !== 'pending') throw fail(409, 'FRIENDSHIP_NOT_PENDING');
    Object.assign(row, { status: action === 'accept' ? 'accepted' : 'rejected', respondedAt: new Date().toISOString() });
    return { status: 200, data: toFriendshipDto(row) };
  }

  const friendMatch = /^\/friends\/([^/]+)$/.exec(path);
  if (method === 'delete' && friendMatch) {
    const row = rows.find((r) => r.id === decodeURIComponent(friendMatch[1]));
    if (!row || !isMember(row, me.id)) throw fail(404, 'FRIENDSHIP_NOT_FOUND');
    if (row.status !== 'accepted') throw fail(409, 'FRIENDSHIP_NOT_ACCEPTED');
    // Giống BE: hủy kết bạn = chuyển sang rejected, không xóa bản ghi
    Object.assign(row, { status: 'rejected', respondedAt: new Date().toISOString() });
    return { status: 204, data: undefined };
  }

  return null;
}

function seedPair(x: string, y: string) {
  const [userA, userB] = pairKey(x, y);
  return { userA, userB };
}
