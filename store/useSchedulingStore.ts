import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { toApiError, type ApiError } from '@/services/apiClient';
import { onLogout } from '@/store/useAuthStore';
import type { MeetupDetailResponse } from '@/types/api';
import type { Meetup } from '@/types/meetup';
import type { RecommendationContextStatus } from '@/types/recommendation';
import { normalizeApiError } from '@/utils/apiError';
import type {
  MeetupScheduleState,
  ReminderCancelReason,
  ScheduledReminderRecord,
  ScheduleLifecycleState,
  SchedulingPrototypeScenario,
  SchedulingRoleOverride,
} from '@/types/scheduling';

const STORAGE_KEY = '@meetup_scheduling_state_v1';

interface PersistedSchedulingPayload {
  byMeetupId: Record<string, MeetupScheduleState>;
  remindersByMeetupId: Record<string, ScheduledReminderRecord>;
}

const DEFAULT_MEETUP_TIME_OFFSET_MS = 3 * 60 * 60 * 1000;

function createDefaultScheduleState(
  meetupId: string,
  overrides?: Partial<MeetupScheduleState>
): MeetupScheduleState {
  const defaultScheduledAt = new Date(Date.now() + DEFAULT_MEETUP_TIME_OFFSET_MS).toISOString();
  const scheduledAt =
    overrides?.scheduledAt !== undefined ? overrides.scheduledAt : defaultScheduledAt;
  const previousRunScheduledAt =
    overrides?.previousRunScheduledAt !== undefined
      ? overrides.previousRunScheduledAt
      : scheduledAt;

  return {
    meetupId,
    scheduledAt,
    previousRunScheduledAt,
    voteDeadlineAt: overrides?.voteDeadlineAt ?? null,
    hasRun: overrides?.hasRun ?? true,
    isRunningPreviousRun: overrides?.isRunningPreviousRun ?? false,
    isSavingTime: false,
    isUpdatingRecommendations: false,
    saveError: null,
    rerunError: null,
    voteDeadlineConflict: false,
    roleOverride: overrides?.roleOverride ?? 'auto',
    rescheduleCount: overrides?.rescheduleCount ?? 0,
    placeFinalized: overrides?.placeFinalized ?? false,
    selectingTime: overrides?.selectingTime ?? false,
    meetupStatus: overrides?.meetupStatus,
    updatedAt: new Date().toISOString(),
  };
}

export function deriveScheduleLifecycleState(
  schedule: MeetupScheduleState
): ScheduleLifecycleState {
  if (
    schedule.placeFinalized ||
    schedule.meetupStatus === 'selected' ||
    schedule.meetupStatus === 'finished' ||
    schedule.meetupStatus === 'cancelled'
  ) {
    return 'place_finalized';
  }
  if (schedule.selectingTime || !schedule.scheduledAt) {
    return 'selecting_time';
  }
  if (schedule.isRunningPreviousRun) {
    return 'run_in_progress';
  }
  if (!schedule.hasRun) {
    return 'time_set_no_run';
  }
  if (
    schedule.previousRunScheduledAt &&
    schedule.scheduledAt !== schedule.previousRunScheduledAt
  ) {
    return 'run_stale';
  }
  return 'run_current';
}

type OsReminderCancelHandler = (notificationId: string) => Promise<void> | void;
let osReminderCancelHandler: OsReminderCancelHandler | null = null;

export function registerOsReminderCancelHandler(handler: OsReminderCancelHandler | null) {
  osReminderCancelHandler = handler;
}

function persistSnapshot(
  byMeetupId: Record<string, MeetupScheduleState>,
  remindersByMeetupId: Record<string, ScheduledReminderRecord>
) {
  const payload: PersistedSchedulingPayload = {
    byMeetupId,
    remindersByMeetupId,
  };
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload)).catch(() => undefined);
}

