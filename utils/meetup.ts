import type { TFunction } from 'i18next';
import { toMeetupError } from '@/services/meetupService';
import type { User } from '@/types/auth';
import type { Friend, FriendUser } from '@/types/friend';
import type { Meetup } from '@/types/meetup';

const ERROR_CODE_MAP: Record<string, string> = {
  place_not_found: 'api_errors.PLACE_NOT_FOUND.description',
  place_lookup_unavailable: 'api_errors.PLACE_LOOKUP_UNAVAILABLE.description',
  mode_mismatch: 'api_errors.MEETUP_PLACE_SELECTION_MODE_MISMATCH.description',
};

export function getMeetupErrorMessage(t: TFunction, err: unknown): string {
  const error = toMeetupError(err);
  const directKey = error.meetupCode ? ERROR_CODE_MAP[error.meetupCode] : undefined;
  const base = directKey
    ? t(directKey)
    : error.meetupCode
      ? t(`meetup.errors.${error.meetupCode}`)
      : t(`errors.${error.code}.description`);
  return error.partial ? `${t('meetup.errors.partial_saved')} ${base}` : base;
}

export function resolveMemberUser(
  userId: string,
  me: Pick<User, 'id' | 'name' | 'avatarUrl'> | null,
  friendsById: ReadonlyMap<string, Friend>,
  unknownLabel: string,
): FriendUser & { isKnown: boolean } {
  if (me && me.id === userId) return { id: userId, name: me.name, avatarUrl: me.avatarUrl, isKnown: true };
  const friend = friendsById.get(userId);
  if (friend) return { ...friend.user, isKnown: true };
  return { id: userId, name: unknownLabel, isKnown: false };
}

export function isMeetupSchedulePending(
  meetup: Pick<Meetup, 'scheduledAt' | 'scheduleStatus'>,
): boolean {
  return meetup.scheduleStatus === 'PENDING' || !meetup.scheduledAt;
}

const toValidDate = (input: string | Date | null | undefined): Date | null => {
  if (!input) return null;
  const d = typeof input === 'string' ? new Date(input) : input;
  return Number.isNaN(d.getTime()) ? null : d;
};

export function formatMeetupDateTime(
  iso: string | Date | null | undefined,
  locale: string,
  fallback = '—',
): string {
  const d = toValidDate(iso);
  if (!d) return fallback;
  return `${formatMeetupDate(d, locale, fallback)} · ${formatMeetupTime(d, locale, fallback)}`;
}

export const formatMeetupDate = (
  d: Date | null | undefined,
  locale: string,
  fallback = '—',
) => {
  const valid = toValidDate(d);
  if (!valid) return fallback;
  return valid.toLocaleDateString(locale, {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const formatMeetupTime = (
  d: Date | null | undefined,
  locale: string,
  fallback = '—',
) => {
  const valid = toValidDate(d);
  if (!valid) return fallback;
  return valid.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

export function isDirectMeetup(
  meetup: Pick<Meetup, 'placeSelectionMode'> | null | undefined,
): boolean {
  return meetup?.placeSelectionMode === 'DIRECT';
}

export function formatRadius(meters: number | null | undefined, locale: string): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} km`;
}
