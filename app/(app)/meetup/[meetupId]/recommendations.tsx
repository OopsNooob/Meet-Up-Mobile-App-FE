import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from '@/components/map/NativeMap';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { USE_MOCK_API } from '@/services/apiClient';
import { useTranslation } from 'react-i18next';
import {
  List,
  Map as MapIcon,
  SlidersHorizontal,
  Star,
  Clock,
  Sparkles,
  MessageSquare,
  ChevronRight,
  X,
  RefreshCw,
  AlertTriangle,
  Lock,
  CalendarClock,
  Clapperboard,
  Search,
  Info,
  MapPin,
  CloudOff,
  CloudRain,
  TrafficCone,
  Target,
} from 'lucide-react-native';
import { meetupSchedulingService } from '@/services/meetupSchedulingService';
import { formatMeetupDateTime, formatMeetupTime } from '@/utils/meetup';
import { useFriends } from '@/hooks/useFriends';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useAuthStore } from '@/store/useAuthStore';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useSocket } from '@/hooks/useSocket';
import { useNow } from '@/hooks/useMeetupTimePoll';
import { PlaceCard, PlaceItem } from '@/components/meetup/PlaceCard';
import { FilterSortModal } from '@/components/meetup/FilterSortModal';
import { TravelModeModal } from '@/components/meetup/TravelModeModal';
import {
  ScheduleStatusHeader,
  type PreferenceStatusKind,
} from '@/components/meetup/ScheduleStatusHeader';
import { RescheduleSheet } from '@/components/meetup/RescheduleSheet';
import { ReopenPreferenceRoundModal } from '@/components/meetup/ReopenPreferenceRoundModal';
import { StartNewCollectionSheet } from '@/components/meetup/StartNewCollectionSheet';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { InlineAlert } from '@/components/common/InlineAlert';
import { PaginationFooter } from '@/components/common/PaginationFooter';
import { ErrorState } from '@/components/common/StateViews';
import { PlaceCardSkeleton, SkeletonBox } from '@/components/common/Skeleton';
import { useToast } from '@/components/common/Toast';
import { routes } from '@/constants/routes';
import { radius } from '@/theme';
import { getApiErrorText } from '@/utils/apiError';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useLocationStore } from '@/store/useLocationStore';
import { usePrivacyStore } from '@/store/usePrivacyStore';
import {
  deriveScheduleLifecycleState,
  useSchedulingStore,
} from '@/store/useSchedulingStore';
import {
  MISSING_LOCATION_MEMBER,
  MOCK_MEETUP_MEMBERS,
  selectComputedRecommendations,
  SortOption,
  useRecommendationStore,
} from '@/store/useRecommendationStore';
import type { OpeningFilterMode, TravelMode, WeatherPolicy } from '@/types/recommendation';
import type { SchedulingPrototypeScenario, SchedulingRoleOverride } from '@/types/scheduling';

const INITIAL_PAGE_SIZE = 4;
const LOAD_MORE_STEP = 3;
const EMPTY_STRING_ARRAY: string[] = [];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function formatKm(meters: number): string {
  const km = meters / 1000;
  return Number.isInteger(km) ? String(km) : km.toFixed(1);
}