function hasVoteDeadlineConflict(
  newScheduledAtIso: string,
  voteDeadlineAt: string | null,
  simulateConflict?: boolean
): boolean {
  if (simulateConflict) return true;
  if (!voteDeadlineAt) return false;
  const nextTimeMs = new Date(newScheduledAtIso).getTime();
  const deadlineMs = new Date(voteDeadlineAt).getTime();
  if (!Number.isFinite(nextTimeMs) || !Number.isFinite(deadlineMs)) return false;
  return deadlineMs <= Date.now() || deadlineMs >= nextTimeMs;
}

interface SchedulingStoreState {
  isHydrated: boolean;
  byMeetupId: Record<string, MeetupScheduleState>;
  remindersByMeetupId: Record<string, ScheduledReminderRecord>;

  hydrateSchedulingState: () => Promise<void>;
  ensureMeetupSchedule: (
    meetupId: string,
    defaults?: Partial<MeetupScheduleState>
  ) => MeetupScheduleState;
  /**
   * FE-30: bình chọn giờ đang mở → `selecting: true` (màn gợi ý hiện "Chốt giờ hẹn để tìm địa điểm");
   * host chốt giờ → `selecting: false` + giờ đã chốt, chưa có lượt gợi ý.
   */
  setTimeSelection: (meetupId: string, selecting: boolean, scheduledAt?: string) => void;
  syncFromServerMeetup: (params: {
    meetupId: string;
    hasServerData?: boolean;
    detail:
      | Pick<
          MeetupDetailResponse,
          | 'status'
          | 'scheduledAt'
          | 'voteDeadlineAt'
          | 'invitationDeadlineAt'
          | 'scheduleStatus'
          | 'scheduleRevision'
          | 'collectionCycle'
          | 'preferenceRound'
          | 'preferenceCollectionStatus'
          | 'preferenceDeadlineAt'
          | 'preferenceClosedAt'
          | 'preferenceDeadlinePassed'
        >
      | Pick<Meetup, 'status' | 'scheduledAt' | 'voteDeadlineAt'>
      | null;
    hasRun: boolean;
    contextStatus: RecommendationContextStatus;
    runScheduledAtSnapshot: string | null;
    currentMeetupScheduledAt: string | null;
    placeFinalized: boolean;
  }) => void;
  saveRescheduledTime: (
    meetupId: string,
    newScheduledAtIso: string,
    options?: {
      isServerMode?: boolean;
      simulateSaveError?: boolean;
      simulateVoteDeadlineConflict?: boolean;
      serverUpdater?: () => Promise<MeetupDetailResponse | void>;
    }
  ) => Promise<{
    ok: boolean;
    errorKey?: string;
    apiError?: ApiError;
    deadlineConflict?: boolean;
  }>;
  resolveVoteDeadlineConflict: (
    meetupId: string,
    mode: 'clear' | 'adjust',
    options?: {
      serverUpdater?: (nextVoteDeadline: string | null) => Promise<MeetupDetailResponse | void>;
    }
  ) => Promise<{ ok: boolean; apiError?: ApiError }>;
  runRecommendationUpdate: (
    meetupId: string,
    rerunFn: () => Promise<boolean>,
    options?: {
      simulateRerunError?: boolean;
      getServerError?: () => ApiError | null;
    }
  ) => Promise<{ ok: boolean; blockedByInProgress?: boolean; errorKey?: string }>;
  setPreviousRunRunning: (meetupId: string, running: boolean) => void;
  setRoleOverride: (meetupId: string, role: SchedulingRoleOverride) => void;
  setPrototypeScenario: (meetupId: string, scenario: SchedulingPrototypeScenario) => void;
  clearScheduleErrors: (meetupId: string) => void;
  recordReminder: (record: Omit<ScheduledReminderRecord, 'updatedAt'>) => void;
  invalidateReminder: (meetupId: string, reason: ReminderCancelReason) => void;
  reset: () => void;
}

