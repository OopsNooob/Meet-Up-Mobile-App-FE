import type { InvitationBlockReason, Meetup, MeetupDetail, MeetupMember, MeetupStatus, VoteLockReason } from '@/types/meetup';

export const DEFAULT_MEETUP_PLACE_TYPES = [
  'cafe',
  'restaurant',
  'dessert_shop',
  'bar',
  'movie_theater',
  'shopping_mall',
  'park',
  'amusement_center',
  'sports_complex',
  'live_music_venue',
  'bowling_alley',
] as const;

export const MEETUP_RADIUS_MIN_M = 100;
export const MEETUP_RADIUS_MAX_M = 50_000;
export const MEETUP_RECOMMENDATION_MAX_RADIUS_M = 10_000;
export const MEETUP_RADIUS_OPTIONS_M = [
  100,
  250,
  500,
  1000,
  2000,
  3000,
  5000,
  10000,
  15000,
  20000,
  30000,
  50000,
] as const;
export const DEFAULT_MEETUP_RADIUS_M = 2000;

export const MEETUP_TITLE_MAX_LENGTH = 150;

export const MEETUP_MIN_LEAD_MINUTES = 10;

const MINUTE_MS = 60_000;

export function computeInvitationDeadline(scheduledAt: Date, now: Date = new Date()): Date {
  const preferred = new Date(scheduledAt.getTime() - 30 * MINUTE_MS);
  if (preferred.getTime() > now.getTime() + MINUTE_MS) return preferred;
  return new Date(scheduledAt.getTime() - 5 * MINUTE_MS);
}

export const earliestScheduleTime = (now: Date = new Date()) => new Date(now.getTime() + MEETUP_MIN_LEAD_MINUTES * MINUTE_MS);

export function defaultScheduleTime(now: Date = new Date()): Date {
  const d = new Date(now.getTime() + 60 * MINUTE_MS);
  d.setMinutes(0, 0, 0);
  if (d.getTime() < now.getTime() + 60 * MINUTE_MS) d.setHours(d.getHours() + 1);
  return d;
}

export const EDITABLE_MEETUP_STATUSES: readonly MeetupStatus[] = ['draft', 'inviting', 'choosing'];
export const CANCELLABLE_MEETUP_STATUSES: readonly MeetupStatus[] = ['draft', 'inviting', 'choosing', 'selected'];

export const isInvitationDeadlinePassed = (
  meetup: Pick<Meetup, 'invitationDeadlineAt'>,
  now: number = Date.now(),
) => {
  const ms = new Date(meetup.invitationDeadlineAt).getTime();
  return Number.isFinite(ms) && ms <= now;
};

/** Meetup chưa chốt địa điểm (inviting/choosing/draft) nhưng giờ hẹn dự kiến đã qua */
export const isMeetupScheduleOverdue = (
  meetup: Pick<Meetup, 'status' | 'scheduledAt'>,
  now: number = Date.now(),
) => {
  if (!isMeetupActive(meetup.status) || meetup.status === 'selected') return false;
  if (!meetup.scheduledAt) return false;
  const ms = new Date(meetup.scheduledAt).getTime();
  return Number.isFinite(ms) && ms <= now;
};

export const isMeetupOrganizer = (meetup: Pick<Meetup, 'organizerId'>, userId: string | null | undefined) =>
  !!userId && meetup.organizerId === userId;

export const canEditMeetup = (
  meetup: Pick<Meetup, 'organizerId' | 'status' | 'invitationDeadlineAt'>,
  userId: string | null | undefined,
  now: number = Date.now(),
) =>
  isMeetupOrganizer(meetup, userId) &&
  EDITABLE_MEETUP_STATUSES.includes(meetup.status) &&
  !isInvitationDeadlinePassed(meetup, now);

export const canCancelMeetup = (meetup: Pick<Meetup, 'organizerId' | 'status'>, userId: string | null | undefined) =>
  isMeetupOrganizer(meetup, userId) && CANCELLABLE_MEETUP_STATUSES.includes(meetup.status);

/** FE-07: BE chỉ cho rời khi meetup còn inviting/choosing; người tạo phải hủy thay vì rời */
export const LEAVABLE_MEETUP_STATUSES: readonly MeetupStatus[] = ['inviting', 'choosing'];

export const canLeaveMeetup = (meetup: MeetupDetail, userId: string | null | undefined) =>
  !!userId &&
  !isMeetupOrganizer(meetup, userId) &&
  LEAVABLE_MEETUP_STATUSES.includes(meetup.status) &&
  meetup.members.some((m) => m.userId === userId && m.status === 'accepted');

/** Thành viên đã tham gia có thể báo không tham gia nữa sau khi meetup đã chốt địa điểm */
export const canLeaveAfterFinalize = (meetup: MeetupDetail, userId: string | null | undefined) =>
  !!userId &&
  !isMeetupOrganizer(meetup, userId) &&
  meetup.status === 'selected' &&
  meetup.members.some((m) => m.userId === userId && m.status === 'accepted');