export default function RecommendationScreen() {
  const { t, i18n } = useTranslation();
  const nowMs = useNow(60_000);
  const { colors } = useTheme();
  const toast = useToast();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const mapRef = useRef<MapView>(null);
  const { meetupId = 'meetup-1', runId: paramRunId } = useLocalSearchParams<{
    meetupId: string;
    runId?: string;
  }>();
  const { status: socketStatus, on, off, joinMeetup } = useSocket();
  const meetupInvitationDeadlineAt = useMeetupStore(
    (s) => s.details[meetupId]?.invitationDeadlineAt ?? null
  );

  const hydrateSchedulingState = useSchedulingStore((s) => s.hydrateSchedulingState);
  const scheduleRecord = useSchedulingStore((s) => s.byMeetupId[meetupId]);
  const ensureMeetupSchedule = useSchedulingStore((s) => s.ensureMeetupSchedule);
  const syncFromServerMeetup = useSchedulingStore((s) => s.syncFromServerMeetup);
  const saveRescheduledTime = useSchedulingStore((s) => s.saveRescheduledTime);
  const runRecommendationUpdate = useSchedulingStore((s) => s.runRecommendationUpdate);
  const resolveVoteDeadlineConflict = useSchedulingStore((s) => s.resolveVoteDeadlineConflict);
  const setRoleOverride = useSchedulingStore((s) => s.setRoleOverride);
  const setPrototypeScenario = useSchedulingStore((s) => s.setPrototypeScenario);
  const setPreviousRunRunning = useSchedulingStore((s) => s.setPreviousRunRunning);
  const clearScheduleErrors = useSchedulingStore((s) => s.clearScheduleErrors);
  const leftMemberIds = useMeetupMembershipStore(
    (s) => s.leftMemberIdsByMeetup[meetupId] ?? EMPTY_STRING_ARRAY
  );

  const isRealMeetup = UUID_REGEX.test(meetupId) && !USE_MOCK_API;

  const { friends } = useFriends();
  const user = useAuthStore((s) => s.user);
  const storeState = useRecommendationStore();
  const {
    runId,
    runStatus,
    runPreferenceRound,
    runScheduleRevisionSnapshot,
    runCollectionCycleSnapshot,
    runFailureCode,
    runSearchRadius,
    preferenceCollectionStatus,
    preferenceRound,
    scheduleRevision,
    collectionCycle,
    scheduleStatus,
    preferenceDeadlineAt,
    preferenceClosedAt,
    preferenceDeadlinePassed,
    categoryMode,
    selectedLegacyCategories,
    isReopeningPreferenceRound,
    isClosingPreferenceEarly,
    isStartingNewCollection,
    activeMeetupDetail,
    activeViewerUserId,
    meetupMembers,
    missingLocationMemberNames,
    includedMemberCount,
    scheduledAtSnapshot,
    apiError,
    isApiLoading,
    hasServerData,
    contextStatus,
    openingFilter,
    weatherPolicy,
    weatherPolicyRequested,
    weatherPolicyEffective,
    sortBy,
    myTravelMode,
    myMaxTravelSeconds,
    isLoadingMyTravelMode,
    isSavingTravelMode,
    travelModeError,
    memberTravelModes,
    requestedRoutingPreference,
    effectiveRoutingPreference,
    currentViewerId,
    votedCandidateKey,
    finalizedCandidateKey,
    favoriteCandidateKeys,
    placeDetailsRunId,
    isPlaceDetailsLoading,
    placeDetailsError,
    clearApiError,
    clearTravelModeError,
    setParticipantNames,
    applyRealtimeVoteUpdate,
    applyRealtimeMeetupFinalized,
    setOpeningFilter,
    setWeatherPolicy,
    setSortBy,
    setCategoryMode,
    toggleLegacyCategory,
    setMemberTravelMode,
    loadMyTravelModeFromServer,
    updateMyTravelPreferenceOnServer,
    loadRecommendationsForMeetup,
    refreshRecommendationRun,
    reopenPreferenceCollectionOnServer,
    closePreferenceCollectionEarlyOnServer,
    startNewCollectionOnServer,
    pollActiveRun,
    loadPlaceDetailsForRun,
    hydrateMissingPlaceDetailsFromDirectory,
    rerunForUpdatedContext,
    sendImpressionToServer,
    resetAllFiltersAndScenarios,
    recordImpressionIfNeeded,
  } = storeState;

  const participantNamesMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const friend of friends) {
      map[friend.user.id] = friend.user.name;
    }
    if (user?.id && user?.name) {
      map[user.id] = user.name;
    }
    return map;
  }, [friends, user]);
  const participantNamesRef = useRef(participantNamesMap);
  useEffect(() => {
    participantNamesRef.current = participantNamesMap;
  }, [participantNamesMap]);

  useEffect(() => {
    setParticipantNames(participantNamesMap, user?.id);
  }, [participantNamesMap, setParticipantNames, user?.id]);

  const { places: processedPlaces, runWarnings, openNowDataUnavailable } = useMemo(
    () => selectComputedRecommendations(storeState),
    [storeState]
  );

  const currentLoadKey = `${meetupId}:${paramRunId ?? ''}`;
  const [completedLoadKey, setCompletedLoadKey] = useState<string | null>(null);
  const hasCompletedInitialLoad = completedLoadKey === currentLoadKey;
  const [isFilterShimming, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const isLoading = !hasCompletedInitialLoad || isFilterShimming || isApiLoading;
  const filterSkeletonTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const {
    visibleItems: paginatedPlaces,
    hasMore: hasMorePlaces,
    isLoadingMore,
    loadMore: loadMorePlaces,
    reset: resetPlacesPagination,
  } = useClientPagination(processedPlaces, {
    initialCount: INITIAL_PAGE_SIZE,
    pageSize: LOAD_MORE_STEP,
    delayMs: 250,
    resetKey: `${meetupId}:${sortBy}:${openingFilter}:${weatherPolicy}`,
  });
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [travelModalVisible, setTravelModalVisible] = useState(false);
  const [rescheduleSheetVisible, setRescheduleSheetVisible] = useState(false);
  const [reopenModalVisible, setReopenModalVisible] = useState(false);
  const [closeEarlyDialogVisible, setCloseEarlyDialogVisible] = useState(false);
  const [startNewSheetVisible, setStartNewSheetVisible] = useState(false);
  const [simulateRerunError, setSimulateRerunError] = useState(false);
  const [selectedMapPlace, setSelectedMapPlace] = useState<PlaceItem | null>(null);

  useEffect(() => {
    void hydrateSchedulingState();
  }, [hydrateSchedulingState]);

  useEffect(() => {
    if (isRealMeetup && !hasServerData) return;
    ensureMeetupSchedule(meetupId, {
      scheduledAt: activeMeetupDetail?.scheduledAt ?? (scheduledAtSnapshot || null),
      previousRunScheduledAt: scheduledAtSnapshot || null,
      hasRun: true,
      placeFinalized: finalizedCandidateKey !== null,
      voteDeadlineAt: activeMeetupDetail?.voteDeadlineAt ?? null,
    });
  }, [
    isRealMeetup,
    hasServerData,
    meetupId,
    activeMeetupDetail?.scheduledAt,
    activeMeetupDetail?.voteDeadlineAt,
    scheduledAtSnapshot,
    finalizedCandidateKey,
    ensureMeetupSchedule,
  ]);

  useEffect(() => {
    if (!hasCompletedInitialLoad) return;
    syncFromServerMeetup({
      meetupId,
      hasServerData,
      detail: activeMeetupDetail ?? null,
      hasRun: hasServerData ? Boolean(runId) && runStatus !== 'IDLE' : true,
      contextStatus,
      runScheduledAtSnapshot: scheduledAtSnapshot || null,
      currentMeetupScheduledAt: activeMeetupDetail?.scheduledAt ?? null,
      placeFinalized:
        finalizedCandidateKey !== null || activeMeetupDetail?.status === 'selected',
    });
  }, [
    hasCompletedInitialLoad,
    meetupId,
    activeMeetupDetail,
    hasServerData,
    runId,
    runStatus,
    contextStatus,
    scheduledAtSnapshot,
    finalizedCandidateKey,
    syncFromServerMeetup,
  ]);

  // Poll GET recommendation-runs/:runId automatically while a server run is RUNNING (max ~120s)
  useEffect(() => {
    if (!hasServerData || runStatus !== 'RUNNING' || !UUID_REGEX.test(runId)) {
      return;
    }
    let active = true;
    let pollCount = 0;
    const timer = setInterval(() => {
      if (!active) return;
      pollCount += 1;
      if (pollCount > 40) {
        clearInterval(timer);
        return;
      }
      void pollActiveRun(meetupId, runId);
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hasServerData, runStatus, runId, meetupId, pollActiveRun]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      await loadRecommendationsForMeetup(meetupId, paramRunId);
      if (active) setCompletedLoadKey(currentLoadKey);
    };
    void init();
    return () => {
      active = false;
    };
  }, [meetupId, paramRunId, currentLoadKey, loadRecommendationsForMeetup]);

  useEffect(() => {
    if (socketStatus === 'connected') {
      joinMeetup(meetupId);
    }
  }, [socketStatus, meetupId, joinMeetup]);

  useEffect(() => {
    const handleMeetupEvent = (payload: {
      meetupId?: string;
      runId?: string;
      userId?: string;
      membershipStatus?: string;
      displayName?: string;
      status?: string;
      action?: string;
      changeType?: string;
    }) => {
      if (payload?.meetupId && payload.meetupId.toLowerCase() !== meetupId.toLowerCase()) return;
      const nextStatus = (
        payload?.membershipStatus ??
        payload?.status ??
        payload?.action ??
        payload?.changeType
      )?.toLowerCase();
      if (payload?.userId && nextStatus === 'left') {
        const targetLower = payload.userId.toLowerCase();
        const fallbackName = Object.entries(participantNamesRef.current).find(
          ([id]) => id.toLowerCase() === targetLower
        )?.[1];
        useMeetupMembershipStore
          .getState()
          .applyMemberLeftRealtime(
            meetupId,
            payload.userId,
            payload.displayName ?? fallbackName ?? t('meetup.member_unknown'),
            true,
            { hideOnFriendMap: USE_MOCK_API }
          );
      }
      void loadRecommendationsForMeetup(meetupId, payload?.runId);
    };

    const handleVoteEvent = (payload: {
      meetupId?: string;
      runId?: string;
      placeId?: string;
      voteCount?: number;
    }) => {
      if (payload?.meetupId && payload.meetupId !== meetupId) return;
      applyRealtimeVoteUpdate(payload);
    };

    const handleFinalizedEvent = (payload: {
      meetupId?: string;
      runId?: string;
      placeId?: string;
      canonicalCandidateKey?: string;
    }) => {
      if (payload?.meetupId && payload.meetupId !== meetupId) return;
      applyRealtimeMeetupFinalized(payload);
    };

    const handleLocationEvent = (payload: {
      meetupId?: string;
      userId?: string;
      ownerId?: string;
    }) => {
      if (payload?.meetupId && payload.meetupId !== meetupId) return;
      const participants = useRecommendationStore.getState().activeMeetupDetail?.participants ?? [];
      const changedUserId = payload?.userId ?? payload?.ownerId;
      if (
        changedUserId &&
        participants.length > 0 &&
        !participants.some((participant) => participant.userId === changedUserId)
      ) {
        return;
      }
      void loadRecommendationsForMeetup(meetupId);
    };

    const registeredEvents: Parameters<typeof off>[0][] = [];
    const subscribe = <T,>(event: Parameters<typeof on<T>>[0], handler: (data: T) => void) => {
      registeredEvents.push(event);
      on(event, handler);
    };

    subscribe('RecommendationReady', handleMeetupEvent);
    subscribe('RecommendationReady.v1', handleMeetupEvent);
    subscribe('MeetupUpdated.v1', handleMeetupEvent);
    subscribe('MeetupTimeConfirmed.v1', handleMeetupEvent);
    subscribe('MeetupScheduleChanged.v1', handleMeetupEvent);
    subscribe('MeetupMemberChanged.v1', handleMeetupEvent);
    subscribe('PreferenceUpdated.v1', handleMeetupEvent);
    subscribe('PreferenceCollectionChanged.v1', handleMeetupEvent);
    subscribe('VoteUpdated', handleVoteEvent);
    subscribe('VoteUpdated.v1', handleVoteEvent);
    subscribe('MeetupFinalized', handleFinalizedEvent);
    subscribe('MeetupFinalized.v1', handleFinalizedEvent);
    subscribe('location:updated', handleLocationEvent);
    subscribe('LocationUpdated.v1', handleLocationEvent);

    return () => {
      registeredEvents.forEach((event) => off(event));
    };
  }, [
    on,
    off,
    socketStatus,
    meetupId,
    loadRecommendationsForMeetup,
    applyRealtimeVoteUpdate,
    applyRealtimeMeetupFinalized,
    t,
  ]);

  useEffect(() => {
    return () => {
      if (filterSkeletonTimerRef.current) clearTimeout(filterSkeletonTimerRef.current);
    };
  }, []);

  // Trigger brief Skeleton shimmer when filter, sort, or travel mode changes
  const triggerFilterSkeleton = useCallback(() => {
    resetPlacesPagination();
    setIsLoading(true);
    if (filterSkeletonTimerRef.current) clearTimeout(filterSkeletonTimerRef.current);
    filterSkeletonTimerRef.current = setTimeout(() => {
      filterSkeletonTimerRef.current = null;
      setIsLoading(false);
    }, 420);
  }, [resetPlacesPagination]);

  const handleSelectSortBy = useCallback(
    (nextSort: SortOption) => {
      setSortBy(nextSort);
      triggerFilterSkeleton();
    },
    [setSortBy, triggerFilterSkeleton]
  );

  const handleSelectOpeningFilter = useCallback(
    (nextFilter: OpeningFilterMode) => {
      setOpeningFilter(nextFilter);
      triggerFilterSkeleton();
    },
    [setOpeningFilter, triggerFilterSkeleton]
  );

  const handleSelectWeatherPolicy = useCallback(
    (nextPolicy: WeatherPolicy) => {
      setWeatherPolicy(nextPolicy);
      if (!hasServerData) {
        triggerFilterSkeleton();
      }
    },
    [setWeatherPolicy, hasServerData, triggerFilterSkeleton]
  );

  const handleSaveMyTravelPreference = useCallback(
    async (input: { travelMode: TravelMode | null; maxTravelSeconds: number | null }) => {
      if (isRealMeetup) {
        const res = await updateMyTravelPreferenceOnServer(meetupId, input);
        if (res.ok) {
          toast.show(t('fe2.travel_mode.saved_preference_toast'), { tone: 'success' });
        }
        return res;
      }
      setMemberTravelMode(currentViewerId, input.travelMode ?? 'TWO_WHEELER');
      triggerFilterSkeleton();
      return { ok: true };
    },
    [
      isRealMeetup,
      meetupId,
      updateMyTravelPreferenceOnServer,
      toast,
      t,
      setMemberTravelMode,
      currentViewerId,
      triggerFilterSkeleton,
    ]
  );

  const currentSchedule = useMemo(
    () =>
      scheduleRecord ?? {
        meetupId,
        scheduledAt: activeMeetupDetail?.scheduledAt ?? scheduledAtSnapshot,
        previousRunScheduledAt: scheduledAtSnapshot,
        voteDeadlineAt: activeMeetupDetail?.voteDeadlineAt ?? null,
        hasRun: true,
        isRunningPreviousRun: false,
        isSavingTime: false,
        isUpdatingRecommendations: false,
        saveError: null,
        rerunError: null,
        voteDeadlineConflict: false,
        roleOverride: 'auto' as const,
        rescheduleCount: 0,
        placeFinalized: finalizedCandidateKey !== null,
        selectingTime: false,
        updatedAt: '',
      },
    [
      scheduleRecord,
      meetupId,
      activeMeetupDetail?.scheduledAt,
      activeMeetupDetail?.voteDeadlineAt,
      scheduledAtSnapshot,
      finalizedCandidateKey,
    ]
  );

  const organizerId = activeMeetupDetail?.organizerId;
  const authUserId = user?.id;
  const participants = activeMeetupDetail?.participants;

  const effectiveIsOrganizer = useMemo(() => {
    if (isRealMeetup) {
      return Boolean(
        hasServerData &&
          organizerId &&
          authUserId &&
          organizerId.toLowerCase() === authUserId.toLowerCase()
      );
    }
    if (hasServerData) {
      return Boolean(
        organizerId &&
          authUserId &&
          organizerId.toLowerCase() === authUserId.toLowerCase()
      );
    }
    if (currentSchedule.roleOverride === 'host') return true;
    if (currentSchedule.roleOverride === 'member') return false;
    return true;
  }, [
    isRealMeetup,
    hasServerData,
    organizerId,
    authUserId,
    currentSchedule.roleOverride,
  ]);

  const rawLifecycleState = deriveScheduleLifecycleState(currentSchedule);
  const hasScopeMismatchFromServer =
    hasServerData &&
    runStatus === 'COMPLETED' &&
    ((runScheduleRevisionSnapshot !== null && runScheduleRevisionSnapshot !== scheduleRevision) ||
      (runCollectionCycleSnapshot !== null && runCollectionCycleSnapshot !== collectionCycle));
  const isPendingScheduleFromServer =
    hasServerData && (scheduleStatus === 'PENDING' || !activeMeetupDetail?.scheduledAt);
  const effectiveLifecycleState = isPendingScheduleFromServer
    ? 'selecting_time'
    : hasServerData && runStatus === 'IDLE'
      ? 'time_set_no_run'
      : hasServerData && runStatus === 'RUNNING' && rawLifecycleState !== 'place_finalized'
        ? 'run_in_progress'
        : rawLifecycleState === 'run_current' &&
            (contextStatus === 'STALE_CONTEXT' || hasScopeMismatchFromServer)
          ? 'run_stale'
          : rawLifecycleState;

  const isStaleReferenceMode =
    effectiveLifecycleState === 'run_stale' || effectiveLifecycleState === 'run_in_progress';

  const rawScheduleTime =
    currentSchedule.scheduledAt ?? activeMeetupDetail?.scheduledAt ?? null;
  const parsedScheduleMs = rawScheduleTime ? new Date(rawScheduleTime).getTime() : NaN;
  const isScheduleOverdue =
    (hasServerData || isRealMeetup) &&
    !isPendingScheduleFromServer &&
    activeMeetupDetail?.status !== 'selected' &&
    activeMeetupDetail?.status !== 'finished' &&
    activeMeetupDetail?.status !== 'cancelled' &&
    Number.isFinite(parsedScheduleMs) &&
    parsedScheduleMs <= nowMs;

  const preferenceStatusKind: PreferenceStatusKind = useMemo(() => {
    if (preferenceCollectionStatus === 'LOCKED') return 'locked';
    if (preferenceClosedAt) return 'closed_early';
    if (preferenceDeadlinePassed) return 'deadline_passed';
    if (preferenceDeadlineAt) return 'collecting';
    return 'legacy';
  }, [
    preferenceCollectionStatus,
    preferenceClosedAt,
    preferenceDeadlinePassed,
    preferenceDeadlineAt,
  ]);

  const handleSaveReschedule = useCallback(
    async ({
      newScheduledAtIso,
      invitationDeadlineAt,
      voteDeadlineAt,
      simulateSaveError,
      simulateVoteDeadlineConflict,
    }: {
      newScheduledAtIso: string;
      invitationDeadlineAt?: string;
      voteDeadlineAt?: string | null;
      simulateSaveError: boolean;
      simulateVoteDeadlineConflict: boolean;
    }) => {
      const serverUpdater = hasServerData
        ? () =>
            meetupSchedulingService.changeSchedule(meetupId, {
              expectedScheduleRevision: currentSchedule.scheduleRevision ?? scheduleRevision,
              scheduledAt: newScheduledAtIso,
              ...(invitationDeadlineAt ? { invitationDeadlineAt } : {}),
              ...(voteDeadlineAt !== undefined ? { voteDeadlineAt } : {}),
            })
        : undefined;

      const res = await saveRescheduledTime(meetupId, newScheduledAtIso, {
        isServerMode: hasServerData,
        simulateSaveError,
        simulateVoteDeadlineConflict,
        serverUpdater,
      });

      if (!res.ok) {
        if (res.apiError?.serverCode === 'MEETUP_SCHEDULE_REVISION_MISMATCH') {
          void loadRecommendationsForMeetup(meetupId);
        }
        if (!hasServerData) {
          setRescheduleSheetVisible(false);
        }
        const errText = res.apiError
          ? getApiErrorText(t, res.apiError).description
          : t(res.errorKey ?? 'scheduling.errors.save_time_failed');
        toast.show(errText, { tone: 'danger' });
        return;
      }

      setRescheduleSheetVisible(false);
      toast.show(t('scheduling.toast.time_saved'), { tone: 'success' });
      if (hasServerData) {
        void loadRecommendationsForMeetup(meetupId);
      }
    },
    [
      hasServerData,
      meetupId,
      currentSchedule.scheduleRevision,
      scheduleRevision,
      saveRescheduledTime,
      loadRecommendationsForMeetup,
      toast,
      t,
    ]
  );

  const handleUpdateRecommendations = useCallback(
    async (explicitMode?: 'find' | 'refresh' | 'reopen_and_rerun') => {
      if (isScheduleOverdue) {
        toast.show(t('scheduling.overdue.title'), { tone: 'warning' });
        return;
      }
      const res = await runRecommendationUpdate(
        meetupId,
        async () => {
          if (hasServerData) {
            if (
              usePrivacyStore.getState().isEffectiveSharingActive() &&
              useLocationStore.getState().permission === 'granted'
            ) {
              useMeetupMembershipStore.getState().markMeetupSharingActive(meetupId);
              await useLocationStore
                .getState()
                .publishSingleSample({ forceMeetupId: meetupId, force: true })
                .catch(() => null);
            }
            const targetMode =
              explicitMode ??
              (effectiveLifecycleState === 'time_set_no_run' &&
              preferenceCollectionStatus === 'COLLECTING'
                ? 'find'
                : 'refresh');
            return refreshRecommendationRun(meetupId, { mode: targetMode });
          }
          await new Promise((r) => setTimeout(r, 380));
          rerunForUpdatedContext();
          return true;
        },
        {
          simulateRerunError,
          ...(hasServerData
            ? { getServerError: () => useRecommendationStore.getState().apiError }
            : {}),
        }
      );

      if (res.blockedByInProgress) {
        toast.show(t('scheduling.errors.previous_run_in_progress'), { tone: 'warning' });
        return;
      }

      if (!res.ok) {
        const latestApiError = useRecommendationStore.getState().apiError;
        const msg =
          hasServerData && latestApiError
            ? getApiErrorText(t, latestApiError).description
            : t(res.errorKey ?? 'scheduling.errors.rerun_failed');
        toast.show(msg, { tone: 'danger' });
        return;
      }

      resetPlacesPagination();
      toast.show(t('scheduling.toast.recommendations_updated'), { tone: 'success' });
    },
    [
      meetupId,
      runRecommendationUpdate,
      hasServerData,
      isScheduleOverdue,
      effectiveLifecycleState,
      preferenceCollectionStatus,
      refreshRecommendationRun,
      rerunForUpdatedContext,
      simulateRerunError,
      resetPlacesPagination,
      toast,
      t,
    ]
  );

  const handleResolveVoteDeadline = useCallback(
    async (mode: 'clear' | 'adjust') => {
      const serverUpdater =
        hasServerData && currentSchedule.scheduledAt
          ? (nextVoteDeadline: string | null) =>
              meetupSchedulingService.changeSchedule(meetupId, {
                expectedScheduleRevision: currentSchedule.scheduleRevision ?? scheduleRevision,
                scheduledAt: currentSchedule.scheduledAt as string,
                voteDeadlineAt: nextVoteDeadline,
              })
          : undefined;

      const res = await resolveVoteDeadlineConflict(
        meetupId,
        mode,
        serverUpdater ? { serverUpdater } : undefined
      );

      if (!res.ok && res.apiError) {
        if (res.apiError.serverCode === 'MEETUP_SCHEDULE_REVISION_MISMATCH') {
          void loadRecommendationsForMeetup(meetupId);
        }
        toast.show(getApiErrorText(t, res.apiError).description, { tone: 'danger' });
        return;
      }

      toast.show(
        mode === 'clear'
          ? t('scheduling.toast.deadline_cleared')
          : t('scheduling.toast.deadline_adjusted'),
        { tone: 'success' }
      );
      if (hasServerData) {
        void loadRecommendationsForMeetup(meetupId);
      }
    },
    [
      hasServerData,
      currentSchedule.scheduledAt,
      currentSchedule.scheduleRevision,
      scheduleRevision,
      meetupId,
      resolveVoteDeadlineConflict,
      loadRecommendationsForMeetup,
      toast,
      t,
    ]
  );

  const handleClosePreferencesEarlyConfirm = useCallback(async () => {
    const res = await closePreferenceCollectionEarlyOnServer(meetupId);
    setCloseEarlyDialogVisible(false);
    if (!res.ok) {
      if (res.error) {
        toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
      }
      return;
    }
    toast.show(t('scheduling.close_early.success_toast'), { tone: 'success' });
  }, [meetupId, closePreferenceCollectionEarlyOnServer, toast, t]);

  const handleReopenModalConfirm = useCallback(
    async (nextDeadlineIso?: string) => {
      const res = await reopenPreferenceCollectionOnServer(meetupId, nextDeadlineIso);
      if (res.ok && res.state) {
        setReopenModalVisible(false);
        toast.show(
          t('fe2.recommendation.reopen_round_success', { round: res.state.preferenceRound }),
          { tone: 'success' }
        );
        return true;
      }
      const err = useRecommendationStore.getState().apiError;
      if (err) {
        toast.show(getApiErrorText(t, err).description, { tone: 'danger' });
      }
      return false;
    },
    [meetupId, reopenPreferenceCollectionOnServer, toast, t]
  );

  const handleStartNewSubmit = useCallback(
    async ({
      options,
      preferenceDeadlineAt: nextDeadlineAt,
    }: {
      options: string[];
      preferenceDeadlineAt: string;
    }) => {
      const res = await startNewCollectionOnServer(meetupId, options, nextDeadlineAt);
      if (res.ok) {
        setStartNewSheetVisible(false);
        resetPlacesPagination();
        toast.show(t('scheduling.start_new.success_toast'), { tone: 'success' });
        return true;
      }
      if (res.error) {
        toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
      }
      return false;
    },
    [meetupId, startNewCollectionOnServer, resetPlacesPagination, toast, t]
  );

  const handleOpenTimePoll = useSinglePress(() => {
    router.push(routes.meetupTimePoll(meetupId));
  }, 500);

  const handleSwitchRole = useCallback(
    (role: SchedulingRoleOverride) => setRoleOverride(meetupId, role),
    [meetupId, setRoleOverride]
  );

  const handleSelectScenario = useCallback(
    (scenario: SchedulingPrototypeScenario) => {
      setPrototypeScenario(meetupId, scenario);
      if (scenario === 'normal') setSimulateRerunError(false);
    },
    [meetupId, setPrototypeScenario]
  );

  const handleClearRunningPrev = useCallback(() => {
    setPreviousRunRunning(meetupId, false);
    toast.show(t('scheduling.toast.previous_run_ready'), { tone: 'success' });
  }, [meetupId, setPreviousRunRunning, toast, t]);

  const handleRetryLoad = useSinglePress(async () => {
    clearScheduleErrors(meetupId);
    setIsLoading(true);
    await loadRecommendationsForMeetup(meetupId, paramRunId);
    setIsLoading(false);
  }, 500);

  const handleOpenChat = useSinglePress(() => {
    router.push(routes.meetupChat(meetupId));
  }, 600);

  const handleOpenMomentsMedia = useSinglePress(() => {
    router.push(routes.meetupMomentsMedia(meetupId));
  }, 600);

  const handleOpenReschedule = useSinglePress(() => {
    clearApiError();
    clearScheduleErrors(meetupId);
    setRescheduleSheetVisible(true);
  }, 400);

  const handleOpenTravelModal = useSinglePress(() => {
    clearTravelModeError();
    setTravelModalVisible(true);
    if (isRealMeetup) {
      void loadMyTravelModeFromServer(meetupId);
    }
  }, 400);

  const handleOpenFilterModal = useSinglePress(() => {
    setFilterModalVisible(true);
  }, 400);

  const handleResetFilters = useCallback(() => {
    resetAllFiltersAndScenarios();
    triggerFilterSkeleton();
  }, [resetAllFiltersAndScenarios, triggerFilterSkeleton]);

  const handleLoadMore = useCallback(() => {
    if (isLoading || isRefreshing || !hasMorePlaces) return;
    loadMorePlaces();
  }, [hasMorePlaces, isLoading, isRefreshing, loadMorePlaces]);

  // FE-22: Tự động ghi nhận RecommendationShown đúng 1 lần cho mỗi runId khi kết quả thực sự hiển thị
  useEffect(() => {
    if (!isLoading && !isApiLoading && paginatedPlaces.length > 0) {
      recordImpressionIfNeeded(paginatedPlaces);
      if (hasServerData) {
        for (const item of paginatedPlaces) {
          void sendImpressionToServer(meetupId, item.canonicalCandidateKey, item.rank);
        }
      }
    }
  }, [
    isLoading,
    isApiLoading,
    hasServerData,
    meetupId,
    runId,
    paginatedPlaces,
    recordImpressionIfNeeded,
    sendImpressionToServer,
  ]);

  // Hydrate missing addresses / openNow via GET /places/:placeId (PR #23, BUG-018/019) for organizer and members
  useEffect(() => {
    if (
      !isLoading &&
      !isApiLoading &&
      hasServerData &&
      runStatus === 'COMPLETED' &&
      storeState.basePlaces.length > 0
    ) {
      void hydrateMissingPlaceDetailsFromDirectory(storeState.basePlaces);
    }
  }, [
    isLoading,
    isApiLoading,
    hasServerData,
    runStatus,
    runId,
    openingFilter,
    storeState.basePlaces,
    placeDetailsRunId,
    hydrateMissingPlaceDetailsFromDirectory,
  ]);

  // Fetch live Google Places details once per run view after ranked results render (in-memory only)
  useEffect(() => {
    if (
      !isLoading &&
      !isApiLoading &&
      hasServerData &&
      processedPlaces.length > 0 &&
      placeDetailsRunId !== runId &&
      !isPlaceDetailsLoading &&
      !placeDetailsError
    ) {
      void loadPlaceDetailsForRun(meetupId, runId);
    }
  }, [
    isLoading,
    isApiLoading,
    hasServerData,
    processedPlaces.length,
    placeDetailsRunId,
    runId,
    isPlaceDetailsLoading,
    placeDetailsError,
    meetupId,
    loadPlaceDetailsForRun,
  ]);

  const handleOpenReopenModal = useSinglePress(() => {
    clearApiError();
    setReopenModalVisible(true);
  }, 400);

  const handleOpenCloseEarlyDialog = useSinglePress(() => {
    setCloseEarlyDialogVisible(true);
  });

  const handleOpenStartNewSheet = useSinglePress(() => {
    clearApiError();
    setStartNewSheetVisible(true);
  });

  // Pull-to-Refresh: chỉ đồng bộ lại trạng thái hiện tại, không tự POST run mới
  const handleRefresh = useSinglePress(async () => {
    clearScheduleErrors(meetupId);
    setIsRefreshing(true);
    resetPlacesPagination();
    await loadRecommendationsForMeetup(meetupId);
    setIsRefreshing(false);
  }, 800);

  const handlePlacePress = useSinglePress((place: PlaceItem) =>
    router.push(routes.placeDetail(place.placeId))
  );

  const handleWhyPress = useSinglePress((place: PlaceItem) =>
    router.push(routes.placeExplanation(place.placeId, place.name))
  );

  const displayedMembers = useMemo(() => {
    const base = isRealMeetup || hasServerData ? meetupMembers : MOCK_MEETUP_MEMBERS;
    if (leftMemberIds.length === 0) return base;
    return base.filter((m) => !leftMemberIds.includes(m.participantId));
  }, [isRealMeetup, hasServerData, meetupMembers, leftMemberIds]);

  const currentViewerMember = useMemo(
    () =>
      displayedMembers.find(
        (m) =>
          (activeViewerUserId && m.participantId === activeViewerUserId) ||
          m.participantId === currentViewerId
      ) ?? displayedMembers[0],
    [displayedMembers, activeViewerUserId, currentViewerId]
  );

  const scheduledTimeLabel = useMemo(() => {
    const rawScheduledAt =
      currentSchedule.scheduledAt ?? activeMeetupDetail?.scheduledAt ?? scheduledAtSnapshot;
    if (!rawScheduledAt) return '19:00';
    const parsed = new Date(rawScheduledAt);
    if (Number.isNaN(parsed.getTime())) return '19:00';
    return formatMeetupTime(parsed, i18n.language);
  }, [
    currentSchedule.scheduledAt,
    activeMeetupDetail?.scheduledAt,
    scheduledAtSnapshot,
    i18n.language,
  ]);

  const previousRunTimeLabel = useMemo(() => {
    const rawPrev = currentSchedule.previousRunScheduledAt ?? scheduledAtSnapshot;
    if (!rawPrev) return '';
    return formatMeetupDateTime(rawPrev, i18n.language);
  }, [currentSchedule.previousRunScheduledAt, scheduledAtSnapshot, i18n.language]);

  const sortLabel = useMemo(() => {
    if (sortBy === 'rank') return t('fe2.recommendation.sort_rank');
    if (sortBy === 'avgEta') return t('fe2.recommendation.sort_avg_eta');
    if (sortBy === 'maxEta') return t('fe2.recommendation.sort_max_eta');
    return t('fe2.recommendation.sort_rating');
  }, [sortBy, t]);

  const openingFilterPillLabel = useMemo(() => {
    if (openingFilter === 'OPEN_AT_SCHEDULED_TIME') {
      return t('fe2.recommendation.filter_open_scheduled', { time: scheduledTimeLabel });
    }
    if (openingFilter === 'OPEN_AT_REQUEST_TIME') {
      return t('fe2.recommendation.filter_open_now');
    }
    return t('fe2.recommendation.filter_open_any');
  }, [openingFilter, scheduledTimeLabel, t]);

  const categoryModePillLabel = useMemo(() => {
    if (categoryMode === 'group_preferences') {
      return t('fe2.recommendation.category_pill_group');
    }
    return selectedLegacyCategories
      .map((cat) => t(`fe2.recommendation.category_${cat}`))
      .join(' · ');
  }, [categoryMode, selectedLegacyCategories, t]);

  const failureErrorText = useMemo(
    () =>
      runFailureCode
        ? getApiErrorText(t, { code: 'unknown', serverCode: runFailureCode })
        : null,
    [runFailureCode, t]
  );

  const isMeetupClosed =
    activeMeetupDetail?.status === 'cancelled' || activeMeetupDetail?.status === 'finished';
  const hasActiveRun = hasServerData && Boolean(runId) && runStatus !== 'IDLE';
  const effectiveWeatherPolicy: WeatherPolicy = hasActiveRun
    ? weatherPolicyEffective
    : weatherPolicy;
  const hasPendingWeatherPolicyChange =
    hasServerData &&
    effectiveIsOrganizer &&
    !isMeetupClosed &&
    runStatus === 'COMPLETED' &&
    finalizedCandidateKey === null &&
    weatherPolicy !== weatherPolicyRequested;
  const weatherPolicyPillInfo = useMemo(() => {
    if (
      hasActiveRun &&
      weatherPolicyRequested === 'FILTER_OUTDOOR' &&
      weatherPolicyEffective === 'WARN_ONLY'
    ) {
      return {
        label: t('fe2.recommendation.weather_pill_relaxed'),
        bg: colors.infoLight,
        fg: colors.info,
      };
    }
    if (effectiveWeatherPolicy === 'OFF') {
      return {
        label: t('fe2.recommendation.weather_pill_off'),
        bg: colors.surfaceAlt,
        fg: colors.subtext,
      };
    }
    if (effectiveWeatherPolicy === 'FILTER_OUTDOOR') {
      return {
        label: t('fe2.recommendation.weather_pill_filter'),
        bg: colors.infoLight,
        fg: colors.info,
      };
    }
    return {
      label: t('fe2.recommendation.weather_pill_warn'),
      bg: colors.warningLight,
      fg: colors.warning,
    };
  }, [hasActiveRun, weatherPolicyRequested, weatherPolicyEffective, effectiveWeatherPolicy, colors, t]);
  const showPreferenceRoundBar =
    hasServerData && !isMeetupClosed && finalizedCandidateKey === null;

  const myServerParticipant = useMemo(
    () =>
      participants?.find(
        (p) =>
          (authUserId && p.userId.toLowerCase() === authUserId.toLowerCase()) ||
          p.id.toLowerCase() === currentViewerId.toLowerCase()
      ),
    [participants, authUserId, currentViewerId]
  );

  const myServerTravelMode: TravelMode | null = useMemo(() => {
    if (!isRealMeetup) {
      return memberTravelModes[currentViewerId] ?? null;
    }
    return myTravelMode ?? myServerParticipant?.travelMode ?? null;
  }, [isRealMeetup, memberTravelModes, currentViewerId, myTravelMode, myServerParticipant]);

  const myServerMaxTravelSeconds: number | null = useMemo(() => {
    if (!isRealMeetup) {
      return myMaxTravelSeconds;
    }
    return myMaxTravelSeconds ?? myServerParticipant?.maxTravelSeconds ?? null;
  }, [isRealMeetup, myMaxTravelSeconds, myServerParticipant]);

  const canEditTravelMode = useMemo(() => {
    if (!isRealMeetup) return true;
    return (
      hasServerData &&
      !isMeetupClosed &&
      finalizedCandidateKey === null &&
      preferenceCollectionStatus === 'COLLECTING' &&
      !preferenceClosedAt &&
      !preferenceDeadlinePassed
    );
  }, [
    isRealMeetup,
    hasServerData,
    isMeetupClosed,
    finalizedCandidateKey,
    preferenceCollectionStatus,
    preferenceClosedAt,
    preferenceDeadlinePassed,
  ]);

  const hasInlineScheduleError = Boolean(
    currentSchedule.saveError ||
      currentSchedule.saveApiError ||
      currentSchedule.rerunError ||
      currentSchedule.rerunApiError
  );

  const apiErrorText = useMemo(
    () => (apiError ? getApiErrorText(t, apiError) : null),
    [apiError, t]
  );

  const validMapPlaces = useMemo(
    () =>
      processedPlaces.filter(
        (p) =>
          Number.isFinite(p.lat) &&
          Number.isFinite(p.lng) &&
          (p.lat !== 0 || p.lng !== 0)
      ),
    [processedPlaces]
  );

  const validMemberCoords = useMemo(
    () =>
      displayedMembers.filter(
        (m) =>
          Number.isFinite(m.lat) &&
          Number.isFinite(m.lng) &&
          (m.lat !== 0 || m.lng !== 0)
      ),
    [displayedMembers]
  );

  const mapInitialRegion = useMemo(() => {
    const firstCoord = validMapPlaces[0] ?? validMemberCoords[0];
    return {
      latitude: firstCoord?.lat ?? 10.7745,
      longitude: firstCoord?.lng ?? 106.701,
      latitudeDelta: 0.025,
      longitudeDelta: 0.025,
    };
  }, [validMapPlaces, validMemberCoords]);

  const fitMapToMarkers = useCallback(() => {
    const coords = [
      ...validMapPlaces.map((p) => ({ latitude: p.lat, longitude: p.lng })),
      ...validMemberCoords.map((m) => ({ latitude: m.lat, longitude: m.lng })),
    ];
    if (coords.length >= 2) {
      mapRef.current?.fitToCoordinates(coords, {
        edgePadding: { top: 64, right: 48, bottom: 160, left: 48 },
        animated: true,
      });
    } else if (coords.length === 1) {
      mapRef.current?.animateToRegion(
        {
          latitude: coords[0].latitude,
          longitude: coords[0].longitude,
          latitudeDelta: 0.015,
          longitudeDelta: 0.015,
        },
        300
      );
    }
  }, [validMapPlaces, validMemberCoords]);

  useEffect(() => {
    if (viewMode !== 'map') return;
    const timer = setTimeout(() => {
      fitMapToMarkers();
    }, 120);
    return () => clearTimeout(timer);
  }, [viewMode, fitMapToMarkers]);

  const isRealInitialBlockingLoad =
    isRealMeetup && !hasServerData && (!hasCompletedInitialLoad || isApiLoading);
  const isRealInitialBlockingError =
    isRealMeetup && !hasServerData && hasCompletedInitialLoad && !isApiLoading && Boolean(apiError);

  const controlsAndSummaryBlock = (
    <>
      {/* Control Bar: View Mode Segment + Filter/Policy Trigger */}
      <View style={styles.controlBar}>
        <View style={styles.segmentContainer}>
          <TouchableOpacity
            style={[styles.segmentBtn, viewMode === 'list' && styles.segmentBtnActive]}
            onPress={() => setViewMode('list')}
          >
            <List
              size={16}
              color={viewMode === 'list' ? colors.primary : colors.placeholder}
            />
            <Text
              style={[
                styles.segmentText,
                viewMode === 'list' && { color: colors.primary, fontWeight: '700' },
              ]}
            >
              {t('fe2.recommendation.view_list')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.segmentBtn, viewMode === 'map' && styles.segmentBtnActive]}
            onPress={() => setViewMode('map')}
          >
            <MapIcon
              size={16}
              color={viewMode === 'map' ? colors.primary : colors.placeholder}
            />
            <Text
              style={[
                styles.segmentText,
                viewMode === 'map' && { color: colors.primary, fontWeight: '700' },
              ]}
            >
              {t('fe2.recommendation.view_map')}
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.filterSortTrigger}
          onPress={handleOpenFilterModal}
        >
          <SlidersHorizontal size={15} color={colors.primary} />
          <Text style={styles.filterSortTriggerText}>
            {t('fe2.recommendation.filter_sort_btn')}
          </Text>
          {(openingFilter !== 'OPEN_AT_SCHEDULED_TIME' ||
            weatherPolicy !== 'WARN_ONLY' ||
            (effectiveIsOrganizer && categoryMode !== 'group_preferences')) && (
            <View style={styles.activeDot} />
          )}
        </TouchableOpacity>
      </View>

      {/* Filter & Context summary pills bar */}
      <View style={styles.summaryBar}>
        <View style={styles.pillRow}>
          <View style={styles.activePill}>
            <Text style={styles.activePillText}>{sortLabel}</Text>
          </View>
          <View style={[styles.activePill, { backgroundColor: colors.successLight }]}>
            <Text style={[styles.activePillText, { color: colors.success }]}>
              {openingFilterPillLabel}
            </Text>
          </View>
          {hasServerData && (
            <View style={[styles.activePill, { backgroundColor: colors.purpleLight }]}>
              <Text style={[styles.activePillText, { color: colors.purple }]}>
                {categoryModePillLabel}
              </Text>
            </View>
          )}
          <View style={[styles.activePill, { backgroundColor: weatherPolicyPillInfo.bg }]}>
            <Text style={[styles.activePillText, { color: weatherPolicyPillInfo.fg }]}>
              {weatherPolicyPillInfo.label}
            </Text>
          </View>
        </View>
        <Text style={styles.resultCount}>
          {t('fe2.recommendation.result_count', { count: processedPlaces.length })}
        </Text>
      </View>

      {hasPendingWeatherPolicyChange && (
        <View style={styles.pendingPolicyBanner}>
          <InlineAlert
            tone="info"
            title={t('fe2.recommendation.weather_pending_title')}
            message={t('fe2.recommendation.weather_pending_desc')}
          />
          <Button
            size="sm"
            variant="primary"
            icon={RefreshCw}
            label={t('fe2.recommendation.weather_pending_cta')}
            loading={currentSchedule.isUpdatingRecommendations}
            disabled={currentSchedule.isUpdatingRecommendations || isScheduleOverdue}
            onPress={() =>
              void handleUpdateRecommendations(
                preferenceCollectionStatus === 'LOCKED' ? 'refresh' : 'find'
              )
            }
          />
        </View>
      )}
    </>
  );

  const acceptedMemberCount = useMemo(
    () => (activeMeetupDetail?.participants ?? []).filter((p) => p.status === 'accepted').length,
    [activeMeetupDetail?.participants]
  );
  const notReadyReason: 'members' | 'locations' | null = useMemo(() => {
    if (!hasServerData || effectiveLifecycleState !== 'time_set_no_run') return null;
    if (acceptedMemberCount < 2) return 'members';
    if (
      apiError?.serverCode === 'RECOMMENDATION_INSUFFICIENT_LOCATIONS' ||
      apiError?.serverCode === 'INSUFFICIENT_VALID_MEMBERS' ||
      (hasCompletedInitialLoad && !isApiLoading && includedMemberCount < 2)
    ) {
      return 'locations';
    }
    return null;
  }, [
    hasServerData,
    effectiveLifecycleState,
    acceptedMemberCount,
    includedMemberCount,
    hasCompletedInitialLoad,
    isApiLoading,
    apiError?.serverCode,
  ]);

  const listHeaderContent = (
    <View>
      {/* Separated Appointment Schedule Block + Travel Mode */}
      <ScheduleStatusHeader
        schedule={currentSchedule}
        lifecycleState={effectiveLifecycleState}
        isOrganizer={effectiveIsOrganizer}
        showPrototypeTools={!isRealMeetup && !hasServerData}
        isScheduleOverdue={isScheduleOverdue}
        notReadyReason={notReadyReason}
        acceptedMemberCount={acceptedMemberCount}
        preferenceStatusKind={hasServerData ? preferenceStatusKind : undefined}
        preferenceDeadlineAt={hasServerData ? preferenceDeadlineAt : undefined}
        preferenceClosedAt={hasServerData ? preferenceClosedAt : undefined}
        isClosingEarly={isClosingPreferenceEarly}
        isStartingNew={isStartingNewCollection}
        onOpenReschedule={handleOpenReschedule}
        onSearchPlaces={() => void handleUpdateRecommendations('find')}
        onUpdateRecommendations={() => void handleUpdateRecommendations('refresh')}
        onClosePreferencesEarly={hasServerData ? handleOpenCloseEarlyDialog : undefined}
        onOpenStartNew={hasServerData ? handleOpenStartNewSheet : undefined}
        onOpenTimePoll={hasServerData ? handleOpenTimePoll : undefined}
        onResolveVoteDeadline={(mode) => void handleResolveVoteDeadline(mode)}
        onSwitchRole={handleSwitchRole}
        onSelectScenario={handleSelectScenario}
        onClearRunningPrev={handleClearRunningPrev}
        onOpenTravelMode={handleOpenTravelModal}
        simulateRerunError={simulateRerunError}
        onToggleSimulateRerunError={setSimulateRerunError}
      />

      {/* Preference Collection Round Status + Organizer Controls */}
      {showPreferenceRoundBar && (
        <View
          style={[
            styles.roundBar,
            { backgroundColor: colors.surface, borderBottomColor: colors.border },
          ]}
        >
          <Badge
            tone={
              preferenceStatusKind === 'closed_early'
                ? 'success'
                : preferenceStatusKind === 'collecting' || preferenceStatusKind === 'legacy'
                  ? 'primary'
                  : 'warning'
            }
            label={t(`scheduling.pref_status.${preferenceStatusKind}`, {
              round: preferenceRound,
            })}
          />
          {effectiveIsOrganizer &&
            preferenceCollectionStatus === 'LOCKED' &&
            runStatus !== 'RUNNING' &&
            effectiveLifecycleState !== 'selecting_time' && (
              <View style={styles.roundActionsRow}>
                <Button
                  size="sm"
                  variant="secondary"
                  label={t('scheduling.actions.reopen_round')}
                  loading={isReopeningPreferenceRound}
                  onPress={handleOpenReopenModal}
                />
                <Button
                  size="sm"
                  variant="primary"
                  icon={RefreshCw}
                  label={t('scheduling.actions.update_recs_refresh')}
                  loading={currentSchedule.isUpdatingRecommendations}
                  onPress={() => void handleUpdateRecommendations('refresh')}
                />
              </View>
            )}
        </View>
      )}

      {/* Read-only Reference Label when recommendations were computed for old time */}
      {isStaleReferenceMode && (
        <View
          style={[
            styles.staleReferenceStrip,
            { backgroundColor: colors.warningLight, borderBottomColor: colors.warning },
          ]}
        >
          <AlertTriangle size={15} color={colors.warning} />
          <Text style={[styles.staleReferenceText, { color: colors.text }]}>
            {t('scheduling.reference_mode_strip', {
              oldTime: previousRunTimeLabel || scheduledTimeLabel,
            })}
          </Text>
          <Lock size={14} color={colors.warning} />
        </View>
      )}

      {/* Legacy Run (preferenceRound === null) Notice */}
      {hasServerData && runStatus === 'COMPLETED' && runPreferenceRound === null && (
        <View
          style={[
            styles.alertBanner,
            { backgroundColor: colors.warningLight, borderBottomColor: colors.warning },
          ]}
        >
          <Lock size={14} color={colors.warning} />
          <Text style={[styles.alertBannerText, { color: colors.warning }]}>
            {t('fe2.recommendation.run_legacy_locked_notice')}
          </Text>
        </View>
      )}

      {/* E3 Adaptive Search Radius Expansion Banner */}
      {runSearchRadius?.effectiveSearchRadiusMeters !== undefined &&
        runSearchRadius.effectiveSearchRadiusMeters > runSearchRadius.initialSearchRadiusMeters && (
          <View
            style={[
              styles.alertBanner,
              { backgroundColor: colors.infoLight, borderBottomColor: colors.info },
            ]}
          >
            <MapPin size={14} color={colors.info} />
            <Text style={[styles.alertBannerText, { color: colors.info }]}>
              {t('fe2.recommendation.search_radius_expanded_banner', {
                fromKm: formatKm(runSearchRadius.initialSearchRadiusMeters),
                toKm: formatKm(runSearchRadius.effectiveSearchRadiusMeters),
              })}
            </Text>
          </View>
        )}

      {/* Fewer results than requested topK notice */}
      {runWarnings.includes('RESULT_COUNT_BELOW_REQUESTED_K') &&
        processedPlaces.length > 0 && (
          <View
            style={[
              styles.alertBanner,
              { backgroundColor: colors.infoLight, borderBottomColor: colors.info },
            ]}
          >
            <Info size={14} color={colors.info} />
            <Text style={[styles.alertBannerText, { color: colors.info }]}>
              {t('fe2.recommendation.result_below_k_banner', {
                count: processedPlaces.length,
              })}
            </Text>
          </View>
        )}

      {/* WEATHER_DATA_UNAVAILABLE Banner */}
      {runWarnings.includes('WEATHER_DATA_UNAVAILABLE') && (
        <View
          style={[
            styles.alertBanner,
            { backgroundColor: colors.surfaceAlt, borderBottomColor: colors.border },
          ]}
        >
          <CloudOff size={14} color={colors.subtext} />
          <Text style={[styles.alertBannerText, { color: colors.subtext }]}>
            {t('fe2.recommendation.weather_unavailable_banner')}
          </Text>
        </View>
      )}

      {/* WEATHER_FILTER_RELAXED Warning Banner */}
      {runWarnings.includes('WEATHER_FILTER_RELAXED') && (
        <View
          style={[
            styles.alertBanner,
            { backgroundColor: colors.infoLight, borderBottomColor: colors.info },
          ]}
        >
          <CloudRain size={14} color={colors.info} />
          <Text style={[styles.alertBannerText, { color: colors.info }]}>
            {t('fe2.recommendation.weather_relaxed_banner')}
          </Text>
        </View>
      )}

      {/* TRAFFIC_DATA_UNAVAILABLE Warning Banner */}
      {runWarnings.includes('TRAFFIC_DATA_UNAVAILABLE') && (
        <View
          style={[
            styles.alertBanner,
            { backgroundColor: colors.warningLight, borderBottomColor: colors.warning },
          ]}
        >
          <TrafficCone size={14} color={colors.warning} />
          <Text style={[styles.alertBannerText, { color: colors.warning }]}>
            {t('fe2.recommendation.traffic_fallback_banner')}
          </Text>
        </View>
      )}

      {/* Missing Location Banner */}
      {!apiError &&
        ((!isRealMeetup && !hasServerData) ||
          (hasServerData && missingLocationMemberNames.length > 0)) && (
          <View style={styles.missingBanner}>
            <AlertTriangle size={14} color={colors.warning} />
            <Text style={styles.missingText}>
              {t('fe2.recommendation.missing_location', {
                name: hasServerData
                  ? missingLocationMemberNames.join(', ')
                  : MISSING_LOCATION_MEMBER,
                count: hasServerData ? includedMemberCount : MOCK_MEETUP_MEMBERS.length,
              })}
            </Text>
          </View>
        )}

      {apiError && apiErrorText && !hasInlineScheduleError && processedPlaces.length > 0 && (
        <View style={{ paddingHorizontal: 12, paddingTop: 8, gap: 6 }}>
          <InlineAlert
            tone="danger"
            title={apiErrorText.title}
            message={apiErrorText.description}
          />
          <TouchableOpacity
            style={[styles.rerunBtn, { backgroundColor: colors.primary }]}
            onPress={handleRetryLoad}
          >
            <RefreshCw size={14} color="#fff" />
            <Text style={styles.rerunBtnText}>{t('fe2.common.retry')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {controlsAndSummaryBlock}
    </View>
  );

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <TouchableOpacity
                onPress={handleOpenMomentsMedia}
                style={{ padding: 6 }}
                accessibilityLabel={t('screens.meetup_moments_media')}
              >
                <Clapperboard size={21} color={colors.purple} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleOpenChat}
                style={{ padding: 6, marginRight: 4 }}
                accessibilityLabel={t('fe2.chat.screen_title')}
              >
                <MessageSquare size={21} color={colors.primary} />
              </TouchableOpacity>
            </View>
          ),
        }}
      />

      {isRealInitialBlockingLoad ? (
        <ScrollView contentContainerStyle={styles.skeletonScreen}>
          <View style={[styles.skeletonHeaderCard, { backgroundColor: colors.surface }]}>
            <SkeletonBox width={140} height={12} borderRadius={4} />
            <SkeletonBox width="70%" height={20} borderRadius={6} />
            <SkeletonBox width="50%" height={12} borderRadius={4} />
          </View>
          <PlaceCardSkeleton />
          <PlaceCardSkeleton />
          <PlaceCardSkeleton />
        </ScrollView>
      ) : isRealInitialBlockingError && apiError ? (
        <ErrorState
          error={apiError}
          title={apiErrorText?.title}
          message={apiErrorText?.description}
          onRetry={handleRetryLoad}
        />
      ) : hasServerData && runStatus === 'RUNNING' ? (
        <ScrollView
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
              progressBackgroundColor={colors.surface}
            />
          }
        >
          {listHeaderContent}
          <View style={styles.paddedSection}>
            <InlineAlert
              tone="info"
              title={t('fe2.recommendation.run_status_running_title')}
              message={t('fe2.recommendation.run_status_running_desc')}
            />
            <PlaceCardSkeleton />
            <PlaceCardSkeleton />
          </View>
        </ScrollView>
      ) : hasServerData && runStatus === 'FAILED' ? (
        <ScrollView
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
              progressBackgroundColor={colors.surface}
            />
          }
        >
          {listHeaderContent}
          <View style={styles.waitingStateContainer}>
            <View
              style={[
                styles.waitingStateCard,
                { backgroundColor: colors.surface, borderColor: colors.danger },
              ]}
            >
              <View style={[styles.waitingIconCircle, { backgroundColor: colors.dangerLight }]}>
                <AlertTriangle size={28} color={colors.danger} />
              </View>
              <Text style={[styles.waitingStateTitle, { color: colors.text }]}>
                {failureErrorText?.title ?? t('fe2.recommendation.run_status_failed_title')}
              </Text>
              <Text style={[styles.waitingStateDesc, { color: colors.subtext }]}>
                {failureErrorText?.description ?? t('fe2.recommendation.run_status_failed_desc')}
              </Text>
              {effectiveIsOrganizer && (
                <View style={styles.waitingStateAction}>
                  <Button
                    fullWidth
                    label={t('scheduling.actions.update_recommendations')}
                    icon={RefreshCw}
                    onPress={() => void handleUpdateRecommendations()}
                    loading={currentSchedule.isUpdatingRecommendations}
                  />
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      ) : effectiveLifecycleState === 'selecting_time' ||
        effectiveLifecycleState === 'time_set_no_run' ? (
        <ScrollView
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
              progressBackgroundColor={colors.surface}
            />
          }
        >
          {listHeaderContent}
          <View style={styles.waitingStateContainer}>
            <View
              style={[
                styles.waitingStateCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={[styles.waitingIconCircle, { backgroundColor: colors.primaryLight }]}>
                <CalendarClock size={28} color={colors.primary} />
              </View>
              <Text style={[styles.waitingStateTitle, { color: colors.text }]}>
                {effectiveLifecycleState === 'selecting_time'
                  ? t('scheduling.notices.selecting_time_title')
                  : isScheduleOverdue
                    ? t('scheduling.overdue.title')
                    : hasServerData
                      ? t('fe2.recommendation.waiting_organizer_run_title')
                      : t('scheduling.notices.no_run_empty_title')}
              </Text>
              <Text style={[styles.waitingStateDesc, { color: colors.subtext }]}>
                {effectiveLifecycleState === 'selecting_time'
                  ? t('scheduling.notices.selecting_time_desc')
                  : isScheduleOverdue
                    ? effectiveIsOrganizer
                      ? t('scheduling.overdue.organizer_desc')
                      : t('scheduling.overdue.member_desc')
                    : hasServerData
                      ? effectiveIsOrganizer
                        ? t('fe2.recommendation.waiting_organizer_run_host', { round: preferenceRound })
                        : t('fe2.recommendation.waiting_organizer_run_member', {
                            round: preferenceRound,
                          })
                      : effectiveIsOrganizer
                        ? t('scheduling.notices.no_run_empty_host')
                        : t('scheduling.notices.waiting_host_first_run_desc')}
              </Text>
              {effectiveLifecycleState === 'selecting_time' && hasServerData && (
                <View style={styles.waitingStateAction}>
                  <Button
                    fullWidth
                    label={t('scheduling.actions.open_time_poll')}
                    icon={Clock}
                    onPress={handleOpenTimePoll}
                  />
                </View>
              )}
              {effectiveLifecycleState === 'time_set_no_run' && effectiveIsOrganizer && (
                <View style={styles.waitingStateAction}>
                  {isScheduleOverdue ? (
                    <Button
                      fullWidth
                      label={t('scheduling.actions.change_time')}
                      icon={CalendarClock}
                      onPress={handleOpenReschedule}
                      testID="schedule-waiting-overdue-reschedule-btn"
                    />
                  ) : preferenceStatusKind === 'collecting' && hasServerData ? (
                    <Button
                      fullWidth
                      label={t('scheduling.actions.close_early')}
                      icon={Lock}
                      variant="secondary"
                      onPress={handleOpenCloseEarlyDialog}
                      loading={isClosingPreferenceEarly}
                    />
                  ) : (
                    <Button
                      fullWidth
                      label={t('scheduling.actions.find_places')}
                      icon={Search}
                      onPress={() => void handleUpdateRecommendations('find')}
                      loading={currentSchedule.isUpdatingRecommendations}
                      testID="schedule-find-places-btn"
                    />
                  )}
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      ) : viewMode === 'list' ? (
        <FlatList
          data={isLoading || (apiError && processedPlaces.length === 0) ? [] : paginatedPlaces}
          keyExtractor={(item) => item.placeId}
          ListHeaderComponent={listHeaderContent}
          renderItem={({ item }) => (
            <View style={styles.listItemWrap}>
              <PlaceCard
                place={item}
                scheduledTimeText={scheduledTimeLabel}
                weatherPolicy={effectiveWeatherPolicy}
                routingPreference={effectiveRoutingPreference}
                currentViewerName={currentViewerMember?.name ?? t('fe2.common.you')}
                isVoted={votedCandidateKey === item.canonicalCandidateKey}
                isFinalized={finalizedCandidateKey === item.canonicalCandidateKey}
                isFavorite={favoriteCandidateKeys.includes(item.canonicalCandidateKey)}
                onPress={handlePlacePress}
                onWhyPress={handleWhyPress}
              />
            </View>
          )}
          contentContainerStyle={styles.listContent}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.35}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
              progressBackgroundColor={colors.surface}
            />
          }
          ListFooterComponent={
            !isLoading && !(apiError && processedPlaces.length === 0) ? (
              <View style={styles.listItemWrap}>
                <PaginationFooter
                  mode="infinite"
                  hasMore={hasMorePlaces}
                  isLoadingMore={isLoadingMore}
                  onLoadMore={handleLoadMore}
                  itemCount={paginatedPlaces.length}
                  totalCount={processedPlaces.length}
                  loadingLabel={t('fe2.recommendation.loading_more_places')}
                  endLabel={t('fe2.recommendation.all_places_loaded', {
                    count: processedPlaces.length,
                  })}
                  loadingSkeleton={<PlaceCardSkeleton />}
                />
              </View>
            ) : null
          }
          ListEmptyComponent={
            isLoading ? (
              <View style={styles.paddedSection}>
                <PlaceCardSkeleton />
                <PlaceCardSkeleton />
                <PlaceCardSkeleton />
              </View>
            ) : apiError && processedPlaces.length === 0 ? (
              <View style={styles.paddedSection}>
                <ErrorState
                  error={apiError}
                  title={apiErrorText?.title}
                  message={apiErrorText?.description}
                  onRetry={handleRetryLoad}
                />
              </View>
            ) : openNowDataUnavailable ? (
              <View style={[styles.paddedSection, { gap: 10 }]}>
                <InlineAlert
                  tone="info"
                  icon={Info}
                  title={t('fe2.recommendation.open_now_unavailable_title')}
                  message={t('fe2.recommendation.open_now_unavailable_desc')}
                />
                {effectiveIsOrganizer && !isMeetupClosed && finalizedCandidateKey === null && (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={RefreshCw}
                    label={t('fe2.recommendation.open_now_rerun_cta')}
                    loading={currentSchedule.isUpdatingRecommendations}
                    disabled={currentSchedule.isUpdatingRecommendations || isScheduleOverdue}
                    onPress={() =>
                      void handleUpdateRecommendations(
                        preferenceCollectionStatus === 'LOCKED' ? 'refresh' : 'find'
                      )
                    }
                  />
                )}
              </View>
            ) : (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  {t('fe2.recommendation.empty_filtered')}
                </Text>
              </View>
            )
          }
        />
      ) : (
        /* Map View — compact controls above MapView for generous map viewport */
        <View style={styles.mapContainer}>
          {controlsAndSummaryBlock}
          {hasServerData && processedPlaces.length > 0 && validMapPlaces.length === 0 && (
            <View
              style={[
                styles.mapNoticeBanner,
                { backgroundColor: colors.surfaceAlt, borderBottomColor: colors.border },
              ]}
            >
              <Text style={[styles.mapNoticeText, { color: colors.subtext }]}>
                {t('fe2.recommendation.map_no_coordinates_notice')}
              </Text>
            </View>
          )}
          <MapView
            ref={mapRef}
            provider={PROVIDER_GOOGLE}
            style={styles.map}
            showsBuildings={false}
            showsIndoors={false}
            showsIndoorLevelPicker={false}
            showsTraffic={false}
            showsCompass={false}
            toolbarEnabled={false}
            pitchEnabled={false}
            rotateEnabled={false}
            moveOnMarkerPress={false}
            initialRegion={mapInitialRegion}
            onMapReady={fitMapToMarkers}
          >
            {/* Member Markers */}
            {validMemberCoords.map((m) => {
              const displayName =
                m.name === 'Bạn' ||
                (activeViewerUserId &&
                  m.participantId.toLowerCase() === activeViewerUserId.toLowerCase()) ||
                m.participantId.toLowerCase() === currentViewerId.toLowerCase()
                  ? t('fe2.common.you')
                  : m.name;
              return (
                <Marker
                  key={m.participantId}
                  coordinate={{ latitude: m.lat, longitude: m.lng }}
                  title={`${t('fe2.recommendation.map_member_label')}: ${displayName}`}
                  tracksViewChanges={false}
                >
                  <View style={styles.memberPin}>
                    <Text style={styles.memberPinText}>{(displayName[0] ?? '?').toUpperCase()}</Text>
                  </View>
                </Marker>
              );
            })}

            {/* Recommended Place Markers */}
            {validMapPlaces.map((place) => {
              const isSelected = selectedMapPlace?.placeId === place.placeId;
              return (
                <Marker
                  key={`${place.placeId}:${isSelected ? 'sel' : 'std'}`}
                  coordinate={{ latitude: place.lat, longitude: place.lng }}
                  zIndex={isSelected ? 100 : Math.max(1, 50 - place.rank)}
                  onPress={() => setSelectedMapPlace(place)}
                  tracksViewChanges={false}
                >
                  <View
                    style={[
                      styles.placePin,
                      isSelected && styles.placePinSelected,
                      place.rank === 1 && { backgroundColor: '#f59e0b' },
                    ]}
                  >
                    <Text style={styles.placePinText}>#{place.rank}</Text>
                  </View>
                </Marker>
              );
            })}
          </MapView>

          {/* Map Floating Preview Card */}
          {selectedMapPlace && (
            <View style={styles.mapCard}>
              <View style={styles.mapCardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.mapCardRank}>
                    #{selectedMapPlace.rank} • {selectedMapPlace.name}
                  </Text>
                  {Boolean(selectedMapPlace.address) && (
                    <Text style={styles.mapCardAddress} numberOfLines={1}>
                      {selectedMapPlace.address}
                    </Text>
                  )}
                </View>
                <TouchableOpacity
                  onPress={() => setSelectedMapPlace(null)}
                  style={styles.mapCardClose}
                >
                  <X size={16} color={colors.subtext} />
                </TouchableOpacity>
              </View>

              <View style={styles.mapCardMeta}>
                {selectedMapPlace.rating !== null && (
                  <View style={styles.metaRow}>
                    <Star size={13} color="#f59e0b" fill="#f59e0b" />
                    <Text style={styles.metaText}>{selectedMapPlace.rating}</Text>
                  </View>
                )}
                <View style={styles.metaRow}>
                  <Clock size={13} color={colors.primary} />
                  <Text style={styles.metaText}>
                    {t('fe2.recommendation.avg_prefix')}{' '}
                    {Math.round(selectedMapPlace.avgEtaSeconds / 60)} {t('fe2.common.min')}
                  </Text>
                </View>
                <View style={styles.metaRow}>
                  <Target size={13} color={colors.purple} />
                  <Text style={[styles.metaText, { color: colors.purple }]}>
                    {Math.round(selectedMapPlace.viewerFeature.memberUtility * 100)}%
                  </Text>
                </View>
              </View>

              <View style={styles.mapCardActions}>
                <TouchableOpacity
                  style={[styles.mapActionBtn, { backgroundColor: colors.primaryLight }]}
                  onPress={() => handleWhyPress(selectedMapPlace)}
                >
                  <Sparkles size={14} color={colors.primary} />
                  <Text style={[styles.mapActionBtnText, { color: colors.primary }]}>
                    {t('fe2.recommendation.why_button')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.mapActionBtn, { backgroundColor: colors.primary }]}
                  onPress={() => handlePlacePress(selectedMapPlace)}
                >
                  <Text style={[styles.mapActionBtnText, { color: '#fff' }]}>
                    {t('fe2.place_detail.screen_title')}
                  </Text>
                  <ChevronRight size={14} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      )}

      {/* Filter & Policy Bottom Sheet Modal */}
      <FilterSortModal
        visible={filterModalVisible}
        onClose={() => setFilterModalVisible(false)}
        sortBy={sortBy}
        onSelectSortBy={handleSelectSortBy}
        openingFilter={openingFilter}
        onSelectOpeningFilter={handleSelectOpeningFilter}
        weatherPolicy={weatherPolicy}
        onSelectWeatherPolicy={handleSelectWeatherPolicy}
        canEditWeatherPolicy={!hasServerData || effectiveIsOrganizer}
        weatherPolicyRequested={hasServerData ? weatherPolicyRequested : undefined}
        weatherPolicyEffective={hasServerData ? weatherPolicyEffective : undefined}
        showPendingWeatherHint={hasPendingWeatherPolicyChange}
        showCategoryMode={effectiveIsOrganizer}
        categoryMode={categoryMode}
        onSelectCategoryMode={setCategoryMode}
        selectedLegacyCategories={selectedLegacyCategories}
        onToggleLegacyCategory={toggleLegacyCategory}
        onReset={handleResetFilters}
      />

      {/* Travel Mode & Traffic Info Modal */}
      <TravelModeModal
        visible={travelModalVisible}
        onClose={() => setTravelModalVisible(false)}
        currentMode={myServerTravelMode}
        currentMaxTravelSeconds={myServerMaxTravelSeconds}
        canEdit={canEditTravelMode}
        lockedReasonText={!canEditTravelMode ? t('fe2.travel_mode.locked_notice') : undefined}
        isLoading={isLoadingMyTravelMode}
        isSaving={isSavingTravelMode}
        error={travelModeError}
        onSaveTravelPreference={handleSaveMyTravelPreference}
        routingPreference={effectiveRoutingPreference}
        requestedRoutingPreference={requestedRoutingPreference}
        hasRunData={Boolean(runId)}
      />

      {/* Reschedule Time Modal Sheet */}
      <RescheduleSheet
        visible={rescheduleSheetVisible}
        currentScheduledAt={currentSchedule.scheduledAt}
        currentVoteDeadlineAt={currentSchedule.voteDeadlineAt}
        currentInvitationDeadlineAt={meetupInvitationDeadlineAt}
        hasExistingOrRunningRun={currentSchedule.hasRun || currentSchedule.isRunningPreviousRun}
        showSimulationTools={!isRealMeetup && !hasServerData}
        deadlineConflict={currentSchedule.voteDeadlineConflict}
        serverError={currentSchedule.saveApiError}
        isSaving={currentSchedule.isSavingTime}
        onClose={() => setRescheduleSheetVisible(false)}
        onConfirmSave={handleSaveReschedule}
      />

      {/* Close Preference Collection Early Confirmation */}
      <ConfirmDialog
        visible={closeEarlyDialogVisible}
        title={t('scheduling.close_early.confirm_title')}
        message={t('scheduling.close_early.confirm_message')}
        confirmLabel={t('scheduling.close_early.confirm_btn')}
        cancelLabel={t('common.cancel')}
        onConfirm={handleClosePreferencesEarlyConfirm}
        onCancel={() => setCloseEarlyDialogVisible(false)}
      />

      {/* Reopen Preference Round Modal with optional new deadline */}
      <ReopenPreferenceRoundModal
        visible={reopenModalVisible}
        currentRound={preferenceRound}
        scheduledAt={currentSchedule.scheduledAt ?? activeMeetupDetail?.scheduledAt ?? null}
        hasExistingDeadline={Boolean(preferenceDeadlineAt)}
        isSubmitting={isReopeningPreferenceRound}
        serverError={apiError}
        onClose={() => setReopenModalVisible(false)}
        onConfirm={handleReopenModalConfirm}
      />

      {/* Start New Time Poll & Preference Collection Sheet */}
      <StartNewCollectionSheet
        visible={startNewSheetVisible}
        isSubmitting={isStartingNewCollection}
        serverError={apiError}
        onClose={() => setStartNewSheetVisible(false)}
        onSubmit={handleStartNewSubmit}
      />
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    roundBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderBottomWidth: 1,
    },
    roundActionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    staleReferenceStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderBottomWidth: 1,
    },
    staleReferenceText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '600',
    },
    waitingStateContainer: {
      flex: 1,
      padding: 20,
      justifyContent: 'center',
    },
    waitingStateCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      padding: 20,
      alignItems: 'center',
      gap: 10,
    },
    waitingIconCircle: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 2,
    },
    waitingStateAction: {
      width: '100%',
      marginTop: 6,
    },
    waitingStateTitle: {
      fontSize: 16,
      fontWeight: '700',
      textAlign: 'center',
    },
    waitingStateDesc: {
      fontSize: 13,
      lineHeight: 19,
      textAlign: 'center',
    },
    rerunBtn: {
      width: '100%',
      minHeight: 40,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 8,
      borderRadius: radius.sm,
      marginTop: 2,
    },
    rerunBtnText: {
      color: '#fff',
      fontSize: 12,
      fontWeight: '700',
    },
    alertBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderBottomWidth: 1,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    alertBannerText: {
      flexShrink: 1,
      fontSize: 12,
      lineHeight: 17,
      fontWeight: '600',
    },
    missingBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: c.warningLight,
      borderBottomWidth: 1,
      borderBottomColor: c.warning,
      paddingHorizontal: 16,
      paddingVertical: 7,
    },
    missingText: { flexShrink: 1, fontSize: 12, color: c.warning },
    controlBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 6,
      gap: 12,
    },
    segmentContainer: {
      flexDirection: 'row',
      backgroundColor: c.surfaceAlt,
      borderRadius: radius.md,
      padding: 3,
      borderWidth: 1,
      borderColor: c.border,
    },
    segmentBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: radius.sm,
    },
    segmentBtnActive: {
      backgroundColor: c.surface,
      elevation: 2,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.15,
      shadowRadius: 2,
    },
    segmentText: {
      fontSize: 13,
      color: c.subtext,
      fontWeight: '500',
    },
    filterSortTrigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radius.md,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    filterSortTriggerText: {
      fontSize: 13,
      fontWeight: '600',
      color: c.text,
    },
    activeDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: c.primary,
    },
    summaryBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingBottom: 8,
      gap: 8,
    },
    pillRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
      flex: 1,
    },
    activePill: {
      backgroundColor: c.primaryLight,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 12,
    },
    activePillText: {
      fontSize: 11,
      fontWeight: '600',
      color: c.primary,
    },
    resultCount: { fontSize: 12, color: c.placeholder },
    pendingPolicyBanner: {
      paddingHorizontal: 16,
      paddingBottom: 10,
      gap: 8,
    },
    listContent: { paddingBottom: 24 },
    listItemWrap: { paddingHorizontal: 16 },
    paddedSection: { paddingHorizontal: 16, gap: 12 },
    skeletonScreen: { padding: 16, gap: 12 },
    skeletonHeaderCard: { borderRadius: 14, padding: 16, gap: 8 },
    emptyState: { paddingVertical: 48, paddingHorizontal: 16, alignItems: 'center' },
    emptyText: {
      textAlign: 'center',
      color: c.placeholder,
      fontSize: 14,
      lineHeight: 22,
    },
    mapContainer: { flex: 1 },
    mapNoticeBanner: {
      paddingHorizontal: 16,
      paddingVertical: 7,
      borderBottomWidth: 1,
    },
    mapNoticeText: {
      fontSize: 12,
      fontWeight: '500',
    },
    map: { flex: 1 },
    memberPin: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: c.purple,
      borderWidth: 2,
      borderColor: '#fff',
      justifyContent: 'center',
      alignItems: 'center',
      elevation: 4,
    },
    memberPinText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 13,
    },
    placePin: {
      backgroundColor: c.primary,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: '#fff',
      elevation: 4,
    },
    placePinSelected: {
      borderColor: '#f59e0b',
      borderWidth: 3,
      transform: [{ scale: 1.15 }],
    },
    placePinText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 12,
    },
    mapCard: {
      position: 'absolute',
      bottom: 20,
      left: 16,
      right: 16,
      backgroundColor: c.surface,
      borderRadius: radius.lg,
      padding: 14,
      elevation: 6,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.25,
      shadowRadius: 5,
      borderWidth: 1,
      borderColor: c.border,
      gap: 10,
    },
    mapCardHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 8,
    },
    mapCardRank: {
      fontSize: 15,
      fontWeight: '700',
      color: c.text,
    },
    mapCardAddress: {
      fontSize: 12,
      color: c.placeholder,
      marginTop: 2,
    },
    mapCardClose: {
      padding: 4,
    },
    mapCardMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    metaText: {
      fontSize: 12,
      fontWeight: '600',
      color: c.subtext,
    },
    mapCardActions: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 2,
    },
    mapActionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 9,
      borderRadius: radius.md,
    },
    mapActionBtnText: {
      fontSize: 13,
      fontWeight: '700',
    },
  });