export const useSchedulingStore = create<SchedulingStoreState>((set, get) => ({
  isHydrated: false,
  byMeetupId: {},
  remindersByMeetupId: {},

  hydrateSchedulingState: async () => {
    if (get().isHydrated) return;
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedSchedulingPayload>;
        const hydratedByMeetup: Record<string, MeetupScheduleState> = {};
        for (const [id, entry] of Object.entries(parsed.byMeetupId ?? {})) {
          if (entry && typeof entry === 'object' && typeof entry.meetupId === 'string') {
            hydratedByMeetup[id] = {
              ...entry,
              isSavingTime: false,
              isUpdatingRecommendations: false,
            };
          }
        }
        set((state) => ({
          isHydrated: true,
          byMeetupId: { ...hydratedByMeetup, ...state.byMeetupId },
          remindersByMeetupId: {
            ...(parsed.remindersByMeetupId ?? {}),
            ...state.remindersByMeetupId,
          },
        }));
        return;
      }
    } catch {
      // Ignore corrupt local cache and start clean
    }
    set({ isHydrated: true });
  },

  ensureMeetupSchedule: (meetupId, defaults) => {
    const existing = get().byMeetupId[meetupId];
    if (existing) return existing;
    const created = createDefaultScheduleState(meetupId, defaults);
    set((state) => {
      if (state.byMeetupId[meetupId]) return state;
      const byMeetupId = { ...state.byMeetupId, [meetupId]: created };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);
      return { byMeetupId };
    });
    return created;
  },

  setTimeSelection: (meetupId, selecting, scheduledAt) => {
    set((state) => {
      const existing = state.byMeetupId[meetupId] ?? createDefaultScheduleState(meetupId, { hasRun: false });
      if (existing.selectingTime === selecting && (scheduledAt === undefined || existing.scheduledAt === scheduledAt)) {
        return state;
      }
      const nextEntry: MeetupScheduleState = selecting
        ? { ...existing, selectingTime: true, hasRun: false, previousRunScheduledAt: null, updatedAt: new Date().toISOString() }
        : {
            ...existing,
            selectingTime: false,
            scheduledAt: scheduledAt ?? existing.scheduledAt,
            previousRunScheduledAt: null,
            hasRun: false,
            updatedAt: new Date().toISOString(),
          };
      const byMeetupId = { ...state.byMeetupId, [meetupId]: nextEntry };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);
      return { byMeetupId };
    });
  },

  syncFromServerMeetup: ({
    meetupId,
    hasServerData,
    detail,
    hasRun,
    contextStatus,
    runScheduledAtSnapshot,
    currentMeetupScheduledAt,
    placeFinalized,
  }) => {
    set((state) => {
      const existing = state.byMeetupId[meetupId] ?? createDefaultScheduleState(meetupId);
      const isFinalizedFromServer =
        placeFinalized ||
        detail?.status === 'selected' ||
        detail?.status === 'finished' ||
        detail?.status === 'cancelled';

      let nextEntry: MeetupScheduleState;

      if (hasServerData && detail) {
        const ext = detail as Partial<MeetupDetailResponse>;
        const isPendingSchedule = ext.scheduleStatus === 'PENDING' || !detail.scheduledAt;
        const resolvedScheduledAt = isPendingSchedule
          ? null
          : currentMeetupScheduledAt || detail.scheduledAt || null;
        const resolvedPrevRunAt = hasRun
          ? (runScheduledAtSnapshot ??
            (contextStatus === 'CURRENT_CONTEXT'
              ? resolvedScheduledAt
              : existing.previousRunScheduledAt))
          : null;

        nextEntry = {
          ...existing,
          meetupId,
          hasServerSchedule: true,
          selectingTime: isPendingSchedule,
          scheduledAt: resolvedScheduledAt,
          previousRunScheduledAt: resolvedPrevRunAt,
          voteDeadlineAt: detail.voteDeadlineAt ?? null,
          invitationDeadlineAt: ext.invitationDeadlineAt ?? existing.invitationDeadlineAt ?? null,
          scheduleRevision: ext.scheduleRevision ?? existing.scheduleRevision ?? 0,
          collectionCycle: ext.collectionCycle ?? existing.collectionCycle ?? 1,
          preferenceRound: ext.preferenceRound ?? existing.preferenceRound ?? 1,
          preferenceCollectionStatus:
            ext.preferenceCollectionStatus ?? existing.preferenceCollectionStatus ?? 'COLLECTING',
          preferenceDeadlineAt: ext.preferenceDeadlineAt ?? null,
          preferenceClosedAt: ext.preferenceClosedAt ?? null,
          preferenceDeadlinePassed: Boolean(ext.preferenceDeadlinePassed),
          hasRun,
          placeFinalized: isFinalizedFromServer,
          isRunningPreviousRun: isFinalizedFromServer ? false : existing.isRunningPreviousRun,
          meetupStatus: detail.status,
          saveApiError: null,
          rerunApiError: hasRun && contextStatus === 'CURRENT_CONTEXT' ? null : existing.rerunApiError,
          updatedAt: new Date().toISOString(),
        };
      } else {
        const hasLocalScheduleOverride =
          existing.rescheduleCount > 0 ||
          existing.isRunningPreviousRun ||
          existing.selectingTime ||
          Boolean(existing.rerunError);

        const resolvedScheduledAt = hasLocalScheduleOverride
          ? existing.scheduledAt
          : (currentMeetupScheduledAt ?? detail?.scheduledAt ?? existing.scheduledAt);

        const resolvedPrevRunAt = hasLocalScheduleOverride
          ? existing.previousRunScheduledAt
          : (runScheduledAtSnapshot ??
            (contextStatus === 'CURRENT_CONTEXT'
              ? resolvedScheduledAt
              : existing.previousRunScheduledAt));

        nextEntry = {
          ...existing,
          meetupId,
          hasServerSchedule: false,
          scheduledAt: resolvedScheduledAt,
          previousRunScheduledAt: resolvedPrevRunAt,
          voteDeadlineAt: detail?.voteDeadlineAt ?? existing.voteDeadlineAt,
          hasRun: hasLocalScheduleOverride ? existing.hasRun : hasRun,
          placeFinalized: isFinalizedFromServer || existing.placeFinalized,
          isRunningPreviousRun: isFinalizedFromServer ? false : existing.isRunningPreviousRun,
          meetupStatus: detail?.status ?? existing.meetupStatus,
          updatedAt: new Date().toISOString(),
        };
      }

      const byMeetupId = { ...state.byMeetupId, [meetupId]: nextEntry };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);

      // Automatically drop stale 30m reminder if meetup became cancelled
      if (detail?.status === 'cancelled') {
        const existingReminder = state.remindersByMeetupId[meetupId];
        if (existingReminder?.active) {
          if (existingReminder.notificationId) {
            void osReminderCancelHandler?.(existingReminder.notificationId);
          }
          const remindersByMeetupId: Record<string, ScheduledReminderRecord> = {
            ...state.remindersByMeetupId,
            [meetupId]: {
              ...existingReminder,
              notificationId: null,
              active: false,
              cancelReason: 'cancelled',
              updatedAt: new Date().toISOString(),
            },
          };
          persistSnapshot(byMeetupId, remindersByMeetupId);
          return { byMeetupId, remindersByMeetupId };
        }
      }

      return { byMeetupId };
    });
  },

  saveRescheduledTime: async (meetupId, newScheduledAtIso, options) => {
    const current = get().ensureMeetupSchedule(meetupId);
    if (current.placeFinalized) {
      return { ok: false, errorKey: 'scheduling.errors.locked_finalized' };
    }

    set((state) => ({
      byMeetupId: {
        ...state.byMeetupId,
        [meetupId]: {
          ...current,
          isSavingTime: true,
          saveError: null,
          saveApiError: null,
        },
      },
    }));

    if (options?.simulateSaveError && !options?.isServerMode) {
      await new Promise((r) => setTimeout(r, 350));
      set((state) => {
        const latest = state.byMeetupId[meetupId] ?? current;
        const nextEntry: MeetupScheduleState = {
          ...latest,
          isSavingTime: false,
          saveError: 'scheduling.errors.save_time_failed',
          updatedAt: new Date().toISOString(),
        };
        const byMeetupId = { ...state.byMeetupId, [meetupId]: nextEntry };
        persistSnapshot(byMeetupId, state.remindersByMeetupId);
        return { byMeetupId };
      });
      return { ok: false, errorKey: 'scheduling.errors.save_time_failed' };
    }

    let updatedDetail: MeetupDetailResponse | undefined;
    if (options?.isServerMode && options?.serverUpdater) {
      try {
        const maybeDetail = await options.serverUpdater();
        if (maybeDetail && typeof maybeDetail === 'object') {
          updatedDetail = maybeDetail;
        }
      } catch (err) {
        const normalized = normalizeApiError(err);
        const deadlineConflict = normalized.serverCode === 'MEETUP_TIME_DEADLINE_CONFLICT';
        set((state) => {
          const latest = state.byMeetupId[meetupId] ?? current;
          const byMeetupId = {
            ...state.byMeetupId,
            [meetupId]: {
              ...latest,
              isSavingTime: false,
              saveError: null,
              saveApiError: normalized,
              voteDeadlineConflict: deadlineConflict || latest.voteDeadlineConflict,
              updatedAt: new Date().toISOString(),
            },
          };
          persistSnapshot(byMeetupId, state.remindersByMeetupId);
          return { byMeetupId };
        });
        return { ok: false, apiError: normalized, deadlineConflict };
      }
    } else if (options?.serverUpdater) {
      try {
        await options.serverUpdater();
      } catch (err) {
        const apiErr = toApiError(err);
        if (apiErr.code === 'offline' || apiErr.code === 'network' || apiErr.code === 'timeout') {
          set((state) => {
            const latest = state.byMeetupId[meetupId] ?? current;
            const byMeetupId = {
              ...state.byMeetupId,
              [meetupId]: {
                ...latest,
                isSavingTime: false,
                saveError: 'scheduling.errors.save_time_network',
                updatedAt: new Date().toISOString(),
              },
            };
            persistSnapshot(byMeetupId, state.remindersByMeetupId);
            return { byMeetupId };
          });
          return { ok: false, errorKey: 'scheduling.errors.save_time_network' };
        }
      }
    } else {
      await new Promise((r) => setTimeout(r, 250));
    }

    // CRITICAL INVARIANT (FE-31): Save new scheduled time ONLY — NEVER auto-run recommendation engine.
    set((state) => {
      const latest = state.byMeetupId[meetupId] ?? current;
      const hadExistingOrRunningRun = latest.hasRun || latest.isRunningPreviousRun;
      const keptPreviousRunAt = hadExistingOrRunningRun
        ? (latest.previousRunScheduledAt ?? latest.scheduledAt)
        : null;
      const resolvedScheduledAt = updatedDetail?.scheduledAt ?? newScheduledAtIso;
      const resolvedVoteDeadlineAt = updatedDetail
        ? updatedDetail.voteDeadlineAt
        : latest.voteDeadlineAt;
      const deadlineConflict = options?.isServerMode
        ? false
        : hasVoteDeadlineConflict(
            resolvedScheduledAt,
            resolvedVoteDeadlineAt,
            options?.simulateVoteDeadlineConflict
          );

      const nextEntry: MeetupScheduleState = {
        ...latest,
        scheduledAt: resolvedScheduledAt,
        previousRunScheduledAt: keptPreviousRunAt,
        voteDeadlineAt: resolvedVoteDeadlineAt,
        invitationDeadlineAt: updatedDetail?.invitationDeadlineAt ?? latest.invitationDeadlineAt,
        scheduleRevision: updatedDetail?.scheduleRevision ?? latest.scheduleRevision,
        collectionCycle: updatedDetail?.collectionCycle ?? latest.collectionCycle,
        selectingTime: false,
        isSavingTime: false,
        saveError: null,
        saveApiError: null,
        rerunError: null,
        rerunApiError: null,
        voteDeadlineConflict: deadlineConflict,
        rescheduleCount: latest.rescheduleCount + 1,
        updatedAt: new Date().toISOString(),
      };
      const byMeetupId = { ...state.byMeetupId, [meetupId]: nextEntry };

      const existingReminder = state.remindersByMeetupId[meetupId];
      let remindersByMeetupId = state.remindersByMeetupId;
      if (existingReminder?.active) {
        if (existingReminder.notificationId) {
          void osReminderCancelHandler?.(existingReminder.notificationId);
        }
        remindersByMeetupId = {
          ...state.remindersByMeetupId,
          [meetupId]: {
            ...existingReminder,
            notificationId: null,
            active: false,
            cancelReason: 'time_changed',
            updatedAt: new Date().toISOString(),
          },
        };
      }

      persistSnapshot(byMeetupId, remindersByMeetupId);
      return { byMeetupId, remindersByMeetupId };
    });

    return { ok: true };
  },

  resolveVoteDeadlineConflict: async (meetupId, mode, options) => {
    const current = get().byMeetupId[meetupId];
    if (!current) return { ok: false };

    let nextVoteDeadline: string | null = null;
    if (mode === 'adjust' && current.scheduledAt) {
      const scheduledMs = new Date(current.scheduledAt).getTime();
      const oneHourBefore = scheduledMs - 60 * 60 * 1000;
      const safeDeadlineMs = Math.max(
        Date.now() + 15 * 60 * 1000,
        Math.min(oneHourBefore, scheduledMs - 10 * 60 * 1000)
      );
      nextVoteDeadline = new Date(safeDeadlineMs).toISOString();
    }

    let updatedDetail: MeetupDetailResponse | undefined;
    if (options?.serverUpdater) {
      set((state) => ({
        byMeetupId: {
          ...state.byMeetupId,
          [meetupId]: {
            ...(state.byMeetupId[meetupId] ?? current),
            isSavingTime: true,
            saveError: null,
            saveApiError: null,
          },
        },
      }));
      try {
        const res = await options.serverUpdater(nextVoteDeadline);
        if (res && typeof res === 'object') {
          updatedDetail = res;
        }
      } catch (err) {
        const normalized = normalizeApiError(err);
        set((state) => {
          const latest = state.byMeetupId[meetupId] ?? current;
          const byMeetupId = {
            ...state.byMeetupId,
            [meetupId]: {
              ...latest,
              isSavingTime: false,
              saveApiError: normalized,
              updatedAt: new Date().toISOString(),
            },
          };
          persistSnapshot(byMeetupId, state.remindersByMeetupId);
          return { byMeetupId };
        });
        return { ok: false, apiError: normalized };
      }
    }

    set((state) => {
      const latest = state.byMeetupId[meetupId] ?? current;
      const byMeetupId = {
        ...state.byMeetupId,
        [meetupId]: {
          ...latest,
          isSavingTime: false,
          saveError: null,
          saveApiError: null,
          voteDeadlineAt: updatedDetail ? updatedDetail.voteDeadlineAt : nextVoteDeadline,
          scheduleRevision: updatedDetail?.scheduleRevision ?? latest.scheduleRevision,
          voteDeadlineConflict: false,
          updatedAt: new Date().toISOString(),
        },
      };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);
      return { byMeetupId };
    });
    return { ok: true };
  },

  runRecommendationUpdate: async (meetupId, rerunFn, options) => {
    const current = get().ensureMeetupSchedule(meetupId);
    if (current.isRunningPreviousRun) {
      return {
        ok: false,
        blockedByInProgress: true,
        errorKey: 'scheduling.errors.previous_run_in_progress',
      };
    }

    set((state) => ({
      byMeetupId: {
        ...state.byMeetupId,
        [meetupId]: {
          ...(state.byMeetupId[meetupId] ?? current),
          isUpdatingRecommendations: true,
          rerunError: null,
          rerunApiError: null,
        },
      },
    }));

    if (options?.simulateRerunError) {
      await new Promise((r) => setTimeout(r, 400));
      set((state) => {
        const latest = state.byMeetupId[meetupId] ?? current;
        // Keep newly saved scheduledAt intact on rerun error!
        const byMeetupId = {
          ...state.byMeetupId,
          [meetupId]: {
            ...latest,
            isUpdatingRecommendations: false,
            rerunError: 'scheduling.errors.rerun_failed',
            updatedAt: new Date().toISOString(),
          },
        };
        persistSnapshot(byMeetupId, state.remindersByMeetupId);
        return { byMeetupId };
      });
      return { ok: false, errorKey: 'scheduling.errors.rerun_failed' };
    }

    let ok = false;
    try {
      ok = await rerunFn();
    } catch {
      ok = false;
    }

    const serverErr = ok ? null : (options?.getServerError?.() ?? null);
    set((state) => {
      const latest = state.byMeetupId[meetupId] ?? current;
      const byMeetupId = {
        ...state.byMeetupId,
        [meetupId]: ok
          ? {
              ...latest,
              hasRun: true,
              isRunningPreviousRun: false,
              isUpdatingRecommendations: false,
              previousRunScheduledAt: latest.scheduledAt,
              rerunError: null,
              rerunApiError: null,
              updatedAt: new Date().toISOString(),
            }
          : {
              ...latest,
              isUpdatingRecommendations: false,
              rerunError: serverErr ? null : 'scheduling.errors.rerun_failed',
              rerunApiError: serverErr,
              updatedAt: new Date().toISOString(),
            },
      };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);
      return { byMeetupId };
    });

    return ok ? { ok: true } : { ok: false, errorKey: 'scheduling.errors.rerun_failed' };
  },

  setPreviousRunRunning: (meetupId, running) => {
    set((state) => {
      const current = state.byMeetupId[meetupId] ?? createDefaultScheduleState(meetupId);
      const byMeetupId = {
        ...state.byMeetupId,
        [meetupId]: {
          ...current,
          isRunningPreviousRun: running,
          updatedAt: new Date().toISOString(),
        },
      };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);
      return { byMeetupId };
    });
  },

  setRoleOverride: (meetupId, role) => {
    set((state) => {
      const current = state.byMeetupId[meetupId] ?? createDefaultScheduleState(meetupId);
      const byMeetupId = {
        ...state.byMeetupId,
        [meetupId]: {
          ...current,
          roleOverride: role,
          updatedAt: new Date().toISOString(),
        },
      };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);
      return { byMeetupId };
    });
  },

  setPrototypeScenario: (meetupId, scenario) => {
    set((state) => {
      const current = state.byMeetupId[meetupId] ?? createDefaultScheduleState(meetupId);
      const now = Date.now();
      const t18 = new Date(now + 2 * 60 * 60 * 1000);
      t18.setMinutes(0, 0, 0);
      const t21 = new Date(t18.getTime() + 3 * 60 * 60 * 1000);
      let patch: Partial<MeetupScheduleState>;

      switch (scenario) {
        case 'selecting_time':
          patch = {
            selectingTime: true,
            hasRun: false,
            isRunningPreviousRun: false,
            placeFinalized: false,
            previousRunScheduledAt: null,
            saveError: null,
            rerunError: null,
            voteDeadlineConflict: false,
          };
          break;
        case 'no_run':
          patch = {
            selectingTime: false,
            scheduledAt: t18.toISOString(),
            previousRunScheduledAt: null,
            hasRun: false,
            isRunningPreviousRun: false,
            placeFinalized: false,
            saveError: null,
            rerunError: null,
            voteDeadlineConflict: false,
          };
          break;
        case 'stale':
          patch = {
            selectingTime: false,
            scheduledAt: t21.toISOString(),
            previousRunScheduledAt: t18.toISOString(),
            hasRun: true,
            isRunningPreviousRun: false,
            placeFinalized: false,
            saveError: null,
            rerunError: null,
            rescheduleCount: Math.max(1, current.rescheduleCount + 1),
          };
          break;
        case 'running_prev':
          patch = {
            selectingTime: false,
            scheduledAt: t21.toISOString(),
            previousRunScheduledAt: t18.toISOString(),
            hasRun: true,
            isRunningPreviousRun: true,
            placeFinalized: false,
            saveError: null,
            rerunError: null,
            rescheduleCount: Math.max(1, current.rescheduleCount + 1),
          };
          break;
        case 'finalized':
          patch = {
            selectingTime: false,
            hasRun: true,
            isRunningPreviousRun: false,
            placeFinalized: true,
            previousRunScheduledAt: current.scheduledAt,
            saveError: null,
            rerunError: null,
            voteDeadlineConflict: false,
          };
          break;
        default:
          patch = {
            selectingTime: false,
            scheduledAt: t18.toISOString(),
            previousRunScheduledAt: t18.toISOString(),
            hasRun: true,
            isRunningPreviousRun: false,
            placeFinalized: false,
            saveError: null,
            rerunError: null,
            voteDeadlineConflict: false,
            rescheduleCount: 0,
          };
          break;
      }

      const byMeetupId = {
        ...state.byMeetupId,
        [meetupId]: {
          ...current,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);
      return { byMeetupId };
    });
  },

  clearScheduleErrors: (meetupId) => {
    set((state) => {
      const current = state.byMeetupId[meetupId];
      if (!current) return state;
      const byMeetupId = {
        ...state.byMeetupId,
        [meetupId]: {
          ...current,
          saveError: null,
          saveApiError: null,
          rerunError: null,
          rerunApiError: null,
          updatedAt: new Date().toISOString(),
        },
      };
      persistSnapshot(byMeetupId, state.remindersByMeetupId);
      return { byMeetupId };
    });
  },

  recordReminder: (record) => {
    set((state) => {
      const prev = state.remindersByMeetupId[record.meetupId];
      if (prev?.notificationId && prev.notificationId !== record.notificationId) {
        void osReminderCancelHandler?.(prev.notificationId);
      }
      const next: ScheduledReminderRecord = {
        ...record,
        updatedAt: new Date().toISOString(),
      };
      const remindersByMeetupId = {
        ...state.remindersByMeetupId,
        [record.meetupId]: next,
      };
      persistSnapshot(state.byMeetupId, remindersByMeetupId);
      return { remindersByMeetupId };
    });
  },

  invalidateReminder: (meetupId, reason) => {
    set((state) => {
      const existing = state.remindersByMeetupId[meetupId];
      if (existing?.notificationId) {
        void osReminderCancelHandler?.(existing.notificationId);
      }
      const next: ScheduledReminderRecord = {
        meetupId,
        scheduledForIso: existing?.scheduledForIso ?? new Date().toISOString(),
        notificationId: null,
        active: false,
        cancelReason: reason,
        updatedAt: new Date().toISOString(),
      };
      const remindersByMeetupId = {
        ...state.remindersByMeetupId,
        [meetupId]: next,
      };
      persistSnapshot(state.byMeetupId, remindersByMeetupId);
      return { remindersByMeetupId };
    });
  },

  reset: () => {
    set({
      byMeetupId: {},
      remindersByMeetupId: {},
      isHydrated: false,
    });
    void AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
  },
}));

onLogout(() => useSchedulingStore.getState().reset());
