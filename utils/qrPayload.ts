/**
 * FE-28/FE-29 — đọc nội dung link mời meetup và mã QR kết bạn.
 *
 * Định dạng app tạo ra (constants/routes.ts `deepLinks`):
 *   - QR kết bạn cố định:   <scheme>://friend/add?handle=<publicHandle>
 *   - QR kết bạn tạm thời:  <scheme>://friend/add?token=<qrSessionToken>
 *   - Link mời meetup:      <scheme>://invite/<token>
 * Ngoài ra chấp nhận URL do backend sinh (`qrUrl`, `inviteUrl`) dạng .../friends/qr/<token>,
 * .../u/<handle>, .../meetup-invites/<token> hoặc có query `token`/`handle`.
 * TODO BE-33/BE-34: chốt định dạng `qrUrl`/`inviteUrl` với backend.
 *
 * Token là bí mật dùng một lần: KHÔNG console.log, KHÔNG gửi analytics — dùng `redactToken` nếu cần hiển thị.
 */
export type ScannedPayload =
  | { kind: 'friend_handle'; handle: string }
  | { kind: 'friend_token'; token: string }
  | { kind: 'meetup_invite'; token: string };

const SAFE_VALUE = /^[A-Za-z0-9._~-]{4,512}$/;

type Query = { get: (key: string) => string | null };

/** Không dùng URLSearchParams: polyfill của React Native chưa hỗ trợ đầy đủ `get` */
function parseQuery(search: string): Query {
  const map = new Map<string, string>();
  for (const pair of search.replace(/^\?/, '').split('&')) {
    if (!pair) continue;
    const [key, ...rest] = pair.split('=');
    map.set(safeDecode(key), safeDecode(rest.join('=').replace(/\+/g, ' ')));
  }
  return { get: (key) => map.get(key) ?? null };
}

function splitUrl(raw: string): { segments: string[]; query: Query } | null {
  const match = /^([a-z][a-z0-9+.-]*:)?\/\/?([^?#]*)(\?[^#]*)?/i.exec(raw.trim());
  if (!match) return null;
  const segments = (match[2] ?? '').split('/').filter(Boolean).map(safeDecode);
  return { segments, query: parseQuery(match[3] ?? '') };
}

function safeDecode(part: string) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

const valid = (value: string | null | undefined): value is string => !!value && SAFE_VALUE.test(value);

export function parseScannedPayload(raw: string): ScannedPayload | null {
  const parts = splitUrl(raw);
  if (!parts) return null;
  const { segments, query } = parts;
  const lower = segments.map((s) => s.toLowerCase());
  const after = (key: string) => {
    const index = lower.lastIndexOf(key);
    return index >= 0 ? segments[index + 1] : undefined;
  };

  // Link mời meetup
  const inviteToken = after('invite') ?? after('meetup-invites') ?? after('meetup-invite');
  if (valid(inviteToken)) return { kind: 'meetup_invite', token: inviteToken };

  // QR kết bạn
  const isFriendLink = lower.some((s) => s === 'friend' || s === 'friends' || s.startsWith('qr') || s === 'u' || s === 'add');
  if (!isFriendLink) return null;
  const handle = query.get('handle') ?? after('u') ?? after('public-handle');
  if (valid(handle)) return { kind: 'friend_handle', handle };
  const token = query.get('token') ?? after('qr') ?? after('qr-sessions') ?? after('qr-session');
  if (valid(token)) return { kind: 'friend_token', token };
  return null;
}

/** Lấy token từ `inviteUrl` của backend (để tạo deep link của app) */
export function extractInviteToken(inviteUrl: string): string | null {
  const parsed = parseScannedPayload(inviteUrl);
  if (parsed?.kind === 'meetup_invite') return parsed.token;
  const last = splitUrl(inviteUrl)?.segments.at(-1);
  return valid(last) ? last : null;
}

/** Lấy token phiên QR từ `qrUrl` của backend */
export function extractQrSessionToken(qrUrl: string): string | null {
  const parsed = parseScannedPayload(qrUrl);
  if (parsed?.kind === 'friend_token') return parsed.token;
  const query = splitUrl(qrUrl)?.query.get('token');
  if (valid(query)) return query;
  const last = splitUrl(qrUrl)?.segments.at(-1);
  return valid(last) ? last : null;
}

/** Hiển thị an toàn: "abcd…wxyz" */
export function redactToken(token: string): string {
  return token.length <= 8 ? '••••' : `${token.slice(0, 4)}…${token.slice(-4)}`;
}
