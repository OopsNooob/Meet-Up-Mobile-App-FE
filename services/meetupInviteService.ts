import type { TFunction } from 'i18next';
import { apiClient } from '@/services/apiClient';
import type {
  AcceptMeetupInviteResponse,
  CreateMeetupInviteLinkRequest,
  MeetupInviteLinkResponse,
  MeetupInvitePreviewResponse,
} from '@/types/api';
import { getApiErrorText, normalizeApiError } from '@/utils/apiError';
import type { ApiError } from '@/services/apiClient';

/**
 * FE-28 ↔ BE-33 — link mời meetup (docs/12_huong_dan_tich_hop_api_fe1.md STT 50–53).
 *
 * POST   /meetups/:meetupId/invite-links            { expiresAt, revokePrevious? } → MeetupInviteLinkResponse (chỉ người tạo)
 * DELETE /meetups/:meetupId/invite-links/:linkId    → 204 (thu hồi)
 * GET    /meetup-invites/:token/preview             → MeetupInvitePreviewResponse (chỉ tiêu đề + giờ hẹn + hạn link)
 * POST   /meetup-invites/:token/accept              → AcceptMeetupInviteResponse (idempotent: alreadyMember)
 * TODO BE-33: xác nhận path thu hồi + preview (tài liệu chỉ ghi `/meetups/:id/invite-links*`, `/meetup-invites/:token/*`).
 *
 * Bảo mật: token nằm trong URL — KHÔNG log URL/token, không đưa vào message lỗi.
 */
export const INVITE_PATHS = {
  links: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/invite-links`,
  link: (meetupId: string, linkId: string) =>
    `/meetups/${encodeURIComponent(meetupId)}/invite-links/${encodeURIComponent(linkId)}`,
  preview: (token: string) => `/meetup-invites/${encodeURIComponent(token)}/preview`,
  accept: (token: string) => `/meetup-invites/${encodeURIComponent(token)}/accept`,
} as const;

/** Lựa chọn thời hạn link (giờ) — link luôn hết hạn trước giờ hẹn */
export const INVITE_LINK_DURATIONS_H = [1, 24, 72] as const;

export type InviteErrorKind =
  | 'link_invalid'
  | 'meetup_cancelled'
  | 'meetup_finalized'
  | 'meetup_closed'
  | 'rate_limited'
  | 'other';

const CLOSED_CODES = new Set([
  'MEETUP_NOT_EDITABLE',
  'MEETUP_INVALID_TRANSITION',
  'MEETUP_INVITATION_EXPIRED',
]);

export function getInviteErrorKind(err: unknown): InviteErrorKind {
  const error = normalizeApiError(err);
  if (error.serverCode === 'MEETUP_CANCELLED') return 'meetup_cancelled';
  if (error.serverCode === 'MEETUP_FINALIZED') return 'meetup_finalized';
  if (error.serverCode === 'MEETUP_INVITE_LINK_NOT_FOUND' || error.status === 404 || error.status === 410) {
    return 'link_invalid';
  }
  if ((error.serverCode && CLOSED_CODES.has(error.serverCode)) || error.status === 409) return 'meetup_closed';
  if (error.serverCode === 'MEETUP_INVITE_RATE_LIMITED' || error.status === 429) return 'rate_limited';
  return 'other';
}

/** Lý do rõ ràng cho người dùng: link hết hạn/thu hồi, meetup đã hủy/chốt, thao tác quá nhanh... */
export function getInviteErrorText(t: TFunction, err: unknown): { title: string; description: string } {
  const kind = getInviteErrorKind(err);
  if (
    kind === 'link_invalid' ||
    kind === 'meetup_cancelled' ||
    kind === 'meetup_finalized' ||
    kind === 'meetup_closed'
  ) {
    return { title: t(`invite.errors.${kind}_title`), description: t(`invite.errors.${kind}_message`) };
  }
  return getApiErrorText(t, err);
}

async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (err) {
    // Chỉ giữ mã lỗi — bỏ config/URL của axios để token không lọt vào log/Sentry
    const { code, status, serverCode } = normalizeApiError(err);
    throw { code, status, serverCode } satisfies ApiError;
  }
}

export const meetupInviteService = {
  create(meetupId: string, body: CreateMeetupInviteLinkRequest): Promise<MeetupInviteLinkResponse> {
    return call(async () => (await apiClient.post<MeetupInviteLinkResponse>(INVITE_PATHS.links(meetupId), body)).data);
  },

  revoke(meetupId: string, linkId: string): Promise<void> {
    return call(async () => {
      await apiClient.delete(INVITE_PATHS.link(meetupId, linkId));
    });
  },

  preview(token: string): Promise<MeetupInvitePreviewResponse> {
    return call(async () => (await apiClient.get<MeetupInvitePreviewResponse>(INVITE_PATHS.preview(token))).data);
  },

  accept(token: string): Promise<AcceptMeetupInviteResponse> {
    return call(async () => (await apiClient.post<AcceptMeetupInviteResponse>(INVITE_PATHS.accept(token))).data);
  },
};
