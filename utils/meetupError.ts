import { toApiError, type ApiError } from '@/services/apiClient';
import type { MeetupError, MeetupErrorCode } from '@/types/meetup';

const MEETUP_SERVER_CODES: Record<string, MeetupErrorCode> = {
  MEETUP_NOT_FOUND: 'meetup_not_found',
  MEETUP_FORBIDDEN: 'not_organizer',
  NOT_MEETUP_MEMBER: 'not_member',
  MEETUP_INVITEE_UNAVAILABLE: 'invitee_not_friend',
  NOT_MEETUP_ORGANIZER: 'not_organizer',
  MEETUP_NOT_EDITABLE: 'not_editable',
  MEETUP_CANCELLED: 'not_editable',
  MEETUP_FINALIZED: 'not_editable',
  INVALID_SCHEDULED_AT: 'invalid_schedule',
  SCHEDULED_AT_IN_PAST: 'invalid_schedule',
  INVITEE_NOT_FRIEND: 'invitee_not_friend',
  PREFERENCE_DRAFT_NOT_FOUND: 'draft_expired',
  PREFERENCE_DRAFT_CONFLICT: 'draft_expired',
  PREFERENCE_DRAFT_STALE: 'draft_expired',
  PREFERENCE_DRAFT_UNAVAILABLE: 'draft_unavailable',
  MEETUP_TIME_POLL_UNAVAILABLE: 'time_poll_unavailable',
  PLACE_NOT_FOUND: 'place_not_found',
  PLACE_LOOKUP_UNAVAILABLE: 'place_lookup_unavailable',
  MEETUP_PLACE_SELECTION_MODE_MISMATCH: 'mode_mismatch',
};

const STATUS_FALLBACK: Partial<Record<number, MeetupErrorCode>> = {
  403: 'not_organizer',
  404: 'meetup_not_found',
  409: 'not_editable',
};

/** Chuẩn hóa lỗi API meetup sang `MeetupError` kèm `meetupCode` domain-specific. */
export function toMeetupError(err: unknown): MeetupError {
  const raw = err as MeetupError | undefined;
  const normalized = toApiError(err);
  const error: ApiError = {
    ...normalized,
    status: normalized.status ?? raw?.status,
    serverCode: normalized.serverCode ?? raw?.serverCode,
  };
  const meetupCode =
    raw?.meetupCode ??
    (error.serverCode ? MEETUP_SERVER_CODES[error.serverCode] : undefined) ??
    (error.status ? STATUS_FALLBACK[error.status] : undefined);
  return { ...error, ...(meetupCode ? { meetupCode } : {}), ...(raw?.partial ? { partial: true } : {}) };
}

