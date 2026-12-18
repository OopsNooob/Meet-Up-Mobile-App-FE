import type { TFunction } from 'i18next';
import { toApiError, type ApiError } from '@/services/apiClient';

/**
 * Backend domain, HTTP, rate-limit, and realtime error codes mapped in
 * locales/vi.json and locales/en.json under `api_errors.<CODE>`.
 */
export const KNOWN_API_ERROR_CODES: ReadonlySet<string> = new Set([
  // Auth & Profile
  'INVALID_CREDENTIALS',
  'INVALID_TOKEN',
  'ACCOUNT_LOCKED',
  'ACCOUNT_NOT_FOUND',
  'EMAIL_ALREADY_EXISTS',
  'INVALID_INPUT',
  'INVALID_PREFERENCE_LEVEL',
  'ACTIVITY_TAG_NOT_FOUND',
  // Admin
  'ADMIN_SELF_LOCK',
  // Friends & QR
  'SELF_FRIENDSHIP',
  'FRIENDSHIP_ALREADY_EXISTS',
  'FRIENDSHIP_NOT_PENDING',
  'FRIENDSHIP_NOT_FOUND',
  'FRIENDSHIP_RESPONSE_FORBIDDEN',
  'FRIEND_USER_NOT_FOUND',
  'FRIENDSHIP_NOT_ACCEPTED',
  'FRIENDSHIP_RETRY_NOT_ALLOWED',
  'FRIEND_QR_NOT_FOUND',
  'FRIEND_QR_RATE_LIMITED',
  // Privacy & Location
  'LOCATION_ACCESS_DENIED',
  'INVALID_LOCATION_SAMPLE',
  // Meetups, Preferences & Invite links
  'MEETUP_NOT_FOUND',
  'MEETUP_FORBIDDEN',
  'MEETUP_INACTIVE',
  'MEETUP_NOT_EDITABLE',
  'MEETUP_INVALID_TRANSITION',
  'MEETUP_CANCELLED',
  'MEETUP_PLACE_SELECTION_MODE_MISMATCH',
  'MEETUP_INVITATION_EXPIRED',
  'MEETUP_MEMBER_CONFLICT',
  'MEETUP_INSUFFICIENT_PARTICIPANTS',
  'MEETUP_INVITEE_UNAVAILABLE',
  'MEETUP_VOTING_CLOSED',
  'MEETUP_VOTING_OPEN',
  'MEETUP_SCHEDULE_REVISION_MISMATCH',
  'MEETUP_COLLECTION_CYCLE_MISMATCH',
  'MEETUP_SCHEDULE_REQUIRED',
  'MEETUP_TIME_POLL_UNAVAILABLE',
  'MEETUP_TIME_POLL_NOT_FOUND',
  'MEETUP_TIME_POLL_OPEN',
  'MEETUP_TIME_POLL_CLOSED',
  'MEETUP_TIME_POLL_DEADLINE_PASSED',
  'MEETUP_TIME_POLL_FINALIZED',
  'MEETUP_TIME_POLL_EXPIRED',
  'MEETUP_TIME_OPTION_EXPIRED',
  'MEETUP_TIME_DEADLINE_CONFLICT',
  'PREFERENCE_COLLECTION_CLOSED',
  'PREFERENCE_COLLECTION_CLOSED_EARLY',
  'PREFERENCE_CLOSE_EARLY_UNAVAILABLE',
  'PREFERENCE_DEADLINE_PASSED',
  'PREFERENCE_COLLECTION_OPEN',
  'PREFERENCE_ROUND_MISMATCH',
  'PREFERENCE_DRAFT_NOT_FOUND',
  'PREFERENCE_DRAFT_CONFLICT',
  'PREFERENCE_DRAFT_STALE',
  'PREFERENCE_DRAFT_UNAVAILABLE',
  'PREFERENCE_DRAFT_RATE_LIMITED',
  'MEETUP_INVITE_LINK_NOT_FOUND',
  'MEETUP_INVITE_LINK_FORBIDDEN',
  'MEETUP_INVITE_LINK_INVALID_EXPIRY',
  'MEETUP_INVITE_RATE_LIMITED',
  // Recommendations, Voting & Feedback
  'RECOMMENDATION_INSUFFICIENT_LOCATIONS',
  'PLACE_SEARCH_UNAVAILABLE',
  'PLACE_NOT_FOUND',
  'PLACE_LOOKUP_UNAVAILABLE',
  'INVALID_RECOMMENDATION_REQUEST',
  'INVALID_RECOMMENDATION_CONTEXT',
  'CATEGORY_MODE_UNAVAILABLE',
  'UNSUPPORTED_OPENING_FILTER_FOR_CATEGORY',
  'INSUFFICIENT_VALID_MEMBERS',
  'NO_ELIGIBLE_CANDIDATES',
  'NO_ROUTABLE_CANDIDATES',
  'ROUTE_MATRIX_UNAVAILABLE',
  'INVALID_ROUTE_MATRIX_INPUT',
  'INVALID_RECOMMENDATION_CONFIG',
  'INVALID_RECOMMENDATION_NUMERIC',
  'IDEMPOTENCY_KEY_REUSED',
  'RECOMMENDATION_RUN_IN_PROGRESS',
  'RECOMMENDATION_RUN_NOT_RUNNING',
  'RECOMMENDATION_RUN_FAILED',
  'RECOMMENDATION_RUN_TIMEOUT',
  'RECOMMENDATION_RUN_NOT_FOUND',
  'RECOMMENDATION_CANDIDATE_NOT_FOUND',
  'RECOMMENDATION_RUN_FORBIDDEN',
  'RECOMMENDATION_STALE_CONTEXT',
  'RECOMMENDATION_EVENT_ID_REUSED',
  'RECOMMENDATION_NOT_SHOWN',
  'RECOMMENDATION_REPLAY_UNAVAILABLE',
  'RECOMMENDATION_REPLAY_VERSION_MISMATCH',
  'RECOMMENDATION_REPLAY_MISMATCH',
  // Moments media upload & validation
  'MOMENT_VIDEO_TOO_LONG',
  'MOMENT_VIDEO_DISABLED',
  'MOMENT_UNSUPPORTED_FORMAT',
  'MOMENT_TOTAL_SIZE_EXCEEDED',
  'MOMENT_VIDEO_TOO_LARGE',
  'MOMENT_PHOTO_TOO_LARGE',
  'MOMENT_FILE_TOO_LARGE',
  'MOMENT_TOO_MANY_FILES',
  'MOMENT_THUMBNAIL_FAILED',
  'MOMENT_UPLOAD_FAILED',
  'MOMENT_FORBIDDEN',
  'MOMENT_NOT_FOUND',
  'MOMENT_INPUT_INVALID',
  'MOMENT_CONFLICT',
  'MOMENT_MEDIA_UNAVAILABLE',
  // Chat, Notifications, Realtime & Generic HTTP
  'CHAT_FORBIDDEN',
  'DIRECT_CHAT_FORBIDDEN',
  'FORBIDDEN',
  'UNAUTHORIZED',
  'INVALID_EVENT_PAYLOAD',
  'EVENT_SCHEMA_INVALID',
  'EVENT_ALREADY_PROCESSED',
  'OUTBOX_DELIVERY_FAILED',
  'RATE_LIMITED',
  'TOO_MANY_REQUESTS',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_SERVER_ERROR',
]);

