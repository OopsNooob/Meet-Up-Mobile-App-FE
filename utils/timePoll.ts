import type { TFunction } from 'i18next';
import type { MeetupTimePollResponse } from '@/types/api';
import type { MeetupDetail } from '@/types/meetup';
import {
  TIME_POLL_ERROR_CODES,
  type MeetupTimePoll,
  type TimePollError,
  type TimePollOption,
  type TimePollPhase,
} from '@/types/timePoll';
import { formatMeetupDate, formatMeetupTime } from '@/utils/meetup';

const MINUTE_MS = 60_000;
const TIME_POLL_ERROR_CODE_SET = new Set<string>(TIME_POLL_ERROR_CODES);

/** Chính xác tới phút — 2 khung giờ cùng phút coi là trùng */
export const toMinuteKey = (d: Date) => Math.floor(d.getTime() / MINUTE_MS);

export function isTimePollError(err: unknown): err is TimePollError {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' && TIME_POLL_ERROR_CODE_SET.has(code);
}

export interface TimePollDeadlineAdjustments {
  adjustInvitationDeadline: boolean;
  clearVoteDeadline: boolean;
  invitationDeadlineAt?: string;
  voteDeadlineAt?: null;
}

export function resolveTimePollDeadlineAdjustments(
  meetup: Pick<MeetupDetail, 'invitationDeadlineAt' | 'voteDeadlineAt' | 'placeSelectionMode'>,
  chosenStartsAtIso: string,
): TimePollDeadlineAdjustments {
  const chosenMs = new Date(chosenStartsAtIso).getTime();
  const invMs = meetup.invitationDeadlineAt ? new Date(meetup.invitationDeadlineAt).getTime() : NaN;
  const voteMs = meetup.voteDeadlineAt ? new Date(meetup.voteDeadlineAt).getTime() : NaN;
  const adjustInvitationDeadline =
    Number.isFinite(chosenMs) && Number.isFinite(invMs) && invMs > chosenMs;
  const clearVoteDeadline =
    meetup.placeSelectionMode !== 'DIRECT' &&
    Number.isFinite(chosenMs) &&
    Number.isFinite(voteMs) &&
    voteMs > chosenMs;
  return {
    adjustInvitationDeadline,
    clearVoteDeadline,
    ...(adjustInvitationDeadline ? { invitationDeadlineAt: chosenStartsAtIso } : {}),
    ...(clearVoteDeadline ? { voteDeadlineAt: null } : {}),
  };
}

export function mapServerTimePoll(
  meetupId: string,
  dto: MeetupTimePollResponse,
  meta?: {
    createdAt?: string;
    updatedAt?: string;
    collectionCycle?: number;
    preferenceRound?: number;
  },
): MeetupTimePoll {
  const options = [...dto.options].sort(
    (a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
  );
  const hasVoteCounts = options.some((o) => typeof o.voteCount === 'number');
  const voteCounts = hasVoteCounts
    ? Object.fromEntries(options.map((o) => [o.id, o.voteCount ?? 0]))
    : undefined;
  const nowIso = new Date().toISOString();
  return {
    id: dto.id,
    meetupId,
    options: options.map((o) => ({ id: o.id, startsAt: o.scheduledAt })),
    deadlineAt: dto.deadlineAt,
    status: dto.status,
    myOptionIds: dto.myOptionIds ?? [],
    voteCounts,
    hasVoteCounts,
    isServerBacked: true,
    collectionCycle: meta?.collectionCycle,
    preferenceRound: meta?.preferenceRound,
    votes: {},
    finalizedOptionId: dto.chosenOptionId ?? null,
    finalizedAt: dto.closedAt ?? null,
    createdAt: meta?.createdAt ?? nowIso,
    updatedAt: meta?.updatedAt ?? nowIso,
  };
}

export function getTimePollPhase(poll: MeetupTimePoll, now: number = Date.now()): TimePollPhase {
  if (poll.status === 'FINALIZED' || poll.finalizedOptionId) return 'finalized';
  if (poll.status === 'EXPIRED' || poll.status === 'CLOSED') return 'awaiting_host';
  return new Date(poll.deadlineAt).getTime() > now ? 'voting' : 'awaiting_host';
}

export const getFinalizedOption = (poll: MeetupTimePoll): TimePollOption | undefined =>
  poll.finalizedOptionId ? poll.options.find((o) => o.id === poll.finalizedOptionId) : undefined;

export const getMyOptionIds = (poll: MeetupTimePoll, userId: string | null | undefined): string[] => {
  if (poll.myOptionIds !== undefined) return poll.myOptionIds;
  return userId ? poll.options.filter((o) => (poll.votes[o.id] ?? []).includes(userId)).map((o) => o.id) : [];
};

export const canShowVoteCounts = (poll: MeetupTimePoll, isOrganizer: boolean): boolean =>
  poll.isServerBacked ? Boolean(poll.hasVoteCounts && isOrganizer) : true;

export const getVoteCount = (poll: MeetupTimePoll, optionId: string) =>
  poll.voteCounts !== undefined ? (poll.voteCounts[optionId] ?? 0) : (poll.votes[optionId] ?? []).length;

/** Số người đã phản hồi ít nhất một khung giờ (chỉ khả dụng ở chế độ mock) */
export const getResponderCount = (poll: MeetupTimePoll): number | null => {
  if (poll.isServerBacked) return null;
  return new Set(Object.values(poll.votes).flat()).size;
};

export const isOptionInPast = (option: TimePollOption, now: number = Date.now()) =>
  new Date(option.startsAt).getTime() <= now;

/** Các khung giờ khác ngày nhau → phải hiện ngày đầy đủ trên từng dòng */
export function optionsSpanMultipleDays(options: { startsAt: string }[] | Date[]): boolean {
  const days = new Set(
    options.map((o) => {
      const d = o instanceof Date ? o : new Date(o.startsAt);
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    }),
  );
  return days.size > 1;
}

export function formatOptionLabel(iso: string, locale: string, withDate: boolean): string {
  const d = new Date(iso);
  return withDate ? `${formatMeetupDate(d, locale)} · ${formatMeetupTime(d, locale)}` : formatMeetupTime(d, locale);
}

/** "GMT+7" / "GMT+5:30" theo múi giờ của thiết bị */
export function formatTimezoneLabel(date: Date = new Date()): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `GMT${sign}${hours}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`;
}

export function getTimePollErrorMessage(t: TFunction, err: unknown): string {
  return isTimePollError(err) ? t(`time_poll.errors.${err.code}`) : t('time_poll.errors.save_failed');
}

/** Hạn bình chọn mặc định: 30 phút trước khung giờ sớm nhất (tối thiểu 15 phút kể từ bây giờ) */
export function defaultTimePollDeadline(options: Date[], now: Date = new Date()): Date {
  const earliest = Math.min(...options.map((d) => d.getTime()));
  const preferred = earliest - 30 * MINUTE_MS;
  const floor = now.getTime() + 15 * MINUTE_MS;
  const d = new Date(Math.max(preferred, floor));
  d.setSeconds(0, 0);
  return d;
}
