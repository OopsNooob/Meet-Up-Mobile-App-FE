import type { ApiError } from '@/services/apiClient';
import type { MeetupStatus } from '@/types/domain';

export type ScheduleLifecycleState =
  | 'selecting_time'
  | 'time_set_no_run'
  | 'run_current'
  | 'run_stale'
  | 'run_in_progress'
  | 'place_finalized';

export type SchedulingRoleOverride = 'auto' | 'host' | 'member';

export type RescheduleErrorKind =
  | 'save_time_failed'
  | 'rerun_failed'
  | 'vote_deadline_conflict'
  | null;

export type SchedulingPrototypeScenario =
  | 'normal'
  | 'selecting_time'
  | 'no_run'
  | 'stale'
  | 'running_prev'
  | 'finalized';

export interface MeetupScheduleState {
  meetupId: string;
  hasServerSchedule?: boolean;
  scheduleRevision?: number;
  collectionCycle?: number;
  preferenceRound?: number;
  preferenceCollectionStatus?: 'COLLECTING' | 'LOCKED';
  preferenceDeadlineAt?: string | null;
  preferenceClosedAt?: string | null;
  preferenceDeadlinePassed?: boolean;
  invitationDeadlineAt?: string | null;
  scheduledAt: string | null;
  previousRunScheduledAt: string | null;
  voteDeadlineAt: string | null;
  hasRun: boolean;
  isRunningPreviousRun: boolean;
  isSavingTime: boolean;
  isUpdatingRecommendations: boolean;
  saveError: string | null;
  rerunError: string | null;
  saveApiError?: ApiError | null;
  rerunApiError?: ApiError | null;
  voteDeadlineConflict: boolean;
  roleOverride: SchedulingRoleOverride;
  rescheduleCount: number;
  placeFinalized: boolean;
  selectingTime: boolean;
  meetupStatus?: MeetupStatus;
  updatedAt: string;
}

export type SchedulingNotificationType =
  | 'meetup.time_confirmed'
  | 'meetup.schedule_changed'
  | 'meetup.reminder'
  | 'meetup.cancelled'
  | 'meetup.finalized'
  | 'chat.meetup_message'
  | 'chat.direct_message'
  | 'nearby.friend'
  | 'meetup.time_finalized'
  | 'meetup.time_changed'
  | 'meetup.reminder_30m';

export type ReminderCancelReason = 'cancelled' | 'time_changed' | 'member_left' | 'stale';

export interface ScheduledReminderRecord {
  meetupId: string;
  scheduledForIso: string;
  notificationId: string | null;
  active: boolean;
  cancelReason?: ReminderCancelReason;
  updatedAt: string;
}

export interface MeetupMemberLeaveEvent {
  id: string;
  meetupId: string;
  userId: string;
  displayName: string;
  leftAt: string;
  afterFinalize: boolean;
}

