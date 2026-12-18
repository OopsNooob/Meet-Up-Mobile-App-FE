import { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  Alert,
  RefreshControl,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import {
  Sparkles,
  CheckCircle2,
  Navigation,
  Heart,
  MapPinCheck,
  Lock,
  Vote,
  Phone,
  Globe,
  RefreshCw,
  Star,
  ExternalLink,
  Bike,
  CalendarClock,
  Car,
  Clock,
  CloudOff,
  CloudRain,
  CloudSun,
  House,
  Info,
  Route,
  ShieldCheck,
  Target,
  TrafficCone,
  Trees,
} from 'lucide-react-native';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { Badge } from '@/components/common/Badge';
import { InlineAlert } from '@/components/common/InlineAlert';
import { PaginationFooter } from '@/components/common/PaginationFooter';
import { ErrorState } from '@/components/common/StateViews';
import {
  PlaceDetailSkeleton,
  ReviewItemSkeleton,
  SkeletonBox,
} from '@/components/common/Skeleton';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { routes } from '@/constants/routes';
import { VOTABLE_MEETUP_STATUSES } from '@/constants/meetup';
import { useAuthStore } from '@/store/useAuthStore';
import { useProfileStore } from '@/store/useProfileStore';
import { useToast } from '@/components/common/Toast';
import { resolveActivityTagLabel } from '@/utils/preferences';
import { toVoteError } from '@/services/meetupVoteService';
import { isGooglePlaceIdFormat } from '@/services/placeSearchService';
import {
  getApiErrorText,
} from '@/utils/apiError';
import { localizeWeekdayDescriptions } from '@/utils/openingHours';
import {
  formatMeetupDateTime,
  formatMeetupTime,
  getMeetupErrorMessage,
} from '@/utils/meetup';
import {
  formatOpeningPeriods,
  getBusinessStatusInfo,
  getPriceLevelLabel,
  toSafeExternalUrl,
  toSafePhoneUri,
} from '@/utils/placeDetails';
import {
  deriveScheduleLifecycleState,
  useSchedulingStore,
} from '@/store/useSchedulingStore';
import {
  selectComputedRecommendations,
  useRecommendationStore,
} from '@/store/useRecommendationStore';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function PlaceDetailScreen() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  /** Chừa chỗ cho thanh điều hướng hệ thống (Android 3 nút / gesture bar, iPhone home indicator) */
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const catalogTags = useProfileStore((s) => s.tags);
  const { placeId } = useLocalSearchParams<{ placeId: string }>();

  const storeState = useRecommendationStore();
  const {
    runId,
    activeMeetupId,
    activeMeetupDetail,
    scheduledAtSnapshot,
    apiError,
    hasServerData,
    contextStatus,
    weatherPolicy,
    weatherPolicyEffective,
    effectiveRoutingPreference,
    votedCandidateKey,
    finalizedCandidateKey,
    favoriteCandidateKeys,
    placeDetailsRunId,
    isPlaceDetailsLoading,
    placeDetailsError,
    clearApiError,
    loadRecommendationsForMeetup,
    loadPlaceDetailsForRun,
    hydrateMissingPlaceDetailsFromDirectory,
    castVoteOnServer,
    finalizeOnServer,
    toggleFavoriteOnServer,
    sendFeedbackToServer,
    toggleVotePlace,
    finalizePlace,
    toggleFavoritePlace,
    recordFeedbackEvent,
  } = storeState;

  const { places } = useMemo(
    () => selectComputedRecommendations(storeState),
    [storeState]
  );

  const place = useMemo(
    () =>
      places.find(
        (p) =>
          p.placeId === placeId ||
          p.recommendationPlaceId === placeId ||
          p.providerPlaceId === placeId
      ) ?? places[0],
    [places, placeId]
  );

  useEffect(() => {
    clearApiError();
    return () => clearApiError();
  }, [clearApiError]);

  const isLoading = storeState.isApiLoading;
  const [isRefreshing, setIsRefreshing] = useState(false);
  /** Mốc thời gian mở màn — so với hạn vote (render phải thuần, không gọi Date.now trực tiếp) */
  const [openedAt] = useState(() => Date.now());
  const [finalizeDialogVisible, setFinalizeDialogVisible] = useState(false);

  const allReviews = useMemo(
    () => [
      {
        id: 'r1',
        author: t('fe2.place_detail.review_1_author'),
        time: t('fe2.place_detail.review_1_time'),
        text: t('fe2.place_detail.review_1_text'),
        stars: 5,
      },
      {
        id: 'r2',
        author: t('fe2.place_detail.review_2_author'),
        time: t('fe2.place_detail.review_2_time'),
        text: t('fe2.place_detail.review_2_text'),
        stars: 5,
      },
      {
        id: 'r3',
        author: t('fe2.place_detail.review_3_author'),
        time: t('fe2.place_detail.review_3_time'),
        text: t('fe2.place_detail.review_3_text'),
        stars: 4,
      },
      {
        id: 'r4',
        author: t('fe2.place_detail.review_4_author'),
        time: t('fe2.place_detail.review_4_time'),
        text: t('fe2.place_detail.review_4_text'),
        stars: 5,
      },
      {
        id: 'r5',
        author: t('fe2.place_detail.review_5_author'),
        time: t('fe2.place_detail.review_5_time'),
        text: t('fe2.place_detail.review_5_text'),
        stars: 5,
      },
    ],
    [t]
  );

  const {
    visibleItems: visibleReviews,
    hasMore: hasMoreReviews,
    isLoadingMore: isLoadingMoreReviews,
    loadMore: handleLoadMoreReviews,
    reset: resetReviews,
  } = useClientPagination(allReviews, {
    initialCount: 2,
    pageSize: 2,
    delayMs: 250,
    resetKey: placeId,
  });

  const handleRefresh = useSinglePress(async () => {
    setIsRefreshing(true);
    if (activeMeetupId) {
      const ok = await loadRecommendationsForMeetup(activeMeetupId);
      if (ok) {
        await loadPlaceDetailsForRun(activeMeetupId, undefined, true);
      }
    }
    resetReviews();
    setIsRefreshing(false);
  }, 800);

  useEffect(() => {
    if (
      hasServerData &&
      activeMeetupId &&
      runId &&
      placeDetailsRunId !== runId &&
      !isPlaceDetailsLoading &&
      !placeDetailsError
    ) {
      void loadPlaceDetailsForRun(activeMeetupId, runId);
    }
  }, [
    hasServerData,
    activeMeetupId,
    runId,
    placeDetailsRunId,
    isPlaceDetailsLoading,
    placeDetailsError,
    loadPlaceDetailsForRun,
  ]);

  useEffect(() => {
    if (
      hasServerData &&
      place &&
      isGooglePlaceIdFormat(place.providerPlaceId) &&
      (!place.address?.trim() ||
        (place.opening.openNow === null && !place.weekdayDescriptions?.length))
    ) {
      void hydrateMissingPlaceDetailsFromDirectory([place]);
    }
  }, [hasServerData, place, hydrateMissingPlaceDetailsFromDirectory]);

  const handleRetryPlaceDetails = useSinglePress(async () => {
    if (activeMeetupId && runId) {
      await loadPlaceDetailsForRun(activeMeetupId, runId, true);
    }
  }, 600);

  const scheduleRecord = useSchedulingStore((s) =>
    activeMeetupId ? s.byMeetupId[activeMeetupId] : undefined
  );
  const scheduleLifecycle = scheduleRecord ? deriveScheduleLifecycleState(scheduleRecord) : null;
  const isStaleFromSchedule =
    scheduleLifecycle === 'run_stale' || scheduleLifecycle === 'run_in_progress';
  const isStale = contextStatus === 'STALE_CONTEXT' || isStaleFromSchedule;
  // FE-12: meetup đã chốt/hủy/kết thúc → khóa vote/chốt; chỉ người tạo được chốt (chế độ demo không có server giữ nguyên)
  const myUserId = useAuthStore((s) => s.user?.id ?? null);
  const meetupStatus = storeState.activeMeetupDetail?.status;
  const meetupLocked = !!meetupStatus && !VOTABLE_MEETUP_STATUSES.includes(meetupStatus);
  const isOrganizer =
    scheduleRecord?.roleOverride === 'host'
      ? true
      : scheduleRecord?.roleOverride === 'member'
        ? false
        : !hasServerData ||
          Boolean(
            storeState.activeMeetupDetail?.organizerId &&
              myUserId &&
              storeState.activeMeetupDetail.organizerId.toLowerCase() === myUserId.toLowerCase()
          );
  const isAnyFinalized = finalizedCandidateKey !== null || meetupLocked;
  const hasValidVotePlaceId =
    !hasServerData ||
    Boolean(
      (place?.recommendationPlaceId && UUID_REGEX.test(place.recommendationPlaceId)) ||
        (place?.placeId && UUID_REGEX.test(place.placeId))
    );
  const isScheduleRevisionOrCycleMismatch =
    hasServerData &&
    ((storeState.runScheduleRevisionSnapshot !== null &&
      storeState.runScheduleRevisionSnapshot !== storeState.scheduleRevision) ||
      (storeState.runCollectionCycleSnapshot !== null &&
        storeState.runCollectionCycleSnapshot !== storeState.collectionCycle));
  const isLegacyOrInactiveRun =
    hasServerData &&
    (storeState.runStatus !== 'COMPLETED' ||
      storeState.runPreferenceRound === null ||
      isScheduleRevisionOrCycleMismatch ||
      (Boolean(storeState.activeRecommendationRunId) &&
        storeState.runId !== storeState.activeRecommendationRunId));
  const voteDeadline =
    scheduleRecord?.voteDeadlineAt !== undefined
      ? scheduleRecord.voteDeadlineAt
      : storeState.activeMeetupDetail?.voteDeadlineAt;
  const voteDeadlinePassed = !!voteDeadline && new Date(voteDeadline).getTime() <= openedAt;
  const voteClosed =
    isStale || isAnyFinalized || voteDeadlinePassed || isLegacyOrInactiveRun || !hasValidVotePlaceId;
  // Chưa có mã bình chọn hợp lệ (recommendationPlaceId) → ghi rõ trên nút thay vì chỉ khóa
  const voteUnavailable = hasServerData && !hasValidVotePlaceId;

  /** Vote/chốt lỗi: báo lý do rõ ràng; meetup vừa đổi trạng thái (409) → tải lại để khóa đúng */
  const handleActionError = (kind: 'vote' | 'finalize') => {
    const error = toVoteError(useRecommendationStore.getState().apiError, kind);
    toast.show(getMeetupErrorMessage(t, error), { tone: 'danger' });
    if (activeMeetupId && (error.meetupCode === 'vote_closed' || error.meetupCode === 'meetup_not_found')) {
      void loadRecommendationsForMeetup(activeMeetupId);
    }
  };

  const handleVote = useSinglePress(async () => {
    // Backend không có API bỏ phiếu → đã vote nơi này thì không làm gì; vote nơi khác = đổi phiếu
    if (!place || voteClosed || voteUnavailable || votedCandidateKey === place.canonicalCandidateKey) return;
    if (hasServerData && activeMeetupId) {
      const ok = await castVoteOnServer(activeMeetupId, place.canonicalCandidateKey, place.rank);
      if (!ok) handleActionError('vote');
    } else {
      toggleVotePlace(place.canonicalCandidateKey, place.rank);
    }
  }, 350);

  const handleOpenExplanation = useSinglePress(() => {
    if (!place) return;
    router.push(routes.placeExplanation(place.placeId, place.name));
  }, 600);

  const handleOpenFinalizeDialog = useSinglePress(() => {
    if (!place || isStale || isAnyFinalized || isLegacyOrInactiveRun || !isOrganizer) return;
    setFinalizeDialogVisible(true);
  }, 500);

  const handleConfirmFinalize = useSinglePress(async () => {
    if (!place) return;
    setFinalizeDialogVisible(false);
    if (hasServerData && activeMeetupId) {
      const ok = await finalizeOnServer(activeMeetupId, place.canonicalCandidateKey, place.rank);
      if (!ok) handleActionError('finalize');
    } else {
      finalizePlace(place.canonicalCandidateKey, place.rank);
    }
  }, 500);

  const handleFavorite = useSinglePress(async () => {
    if (!place) return;
    if (hasServerData) {
      await toggleFavoriteOnServer(place.canonicalCandidateKey, place.rank);
    } else {
      toggleFavoritePlace(place.canonicalCandidateKey, place.rank);
    }
  }, 350);

  const safePhoneUri = toSafePhoneUri(place?.nationalPhoneNumber);
  const safeWebsiteUri = toSafeExternalUrl(place?.websiteUri);
  const safeGoogleMapsUri = toSafeExternalUrl(place?.googleMapsUri);

  const handleCallPlace = useSinglePress(() => {
    if (!safePhoneUri) return;
    Linking.openURL(safePhoneUri).catch(() => {
      Alert.alert(t('fe2.common.error'), t('place_details.call_error'));
    });
  }, 600);

  const handleOpenWebsite = useSinglePress(() => {
    if (!safeWebsiteUri) return;
    Linking.openURL(safeWebsiteUri).catch(() => {
      Alert.alert(t('fe2.common.error'), t('place_details.website_open_error'));
    });
  }, 600);

  const handleOpenNavigation = useSinglePress(() => {
    if (!place) return;
    if (hasServerData && activeMeetupId) {
      void sendFeedbackToServer(
        activeMeetupId,
        'NAVIGATION_OPENED',
        place.canonicalCandidateKey,
        place.rank
      );
    } else {
      recordFeedbackEvent('NavigationOpened', place.canonicalCandidateKey, place.rank);
    }
    const queryText = place.address?.trim()
      ? `${place.name}, ${place.address}`
      : place.name;
    const isGoogleProvider =
      place.provider === 'google' || place.canonicalCandidateKey.startsWith('google:');
    const hasRealGooglePlaceId =
      hasServerData &&
      isGoogleProvider &&
      Boolean(place.providerPlaceId?.trim()) &&
      !place.providerPlaceId.startsWith('ChIJ_p');
    const url =
      safeGoogleMapsUri ??
      (hasRealGooglePlaceId
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}&query_place_id=${encodeURIComponent(place.providerPlaceId)}`
        : queryText.trim()
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`
          : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.lat},${place.lng}`)}`);
    Linking.openURL(url).catch(() => {
      Alert.alert(t('fe2.common.error'), t('fe2.common.maps_open_error'));
    });
  }, 800);

  const scheduledTimeLabel = useMemo(() => {
    const rawScheduledAt =
      scheduleRecord?.scheduledAt ?? activeMeetupDetail?.scheduledAt ?? scheduledAtSnapshot;
    if (!rawScheduledAt) return '19:00';
    const parsed = new Date(rawScheduledAt);
    if (Number.isNaN(parsed.getTime())) return '19:00';
    return formatMeetupTime(parsed, i18n.language);
  }, [scheduleRecord?.scheduledAt, activeMeetupDetail?.scheduledAt, scheduledAtSnapshot, i18n.language]);

  const previousRunScheduledLabel = useMemo(() => {
    const rawPrev = scheduleRecord?.previousRunScheduledAt ?? scheduledAtSnapshot;
    if (!rawPrev) return '';
    return formatMeetupDateTime(rawPrev, i18n.language);
  }, [scheduleRecord?.previousRunScheduledAt, scheduledAtSnapshot, i18n.language]);

  const openingHoursKeys = place?.opening.hoursKeys;
  const openingHours = useMemo(
    () => (openingHoursKeys ?? []).map((key) => t(key)),
    [openingHoursKeys, t]
  );

  const liveOpeningHoursLines = useMemo(
    () => formatOpeningPeriods(place?.liveOpeningHours, t),
    [place?.liveOpeningHours, t]
  );

  const apiErrorText = useMemo(
    () => (apiError ? getApiErrorText(t, apiError) : null),
    [apiError, t]
  );

  const placeDetailsErrorText = useMemo(
    () => (placeDetailsError ? getApiErrorText(t, placeDetailsError) : null),
    [placeDetailsError, t]
  );

  if (!place && isLoading) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <PlaceDetailSkeleton />
      </ScrollView>
    );
  }

  if (!place) {
    return (
      <View style={styles.container}>
        <ErrorState
          error={apiError ?? undefined}
          title={apiErrorText?.title}
          message={apiErrorText?.description}
          onRetry={activeMeetupId ? handleRefresh : undefined}
        />
      </View>
    );
  }

  const priceLabel = getPriceLevelLabel(place.priceLevel, t);
  const businessStatusInfo = getBusinessStatusInfo(place.businessStatus, t);
  const hasAnyLiveDetails = Boolean(
    place.primaryTypeDisplayName ||
      priceLabel ||
      businessStatusInfo ||
      safePhoneUri ||
      safeWebsiteUri
  );
  const weekdayHoursFallback = localizeWeekdayDescriptions(place?.weekdayDescriptions, t);
  const displayedHoursLines =
    liveOpeningHoursLines.length > 0
      ? liveOpeningHoursLines
      : weekdayHoursFallback.length > 0
        ? weekdayHoursFallback
        : openingHours;

  const isVoted = votedCandidateKey === place.canonicalCandidateKey;
  const isFinalized = finalizedCandidateKey === place.canonicalCandidateKey;
  const isFavorite = favoriteCandidateKeys.includes(place.canonicalCandidateKey);
  const avgEtaMin = Math.round(place.avgEtaSeconds / 60);
  const maxEtaMin = Math.round(place.maxEtaSeconds / 60);
  const closingMins =
    place.opening.secondsUntilClose !== null
      ? Math.round(place.opening.secondsUntilClose / 60)
      : null;

  const utilityRows = [
    {
      label: t('fe2.place_detail.utility_travel'),
      value: place.viewerFeature.travelUtility,
      color: colors.primary,
    },
    {
      label: t('fe2.place_detail.utility_preference'),
      value: place.viewerFeature.preferenceUtility,
      color: colors.purple,
    },
    {
      label: t('fe2.place_detail.utility_quality'),
      value: place.viewerFeature.placeQualityUtility,
      color: colors.warning,
    },
    {
      label: t('fe2.place_detail.utility_total'),
      value: place.viewerFeature.memberUtility,
      color: colors.success,
    },
  ];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingBottom: styles.content.paddingBottom + insets.bottom }]}
      // Không tự tải thêm nhận xét khi cuộn: danh sách nằm GIỮA trang (trên nút vote/chốt) → chèn thêm làm
      // nội dung nhảy liên tục khi người dùng cuộn xuống bấm vote. Tải thêm bằng nút "Xem thêm".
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
      {isLoading ? (
        <PlaceDetailSkeleton />
      ) : (
        <>
          {apiError && apiErrorText && (
            <InlineAlert
              tone="danger"
              title={apiErrorText.title}
              message={apiErrorText.description}
            />
          )}
          <View style={styles.titleRow}>
            <Text style={styles.rankBadge}>#{place.rank}</Text>
            <Text style={styles.name}>{place.name}</Text>
          </View>
          {place.address ? <Text style={styles.address}>{place.address}</Text> : null}

          {/* Live Google Places Info, Price Level, Business Status & Contact */}
          {hasServerData && isPlaceDetailsLoading && !hasAnyLiveDetails ? (
            <View style={styles.card}>
              <SkeletonBox width={150} height={14} borderRadius={4} />
              <View style={styles.badgeRow}>
                <SkeletonBox width={90} height={24} borderRadius={12} />
                <SkeletonBox width={110} height={24} borderRadius={12} />
                <SkeletonBox width={95} height={24} borderRadius={12} />
              </View>
              <View style={styles.contactRow}>
                <SkeletonBox width={120} height={34} borderRadius={10} />
                <SkeletonBox width={110} height={34} borderRadius={10} />
              </View>
            </View>
          ) : hasServerData && placeDetailsError && placeDetailsErrorText && !hasAnyLiveDetails ? (
            <View style={{ gap: 8 }}>
              <InlineAlert
                tone="warning"
                title={placeDetailsErrorText.title}
                message={placeDetailsErrorText.description}
              />
              <TouchableOpacity
                style={[
                  styles.contactBtn,
                  { backgroundColor: colors.surface, borderColor: colors.border, alignSelf: 'flex-start' },
                ]}
                onPress={handleRetryPlaceDetails}
              >
                <RefreshCw size={14} color={colors.primary} />
                <Text style={[styles.contactBtnText, { color: colors.primary }]}>
                  {t('place_details.retry_details')}
                </Text>
              </TouchableOpacity>
            </View>
          ) : hasAnyLiveDetails ? (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>{t('place_details.info_section')}</Text>
              {(place.primaryTypeDisplayName || priceLabel || businessStatusInfo) && (
                <View style={styles.badgeRow}>
                  {place.primaryTypeDisplayName ? (
                    <Badge label={place.primaryTypeDisplayName} tone="info" />
                  ) : null}
                  {priceLabel ? <Badge label={priceLabel} tone="neutral" /> : null}
                  {businessStatusInfo ? (
                    <Badge label={businessStatusInfo.label} tone={businessStatusInfo.tone} />
                  ) : null}
                </View>
              )}
              {(safePhoneUri || safeWebsiteUri) && (
                <View style={styles.contactRow}>
                  {safePhoneUri && place.nationalPhoneNumber ? (
                    <TouchableOpacity
                      style={[
                        styles.contactBtn,
                        { backgroundColor: colors.successLight, borderColor: colors.success },
                      ]}
                      onPress={handleCallPlace}
                    >
                      <Phone size={15} color={colors.success} />
                      <Text style={[styles.contactBtnText, { color: colors.success }]}>
                        {place.nationalPhoneNumber}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {safeWebsiteUri ? (
                    <TouchableOpacity
                      style={[
                        styles.contactBtn,
                        { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                      ]}
                      onPress={handleOpenWebsite}
                    >
                      <Globe size={15} color={colors.primary} />
                      <Text style={[styles.contactBtnText, { color: colors.primary }]}>
                        {t('place_details.website_label')}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </View>
          ) : null}

          {/* Scheduled Opening Hours & Closing Soon Alert */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>
              {t('fe2.place_detail.opening_hours_section')}
            </Text>

            <Text style={styles.subMeta}>
              {t('fe2.place_detail.scheduled_check_label')}{' '}
              <Text style={{ fontWeight: '700', color: colors.text }}>
                {scheduledTimeLabel}
              </Text>
            </Text>

            <View style={styles.badgeRow}>
              {place.opening.statusAtScheduled === 'OPEN' && (
                <Badge
                  label={t('fe2.recommendation.open_at_scheduled', { time: scheduledTimeLabel })}
                  tone="success"
                  icon={Clock}
                />
              )}
              {place.opening.statusAtScheduled === 'CLOSED' && (
                <Badge
                  label={t('fe2.recommendation.closed_at_scheduled', { time: scheduledTimeLabel })}
                  tone="danger"
                  icon={Clock}
                />
              )}
              {place.opening.statusAtScheduled === 'UNKNOWN' && (
                <Badge label={t('fe2.recommendation.unknown_at_scheduled')} tone="neutral" icon={Clock} />
              )}
              {place.opening.fallbackToRegularHours && (
                <Badge label={t('fe2.recommendation.regular_hours_badge')} tone="info" icon={CalendarClock} />
              )}
            </View>

            {place.opening.closingStatus === 'CLOSING_SOON' &&
              place.opening.nextClosingAt && (
                <InlineAlert
                  tone="warning"
                  icon={Clock}
                  title={t('fe2.place_detail.closing_soon_alert_title')}
                  message={t('fe2.place_detail.closing_soon_alert_body', {
                    closeTime: formatMeetupTime(
                      new Date(place.opening.nextClosingAt),
                      i18n.language,
                      place.opening.nextClosingAt
                    ),
                    mins: closingMins ?? 45,
                    scheduledTime: scheduledTimeLabel,
                  })}
                />
              )}

            {displayedHoursLines.length > 0 ? (
              <View style={{ gap: 4 }}>
                {(liveOpeningHoursLines.length > 0 || weekdayHoursFallback.length > 0) && (
                  <Text style={styles.subMeta}>{t('place_details.weekly_hours_label')}</Text>
                )}
                {displayedHoursLines.map((h, i) => (
                  <Text key={i} style={styles.hoursText}>
                    • {h}
                  </Text>
                ))}
              </View>
            ) : place.opening.statusAtScheduled === 'UNKNOWN' ? (
              <Text style={styles.noDataHint}>{t('fe2.place_detail.no_data_hint')}</Text>
            ) : null}

            {place.opening.fallbackToRegularHours && (
              <View style={styles.iconNoteRow}>
                <CalendarClock size={14} color={colors.info} />
                <Text style={[styles.noDataHint, styles.iconNoteText, { color: colors.info }]}>
                  {t('fe2.place_detail.regular_hours_hint')}
                </Text>
              </View>
            )}
          </View>

          {/* Weather & Outdoor Exposure Card */}
          {((hasServerData ? weatherPolicyEffective : weatherPolicy) !== 'OFF' ||
            place.weather.weatherWarning?.code === 'POSSIBLE_RAIN') && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>
                {t('fe2.place_detail.weather_section')}
              </Text>
              <View style={styles.badgeRow}>
                {place.weather.outdoorExposure !== 'UNKNOWN' &&
                  (place.weather.outdoorExposure === 'OUTDOOR' ? (
                    <Badge label={t('fe2.recommendation.outdoor_badge')} tone="info" icon={Trees} />
                  ) : (
                    <Badge label={t('fe2.recommendation.indoor_badge')} tone="neutral" icon={House} />
                  ))}

                {place.weather.dataStatus === 'AVAILABLE' &&
                  place.weather.temperatureCelsius !== null && (
                    <Badge
                      label={t('fe2.recommendation.weather_ok_badge', {
                        temp: place.weather.temperatureCelsius,
                        prob: place.weather.precipitationProbabilityPct ?? 0,
                      })}
                      tone="neutral"
                      icon={CloudSun}
                    />
                  )}
              </View>

              {place.weather.weatherWarning?.code === 'POSSIBLE_RAIN' ? (
                <InlineAlert
                  tone="danger"
                  icon={CloudRain}
                  title={(() => {
                    const sDate = new Date(place.weather.weatherWarning.forecastWindow.startsAt);
                    const eDate = new Date(place.weather.weatherWarning.forecastWindow.endsAt);
                    const valid = !Number.isNaN(sDate.getTime()) && !Number.isNaN(eDate.getTime());
                    if (!valid) return t('fe2.place_detail.possible_rain_box_no_window');
                    const windowText = `${formatMeetupTime(sDate, i18n.language)}–${formatMeetupTime(eDate, i18n.language)}`;
                    return t('fe2.place_detail.possible_rain_box', { window: windowText });
                  })()}
                />
              ) : place.weather.hasWeatherWarning ? (
                <InlineAlert
                  tone="danger"
                  icon={CloudRain}
                  title={t('fe2.place_detail.weather_warning_box', {
                    prob: place.weather.precipitationProbabilityPct ?? 80,
                    wind: place.weather.windSpeedKmh ?? 25,
                  })}
                />
              ) : (
                (() => {
                  const note =
                    place.weather.dataStatus === 'UNAVAILABLE'
                      ? { Icon: CloudOff, text: t('fe2.place_detail.weather_unavailable_box') }
                      : place.weather.dataStatus === 'OUT_OF_RANGE'
                        ? { Icon: CloudOff, text: t('fe2.place_detail.weather_out_of_range_box') }
                        : place.weather.outdoorExposure === 'INDOOR'
                          ? { Icon: ShieldCheck, text: t('fe2.place_detail.weather_safe_box') }
                          : { Icon: Info, text: t('fe2.place_detail.weather_neutral_box') };
                  return (
                    <View style={styles.iconNoteRow}>
                      <note.Icon size={14} color={colors.subtext} />
                      <Text style={[styles.hoursText, styles.iconNoteText]}>{note.text}</Text>
                    </View>
                  );
                })()
              )}
            </View>
          )}

          {/* Personal Fit Breakdown */}
          <View
            style={[
              styles.card,
              { borderColor: colors.purple, borderWidth: 1 },
            ]}
          >
            <View style={styles.iconNoteRow}>
              <Target size={16} color={colors.purple} />
              <Text style={[styles.sectionTitle, { color: colors.purple }]}>
                {t('fe2.place_detail.viewer_section_title')}
              </Text>
            </View>

            {utilityRows.map((row, idx) => {
              const pct = Math.round(row.value * 100);
              return (
                <View key={idx} style={styles.utilityRow}>
                  <View style={styles.utilityLabelRow}>
                    <Text style={styles.utilityLabel}>{row.label}</Text>
                    <Text style={[styles.utilityPct, { color: row.color }]}>{pct}%</Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${pct}%`, backgroundColor: row.color },
                      ]}
                    />
                  </View>
                </View>
              );
            })}

            {place.viewerFeature.matchedTags.length > 0 && (
              <View style={{ marginTop: 4, gap: 6 }}>
                <Text style={styles.subMeta}>
                  {t('fe2.place_detail.matched_tags_label')}
                </Text>
                <View style={styles.badgeRow}>
                  {place.viewerFeature.matchedTags.map((tag) => {
                    const isAvoid = tag.level === 'avoid';
                    const isHigh = tag.level === 'high';
                    return (
                      <View
                        key={tag.tagCode}
                        style={[
                          styles.badge,
                          {
                            backgroundColor: isAvoid
                              ? colors.dangerLight
                              : isHigh
                                ? colors.successLight
                                : colors.surfaceAlt,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            {
                              color: isAvoid
                                ? colors.danger
                                : isHigh
                                  ? colors.success
                                  : colors.subtext,
                            },
                          ]}
                        >
                          {t(`preference.level.${tag.level}`)}:{' '}
                          {resolveActivityTagLabel(tag.tagCode, t, catalogTags)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            <View style={styles.iconNoteRow}>
              <Lock size={12} color={colors.placeholder} />
              <Text style={[styles.privacyNote, styles.iconNoteText]}>
                {t('fe2.place_detail.viewer_privacy_note')}
              </Text>
            </View>
          </View>

          {/* ETA, Travel Mode & Traffic */}
          <View style={styles.card}>
            <View style={styles.sectionTopRow}>
              <Text style={styles.sectionTitle}>{t('fe2.place_detail.eta_section_estimated')}</Text>
              {effectiveRoutingPreference === 'TRAFFIC_AWARE' ? (
                <Badge label={t('fe2.recommendation.traffic_aware_badge')} tone="success" icon={TrafficCone} />
              ) : (
                <Badge label={t('fe2.recommendation.traffic_unaware_badge')} tone="warning" icon={Route} />
              )}
            </View>

            <View style={styles.etaSummary}>
              <View style={styles.etaBox}>
                <Text style={styles.etaLabel}>{t('fe2.common.avg_eta')}</Text>
                <Text style={styles.etaValue}>
                  {avgEtaMin} {t('fe2.common.min')}
                </Text>
              </View>
              <View
                style={[
                  styles.etaBox,
                  {
                    backgroundColor: colors.primaryLight,
                    borderWidth: 1,
                    borderColor: colors.primary,
                  },
                ]}
              >
                <Text style={styles.etaLabel}>{t('fe2.common.max_eta')}</Text>
                <Text style={styles.etaValue}>
                  {maxEtaMin} {t('fe2.common.min')}
                </Text>
              </View>
            </View>

            {place.memberEtas.map((m) => {
              const etaMin = Math.round(m.etaSeconds / 60);
              const staticMin = Math.round(m.staticDurationSeconds / 60);
              const hasTravelMode = m.travelMode === 'DRIVE' || m.travelMode === 'TWO_WHEELER';
              const deltaMin =
                hasTravelMode && effectiveRoutingPreference === 'TRAFFIC_AWARE'
                  ? Math.max(0, etaMin - staticMin)
                  : 0;
              const ModeIcon = m.travelMode === 'DRIVE' ? Car : Bike;
              const modeLabel =
                m.travelMode === 'DRIVE'
                  ? t('fe2.recommendation.travel_mode_drive')
                  : t('fe2.recommendation.travel_mode_two_wheeler');

              return (
                <View key={m.participantId} style={styles.memberRow}>
                  <View style={[styles.iconNoteRow, styles.iconNoteText]}>
                    {hasTravelMode && <ModeIcon size={14} color={colors.subtext} />}
                    <Text style={styles.memberName}>
                      {m.name === 'Bạn' ? t('fe2.common.you') : m.name}
                      {hasTravelMode ? ` • ${modeLabel}` : ''}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {deltaMin > 0 && (
                      <Text style={{ fontSize: 11, color: colors.warning, fontWeight: '600' }}>
                        {t('fe2.recommendation.traffic_delta', { mins: deltaMin })}
                      </Text>
                    )}
                    <Text style={[styles.memberEta, { color: colors.primary }]}>
                      {etaMin} {t('fe2.common.min')}
                    </Text>
                  </View>
                </View>
              );
            })}

            <View style={styles.iconNoteRow}>
              <Info size={14} color={colors.placeholder} />
              <Text style={[styles.noDataHint, styles.iconNoteText]}>
                {t('fe2.place_detail.no_departure_note')}
              </Text>
            </View>
          </View>

          {/* Rating & Community Reviews */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t('fe2.place_detail.rating_section')}</Text>
            {place.rating !== null ? (
              <View style={styles.ratingRow}>
                <Text style={styles.ratingNumber}>{place.rating.toFixed(1)}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                  {[1, 2, 3, 4, 5].map((starIdx) => {
                    const filled = starIdx <= Math.round(place.rating ?? 0);
                    return (
                      <Star
                        key={starIdx}
                        size={16}
                        color={filled ? '#f59e0b' : colors.border}
                        fill={filled ? '#f59e0b' : 'transparent'}
                      />
                    );
                  })}
                </View>
                <Text style={styles.reviewCount}>
                  {t('fe2.place_detail.reviews_count', {
                    count: (place.userRatingCount ?? 0).toLocaleString(),
                  })}
                </Text>
              </View>
            ) : (
              <Text style={styles.noDataHint}>{t('fe2.common.no_rating')}</Text>
            )}

            <View style={styles.reviewsDivider} />
            <Text style={styles.sectionTitle}>
              {t('fe2.place_detail.community_reviews_section')}
            </Text>

            {hasServerData ? (
              <View style={{ gap: 8 }}>
                <Text style={styles.noDataHint}>
                  {t('fe2.place_detail.reviews_google_note')}
                </Text>
                {place.attributions && place.attributions.length > 0 && (
                  <Text style={styles.noDataHint}>
                    {t('fe2.place_detail.attributions_label', {
                      providers: place.attributions
                        .map((a) => a.provider)
                        .filter(Boolean)
                        .join(', '),
                    })}
                  </Text>
                )}
                <TouchableOpacity
                  style={[
                    styles.contactBtn,
                    {
                      backgroundColor: colors.primaryLight,
                      borderColor: colors.primary,
                      alignSelf: 'flex-start',
                    },
                  ]}
                  onPress={handleOpenNavigation}
                >
                  <ExternalLink size={14} color={colors.primary} />
                  <Text style={[styles.contactBtnText, { color: colors.primary }]}>
                    {t('fe2.place_detail.view_reviews_on_maps')}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                {visibleReviews.map((rev) => (
                  <View
                    key={rev.id}
                    style={[styles.reviewCard, { backgroundColor: colors.surfaceAlt }]}
                  >
                    <View style={styles.reviewHeader}>
                      <View style={styles.iconNoteRow}>
                        <Text style={styles.reviewAuthor}>{rev.author}</Text>
                        <View style={styles.reviewStars}>
                          {Array.from({ length: rev.stars }, (_, i) => (
                            <Star key={i} size={12} color={colors.warning} fill={colors.warning} />
                          ))}
                        </View>
                      </View>
                      <Text style={styles.reviewTime}>{rev.time}</Text>
                    </View>
                    <Text style={styles.reviewText}>{rev.text}</Text>
                  </View>
                ))}

                <PaginationFooter
                  mode="button"
                  compact
                  hasMore={hasMoreReviews}
                  isLoadingMore={isLoadingMoreReviews}
                  onLoadMore={handleLoadMoreReviews}
                  itemCount={visibleReviews.length}
                  totalCount={allReviews.length}
                  loadMoreLabel={t('fe2.place_detail.load_more_reviews_btn')}
                  loadingLabel={t('fe2.place_detail.loading_more_reviews')}
                  endLabel={t('fe2.place_detail.all_reviews_loaded')}
                  loadingSkeleton={<ReviewItemSkeleton />}
                />
              </>
            )}
          </View>

          {hasServerData && !hasValidVotePlaceId && !isStale && !isAnyFinalized && !isLegacyOrInactiveRun && (
            <InlineAlert
              tone="warning"
              icon={Lock}
              title={t('fe2.place_detail.vote_unavailable_refresh_hint')}
            />
          )}

          {/* Legacy / Inactive Run Lock Notice */}
          {isLegacyOrInactiveRun && !isStale && !isAnyFinalized && (
            <InlineAlert
              tone="warning"
              icon={Lock}
              title={t(
                isScheduleRevisionOrCycleMismatch
                  ? 'fe2.recommendation.run_stale_revision_locked_notice'
                  : 'fe2.recommendation.run_legacy_locked_notice'
              )}
            />
          )}

          {/* Stale Context Lock Notice */}
          {isStale && (
            <InlineAlert
              tone="warning"
              icon={Lock}
              title={t('scheduling.notices.stale_title')}
              message={
                isOrganizer
                  ? t('scheduling.notices.stale_desc_host', {
                      oldTime: previousRunScheduledLabel || scheduledTimeLabel,
                    })
                  : t('scheduling.notices.stale_desc_member', {
                      oldTime: previousRunScheduledLabel || scheduledTimeLabel,
                    })
              }
            />
          )}

          {/* FE-12: hết hạn vote (chưa chốt) */}
          {voteDeadlinePassed && !isAnyFinalized && !isStale && (
            <InlineAlert tone="warning" icon={Lock} title={t('meetup.vote.locked.deadline_title')} message={t('meetup.vote.locked.deadline_message')} />
          )}

          {/* Same-run Sync Confirmation Note */}
          {(isVoted || isFinalized) && !isStale && (
            <InlineAlert tone="success" icon={CheckCircle2} title={t('fe2.place_detail.same_run_synced_note')} />
          )}

          {/* Action buttons */}
          <View style={styles.actionColumn}>
            <TouchableOpacity
              style={[
                styles.actionBtn,
                { backgroundColor: colors.purpleLight, borderColor: colors.purple },
              ]}
              onPress={handleOpenExplanation}
            >
              <Sparkles size={18} color={colors.purple} />
              <Text style={[styles.actionBtnText, { color: colors.purple }]}>
                {t('fe2.recommendation.why_button')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={voteClosed || voteUnavailable || isVoted}
              accessibilityState={{ disabled: voteClosed || voteUnavailable || isVoted, selected: isVoted }}
              style={[
                styles.actionBtn,
                isVoted
                  ? { backgroundColor: colors.successLight, borderColor: colors.success }
                  : { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                (voteClosed || voteUnavailable) && !isVoted && { opacity: 0.55 },
              ]}
              onPress={handleVote}
            >
              {(voteClosed || voteUnavailable) && !isVoted ? (
                <Lock size={18} color={colors.subtext} />
              ) : isVoted ? (
                <CheckCircle2 size={18} color={colors.success} />
              ) : (
                <Vote size={18} color={colors.subtext} />
              )}
              <Text
                style={[
                  styles.actionBtnText,
                  { color: isVoted ? colors.success : colors.subtext },
                ]}
              >
                {isVoted
                  ? t('fe2.place_detail.voted_this_place')
                  : voteUnavailable
                    ? t('fe2.place_detail.vote_unavailable')
                    : votedCandidateKey
                    ? t('meetup.vote.action_change')
                    : t('fe2.place_detail.vote_this_place')}{' '}
                • {t('fe2.recommendation.vote_count_badge', { count: place.voteCount })}
              </Text>
            </TouchableOpacity>

            {(isOrganizer || isFinalized) && (
            <TouchableOpacity
              disabled={isStale || isAnyFinalized || isLegacyOrInactiveRun || !isOrganizer || !hasValidVotePlaceId}
              style={[
                styles.actionBtn,
                isFinalized
                  ? { backgroundColor: colors.successLight, borderColor: colors.success }
                  : { backgroundColor: colors.infoLight, borderColor: colors.info },
                (isStale || isLegacyOrInactiveRun || !hasValidVotePlaceId || (isAnyFinalized && !isFinalized)) && {
                  opacity: 0.55,
                },
              ]}
              onPress={handleOpenFinalizeDialog}
            >
              <MapPinCheck size={18} color={isFinalized ? colors.success : colors.info} />
              <Text
                style={[
                  styles.actionBtnText,
                  { color: isFinalized ? colors.success : colors.info },
                ]}
              >
                {isFinalized
                  ? t('fe2.place_detail.finalized_this_place')
                  : t('fe2.place_detail.finalize_this_place')}
              </Text>
            </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.actionBtn,
                isFavorite
                  ? { backgroundColor: colors.dangerLight, borderColor: colors.danger }
                  : { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              onPress={handleFavorite}
            >
              <Heart
                size={18}
                color={isFavorite ? colors.danger : colors.subtext}
                fill={isFavorite ? colors.danger : 'transparent'}
              />
              <Text
                style={[
                  styles.actionBtnText,
                  { color: isFavorite ? colors.danger : colors.subtext },
                ]}
              >
                {isFavorite
                  ? t('fe2.place_detail.favorite_added')
                  : t('fe2.place_detail.favorite_add')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.actionBtn,
                { backgroundColor: colors.primary, borderColor: colors.primary },
              ]}
              onPress={handleOpenNavigation}
            >
              <Navigation size={18} color="#fff" />
              <Text style={[styles.actionBtnText, { color: '#fff' }]}>
                {t('fe2.common.send_directions')}
              </Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Finalize Confirm Dialog */}
      <ConfirmDialog
        visible={finalizeDialogVisible}
        title={t('fe2.place_detail.finalize_confirm_title')}
        message={t('fe2.place_detail.finalize_confirm_body', {
          name: place.name,
          runId,
        })}
        confirmLabel={t('common.confirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={handleConfirmFinalize}
        onCancel={() => setFinalizeDialogVisible(false)}
      />
    </ScrollView>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    content: { padding: 16, gap: 12, paddingBottom: 32 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    rankBadge: {
      backgroundColor: c.primaryLight,
      color: c.primary,
      fontWeight: '800',
      fontSize: 13,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
    },
    name: { fontSize: 20, fontWeight: '800', color: c.text, flex: 1 },
    address: { fontSize: 13, color: c.placeholder, marginBottom: 4 },
    card: { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 8 },
    contactRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
    contactBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1,
    },
    contactBtnText: { fontSize: 13, fontWeight: '700' },
    sectionTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    sectionTitle: { fontSize: 14, fontWeight: '700', color: c.subtext },
    subMeta: { fontSize: 12, color: c.subtext },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    badge: {
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 4,
      alignSelf: 'flex-start',
    },
    badgeText: { fontSize: 12, fontWeight: '600' },
    iconNoteRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    iconNoteText: { flexShrink: 1 },
    reviewStars: { flexDirection: 'row', gap: 1 },
    hoursText: { fontSize: 13, color: c.subtext, lineHeight: 19 },
    noDataHint: {
      fontSize: 12,
      color: c.placeholder,
      lineHeight: 18,
      fontStyle: 'italic',
    },
    utilityRow: { gap: 4 },
    utilityLabelRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    utilityLabel: { fontSize: 12, color: c.text, fontWeight: '600' },
    utilityPct: { fontSize: 12, fontWeight: '800' },
    progressTrack: {
      height: 7,
      backgroundColor: c.surfaceAlt,
      borderRadius: 4,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      borderRadius: 4,
    },
    privacyNote: {
      fontSize: 11,
      color: c.placeholder,
      lineHeight: 16,
      fontStyle: 'italic',
      marginTop: 4,
    },
    ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    ratingNumber: { fontSize: 28, fontWeight: '800', color: c.text },
    reviewCount: { fontSize: 12, color: c.placeholder },
    reviewsDivider: {
      height: 1,
      backgroundColor: c.divider,
      marginVertical: 4,
    },
    reviewCard: {
      borderRadius: 10,
      padding: 10,
      gap: 4,
    },
    reviewHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    reviewAuthor: { fontSize: 12, fontWeight: '700', color: c.text },
    reviewTime: { fontSize: 11, color: c.placeholder },
    reviewText: { fontSize: 12, color: c.subtext, lineHeight: 18 },
    etaSummary: { flexDirection: 'row', gap: 8, marginBottom: 4 },
    etaBox: {
      flex: 1,
      backgroundColor: c.surfaceAlt,
      borderRadius: 8,
      padding: 10,
      alignItems: 'center',
    },
    etaLabel: { fontSize: 10, color: c.placeholder, fontWeight: '600' },
    etaValue: { fontSize: 18, fontWeight: '700', color: c.text, marginTop: 2 },
    memberRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 5,
      borderTopWidth: 1,
      borderTopColor: c.divider,
    },
    memberName: { fontSize: 13, color: c.subtext },
    memberEta: { fontSize: 13, fontWeight: '700' },
    actionColumn: { gap: 10, marginTop: 6 },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 13,
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: 1,
    },
    actionBtnText: { fontSize: 14, fontWeight: '700' },
  });