/**
 * Normalizes any thrown value to `ApiError` while preserving `status`, `serverCode`,
 * and `lockedReason` even if it was already processed once by the axios interceptor.
 */
export function normalizeApiError(err: unknown): ApiError {
  const normalized = toApiError(err);
  if (err && typeof err === 'object') {
    const raw = err as Partial<ApiError> & {
      response?: {
        status?: number;
        data?: { code?: unknown; lockedReason?: unknown };
      };
    };
    const status = normalized.status ?? raw.status ?? raw.response?.status;
    const rawDataCode =
      typeof raw.response?.data?.code === 'string' ? raw.response.data.code : undefined;
    const serverCode =
      normalized.serverCode ??
      (typeof raw.serverCode === 'string' ? raw.serverCode : undefined) ??
      rawDataCode;
    const lockedReason =
      normalized.lockedReason ??
      (typeof raw.lockedReason === 'string' ? raw.lockedReason : undefined) ??
      (typeof raw.response?.data?.lockedReason === 'string'
        ? raw.response.data.lockedReason
        : undefined);

    return {
      ...normalized,
      ...(status !== undefined ? { status } : {}),
      ...(serverCode ? { serverCode } : {}),
      ...(lockedReason ? { lockedReason } : {}),
    };
  }
  return normalized;
}

/**
 * Resolves localized `{ title, description }` from a Backend `serverCode` when known,
 * or HTTP status / `AppErrorCode` fallback via `locales/vi.json` & `locales/en.json`.
 */
export function getApiErrorText(
  t: TFunction,
  err: unknown
): { title: string; description: string } {
  const error = normalizeApiError(err);

  if (error.serverCode && KNOWN_API_ERROR_CODES.has(error.serverCode)) {
    return {
      title: t(`api_errors.${error.serverCode}.title`),
      description: t(`api_errors.${error.serverCode}.description`),
    };
  }

  if (error.status === 429) {
    return {
      title: t('api_errors.TOO_MANY_REQUESTS.title'),
      description: t('api_errors.TOO_MANY_REQUESTS.description'),
    };
  }

  if (error.status === 503) {
    return {
      title: t('api_errors.SERVICE_UNAVAILABLE.title'),
      description: t('api_errors.SERVICE_UNAVAILABLE.description'),
    };
  }

  return {
    title: t(`errors.${error.code}.title`),
    description: t(`errors.${error.code}.description`),
  };
}

