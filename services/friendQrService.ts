import type { TFunction } from 'i18next';
import { apiClient, type ApiError } from '@/services/apiClient';
import type {
  CreateFriendQrSessionResponse,
  PublicHandleResponse,
  PublicQrProfileResponse,
  QrFriendRequestResponse,
  SendFriendRequest,
  TemporaryQrProfileResponse,
} from '@/types/api';
import { getApiErrorText, normalizeApiError } from '@/utils/apiError';

/**
 * FE-29 ↔ BE-34 — QR kết bạn (docs/12_huong_dan_tich_hop_api_fe1.md STT 22–28).
 *
 * Mã cố định (public handle):
 *   GET    /friends/public-handle                  → PublicHandleResponse (null = chưa bật)
 *   POST   /friends/public-handle                  → PublicHandleResponse (tạo mới / đổi mã — mã cũ hết hiệu lực)
 *   DELETE /friends/public-handle                  → 204 (tắt mã)
 *   GET    /friends/public-handle/:handle          → PublicQrProfileResponse (xem trước khi gửi lời mời)
 * QR tạm (có hạn):
 *   POST   /friends/qr-sessions                    → CreateFriendQrSessionResponse
 *   DELETE /friends/qr-sessions/:sessionId         → 204 (thu hồi)
 *   GET    /friends/qr-sessions/:token/profile     → TemporaryQrProfileResponse
 * Gửi lời mời: POST /friends/requests { recipientPublicHandle } | { qrSessionToken } → QrFriendRequestResponse
 *   (đúng luồng lời mời kết bạn hiện có — KHÔNG tự kết bạn, người kia vẫn phải chấp nhận).
 * TODO BE-34: tài liệu chỉ ghi `/friends/qr-*`, `/friends/public-handle*` → xác nhận path chi tiết.
 */
export const FRIEND_QR_PATHS = {
  publicHandle: '/friends/public-handle',
  publicProfile: (handle: string) => `/friends/public-handle/${encodeURIComponent(handle)}`,
  sessions: '/friends/qr-sessions',
  session: (sessionId: string) => `/friends/qr-sessions/${encodeURIComponent(sessionId)}`,
  sessionProfile: (token: string) => `/friends/qr-sessions/${encodeURIComponent(token)}/profile`,
  sendRequest: '/friends/requests',
} as const;

export type QrPreview = TemporaryQrProfileResponse & { publicHandle?: string };

export type QrErrorKind = 'qr_invalid' | 'self' | 'duplicate' | 'blocked' | 'rate_limited' | 'other';

export function getQrErrorKind(err: unknown): QrErrorKind {
  const error = normalizeApiError(err);
  switch (error.serverCode) {
    case 'FRIEND_QR_NOT_FOUND':
      return 'qr_invalid';
    case 'SELF_FRIENDSHIP':
      return 'self';
    case 'FRIENDSHIP_ALREADY_EXISTS':
      return 'duplicate';
    case 'FRIEND_QR_RATE_LIMITED':
    case 'RATE_LIMITED':
    case 'TOO_MANY_REQUESTS':
      return 'rate_limited';
  }
  if (error.status === 404 || error.status === 410) return 'qr_invalid';
  if (error.status === 429) return 'rate_limited';
  if (error.status === 403) return 'blocked';
  return 'other';
}

export function getQrErrorText(t: TFunction, err: unknown): { title: string; description: string } {
  const kind = getQrErrorKind(err);
  if (kind === 'other') return getApiErrorText(t, err);
  return { title: t(`friend_qr.errors.${kind}_title`), description: t(`friend_qr.errors.${kind}_message`) };
}

async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (err) {
    // Không giữ lại config/URL (chứa token) trong lỗi ném ra
    const { code, status, serverCode } = normalizeApiError(err);
    throw { code, status, serverCode } satisfies ApiError;
  }
}

export const friendQrService = {
  getMyHandle(): Promise<string | null> {
    return call(async () => (await apiClient.get<PublicHandleResponse>(FRIEND_QR_PATHS.publicHandle)).data.publicHandle);
  },

  rotateMyHandle(): Promise<string | null> {
    return call(async () => (await apiClient.post<PublicHandleResponse>(FRIEND_QR_PATHS.publicHandle)).data.publicHandle);
  },

  disableMyHandle(): Promise<void> {
    return call(async () => {
      await apiClient.delete(FRIEND_QR_PATHS.publicHandle);
    });
  },

  createSession(): Promise<CreateFriendQrSessionResponse> {
    return call(async () => (await apiClient.post<CreateFriendQrSessionResponse>(FRIEND_QR_PATHS.sessions)).data);
  },

  revokeSession(sessionId: string): Promise<void> {
    return call(async () => {
      await apiClient.delete(FRIEND_QR_PATHS.session(sessionId));
    });
  },

  preview(target: { handle: string } | { token: string }): Promise<QrPreview> {
    return call(async () => {
      if ('handle' in target) {
        const { data } = await apiClient.get<PublicQrProfileResponse>(FRIEND_QR_PATHS.publicProfile(target.handle));
        return data;
      }
      return (await apiClient.get<TemporaryQrProfileResponse>(FRIEND_QR_PATHS.sessionProfile(target.token))).data;
    });
  },

  sendRequest(target: { handle: string } | { token: string }): Promise<QrFriendRequestResponse> {
    const body: SendFriendRequest =
      'handle' in target ? { recipientPublicHandle: target.handle } : { qrSessionToken: target.token };
    return call(async () => (await apiClient.post<QrFriendRequestResponse>(FRIEND_QR_PATHS.sendRequest, body)).data);
  },
};
