import { apiClient, USE_MOCK_API } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import type { User } from '@/types/auth';
import type { UserRole } from '@/types/domain';

/**
 * Service xác thực (BE-01). Mọi chỗ phụ thuộc contract backend nằm trong file này.
 *
 * Contract đã đối chiếu với BE (auth.controller.ts):
 * POST /auth/register { email, password, displayName } → 201 AuthResponseDto | 409 EMAIL_ALREADY_EXISTS
 * POST /auth/login    { email, password }              → 200 AuthResponseDto | 401 INVALID_CREDENTIALS | 403 ACCOUNT_LOCKED
 * POST /auth/refresh  { refreshToken }                 → 200 TokensDto       | 401 (hết hạn/thu hồi) | 403 ACCOUNT_LOCKED
 * POST /auth/logout   { refreshToken }                 → 204
 * GET  /auth/me                                        → 200 UserDto         | 401 | 403 ACCOUNT_LOCKED
 * Lỗi: { statusCode, code, message, lockedReason? }
 *
 * BE thật KHÔNG trả `role` (cả /auth/me lẫn `user` trong login) và JWT cũng không có claim role
 * → `resolveRole()` hỏi một route chỉ admin mới qua được guard (xem chú thích ở hàm).
 *
 * Google: BE dùng luồng redirect web (GET /auth/google → GET /auth/google/callback trả JSON trong trình duyệt),
 * app không nhận được token từ đó → nút Google chỉ hiện ở chế độ mock (GOOGLE_LOGIN_ENABLED).
 * `POST /auth/google { idToken }` bên dưới chỉ mock server hiểu.
 */

export const AUTH_PATHS = {
  register: '/auth/register',
  login: '/auth/login',
  google: '/auth/google',
  refresh: '/auth/refresh',
  logout: '/auth/logout',
  me: '/auth/me',
} as const;

/** Chỉ bật khi app có cách nhận token Google từ BE — hiện mới có ở mock (xem services/googleAuth.ts) */
export const GOOGLE_LOGIN_ENABLED = USE_MOCK_API;

export type UserDto = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  /** Chỉ mock server trả; BE thật không có → resolveRole() */
  role?: UserRole;
  shareLocation?: boolean;
};

export type TokensDto = { accessToken: string; refreshToken: string };
export type AuthResponseDto = TokensDto & { user: UserDto };

export type AuthSession = TokensDto & { user: User };
export type RegisterInput = { email: string; password: string; displayName: string };

/** DTO → User. Thiếu role thì tạm coi là 'user' — luồng đăng nhập/hydrate dùng toUserWithRole() */
export function toUser(dto: UserDto): User {
  return {
    id: dto.id,
    email: dto.email,
    name: dto.displayName,
    avatarUrl: dto.avatarUrl ?? undefined,
    role: dto.role ?? 'user',
    shareLocation: dto.shareLocation ?? false,
  };
}

/** Id cố ý sai định dạng UUID → request không bao giờ chạm tới dữ liệu thật */
const ROLE_PROBE_PATH = '/admin/accounts/role-probe/lock';

/**
 * Xác định admin khi BE không trả role.
 * Trên BE, guard (AccessTokenGuard → RolesGuard 'admin') chạy TRƯỚC ParseUUIDPipe, nên với id sai định dạng:
 *   user thường → 403 (guard chặn) · admin → 400 (qua guard, pipe chặn) — không có tác dụng phụ.
 * Lỗi khác (mất mạng, 5xx...) → 'user': an toàn, không mở nhầm màn admin.
 * TODO BE: khi /auth/me trả `role` thì bỏ hàm này, toUser() dùng thẳng dto.role.
 */
async function resolveRole(dto: UserDto, accessToken?: string): Promise<UserRole> {
  if (dto.role) return dto.role;
  try {
    await apiClient.delete(ROLE_PROBE_PATH, {
      // Lúc đăng nhập token chưa vào store → gắn tay; các lần sau để interceptor tự gắn + tự refresh
      ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` }, skipAuth: true } : {}),
      timeout: 5_000,
    });
    return 'admin';
  } catch (err) {
    // Lỗi đã qua interceptor là ApiError 'unknown' — toApiError() làm mất status, normalizeApiError() thì giữ
    return normalizeApiError(err).status === 400 ? 'admin' : 'user';
  }
}

async function toUserWithRole(dto: UserDto, accessToken?: string): Promise<User> {
  return { ...toUser(dto), role: await resolveRole(dto, accessToken) };
}

const toSession = async (dto: AuthResponseDto): Promise<AuthSession> => ({
  accessToken: dto.accessToken,
  refreshToken: dto.refreshToken,
  user: await toUserWithRole(dto.user, dto.accessToken),
});

export const authService = {
  async register(input: RegisterInput): Promise<AuthSession> {
    const res = await apiClient.post<AuthResponseDto>(AUTH_PATHS.register, input, { skipAuth: true });
    return toSession(res.data);
  },

  async login(email: string, password: string): Promise<AuthSession> {
    const res = await apiClient.post<AuthResponseDto>(AUTH_PATHS.login, { email, password }, { skipAuth: true });
    return toSession(res.data);
  },

  /** Chỉ mock server hỗ trợ (GOOGLE_LOGIN_ENABLED) */
  async loginWithGoogle(idToken: string): Promise<AuthSession> {
    const res = await apiClient.post<AuthResponseDto>(AUTH_PATHS.google, { idToken }, { skipAuth: true });
    return toSession(res.data);
  },

  async refresh(refreshToken: string): Promise<TokensDto> {
    const res = await apiClient.post<TokensDto>(AUTH_PATHS.refresh, { refreshToken }, { skipAuth: true });
    return res.data;
  },

  /** Thu hồi refresh token phía server. Timeout ngắn: đăng xuất không được treo khi mất mạng. */
  async logout(refreshToken: string): Promise<void> {
    await apiClient.post(AUTH_PATHS.logout, { refreshToken }, { skipAuthRefresh: true, timeout: 5_000 });
  },

  async getMe(options?: { timeout?: number }): Promise<User> {
    const res = await apiClient.get<UserDto>(AUTH_PATHS.me, options);
    return toUserWithRole(res.data);
  },
};
