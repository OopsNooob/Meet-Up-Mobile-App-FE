import type { TFunction } from 'i18next';
import { isTimePollError } from '@/services/meetupTimePollService';
import type { MeetupTimePoll, TimePollOption, TimePollPhase } from '@/types/timePoll';
import { formatMeetupDate, formatMeetupTime } from '@/utils/meetup';

const MINUTE_MS = 60_000;

/** Chính xác tới phút — 2 khung giờ cùng phút coi là trùng */
export const toMinuteKey = (d: Date) => Math.floor(d.getTime() / MINUTE_MS);

export function getTimePollPhase(poll: MeetupTimePoll, now: number = Date.now()): TimePollPhase {
  if (poll.finalizedOptionId) return 'finalized';
  return new Date(poll.deadlineAt).getTime() > now ? 'voting' : 'awaiting_host';
}

export const getFinalizedOption = (poll: MeetupTimePoll): TimePollOption | undefined =>
  poll.finalizedOptionId ? poll.options.find((o) => o.id === poll.finalizedOptionId) : undefined;

export const getMyOptionIds = (poll: MeetupTimePoll, userId: string | null | undefined): string[] =>
  userId ? poll.options.filter((o) => (poll.votes[o.id] ?? []).includes(userId)).map((o) => o.id) : [];

export const getVoteCount = (poll: MeetupTimePoll, optionId: string) => (poll.votes[optionId] ?? []).length;

/** Số người đã phản hồi ít nhất một khung giờ */
export const getResponderCount = (poll: MeetupTimePoll) => new Set(Object.values(poll.votes).flat()).size;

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