/** FE-07: chỉ người tạo kết thúc, sau khi đã chốt địa điểm. Giờ hẹn kiểm riêng bằng isFinishTimeReached */
export const canFinishMeetup = (meetup: Pick<Meetup, 'organizerId' | 'status'>, userId: string | null | undefined) =>
  isMeetupOrganizer(meetup, userId) && meetup.status === 'selected';

export const isFinishTimeReached = (
  meetup: Pick<Meetup, 'scheduledAt'>,
  now: number = Date.now(),
) => {
  if (!meetup.scheduledAt) return false;
  const ms = new Date(meetup.scheduledAt).getTime();
  return Number.isFinite(ms) && ms <= now;
};

export const isMeetupActive = (status: MeetupStatus) => status !== 'cancelled' && status !== 'finished';

export const isActiveMember = (member: Pick<MeetupMember, 'status'>) =>
  member.status === 'invited' || member.status === 'accepted';

export const RESPONDABLE_MEETUP_STATUSES: readonly MeetupStatus[] = ['inviting', 'choosing'];

export const getMyMember = (meetup: Pick<MeetupDetail, 'members'>, userId: string | null | undefined) =>
  userId ? meetup.members.find((m) => m.userId === userId) : undefined;

export const isPendingInvitation = (meetup: MeetupDetail, userId: string | null | undefined) =>
  !!userId && meetup.organizerId !== userId && getMyMember(meetup, userId)?.status === 'invited';

export function getInvitationBlockReason(
  meetup: Pick<Meetup, 'status' | 'invitationDeadlineAt'>,
  now: number = Date.now(),
): InvitationBlockReason | null {
  switch (meetup.status) {
    case 'cancelled':
      return 'cancelled';
    case 'selected':
      return 'selected';
    case 'finished':
      return 'finished';
    case 'draft':
      return 'not_open';
  }
  const deadline = new Date(meetup.invitationDeadlineAt).getTime();
  if (Number.isFinite(deadline) && deadline <= now) return 'expired';
  return RESPONDABLE_MEETUP_STATUSES.includes(meetup.status) ? null : 'not_open';
}

/** FE-09: sở thích meetup chỉnh được trước khi chốt (selected/cancelled/finished → chỉ xem) */
export const PREFERENCE_EDITABLE_MEETUP_STATUSES: readonly MeetupStatus[] = EDITABLE_MEETUP_STATUSES;

/** `round_locked` (BE PR #19): vòng sở thích đã khóa — quá hạn / host đóng sớm; chờ host mở lại vòng hoặc tạo đợt mới */
export type PreferenceLockReason = 'meetup_locked' | 'not_accepted' | 'round_locked';

/** null = được chỉnh. Người tạo cũng là participant `accepted` nên dùng chung luật. */
export function getPreferenceLockReason(meetup: MeetupDetail, userId: string | null | undefined): PreferenceLockReason | null {
  if (!PREFERENCE_EDITABLE_MEETUP_STATUSES.includes(meetup.status)) return 'meetup_locked';
  const accepted = getMyMember(meetup, userId)?.status === 'accepted' || isMeetupOrganizer(meetup, userId);
  if (!accepted) return 'not_accepted';
  return meetup.preferenceCollectionStatus === 'LOCKED' ? 'round_locked' : null;
}

/** FE-12: vote/chốt chỉ khi meetup còn mở (chưa chốt/hủy/kết thúc). Backend là nơi quyết định cuối cùng. */
export const VOTABLE_MEETUP_STATUSES: readonly MeetupStatus[] = ['inviting', 'choosing'];

const isAcceptedMember = (meetup: MeetupDetail, userId: string | null | undefined) =>
  getMyMember(meetup, userId)?.status === 'accepted' || isMeetupOrganizer(meetup, userId);

/** null = được vote / đổi vote */
export function getVoteLockReason(
  meetup: MeetupDetail,
  userId: string | null | undefined,
  now: number = Date.now(),
): VoteLockReason | null {
  if (meetup.status === 'selected' || meetup.status === 'cancelled' || meetup.status === 'finished') return meetup.status;
  if (!VOTABLE_MEETUP_STATUSES.includes(meetup.status)) return 'not_open';
  if (!isAcceptedMember(meetup, userId)) return 'not_accepted';
  const deadline = meetup.voteDeadlineAt ? new Date(meetup.voteDeadlineAt).getTime() : NaN;
  if (Number.isFinite(deadline) && deadline <= now) return 'deadline_passed';
  return null;
}

/** Chỉ người tạo chốt; vẫn chốt được sau hạn vote */
export const canFinalizeMeetup = (meetup: MeetupDetail, userId: string | null | undefined) =>
  isMeetupOrganizer(meetup, userId) && VOTABLE_MEETUP_STATUSES.includes(meetup.status);

export const canRespondToInvitation = (meetup: MeetupDetail, userId: string | null | undefined, now?: number) =>
  isPendingInvitation(meetup, userId) && getInvitationBlockReason(meetup, now) === null;
