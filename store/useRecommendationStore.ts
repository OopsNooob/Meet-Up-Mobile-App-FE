import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MEETUP_RADIUS_MIN_M, MEETUP_RECOMMENDATION_MAX_RADIUS_M } from '@/constants/meetup';
import i18n from '@/locales/i18n';
import type { ApiError } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { computeOpenNowFromWeekdayDescriptions } from '@/utils/openingHours';
import { recommendationService } from '@/services/recommendationService';
import { meetupSchedulingService } from '@/services/meetupSchedulingService';
import { locationService } from '@/services/locationService';
import { isGooglePlaceIdFormat, placeSearchService } from '@/services/placeSearchService';
import type {
  AiExplanationItem,
  CandidateSearchResponse,
  CreateRecommendationRunRequest,
  LegacyRecommendationCategory,
  MeetupDetailResponse,
  MeetupTravelMode,
  RecommendationFeedbackEventType,
  RecommendationPlaceDetail,
  RecommendationResultResponse,
  RecommendationRunResponse,
  ReopenPreferenceCollectionResponse,
  ReplayRecommendationRunResponse,
  StartNewMeetupCollectionResponse,
} from '@/types/api';
import { generateUuidV4 } from '@/utils/uuid';
import { onLogout, useAuthStore } from '@/store/useAuthStore';
import type {
  FeedbackActionType,
  FeedbackLogEntry,
  OpeningFilterMode,
  RecommendationCategoryMode,
  RecommendationContextStatus,
  RecommendationExplanationFact,
  RecommendationPlaceItem,
  RecommendationRunStatus,
  RecommendationSearchRadiusInfo,
  RecommendationWarningCode,
  RoutingPreference,
  TravelMode,
  ViewerFeature,
  WeatherPolicy,
} from '@/types/recommendation';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const LEGACY_CATEGORY_SET = new Set<LegacyRecommendationCategory>([
  'restaurant',
  'cafe',
  'movie_theater',
  'park',
  'bar',
]);

function normalizeLegacyCategories(
  selected: readonly LegacyRecommendationCategory[],
  fallbackPlaceType?: string
): LegacyRecommendationCategory[] {
  const valid = selected.filter((c) => LEGACY_CATEGORY_SET.has(c)).slice(0, 3);
  if (valid.length > 0) return valid;
  if (fallbackPlaceType && LEGACY_CATEGORY_SET.has(fallbackPlaceType as LegacyRecommendationCategory)) {
    return [fallbackPlaceType as LegacyRecommendationCategory];
  }
  return ['cafe'];
}

type CandidateSearchItem = CandidateSearchResponse['candidates'][number];

const IMPRESSION_STORAGE_KEY = '@meetup_sent_impressions_v1';
const MAX_STORED_IMPRESSIONS = 500;

let placeDetailsInFlight: { runId: string; promise: Promise<boolean> } | null = null;
/** Khóa `${runId}:${canonicalCandidateKey}` đang gọi GET /places/:placeId — tránh gọi trùng song song */
const directoryHydrationInFlightKeys = new Set<string>();
/**
 * Kết quả GET /places/:placeId theo `${runId}:${canonicalCandidateKey}` (BUG-018).
 * placeDetailsByCandidateKey bị xóa ở nhiều luồng của host (làm mới lượt gợi ý, tải lại place-details);
 * giữ cache riêng để áp lại địa chỉ ngay mà không phải gọi lại API.
 */
const directoryDetailsCache = new Map<string, RecommendationPlaceDetail>();
const inFlightImpressionKeys = new Set<string>();
let storedImpressionKeys: string[] | null = null;
let hydratedImpressionKeysPromise: Promise<string[]> | null = null;

async function ensureHydratedImpressionKeys(): Promise<string[]> {
  if (storedImpressionKeys !== null) return storedImpressionKeys;
  if (!hydratedImpressionKeysPromise) {
    hydratedImpressionKeysPromise = AsyncStorage.getItem(IMPRESSION_STORAGE_KEY)
      .then((raw) => {
        if (!raw) return [] as string[];
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed)
          ? parsed.filter((x): x is string => typeof x === 'string')
          : [];
      })
      .catch(() => [] as string[])
      .then((list) => {
        storedImpressionKeys = list.slice(-MAX_STORED_IMPRESSIONS);
        return storedImpressionKeys;
      });
  }
  return hydratedImpressionKeysPromise;
}

function persistSentImpressionKey(dedupKey: string): void {
  const base = storedImpressionKeys ?? [];
  if (base.includes(dedupKey)) return;
  const next = [...base, dedupKey].slice(-MAX_STORED_IMPRESSIONS);
  storedImpressionKeys = next;
  void AsyncStorage.setItem(IMPRESSION_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
}

function isSelfParticipant(
  id: string,
  participant: MeetupDetailResponse['participants'][number] | undefined,
  authUserId: string | null | undefined,
  viewerParticipantId: string | null | undefined
): boolean {
  const key = id.toLowerCase();
  const normalizedAuth = authUserId?.toLowerCase();
  const normalizedViewer = viewerParticipantId?.toLowerCase();
  if (normalizedAuth) {
    if (key === normalizedAuth || participant?.userId.toLowerCase() === normalizedAuth) {
      return true;
    }
  }
  if (normalizedViewer) {
    if (key === normalizedViewer || participant?.id.toLowerCase() === normalizedViewer) {
      return true;
    }
  }
  return false;
}

function resolveParticipantDisplayName(
  id: string,
  meetup: MeetupDetailResponse | null | undefined,
  participantNamesById: Record<string, string>,
  authUserId: string | null | undefined,
  viewerParticipantId: string | null | undefined
): string {
  const key = id.toLowerCase();
  const participant = meetup?.participants.find(
    (p) => p.id.toLowerCase() === key || p.userId.toLowerCase() === key
  );
  if (isSelfParticipant(id, participant, authUserId, viewerParticipantId)) {
    return i18n.t('fe2.common.you');
  }
  const namesByLower = new Map<string, string>();
  for (const [entryId, entryName] of Object.entries(participantNamesById)) {
    if (entryId && entryName) {
      namesByLower.set(entryId.toLowerCase(), entryName);
    }
  }
  const resolved =
    (participant ? namesByLower.get(participant.userId.toLowerCase()) : undefined) ??
    (participant ? namesByLower.get(participant.id.toLowerCase()) : undefined) ??
    namesByLower.get(key);
  return resolved ?? `#${id.slice(0, 6)}`;
}

function computeMissingLocationMemberNames(
  meetup: MeetupDetailResponse | null | undefined,
  includedParticipantIds: Set<string> | null,
  liveUserIdsWithLocation: Set<string>,
  participantNamesById: Record<string, string>,
  authUserId: string | null | undefined,
  viewerParticipantId: string | null | undefined
): { missingLocationMemberNames: string[]; includedMemberCount: number } {
  if (!meetup) {
    return {
      missingLocationMemberNames: [],
      includedMemberCount: includedParticipantIds?.size ?? liveUserIdsWithLocation.size,
    };
  }
  const acceptedParticipants = meetup.participants.filter((p) => p.status === 'accepted');
  if (includedParticipantIds && includedParticipantIds.size > 0) {
    const missing = acceptedParticipants
      .filter(
        (p) =>
          !includedParticipantIds.has(p.id.toLowerCase()) &&
          !includedParticipantIds.has(p.userId.toLowerCase())
      )
      .map((p) =>
        resolveParticipantDisplayName(
          p.id,
          meetup,
          participantNamesById,
          authUserId,
          viewerParticipantId
        )
      );
    return {
      missingLocationMemberNames: missing,
      includedMemberCount: includedParticipantIds.size,
    };
  }

  const missing = acceptedParticipants
    .filter((p) => !liveUserIdsWithLocation.has(p.userId.toLowerCase()))
    .map((p) =>
      resolveParticipantDisplayName(
        p.id,
        meetup,
        participantNamesById,
        authUserId,
        viewerParticipantId
      )
    );
  return {
    missingLocationMemberNames: missing,
    includedMemberCount: liveUserIdsWithLocation.size,
  };
}

function mapApiResultToPlaceItem(
  result: RecommendationResultResponse,
  meetup: MeetupDetailResponse,
  viewerUserId: string,
  candidateDetailsByProviderId: Map<string, CandidateSearchItem>,
  participantNamesById: Record<string, string>,
  voteCountsByCandidateKey: Record<string, number>
): RecommendationPlaceItem {
  const warnings = (result.explanation.warnings ?? []) as RecommendationWarningCode[];
  const facts = (result.explanation.facts ?? []) as RecommendationExplanationFact[];
  const validRecommendationPlaceId =
    typeof result.recommendationPlaceId === 'string' &&
    UUID_REGEX.test(result.recommendationPlaceId)
      ? result.recommendationPlaceId
      : null;
  const placeId = validRecommendationPlaceId ?? result.candidate.providerPlaceId;
  const candDetail = candidateDetailsByProviderId.get(result.candidate.providerPlaceId);

  const probFact = facts.find((f) => f.unit === 'PROBABILITY_0_1' && typeof f.value === 'number');
  const openEv = result.openingEvidence ?? {};
  const closeEv = result.closingEvidence ?? {};

  // Privacy contract (BE v8.8): only read actor's own travelMode; never invent other members' vehicle
  const authUserId = useAuthStore.getState().user?.id;
  const callerParticipant = meetup.participants.find(
    (p) =>
      p.userId.toLowerCase() === viewerUserId.toLowerCase() ||
      p.id.toLowerCase() === viewerUserId.toLowerCase() ||
      (authUserId ? p.userId.toLowerCase() === authUserId.toLowerCase() : false)
  );
  const callerTravelMode: TravelMode = callerParticipant?.travelMode ?? 'TWO_WHEELER';

  const resolveMemberName = (participantId: string) =>
    resolveParticipantDisplayName(
      participantId,
      meetup,
      participantNamesById,
      authUserId,
      viewerUserId
    );

  const memberEtas = result.memberEtas.map((m) => {
    const participant = meetup.participants.find(
      (p) =>
        p.id.toLowerCase() === m.participantId.toLowerCase() ||
        p.userId.toLowerCase() === m.participantId.toLowerCase()
    );
    const isViewer = isSelfParticipant(m.participantId, participant, authUserId, viewerUserId);
    return {
      participantId: m.participantId,
      name: resolveMemberName(m.participantId),
      etaSeconds: m.etaSeconds,
      staticDurationSeconds: m.etaSeconds,
      distanceMeters: 0,
      travelMode: isViewer ? callerTravelMode : null,
      routeStatus: 'OK' as const,
    };
  });

  const viewerEta =
    result.viewerFeature &&
    memberEtas.find(
      (m) => m.participantId.toLowerCase() === result.viewerFeature?.participantId.toLowerCase()
    );
  const viewerParticipantId = result.viewerFeature?.participantId ?? viewerUserId;
  const rawMatchedTags = Array.isArray(result.viewerFeature?.matchedTags)
    ? result.viewerFeature.matchedTags
    : [];
  const matchedTags: ViewerFeature['matchedTags'] = rawMatchedTags
    .filter(
      (tag): tag is { tagCode: string; level?: string; weight?: number } =>
        Boolean(tag && typeof tag === 'object' && typeof (tag as { tagCode?: unknown }).tagCode === 'string')
    )
    .map((tag) => ({
      tagCode: tag.tagCode,
      level: tag.level === 'high' || tag.level === 'avoid' ? tag.level : ('normal' as const),
      weight: typeof tag.weight === 'number' ? tag.weight : 1,
    }));

  const viewerFeature: ViewerFeature = {
    participantId: viewerParticipantId,
    etaSeconds: viewerEta ? viewerEta.etaSeconds : result.avgEtaSeconds,
    staticDurationSeconds: viewerEta ? viewerEta.staticDurationSeconds : result.avgEtaSeconds,
    distanceMeters: 0,
    travelMode: callerTravelMode,
    matchedTags,
    travelUtility: result.viewerFeature?.travelUtility ?? 0,
    preferenceUtility: result.viewerFeature?.preferenceUtility ?? 0,
    placeQualityUtility: result.viewerFeature?.placeQualityUtility ?? 0,
    memberUtility: result.viewerFeature?.memberUtility ?? 0,
  };

  const summaryCode =
    result.explanation.summaryCode === 'MIN_SUM_RANKED' ||
    result.explanation.summaryCode === 'MIN_MAX_RANKED'
      ? result.explanation.summaryCode
      : 'FAIR_PARETO_RANKED';

  const openNow =
    typeof candDetail?.openingHours?.openNow === 'boolean'
      ? candDetail.openingHours.openNow
      : typeof openEv.openNow === 'boolean'
        ? openEv.openNow
        : null;

  const hasPossibleRain = result.weatherWarning?.code === 'POSSIBLE_RAIN';
  const rawLat =
    typeof result.candidate.latitude === 'number' && Number.isFinite(result.candidate.latitude)
      ? result.candidate.latitude
      : candDetail?.latitude;
  const rawLng =
    typeof result.candidate.longitude === 'number' && Number.isFinite(result.candidate.longitude)
      ? result.candidate.longitude
      : candDetail?.longitude;
  const resolvedProvider =
    result.candidate.provider ??
    (result.candidate.canonicalCandidateKey.startsWith('google:') ? 'google' : undefined);

  return {
    placeId,
    recommendationPlaceId: validRecommendationPlaceId,
    canonicalCandidateKey: result.candidate.canonicalCandidateKey,
    ...(resolvedProvider ? { provider: resolvedProvider } : {}),
    providerPlaceId: result.candidate.providerPlaceId,
    rank: result.rank,
    name: result.candidate.name,
    address: candDetail?.formattedAddress?.trim() || result.candidate.formattedAddress || '',
    categories:
      candDetail?.categories && candDetail.categories.length > 0
        ? candDetail.categories
        : (result.candidate.categories ?? [meetup.placeType || 'cafe']),
    rating: candDetail?.rating ?? result.candidate.rating0To5 ?? null,
    userRatingCount: result.candidate.userRatingCount ?? null,
    ...(candDetail?.primaryTypeDisplayName
      ? { primaryTypeDisplayName: candDetail.primaryTypeDisplayName }
      : {}),
    ...(candDetail?.priceLevel ? { priceLevel: candDetail.priceLevel } : {}),
    ...(candDetail?.nationalPhoneNumber
      ? { nationalPhoneNumber: candDetail.nationalPhoneNumber }
      : {}),
    ...(candDetail?.websiteUri ? { websiteUri: candDetail.websiteUri } : {}),
    ...(candDetail?.googleMapsUri ? { googleMapsUri: candDetail.googleMapsUri } : {}),
    scaleLabel: 'exact',
    lat: typeof rawLat === 'number' && Number.isFinite(rawLat) ? rawLat : 0,
    lng: typeof rawLng === 'number' && Number.isFinite(rawLng) ? rawLng : 0,
    avgEtaSeconds: result.avgEtaSeconds,
    maxEtaSeconds: result.maxEtaSeconds,
    etaRangeSeconds: result.etaRangeSeconds,
    paretoLevel: 1,
    inclusionProbability: typeof probFact?.value === 'number' ? probFact.value : null,
    voteCount:
      result.voteCount ?? voteCountsByCandidateKey[result.candidate.canonicalCandidateKey] ?? 0,
    opening: {
      openNow,
      statusAtScheduled: result.scheduledOpeningStatus ?? 'UNKNOWN',
      source: warnings.includes('OPENING_FROM_REGULAR_HOURS') ? 'REGULAR' : 'CURRENT',
      fallbackToRegularHours: warnings.includes('OPENING_FROM_REGULAR_HOURS'),
      closingStatus:
        closeEv.status === 'CLOSING_SOON' || warnings.includes('CLOSING_SOON_AT_MEETUP_TIME')
          ? 'CLOSING_SOON'
          : closeEv.status === 'NOT_SOON' ||
              (closeEv.status !== 'UNKNOWN' && typeof closeEv.secondsUntilClose === 'number')
            ? 'OK'
            : 'UNKNOWN',
      nextClosingAt: typeof closeEv.nextClosingAt === 'string' ? closeEv.nextClosingAt : null,
      secondsUntilClose:
        typeof closeEv.secondsUntilClose === 'number' ? closeEv.secondsUntilClose : null,
      hoursKeys: [],
    },
    weather: {
      outdoorExposure: hasPossibleRain ? 'OUTDOOR' : 'UNKNOWN',
      dataStatus: warnings.includes('WEATHER_DATA_UNAVAILABLE')
        ? 'UNAVAILABLE'
        : warnings.includes('WEATHER_OUT_OF_RANGE')
          ? 'OUT_OF_RANGE'
          : 'AVAILABLE',
      conditionCode: hasPossibleRain ? 'LIGHT_RAIN' : 'CLEAR',
      temperatureCelsius: null,
      precipitationProbabilityPct: null,
      windSpeedKmh: null,
      hasWeatherWarning: hasPossibleRain || warnings.includes('BAD_WEATHER_OUTDOOR'),
      ...(warnings.includes('BAD_WEATHER_OUTDOOR')
        ? { warningCode: 'BAD_WEATHER_OUTDOOR' as const }
        : {}),
      ...(result.weatherWarning ? { weatherWarning: result.weatherWarning } : {}),
    },
    memberEtas,
    viewerFeaturesByMember: {
      [viewerParticipantId]: viewerFeature,
      u1: viewerFeature,
    },
    explanation: {
      summaryCode,
      facts,
      warnings,
      aiSummaryKey: '',
    },
  };
}

async function fetchCandidateDetailsAndMemberLocations(
  meetupId: string,
  meetup: MeetupDetailResponse,
  viewerParticipantId: string,
  participantNamesById: Record<string, string>,
  includeCandidates = true,
  completedRun?: RecommendationRunResponse | null
): Promise<{
  candidateDetailsByProviderId: Map<string, CandidateSearchItem>;
  meetupMembers: MeetupMemberProfile[];
  missingLocationMemberNames: string[];
  includedMemberCount: number;
}> {
  const acceptedParticipants = meetup.participants.filter((p) => p.status === 'accepted');
  const currentUserId = useAuthStore.getState().user?.id ?? viewerParticipantId;
  const shouldFetchCandidates = includeCandidates && meetup.organizerId === currentUserId;
  const [candidateSearch, ...projectedLocations] = await Promise.all([
    shouldFetchCandidates
      ? recommendationService.searchCandidates(meetupId).catch(() => null)
      : Promise.resolve(null),
    ...acceptedParticipants.map((p) =>
      locationService
        .getProjectedLocation({
          ownerId: p.userId,
          scope: 'meetup',
          meetupId,
        })
        .catch(() => null)
        .then(
          (loc) =>
            loc ??
            locationService
              .getProjectedLocation({
                ownerId: p.userId,
                scope: 'friends',
              })
              .catch(() => null)
        )
    ),
  ]);

  const candidateDetailsByProviderId = new Map<string, CandidateSearchItem>(
    (candidateSearch?.candidates ?? []).map((c) => [c.providerPlaceId, c])
  );

  const meetupMembers: MeetupMemberProfile[] = [];
  const liveUserIdsWithLocation = new Set<string>();

  acceptedParticipants.forEach((participant, index) => {
    const loc = projectedLocations[index];
    const displayName = resolveParticipantDisplayName(
      participant.id,
      meetup,
      participantNamesById,
      currentUserId,
      viewerParticipantId
    );
    if (loc) {
      liveUserIdsWithLocation.add(participant.userId.toLowerCase());
      meetupMembers.push({
        participantId: participant.userId,
        name: displayName,
        lat: loc.latitude,
        lng: loc.longitude,
        isOrganizer: participant.userId === meetup.organizerId,
      });
    }
  });

  const firstCompletedResult =
    completedRun?.status === 'COMPLETED' && completedRun.results.length > 0
      ? completedRun.results[0]
      : null;
  const includedParticipantIds = firstCompletedResult
    ? new Set(firstCompletedResult.memberEtas.map((m) => m.participantId.toLowerCase()))
    : null;

  const { missingLocationMemberNames, includedMemberCount } = computeMissingLocationMemberNames(
    meetup,
    includedParticipantIds,
    liveUserIdsWithLocation,
    participantNamesById,
    currentUserId,
    viewerParticipantId
  );

  return {
    candidateDetailsByProviderId,
    meetupMembers,
    missingLocationMemberNames,
    includedMemberCount,
  };
}

export type SortOption = 'rank' | 'avgEta' | 'maxEta' | 'rating';

export interface MeetupMemberProfile {
  participantId: string;
  name: string;
  lat: number;
  lng: number;
  isOrganizer?: boolean;
}

export const MOCK_MEETUP_MEMBERS: MeetupMemberProfile[] = [
  { participantId: 'u1', name: 'Bạn', lat: 10.7712, lng: 106.6975, isOrganizer: true },
  { participantId: 'u2', name: 'Việt', lat: 10.7801, lng: 106.7062 },
  { participantId: 'u3', name: 'Minh', lat: 10.7758, lng: 106.6921 },
];

export const MISSING_LOCATION_MEMBER = 'Lan';

const INITIAL_PLACES: RecommendationPlaceItem[] = [
  {
    placeId: 'p1',
    canonicalCandidateKey: 'google:ChIJ_p1_coffee_house_nguyen_hue',
    providerPlaceId: 'ChIJ_p1_coffee_house_nguyen_hue',
    rank: 1,
    name: 'The Coffee House - Nguyễn Huệ',
    address: '86 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP.HCM',
    categories: ['coffee', 'food'],
    rating: 4.5,
    userRatingCount: 1420,
    scaleLabel: 'exact',
    lat: 10.7745,
    lng: 106.7032,
    avgEtaSeconds: 720, // 12 phút
    maxEtaSeconds: 1080, // 18 phút
    etaRangeSeconds: 600,
    paretoLevel: 1,
    inclusionProbability: 0.94,
    voteCount: 2,
    opening: {
      openNow: true,
      statusAtScheduled: 'OPEN',
      source: 'CURRENT',
      fallbackToRegularHours: false,
      closingStatus: 'OK',
      nextClosingAt: '22:30',
      secondsUntilClose: 12600, // 3h30p sau giờ hẹn 19:00
      hoursKeys: ['fe2.recommendation_data.p1_hours_1', 'fe2.recommendation_data.p1_hours_2'],
    },
    weather: {
      outdoorExposure: 'INDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'LIGHT_RAIN',
      temperatureCelsius: 27,
      precipitationProbabilityPct: 65,
      windSpeedKmh: 14,
      hasWeatherWarning: false,
    },
    memberEtas: [
      {
        participantId: 'u1',
        name: 'Bạn',
        etaSeconds: 600,
        staticDurationSeconds: 480,
        distanceMeters: 2800,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u2',
        name: 'Việt',
        etaSeconds: 1080,
        staticDurationSeconds: 840,
        distanceMeters: 5100,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u3',
        name: 'Minh',
        etaSeconds: 480,
        staticDurationSeconds: 420,
        distanceMeters: 2300,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
    ],
    viewerFeaturesByMember: {
      u1: {
        participantId: 'u1',
        etaSeconds: 600,
        staticDurationSeconds: 480,
        distanceMeters: 2800,
        travelMode: 'TWO_WHEELER',
        matchedTags: [
          { tagCode: 'coffee', level: 'high', weight: 1.0 },
          { tagCode: 'quiet', level: 'normal', weight: 0.6 },
        ],
        travelUtility: 0.89,
        preferenceUtility: 0.95,
        placeQualityUtility: 0.9,
        memberUtility: 0.92,
      },
      u2: {
        participantId: 'u2',
        etaSeconds: 1080,
        staticDurationSeconds: 840,
        distanceMeters: 5100,
        travelMode: 'TWO_WHEELER',
        matchedTags: [
          { tagCode: 'coffee', level: 'normal', weight: 0.6 },
          { tagCode: 'parking', level: 'high', weight: 1.0 },
        ],
        travelUtility: 0.72,
        preferenceUtility: 0.84,
        placeQualityUtility: 0.9,
        memberUtility: 0.8,
      },
      u3: {
        participantId: 'u3',
        etaSeconds: 480,
        staticDurationSeconds: 420,
        distanceMeters: 2300,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'food', level: 'high', weight: 1.0 }],
        travelUtility: 0.93,
        preferenceUtility: 0.82,
        placeQualityUtility: 0.9,
        memberUtility: 0.88,
      },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [
        { key: 'rank', value: 1, unit: 'COUNT', source: 'ENGINE' },
        { key: 'avgEtaSeconds', value: 720, unit: 'SECOND', source: 'ROUTES' },
        { key: 'maxEtaSeconds', value: 1080, unit: 'SECOND', source: 'ROUTES' },
        { key: 'scheduledOpeningStatus', value: 'OPEN', source: 'PLACES' },
        { key: 'paretoLevel', value: 1, unit: 'COUNT', source: 'ENGINE' },
      ],
      warnings: [],
      aiSummaryKey: 'fe2.recommendation_data.p1_summary',
    },
  },
  {
    placeId: 'p2',
    canonicalCandidateKey: 'google:ChIJ_p2_phuc_long_le_loi',
    providerPlaceId: 'ChIJ_p2_phuc_long_le_loi',
    rank: 2,
    name: 'Phúc Long Coffee & Tea - Lê Lợi',
    address: '138 Lê Lợi, P. Bến Thành, Quận 1, TP.HCM',
    categories: ['coffee'],
    rating: 4.3,
    userRatingCount: 980,
    scaleLabel: 'exact',
    lat: 10.7728,
    lng: 106.6994,
    avgEtaSeconds: 900, // 15 phút
    maxEtaSeconds: 1320, // 22 phút
    etaRangeSeconds: 660,
    paretoLevel: 1,
    inclusionProbability: 0.82,
    voteCount: 1,
    opening: {
      openNow: true,
      statusAtScheduled: 'OPEN',
      source: 'CURRENT',
      fallbackToRegularHours: false,
      closingStatus: 'CLOSING_SOON',
      nextClosingAt: '19:45',
      secondsUntilClose: 2700, // Chỉ còn 45 phút sau giờ hẹn 19:00 -> FE-26 CLOSING_SOON!
      hoursKeys: ['fe2.recommendation_data.p2_hours_1'],
    },
    weather: {
      outdoorExposure: 'INDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'LIGHT_RAIN',
      temperatureCelsius: 27,
      precipitationProbabilityPct: 65,
      windSpeedKmh: 14,
      hasWeatherWarning: false,
    },
    memberEtas: [
      {
        participantId: 'u1',
        name: 'Bạn',
        etaSeconds: 720,
        staticDurationSeconds: 540,
        distanceMeters: 3200,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u2',
        name: 'Việt',
        etaSeconds: 1320,
        staticDurationSeconds: 1020,
        distanceMeters: 6200,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u3',
        name: 'Minh',
        etaSeconds: 660,
        staticDurationSeconds: 540,
        distanceMeters: 2900,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
    ],
    viewerFeaturesByMember: {
      u1: {
        participantId: 'u1',
        etaSeconds: 720,
        staticDurationSeconds: 540,
        distanceMeters: 3200,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'coffee', level: 'high', weight: 1.0 }],
        travelUtility: 0.84,
        preferenceUtility: 0.9,
        placeQualityUtility: 0.86,
        memberUtility: 0.86,
      },
      u2: {
        participantId: 'u2',
        etaSeconds: 1320,
        staticDurationSeconds: 1020,
        distanceMeters: 6200,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'coffee', level: 'normal', weight: 0.6 }],
        travelUtility: 0.64,
        preferenceUtility: 0.75,
        placeQualityUtility: 0.86,
        memberUtility: 0.73,
      },
      u3: {
        participantId: 'u3',
        etaSeconds: 660,
        staticDurationSeconds: 540,
        distanceMeters: 2900,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'coffee', level: 'high', weight: 1.0 }],
        travelUtility: 0.86,
        preferenceUtility: 0.88,
        placeQualityUtility: 0.86,
        memberUtility: 0.87,
      },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [
        { key: 'rank', value: 2, unit: 'COUNT', source: 'ENGINE' },
        { key: 'avgEtaSeconds', value: 900, unit: 'SECOND', source: 'ROUTES' },
        { key: 'maxEtaSeconds', value: 1320, unit: 'SECOND', source: 'ROUTES' },
        { key: 'scheduledOpeningStatus', value: 'OPEN', source: 'PLACES' },
        { key: 'secondsUntilClose', value: 2700, unit: 'SECOND', source: 'PLACES' },
      ],
      warnings: ['CLOSING_SOON_AT_MEETUP_TIME'],
      aiSummaryKey: 'fe2.recommendation_data.p2_summary',
    },
  },
  {
    placeId: 'p3',
    canonicalCandidateKey: 'google:ChIJ_p3_rooftop_garden_le_thanh_ton',
    providerPlaceId: 'ChIJ_p3_rooftop_garden_le_thanh_ton',
    rank: 3,
    name: 'Ollin Rooftop & Garden Cafe',
    address: '72 Lê Thánh Tôn, P. Bến Nghé, Quận 1, TP.HCM',
    categories: ['coffee', 'park', 'entertainment'],
    rating: 4.6,
    userRatingCount: 640,
    scaleLabel: 'batch',
    lat: 10.7781,
    lng: 106.7018,
    avgEtaSeconds: 1080, // 18 phút
    maxEtaSeconds: 1680, // 28 phút
    etaRangeSeconds: 1140,
    paretoLevel: 2,
    inclusionProbability: 0.68,
    voteCount: 0,
    opening: {
      openNow: true,
      statusAtScheduled: 'OPEN',
      source: 'REGULAR',
      fallbackToRegularHours: true,
      closingStatus: 'OK',
      nextClosingAt: '23:00',
      secondsUntilClose: 14400,
      hoursKeys: ['fe2.recommendation_data.p3_hours_1'],
    },
    weather: {
      outdoorExposure: 'OUTDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'HEAVY_RAIN',
      temperatureCelsius: 25,
      precipitationProbabilityPct: 80,
      windSpeedKmh: 28,
      hasWeatherWarning: true,
      warningCode: 'BAD_WEATHER_OUTDOOR',
    },
    memberEtas: [
      {
        participantId: 'u1',
        name: 'Bạn',
        etaSeconds: 540,
        staticDurationSeconds: 420,
        distanceMeters: 2400,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u2',
        name: 'Việt',
        etaSeconds: 1680,
        staticDurationSeconds: 1320,
        distanceMeters: 7400,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u3',
        name: 'Minh',
        etaSeconds: 1020,
        staticDurationSeconds: 840,
        distanceMeters: 4600,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
    ],
    viewerFeaturesByMember: {
      u1: {
        participantId: 'u1',
        etaSeconds: 540,
        staticDurationSeconds: 420,
        distanceMeters: 2400,
        travelMode: 'TWO_WHEELER',
        matchedTags: [
          { tagCode: 'coffee', level: 'high', weight: 1.0 },
          { tagCode: 'park', level: 'avoid', weight: -0.8 },
        ],
        travelUtility: 0.91,
        preferenceUtility: 0.62,
        placeQualityUtility: 0.92,
        memberUtility: 0.79,
      },
      u2: {
        participantId: 'u2',
        etaSeconds: 1680,
        staticDurationSeconds: 1320,
        distanceMeters: 7400,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'entertainment', level: 'high', weight: 1.0 }],
        travelUtility: 0.52,
        preferenceUtility: 0.88,
        placeQualityUtility: 0.92,
        memberUtility: 0.72,
      },
      u3: {
        participantId: 'u3',
        etaSeconds: 1020,
        staticDurationSeconds: 840,
        distanceMeters: 4600,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'park', level: 'high', weight: 1.0 }],
        travelUtility: 0.74,
        preferenceUtility: 0.91,
        placeQualityUtility: 0.92,
        memberUtility: 0.84,
      },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [
        { key: 'rank', value: 3, unit: 'COUNT', source: 'ENGINE' },
        { key: 'avgEtaSeconds', value: 1080, unit: 'SECOND', source: 'ROUTES' },
        { key: 'maxEtaSeconds', value: 1680, unit: 'SECOND', source: 'ROUTES' },
        { key: 'scheduledOpeningStatus', value: 'OPEN', source: 'PLACES' },
        { key: 'precipitationProbabilityPct', value: 80, unit: 'COUNT', source: 'WEATHER' },
      ],
      warnings: ['OPENING_FROM_REGULAR_HOURS', 'BAD_WEATHER_OUTDOOR'],
      aiSummaryKey: 'fe2.recommendation_data.p3_summary',
    },
  },
  {
    placeId: 'p4',
    canonicalCandidateKey: 'google:ChIJ_p4_highlands_lam_son',
    providerPlaceId: 'ChIJ_p4_highlands_lam_son',
    rank: 4,
    name: 'Highlands Coffee - Công Trường Lam Sơn',
    address: '2 Công Trường Lam Sơn, P. Bến Nghé, Quận 1, TP.HCM',
    categories: ['coffee'],
    rating: 4.1,
    userRatingCount: 510,
    scaleLabel: 'batch',
    lat: 10.7768,
    lng: 106.7035,
    avgEtaSeconds: 1140, // 19 phút
    maxEtaSeconds: 1740, // 29 phút
    etaRangeSeconds: 900,
    paretoLevel: 2,
    inclusionProbability: 0.54,
    voteCount: 0,
    opening: {
      openNow: null,
      statusAtScheduled: 'UNKNOWN',
      source: 'NONE',
      fallbackToRegularHours: false,
      closingStatus: 'UNKNOWN',
      nextClosingAt: null,
      secondsUntilClose: null,
      hoursKeys: [],
    },
    weather: {
      outdoorExposure: 'INDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'LIGHT_RAIN',
      temperatureCelsius: 27,
      precipitationProbabilityPct: 65,
      windSpeedKmh: 14,
      hasWeatherWarning: false,
    },
    memberEtas: [
      {
        participantId: 'u1',
        name: 'Bạn',
        etaSeconds: 840,
        staticDurationSeconds: 660,
        distanceMeters: 3700,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u2',
        name: 'Việt',
        etaSeconds: 1740,
        staticDurationSeconds: 1380,
        distanceMeters: 7800,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u3',
        name: 'Minh',
        etaSeconds: 840,
        staticDurationSeconds: 720,
        distanceMeters: 3600,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
    ],
    viewerFeaturesByMember: {
      u1: {
        participantId: 'u1',
        etaSeconds: 840,
        staticDurationSeconds: 660,
        distanceMeters: 3700,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'coffee', level: 'high', weight: 1.0 }],
        travelUtility: 0.78,
        preferenceUtility: 0.85,
        placeQualityUtility: 0.78,
        memberUtility: 0.8,
      },
      u2: {
        participantId: 'u2',
        etaSeconds: 1740,
        staticDurationSeconds: 1380,
        distanceMeters: 7800,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'coffee', level: 'normal', weight: 0.6 }],
        travelUtility: 0.49,
        preferenceUtility: 0.74,
        placeQualityUtility: 0.78,
        memberUtility: 0.63,
      },
      u3: {
        participantId: 'u3',
        etaSeconds: 840,
        staticDurationSeconds: 720,
        distanceMeters: 3600,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'coffee', level: 'normal', weight: 0.6 }],
        travelUtility: 0.78,
        preferenceUtility: 0.76,
        placeQualityUtility: 0.78,
        memberUtility: 0.77,
      },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [
        { key: 'rank', value: 4, unit: 'COUNT', source: 'ENGINE' },
        { key: 'avgEtaSeconds', value: 1140, unit: 'SECOND', source: 'ROUTES' },
        { key: 'maxEtaSeconds', value: 1740, unit: 'SECOND', source: 'ROUTES' },
        { key: 'scheduledOpeningStatus', value: 'UNKNOWN', source: 'PLACES' },
      ],
      warnings: ['OPENING_STATUS_UNKNOWN'],
      aiSummaryKey: 'fe2.recommendation_data.p4_summary',
    },
  },
  {
    placeId: 'p5',
    canonicalCandidateKey: 'google:ChIJ_p5_trung_nguyen_nguyen_trai',
    providerPlaceId: 'ChIJ_p5_trung_nguyen_nguyen_trai',
    rank: 5,
    name: 'Trung Nguyên Legend - Sân Vườn Nguyễn Trãi',
    address: '17 Nguyễn Trãi, P. Bến Thành, Quận 1, TP.HCM',
    categories: ['coffee', 'park'],
    rating: 4.0,
    userRatingCount: 390,
    scaleLabel: 'exact',
    lat: 10.7695,
    lng: 106.6922,
    avgEtaSeconds: 1200, // 20 phút
    maxEtaSeconds: 1800, // 30 phút
    etaRangeSeconds: 900,
    paretoLevel: 3,
    inclusionProbability: 0.41,
    voteCount: 0,
    opening: {
      openNow: true,
      statusAtScheduled: 'CLOSED',
      source: 'CURRENT',
      fallbackToRegularHours: false,
      closingStatus: 'OK',
      nextClosingAt: null,
      secondsUntilClose: null,
      hoursKeys: ['fe2.recommendation_data.p5_hours_1'],
    },
    weather: {
      outdoorExposure: 'OUTDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'HEAVY_RAIN',
      temperatureCelsius: 25,
      precipitationProbabilityPct: 80,
      windSpeedKmh: 25,
      hasWeatherWarning: true,
      warningCode: 'BAD_WEATHER_OUTDOOR',
    },
    memberEtas: [
      {
        participantId: 'u1',
        name: 'Bạn',
        etaSeconds: 900,
        staticDurationSeconds: 720,
        distanceMeters: 4100,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u2',
        name: 'Việt',
        etaSeconds: 1800,
        staticDurationSeconds: 1440,
        distanceMeters: 8200,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
      {
        participantId: 'u3',
        name: 'Minh',
        etaSeconds: 900,
        staticDurationSeconds: 780,
        distanceMeters: 3900,
        travelMode: 'TWO_WHEELER',
        routeStatus: 'OK',
      },
    ],
    viewerFeaturesByMember: {
      u1: {
        participantId: 'u1',
        etaSeconds: 900,
        staticDurationSeconds: 720,
        distanceMeters: 4100,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'coffee', level: 'normal', weight: 0.6 }],
        travelUtility: 0.74,
        preferenceUtility: 0.7,
        placeQualityUtility: 0.75,
        memberUtility: 0.73,
      },
      u2: {
        participantId: 'u2',
        etaSeconds: 1800,
        staticDurationSeconds: 1440,
        distanceMeters: 8200,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'coffee', level: 'normal', weight: 0.6 }],
        travelUtility: 0.45,
        preferenceUtility: 0.7,
        placeQualityUtility: 0.75,
        memberUtility: 0.59,
      },
      u3: {
        participantId: 'u3',
        etaSeconds: 900,
        staticDurationSeconds: 780,
        distanceMeters: 3900,
        travelMode: 'TWO_WHEELER',
        matchedTags: [{ tagCode: 'park', level: 'high', weight: 1.0 }],
        travelUtility: 0.74,
        preferenceUtility: 0.85,
        placeQualityUtility: 0.75,
        memberUtility: 0.78,
      },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [
        { key: 'rank', value: 5, unit: 'COUNT', source: 'ENGINE' },
        { key: 'avgEtaSeconds', value: 1200, unit: 'SECOND', source: 'ROUTES' },
        { key: 'maxEtaSeconds', value: 1800, unit: 'SECOND', source: 'ROUTES' },
        { key: 'scheduledOpeningStatus', value: 'CLOSED', source: 'PLACES' },
      ],
      warnings: ['BAD_WEATHER_OUTDOOR'],
      aiSummaryKey: 'fe2.recommendation_data.p5_summary',
    },
  },
  {
    placeId: 'p6',
    canonicalCandidateKey: 'google:ChIJ_p6_katinat_dong_khoi',
    providerPlaceId: 'ChIJ_p6_katinat_dong_khoi',
    rank: 6,
    name: 'Katinat Saigon Kafe - Đồng Khởi',
    address: '91 Đồng Khởi, P. Bến Nghé, Quận 1, TP.HCM',
    categories: ['coffee', 'food'],
    rating: 4.5,
    userRatingCount: 1120,
    scaleLabel: 'exact',
    lat: 10.7752,
    lng: 106.7041,
    avgEtaSeconds: 960,
    maxEtaSeconds: 1440,
    etaRangeSeconds: 720,
    paretoLevel: 2,
    inclusionProbability: 0.76,
    voteCount: 0,
    opening: {
      openNow: true,
      statusAtScheduled: 'OPEN',
      source: 'CURRENT',
      fallbackToRegularHours: false,
      closingStatus: 'OK',
      nextClosingAt: '23:30',
      secondsUntilClose: 16200,
      hoursKeys: ['fe2.recommendation_data.p6_hours_1'],
    },
    weather: {
      outdoorExposure: 'INDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'LIGHT_RAIN',
      temperatureCelsius: 27,
      precipitationProbabilityPct: 60,
      windSpeedKmh: 12,
      hasWeatherWarning: false,
    },
    memberEtas: [
      { participantId: 'u1', name: 'Bạn', etaSeconds: 720, staticDurationSeconds: 540, distanceMeters: 3100, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u2', name: 'Việt', etaSeconds: 1440, staticDurationSeconds: 1140, distanceMeters: 6400, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u3', name: 'Minh', etaSeconds: 720, staticDurationSeconds: 600, distanceMeters: 3200, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
    ],
    viewerFeaturesByMember: {
      u1: { participantId: 'u1', etaSeconds: 720, staticDurationSeconds: 540, distanceMeters: 3100, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'coffee', level: 'high', weight: 1.0 }], travelUtility: 0.85, preferenceUtility: 0.91, placeQualityUtility: 0.9, memberUtility: 0.88 },
      u2: { participantId: 'u2', etaSeconds: 1440, staticDurationSeconds: 1140, distanceMeters: 6400, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'coffee', level: 'normal', weight: 0.6 }], travelUtility: 0.62, preferenceUtility: 0.8, placeQualityUtility: 0.9, memberUtility: 0.74 },
      u3: { participantId: 'u3', etaSeconds: 720, staticDurationSeconds: 600, distanceMeters: 3200, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'food', level: 'high', weight: 1.0 }], travelUtility: 0.85, preferenceUtility: 0.86, placeQualityUtility: 0.9, memberUtility: 0.86 },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [],
      warnings: [],
      aiSummaryKey: 'fe2.recommendation_data.p6_summary',
    },
  },
  {
    placeId: 'p7',
    canonicalCandidateKey: 'google:ChIJ_p7_pizza_4ps_ben_thanh',
    providerPlaceId: 'ChIJ_p7_pizza_4ps_ben_thanh',
    rank: 7,
    name: "Pizza 4P's - Bến Thành",
    address: '8 Thủ Khoa Huân, P. Bến Thành, Quận 1, TP.HCM',
    categories: ['food', 'quiet'],
    rating: 4.8,
    userRatingCount: 2850,
    scaleLabel: 'exact',
    lat: 10.7739,
    lng: 106.6982,
    avgEtaSeconds: 840,
    maxEtaSeconds: 1260,
    etaRangeSeconds: 600,
    paretoLevel: 1,
    inclusionProbability: 0.89,
    voteCount: 0,
    opening: {
      openNow: true,
      statusAtScheduled: 'OPEN',
      source: 'CURRENT',
      fallbackToRegularHours: false,
      closingStatus: 'OK',
      nextClosingAt: '22:00',
      secondsUntilClose: 10800,
      hoursKeys: ['fe2.recommendation_data.p7_hours_1'],
    },
    weather: {
      outdoorExposure: 'INDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'LIGHT_RAIN',
      temperatureCelsius: 27,
      precipitationProbabilityPct: 65,
      windSpeedKmh: 14,
      hasWeatherWarning: false,
    },
    memberEtas: [
      { participantId: 'u1', name: 'Bạn', etaSeconds: 660, staticDurationSeconds: 540, distanceMeters: 2900, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u2', name: 'Việt', etaSeconds: 1260, staticDurationSeconds: 960, distanceMeters: 5600, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u3', name: 'Minh', etaSeconds: 600, staticDurationSeconds: 480, distanceMeters: 2600, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
    ],
    viewerFeaturesByMember: {
      u1: { participantId: 'u1', etaSeconds: 660, staticDurationSeconds: 540, distanceMeters: 2900, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'food', level: 'high', weight: 1.0 }, { tagCode: 'quiet', level: 'normal', weight: 0.6 }], travelUtility: 0.87, preferenceUtility: 0.89, placeQualityUtility: 0.96, memberUtility: 0.9 },
      u2: { participantId: 'u2', etaSeconds: 1260, staticDurationSeconds: 960, distanceMeters: 5600, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'food', level: 'high', weight: 1.0 }], travelUtility: 0.68, preferenceUtility: 0.9, placeQualityUtility: 0.96, memberUtility: 0.81 },
      u3: { participantId: 'u3', etaSeconds: 600, staticDurationSeconds: 480, distanceMeters: 2600, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'food', level: 'high', weight: 1.0 }], travelUtility: 0.89, preferenceUtility: 0.94, placeQualityUtility: 0.96, memberUtility: 0.92 },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [],
      warnings: [],
      aiSummaryKey: 'fe2.recommendation_data.p7_summary',
    },
  },
  {
    placeId: 'p8',
    canonicalCandidateKey: 'google:ChIJ_p8_arabica_diamond_plaza',
    providerPlaceId: 'ChIJ_p8_arabica_diamond_plaza',
    rank: 8,
    name: '% Arabica - Diamond Plaza',
    address: '34 Lê Duẩn, P. Bến Nghé, Quận 1, TP.HCM',
    categories: ['coffee', 'mall', 'parking'],
    rating: 4.4,
    userRatingCount: 720,
    scaleLabel: 'batch',
    lat: 10.7804,
    lng: 106.6989,
    avgEtaSeconds: 1020,
    maxEtaSeconds: 1500,
    etaRangeSeconds: 720,
    paretoLevel: 2,
    inclusionProbability: 0.65,
    voteCount: 0,
    opening: {
      openNow: true,
      statusAtScheduled: 'OPEN',
      source: 'CURRENT',
      fallbackToRegularHours: false,
      closingStatus: 'OK',
      nextClosingAt: '22:00',
      secondsUntilClose: 10800,
      hoursKeys: ['fe2.recommendation_data.p8_hours_1'],
    },
    weather: {
      outdoorExposure: 'INDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'LIGHT_RAIN',
      temperatureCelsius: 27,
      precipitationProbabilityPct: 60,
      windSpeedKmh: 12,
      hasWeatherWarning: false,
    },
    memberEtas: [
      { participantId: 'u1', name: 'Bạn', etaSeconds: 780, staticDurationSeconds: 600, distanceMeters: 3400, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u2', name: 'Việt', etaSeconds: 1500, staticDurationSeconds: 1200, distanceMeters: 6700, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u3', name: 'Minh', etaSeconds: 780, staticDurationSeconds: 660, distanceMeters: 3500, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
    ],
    viewerFeaturesByMember: {
      u1: { participantId: 'u1', etaSeconds: 780, staticDurationSeconds: 600, distanceMeters: 3400, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'coffee', level: 'high', weight: 1.0 }, { tagCode: 'mall', level: 'normal', weight: 0.6 }], travelUtility: 0.82, preferenceUtility: 0.88, placeQualityUtility: 0.88, memberUtility: 0.85 },
      u2: { participantId: 'u2', etaSeconds: 1500, staticDurationSeconds: 1200, distanceMeters: 6700, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'parking', level: 'high', weight: 1.0 }], travelUtility: 0.6, preferenceUtility: 0.85, placeQualityUtility: 0.88, memberUtility: 0.74 },
      u3: { participantId: 'u3', etaSeconds: 780, staticDurationSeconds: 660, distanceMeters: 3500, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'mall', level: 'high', weight: 1.0 }], travelUtility: 0.82, preferenceUtility: 0.84, placeQualityUtility: 0.88, memberUtility: 0.84 },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [],
      warnings: [],
      aiSummaryKey: 'fe2.recommendation_data.p8_summary',
    },
  },
  {
    placeId: 'p9',
    canonicalCandidateKey: 'google:ChIJ_p9_blank_lounge_landmark',
    providerPlaceId: 'ChIJ_p9_blank_lounge_landmark',
    rank: 9,
    name: ' Soares Cafe & Acoustic Lounge',
    address: '42 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP.HCM',
    categories: ['coffee', 'entertainment'],
    rating: 4.4,
    userRatingCount: 530,
    scaleLabel: 'cluster',
    lat: 10.7736,
    lng: 106.7038,
    avgEtaSeconds: 1100,
    maxEtaSeconds: 1620,
    etaRangeSeconds: 780,
    paretoLevel: 2,
    inclusionProbability: 0.58,
    voteCount: 0,
    opening: {
      openNow: true,
      statusAtScheduled: 'OPEN',
      source: 'CURRENT',
      fallbackToRegularHours: false,
      closingStatus: 'OK',
      nextClosingAt: '23:00',
      secondsUntilClose: 14400,
      hoursKeys: ['fe2.recommendation_data.p9_hours_1'],
    },
    weather: {
      outdoorExposure: 'INDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'LIGHT_RAIN',
      temperatureCelsius: 27,
      precipitationProbabilityPct: 65,
      windSpeedKmh: 14,
      hasWeatherWarning: false,
    },
    memberEtas: [
      { participantId: 'u1', name: 'Bạn', etaSeconds: 840, staticDurationSeconds: 660, distanceMeters: 3600, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u2', name: 'Việt', etaSeconds: 1620, staticDurationSeconds: 1260, distanceMeters: 7100, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u3', name: 'Minh', etaSeconds: 840, staticDurationSeconds: 720, distanceMeters: 3700, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
    ],
    viewerFeaturesByMember: {
      u1: { participantId: 'u1', etaSeconds: 840, staticDurationSeconds: 660, distanceMeters: 3600, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'coffee', level: 'high', weight: 1.0 }], travelUtility: 0.79, preferenceUtility: 0.83, placeQualityUtility: 0.85, memberUtility: 0.81 },
      u2: { participantId: 'u2', etaSeconds: 1620, staticDurationSeconds: 1260, distanceMeters: 7100, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'entertainment', level: 'high', weight: 1.0 }], travelUtility: 0.55, preferenceUtility: 0.86, placeQualityUtility: 0.85, memberUtility: 0.72 },
      u3: { participantId: 'u3', etaSeconds: 840, staticDurationSeconds: 720, distanceMeters: 3700, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'entertainment', level: 'normal', weight: 0.6 }], travelUtility: 0.79, preferenceUtility: 0.78, placeQualityUtility: 0.85, memberUtility: 0.8 },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [],
      warnings: [],
      aiSummaryKey: 'fe2.recommendation_data.p9_summary',
    },
  },
  {
    placeId: 'p10',
    canonicalCandidateKey: 'google:ChIJ_p10_cgv_vincom_dong_khoi',
    providerPlaceId: 'ChIJ_p10_cgv_vincom_dong_khoi',
    rank: 10,
    name: 'CGV & Cafe Lounge - Vincom Đồng Khởi',
    address: '72 Lê Thánh Tôn, P. Bến Nghé, Quận 1, TP.HCM',
    categories: ['movie', 'mall', 'entertainment'],
    rating: 4.5,
    userRatingCount: 1940,
    scaleLabel: 'cluster',
    lat: 10.7779,
    lng: 106.7022,
    avgEtaSeconds: 1080,
    maxEtaSeconds: 1620,
    etaRangeSeconds: 840,
    paretoLevel: 3,
    inclusionProbability: 0.52,
    voteCount: 0,
    opening: {
      openNow: true,
      statusAtScheduled: 'OPEN',
      source: 'CURRENT',
      fallbackToRegularHours: false,
      closingStatus: 'OK',
      nextClosingAt: '23:45',
      secondsUntilClose: 17100,
      hoursKeys: ['fe2.recommendation_data.p10_hours_1'],
    },
    weather: {
      outdoorExposure: 'INDOOR',
      dataStatus: 'AVAILABLE',
      conditionCode: 'LIGHT_RAIN',
      temperatureCelsius: 27,
      precipitationProbabilityPct: 60,
      windSpeedKmh: 12,
      hasWeatherWarning: false,
    },
    memberEtas: [
      { participantId: 'u1', name: 'Bạn', etaSeconds: 780, staticDurationSeconds: 600, distanceMeters: 3300, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u2', name: 'Việt', etaSeconds: 1620, staticDurationSeconds: 1260, distanceMeters: 7000, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
      { participantId: 'u3', name: 'Minh', etaSeconds: 840, staticDurationSeconds: 720, distanceMeters: 3600, travelMode: 'TWO_WHEELER', routeStatus: 'OK' },
    ],
    viewerFeaturesByMember: {
      u1: { participantId: 'u1', etaSeconds: 780, staticDurationSeconds: 600, distanceMeters: 3300, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'movie', level: 'normal', weight: 0.6 }, { tagCode: 'mall', level: 'normal', weight: 0.6 }], travelUtility: 0.81, preferenceUtility: 0.78, placeQualityUtility: 0.9, memberUtility: 0.82 },
      u2: { participantId: 'u2', etaSeconds: 1620, staticDurationSeconds: 1260, distanceMeters: 7000, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'movie', level: 'high', weight: 1.0 }], travelUtility: 0.55, preferenceUtility: 0.89, placeQualityUtility: 0.9, memberUtility: 0.74 },
      u3: { participantId: 'u3', etaSeconds: 840, staticDurationSeconds: 720, distanceMeters: 3600, travelMode: 'TWO_WHEELER', matchedTags: [{ tagCode: 'entertainment', level: 'high', weight: 1.0 }], travelUtility: 0.79, preferenceUtility: 0.85, placeQualityUtility: 0.9, memberUtility: 0.83 },
    },
    explanation: {
      summaryCode: 'FAIR_PARETO_RANKED',
      facts: [],
      warnings: [],
      aiSummaryKey: 'fe2.recommendation_data.p10_summary',
    },
  },
];

function makeUuidLike(prefix: string): string {
  const rand = Math.random().toString(16).slice(2, 10);
  return `${prefix}-${Date.now().toString(16).slice(-6)}-${rand}`;
}

interface RecommendationState {
  // Server sync state
  activeMeetupId: string | null;
  activeViewerUserId: string | null;
  activeMeetupDetail: MeetupDetailResponse | null;
  participantNamesById: Record<string, string>;
  meetupMembers: MeetupMemberProfile[];
  missingLocationMemberNames: string[];
  includedMemberCount: number;
  voteCountsByCandidateKey: Record<string, number>;
  apiError: ApiError | null;
  isApiLoading: boolean;
  hasServerData: boolean;
  impressedCandidateKeys: string[];

  // Run & Temporal Context (FE-23 + BE Phase 9.1–9.3 round lifecycle)
  runId: string;
  runStatus: RecommendationRunStatus;
  runPreferenceRound: number | null;
  runScheduleRevisionSnapshot: number | null;
  runCollectionCycleSnapshot: number | null;
  runFailureCode: string | null;
  runSearchRadius: RecommendationSearchRadiusInfo | null;
  runWarningsFromServer: string[];
  preferenceCollectionStatus: 'COLLECTING' | 'LOCKED';
  preferenceRound: number;
  scheduleRevision: number;
  collectionCycle: number;
  scheduleStatus: 'PENDING' | null;
  preferenceDeadlineAt: string | null;
  preferenceClosedAt: string | null;
  preferenceDeadlinePassed: boolean;
  activeRecommendationRunId: string | null;
  categoryMode: RecommendationCategoryMode;
  selectedLegacyCategories: LegacyRecommendationCategory[];
  isReopeningPreferenceRound: boolean;
  isClosingPreferenceEarly: boolean;
  isStartingNewCollection: boolean;
  pendingRunIdempotency: {
    meetupId: string;
    round: number;
    payloadKey: string;
    idempotencyKey: string;
  } | null;
  pendingStartNewIdempotency: {
    meetupId: string;
    payloadKey: string;
    idempotencyKey: string;
  } | null;
  scheduledAtSnapshot: string;
  currentMeetupScheduledAt: string;
  contextStatus: RecommendationContextStatus;
  openingFilter: OpeningFilterMode;
  sortBy: SortOption;

  // Travel Mode & Traffic (FE-24)
  myTravelMode: TravelMode | null;
  myMaxTravelSeconds: number | null;
  isLoadingMyTravelMode: boolean;
  isSavingTravelMode: boolean;
  travelModeError: ApiError | null;
  memberTravelModes: Record<string, TravelMode>;
  requestedRoutingPreference: RoutingPreference;
  effectiveRoutingPreference: RoutingPreference;

  // Weather Policy (FE-25)
  weatherPolicy: WeatherPolicy;
  weatherPolicyRequested: WeatherPolicy;
  weatherPolicyEffective: WeatherPolicy;
  simulateWeatherFilterRelaxed: boolean;

  // Viewer-aware Projection (FE-27)
  currentViewerId: string;
  votedCandidateKey: string | null;
  finalizedCandidateKey: string | null;
  favoriteCandidateKeys: string[];
  lastSyncedRunId: string | null;

  // Impression & Feedback Tracking (FE-22)
  impressedRunIds: string[];
  feedbackLogs: FeedbackLogEntry[];
  simulateSilentFeedbackError: boolean;

  // AI Explanation Cache per Run (BE-27 / FE-16)
  aiExplanationsByCandidateKey: Record<string, AiExplanationItem['explanation']>;
  aiExplanationsRunId: string | null;
  aiExplanationsLanguage: 'vi' | 'en' | null;
  isAiExplanationLoading: boolean;
  aiExplanationError: ApiError | null;

  // Live Google Places Details Cache per Run (in-memory only)
  placeDetailsByCandidateKey: Record<string, RecommendationPlaceDetail>;
  placeDetailsRunId: string | null;
  isPlaceDetailsLoading: boolean;
  placeDetailsError: ApiError | null;

  // Base places
  basePlaces: RecommendationPlaceItem[];

  // Actions
  clearApiError: () => void;
  setParticipantNames: (namesById: Record<string, string>, viewerUserId?: string) => void;
  applyRealtimeVoteUpdate: (payload: {
    meetupId?: string;
    runId?: string;
    placeId?: string;
    voteCount?: number;
  }) => void;
  applyRealtimeMeetupFinalized: (payload: {
    meetupId?: string;
    runId?: string;
    placeId?: string;
    canonicalCandidateKey?: string;
  }) => void;
  setOpeningFilter: (mode: OpeningFilterMode) => void;
  setSortBy: (sort: SortOption) => void;
  setWeatherPolicy: (policy: WeatherPolicy) => void;
  setCategoryMode: (mode: RecommendationCategoryMode) => void;
  toggleLegacyCategory: (category: LegacyRecommendationCategory) => void;
  setMemberTravelMode: (participantId: string, mode: TravelMode) => void;
  setCurrentViewerId: (viewerId: string) => void;

  // Real Backend API Actions
  clearTravelModeError: () => void;
  syncMyTravelPreferenceLocal: (
    meetupId: string,
    travelMode: MeetupTravelMode | null,
    maxTravelSeconds: number | null
  ) => void;
  loadMyTravelModeFromServer: (meetupId: string) => Promise<void>;
  updateMyTravelPreferenceOnServer: (
    meetupId: string,
    input: { travelMode: MeetupTravelMode | null; maxTravelSeconds: number | null }
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  updateMyTravelModeOnServer: (
    meetupId: string,
    mode: TravelMode
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  loadRecommendationsForMeetup: (meetupId: string, runId?: string) => Promise<boolean>;
  refreshRecommendationRun: (
    meetupId: string,
    options?: {
      mode?: 'find' | 'refresh' | 'reopen_and_rerun';
      reopenIfLocked?: boolean;
    }
  ) => Promise<boolean>;
  reopenPreferenceCollectionOnServer: (
    meetupId: string,
    preferenceDeadlineAt?: string
  ) => Promise<{ ok: boolean; state?: ReopenPreferenceCollectionResponse }>;
  closePreferenceCollectionEarlyOnServer: (
    meetupId: string
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  startNewCollectionOnServer: (
    meetupId: string,
    options: string[],
    preferenceDeadlineAt: string
  ) => Promise<{
    ok: boolean;
    response?: StartNewMeetupCollectionResponse;
    error?: ApiError;
  }>;
  pollActiveRun: (
    meetupId: string,
    runId: string
  ) => Promise<'RUNNING' | 'COMPLETED' | 'FAILED' | 'ERROR'>;
  castVoteOnServer: (
    meetupId: string,
    canonicalCandidateKey: string,
    rank?: number
  ) => Promise<boolean>;
  finalizeOnServer: (
    meetupId: string,
    canonicalCandidateKey?: string,
    rank?: number
  ) => Promise<boolean>;
  toggleFavoriteOnServer: (canonicalCandidateKey: string, rank?: number) => Promise<boolean>;
  sendImpressionToServer: (
    meetupId: string,
    canonicalCandidateKey: string,
    rank: number
  ) => Promise<void>;
  sendFeedbackToServer: (
    meetupId: string,
    eventType: RecommendationFeedbackEventType,
    canonicalCandidateKey?: string,
    rank?: number
  ) => Promise<void>;
  replayRunOnServer: (meetupId: string) => Promise<ReplayRecommendationRunResponse | null>;
  loadAiExplanationsForRun: (
    meetupId: string,
    explicitRunId?: string,
    force?: boolean,
    language?: string
  ) => Promise<boolean>;
  loadPlaceDetailsForRun: (
    meetupId: string,
    explicitRunId?: string,
    force?: boolean
  ) => Promise<boolean>;
  hydrateMissingPlaceDetailsFromDirectory: (
    places?: RecommendationPlaceItem[]
  ) => Promise<void>;

  // Scenario Toggles (QoL Demo Tools)
  toggleStaleContextScenario: () => void;
  toggleTrafficFallbackScenario: () => void;
  toggleWeatherRelaxedScenario: () => void;
  toggleSilentFeedbackError: () => void;
  rerunForUpdatedContext: () => void;
  resetAllFiltersAndScenarios: () => void;

  // FE-22 & FE-27 Actions
  recordImpressionIfNeeded: (visiblePlaces: RecommendationPlaceItem[]) => void;
  recordFeedbackEvent: (
    actionType: Exclude<FeedbackActionType, 'RecommendationShown'>,
    canonicalCandidateKey: string,
    rank?: number
  ) => void;
  toggleVotePlace: (canonicalCandidateKey: string, rank?: number) => boolean;
  finalizePlace: (canonicalCandidateKey: string, rank?: number) => boolean;
  toggleFavoritePlace: (canonicalCandidateKey: string, rank?: number) => void;
}

export const useRecommendationStore = create<RecommendationState>((set, get) => ({
  activeMeetupId: null,
  activeViewerUserId: null,
  activeMeetupDetail: null,
  participantNamesById: {},
  meetupMembers: MOCK_MEETUP_MEMBERS,
  missingLocationMemberNames: [],
  includedMemberCount: MOCK_MEETUP_MEMBERS.length,
  voteCountsByCandidateKey: {},
  apiError: null,
  isApiLoading: false,
  hasServerData: false,
  impressedCandidateKeys: [],

  runId: 'run-7f9a2c01-b84e-4d12',
  runStatus: 'COMPLETED',
  runPreferenceRound: 1,
  runScheduleRevisionSnapshot: null,
  runCollectionCycleSnapshot: null,
  runFailureCode: null,
  runSearchRadius: null,
  runWarningsFromServer: [],
  preferenceCollectionStatus: 'COLLECTING',
  preferenceRound: 1,
  scheduleRevision: 0,
  collectionCycle: 1,
  scheduleStatus: null,
  preferenceDeadlineAt: null,
  preferenceClosedAt: null,
  preferenceDeadlinePassed: false,
  activeRecommendationRunId: null,
  categoryMode: 'group_preferences',
  selectedLegacyCategories: ['cafe'],
  isReopeningPreferenceRound: false,
  isClosingPreferenceEarly: false,
  isStartingNewCollection: false,
  pendingRunIdempotency: null,
  pendingStartNewIdempotency: null,
  scheduledAtSnapshot: '2026-11-05T19:00:00+07:00',
  currentMeetupScheduledAt: '2026-11-05T19:00:00+07:00',
  contextStatus: 'CURRENT_CONTEXT',
  openingFilter: 'OPEN_AT_SCHEDULED_TIME',
  sortBy: 'rank',

  myTravelMode: null,
  myMaxTravelSeconds: null,
  isLoadingMyTravelMode: false,
  isSavingTravelMode: false,
  travelModeError: null,
  memberTravelModes: {
    u1: 'TWO_WHEELER',
    u2: 'TWO_WHEELER',
    u3: 'TWO_WHEELER',
  },
  requestedRoutingPreference: 'TRAFFIC_AWARE',
  effectiveRoutingPreference: 'TRAFFIC_AWARE',

  weatherPolicy: 'WARN_ONLY',
  weatherPolicyRequested: 'WARN_ONLY',
  weatherPolicyEffective: 'WARN_ONLY',
  simulateWeatherFilterRelaxed: false,

  currentViewerId: 'u1',
  votedCandidateKey: null,
  finalizedCandidateKey: null,
  favoriteCandidateKeys: [],
  lastSyncedRunId: 'run-7f9a2c01-b84e-4d12',

  impressedRunIds: [],
  feedbackLogs: [],
  simulateSilentFeedbackError: false,

  aiExplanationsByCandidateKey: {},
  aiExplanationsRunId: null,
  aiExplanationsLanguage: null,
  isAiExplanationLoading: false,
  aiExplanationError: null,

  placeDetailsByCandidateKey: {},
  placeDetailsRunId: null,
  isPlaceDetailsLoading: false,
  placeDetailsError: null,

  basePlaces: INITIAL_PLACES,

  clearApiError: () => set({ apiError: null }),

  setParticipantNames: (namesById: Record<string, string>, viewerUserId?: string) =>
    set((state) => {
      const nextViewerUserId =
        viewerUserId && UUID_REGEX.test(viewerUserId) ? viewerUserId : state.activeViewerUserId;
      const mergedNames = { ...state.participantNamesById, ...namesById };

      if (!state.hasServerData) {
        return {
          participantNamesById: mergedNames,
          activeViewerUserId: nextViewerUserId,
        };
      }

      const matchedViewerParticipant = state.activeMeetupDetail?.participants.find(
        (p) => nextViewerUserId && p.userId.toLowerCase() === nextViewerUserId.toLowerCase()
      );
      const effectiveViewerParticipantId = matchedViewerParticipant?.id ?? state.currentViewerId;
      const resolveName = (participantId: string) =>
        resolveParticipantDisplayName(
          participantId,
          state.activeMeetupDetail,
          mergedNames,
          nextViewerUserId,
          effectiveViewerParticipantId
        );

      const liveUserIdsWithLocation = new Set(
        state.meetupMembers.map((member) => member.participantId.toLowerCase())
      );
      const firstResultEtas =
        state.runStatus === 'COMPLETED' && state.basePlaces.length > 0
          ? state.basePlaces[0].memberEtas
          : [];
      const includedParticipantIds =
        firstResultEtas.length > 0
          ? new Set(firstResultEtas.map((m) => m.participantId.toLowerCase()))
          : null;
      const { missingLocationMemberNames, includedMemberCount } = computeMissingLocationMemberNames(
        state.activeMeetupDetail,
        includedParticipantIds,
        liveUserIdsWithLocation,
        mergedNames,
        nextViewerUserId,
        effectiveViewerParticipantId
      );

      return {
        participantNamesById: mergedNames,
        activeViewerUserId: nextViewerUserId,
        currentViewerId: effectiveViewerParticipantId,
        meetupMembers: state.meetupMembers.map((member) => ({
          ...member,
          name: resolveName(member.participantId),
        })),
        missingLocationMemberNames,
        includedMemberCount,
        basePlaces: state.basePlaces.map((place) => ({
          ...place,
          memberEtas: place.memberEtas.map((m) => ({
            ...m,
            name: resolveName(m.participantId),
          })),
        })),
      };
    }),

  applyRealtimeVoteUpdate: (payload) =>
    set((state) => {
      if (payload.meetupId && state.activeMeetupId && payload.meetupId !== state.activeMeetupId) {
        return state;
      }
      if (typeof payload.voteCount !== 'number' || !payload.placeId) {
        return state;
      }
      const nextCounts = { ...state.voteCountsByCandidateKey };
      const nextPlaces = state.basePlaces.map((place) => {
        const matches =
          place.placeId === payload.placeId ||
          place.recommendationPlaceId === payload.placeId ||
          place.canonicalCandidateKey === payload.placeId ||
          place.providerPlaceId === payload.placeId;
        if (!matches) return place;
        nextCounts[place.canonicalCandidateKey] = payload.voteCount as number;
        return { ...place, voteCount: payload.voteCount as number };
      });
      return {
        voteCountsByCandidateKey: nextCounts,
        basePlaces: nextPlaces,
      };
    }),

  applyRealtimeMeetupFinalized: (payload) =>
    set((state) => {
      if (payload.meetupId && state.activeMeetupId && payload.meetupId !== state.activeMeetupId) {
        return state;
      }
      const matched = state.basePlaces.find(
        (p) =>
          (payload.canonicalCandidateKey &&
            p.canonicalCandidateKey === payload.canonicalCandidateKey) ||
          (payload.placeId &&
            (p.placeId === payload.placeId ||
              p.recommendationPlaceId === payload.placeId ||
              p.providerPlaceId === payload.placeId))
      );
      const nextFinalizedKey =
        matched?.canonicalCandidateKey ??
        payload.canonicalCandidateKey ??
        state.finalizedCandidateKey;
      return {
        finalizedCandidateKey: nextFinalizedKey,
      };
    }),

  clearTravelModeError: () => set({ travelModeError: null }),

  syncMyTravelPreferenceLocal: (
    meetupId: string,
    travelMode: MeetupTravelMode | null,
    maxTravelSeconds: number | null
  ) =>
    set((state) => {
      if (state.activeMeetupId?.toLowerCase() !== meetupId.toLowerCase()) {
        return {};
      }
      const viewerId = useAuthStore.getState().user?.id ?? state.currentViewerId;
      const effectiveMode: TravelMode = travelMode === 'DRIVE' ? 'DRIVE' : 'TWO_WHEELER';
      return {
        myTravelMode: travelMode,
        myMaxTravelSeconds: maxTravelSeconds,
        memberTravelModes: {
          ...state.memberTravelModes,
          [viewerId]: effectiveMode,
          ...(state.currentViewerId ? { [state.currentViewerId]: effectiveMode } : {}),
        },
        activeMeetupDetail: state.activeMeetupDetail
          ? {
              ...state.activeMeetupDetail,
              participants: state.activeMeetupDetail.participants.map((p) =>
                p.userId.toLowerCase() === viewerId.toLowerCase() ||
                p.id.toLowerCase() === state.currentViewerId.toLowerCase()
                  ? { ...p, travelMode, maxTravelSeconds }
                  : p
              ),
            }
          : state.activeMeetupDetail,
      };
    }),

  loadMyTravelModeFromServer: async (meetupId: string) => {
    if (!UUID_REGEX.test(meetupId)) return;
    set({ isLoadingMyTravelMode: true, travelModeError: null });
    try {
      const pref = await recommendationService.getMyMeetupPreferences(meetupId);
      const viewerId = useAuthStore.getState().user?.id ?? get().currentViewerId;
      const mode: TravelMode = pref.travelMode === 'DRIVE' ? 'DRIVE' : 'TWO_WHEELER';
      set((state) => ({
        isLoadingMyTravelMode: false,
        myTravelMode: pref.travelMode ?? null,
        myMaxTravelSeconds: pref.maxTravelSeconds ?? null,
        memberTravelModes: {
          ...state.memberTravelModes,
          [viewerId]: mode,
        },
      }));
    } catch (err) {
      set({
        isLoadingMyTravelMode: false,
        travelModeError: normalizeApiError(err),
      });
    }
  },

  updateMyTravelPreferenceOnServer: async (
    meetupId: string,
    input: { travelMode: MeetupTravelMode | null; maxTravelSeconds: number | null }
  ) => {
    if (!UUID_REGEX.test(meetupId)) {
      return { ok: false };
    }
    set({ isSavingTravelMode: true, travelModeError: null });
    try {
      const state = get();
      const detail = state.activeMeetupDetail;
      const expectedCollectionCycle = detail?.collectionCycle ?? state.collectionCycle ?? 1;
      const expectedPreferenceRound = detail?.preferenceRound ?? state.preferenceRound ?? 1;

      const currentPref = await recommendationService.getMyMeetupPreferences(meetupId);
      const explicitPrefs = currentPref.hasExplicitMeetupPreference
        ? currentPref.tags
            .filter((tag) => tag.source === 'meetup_input')
            .map((tag) => ({ activityTagId: tag.activityTagId, level: tag.level }))
        : [];
      const sanitizedMaxTravelSeconds =
        input.maxTravelSeconds === null
          ? null
          : Math.min(10_800, Math.max(1, Math.round(input.maxTravelSeconds)));

      const updated = await recommendationService.saveMyMeetupPreferences(meetupId, {
        preferences: explicitPrefs,
        budgetVnd: currentPref.budgetVnd ?? null,
        maxTravelSeconds: sanitizedMaxTravelSeconds,
        travelMode: input.travelMode,
        expectedCollectionCycle,
        expectedPreferenceRound,
      });

      const viewerId = updated.userId || useAuthStore.getState().user?.id || get().currentViewerId;
      const participantEntityId = updated.participantId || get().currentViewerId;
      const savedTravelMode: MeetupTravelMode | null = updated.travelMode ?? null;
      const savedMaxTravelSeconds: number | null = updated.maxTravelSeconds ?? null;
      const effectiveMode: TravelMode = savedTravelMode === 'DRIVE' ? 'DRIVE' : 'TWO_WHEELER';

      set((curr) => ({
        isSavingTravelMode: false,
        travelModeError: null,
        myTravelMode: savedTravelMode,
        myMaxTravelSeconds: savedMaxTravelSeconds,
        memberTravelModes: {
          ...curr.memberTravelModes,
          [viewerId]: effectiveMode,
          ...(participantEntityId ? { [participantEntityId]: effectiveMode } : {}),
          ...(curr.currentViewerId ? { [curr.currentViewerId]: effectiveMode } : {}),
        },
        activeMeetupDetail: curr.activeMeetupDetail
          ? {
              ...curr.activeMeetupDetail,
              participants: curr.activeMeetupDetail.participants.map((p) =>
                p.userId.toLowerCase() === viewerId.toLowerCase() ||
                p.id.toLowerCase() === participantEntityId.toLowerCase()
                  ? { ...p, travelMode: savedTravelMode, maxTravelSeconds: savedMaxTravelSeconds }
                  : p
              ),
            }
          : curr.activeMeetupDetail,
        basePlaces: curr.basePlaces.map((place) => {
          const prevViewer = place.viewerFeaturesByMember[curr.currentViewerId];
          return {
            ...place,
            memberEtas: place.memberEtas.map((m) =>
              m.participantId.toLowerCase() === participantEntityId.toLowerCase() ||
              m.participantId.toLowerCase() === viewerId.toLowerCase()
                ? { ...m, travelMode: effectiveMode }
                : m
            ),
            ...(prevViewer
              ? {
                  viewerFeaturesByMember: {
                    ...place.viewerFeaturesByMember,
                    [curr.currentViewerId]: {
                      ...prevViewer,
                      travelMode: effectiveMode,
                    },
                  },
                }
              : {}),
          };
        }),
      }));

      return { ok: true };
    } catch (err) {
      const normalized = normalizeApiError(err);
      set({
        isSavingTravelMode: false,
        travelModeError: normalized,
      });
      if (
        normalized.serverCode === 'PREFERENCE_ROUND_MISMATCH' ||
        normalized.serverCode === 'MEETUP_COLLECTION_CYCLE_MISMATCH' ||
        normalized.serverCode === 'PREFERENCE_COLLECTION_CLOSED' ||
        normalized.serverCode === 'PREFERENCE_COLLECTION_CLOSED_EARLY' ||
        normalized.serverCode === 'PREFERENCE_DEADLINE_PASSED'
      ) {
        void get().loadRecommendationsForMeetup(meetupId);
      }
      return { ok: false, error: normalized };
    }
  },

  updateMyTravelModeOnServer: async (meetupId: string, mode: TravelMode) =>
    get().updateMyTravelPreferenceOnServer(meetupId, {
      travelMode: mode,
      maxTravelSeconds: get().myMaxTravelSeconds,
    }),

  loadRecommendationsForMeetup: async (meetupId: string, explicitRunId?: string) => {
    const prev = get();
    const authUserId = useAuthStore.getState().user?.id;
    const isSameMeetup =
      prev.activeMeetupId === meetupId &&
      (!authUserId ||
        prev.activeViewerUserId?.toLowerCase() === authUserId.toLowerCase());
    set({
      isApiLoading: true,
      apiError: null,
      activeMeetupId: meetupId,
      activeViewerUserId: authUserId ?? null,
      ...(isSameMeetup
        ? {}
        : {
            activeMeetupDetail: null,
            runId: '',
            lastSyncedRunId: null,
            runStatus: 'IDLE',
            runPreferenceRound: null,
            runScheduleRevisionSnapshot: null,
            runCollectionCycleSnapshot: null,
            scheduledAtSnapshot: '',
            currentMeetupScheduledAt: '',
            contextStatus: 'CURRENT_CONTEXT',
            openingFilter: 'OPEN_AT_SCHEDULED_TIME',
            sortBy: 'rank',
            weatherPolicy: 'WARN_ONLY',
            weatherPolicyRequested: 'WARN_ONLY',
            weatherPolicyEffective: 'WARN_ONLY',
            myTravelMode: null,
            myMaxTravelSeconds: null,
            travelModeError: null,
            basePlaces: [],
            meetupMembers: [],
            missingLocationMemberNames: [],
            includedMemberCount: 0,
            voteCountsByCandidateKey: {},
            hasServerData: false,
            votedCandidateKey: null,
            finalizedCandidateKey: null,
            runSearchRadius: null,
            runWarningsFromServer: [],
            runFailureCode: null,
            aiExplanationsByCandidateKey: {},
            aiExplanationsRunId: null,
            aiExplanationsLanguage: null,
            aiExplanationError: null,
            placeDetailsByCandidateKey: {},
            placeDetailsRunId: null,
            isPlaceDetailsLoading: false,
            placeDetailsError: null,
          }),
    });
    try {
      const [meetup, favorites] = await Promise.all([
        recommendationService.getMeetupDetail(meetupId),
        recommendationService.listFavorites().catch(() => []),
      ]);

      const state = get();
      const prefStatus = meetup.preferenceCollectionStatus ?? 'COLLECTING';
      const prefRound = meetup.preferenceRound ?? 1;
      const scheduleRevision = meetup.scheduleRevision ?? 0;
      const collectionCycle = meetup.collectionCycle ?? 1;
      const scheduleStatus = meetup.scheduleStatus ?? (meetup.scheduledAt ? null : 'PENDING');
      const prefDeadlineAt = meetup.preferenceDeadlineAt ?? null;
      const prefClosedAt = meetup.preferenceClosedAt ?? null;
      const prefDeadlinePassed = Boolean(meetup.preferenceDeadlinePassed);
      const meetupActiveRunId =
        meetup.activeRecommendationRunId ?? meetup.latestRecommendationRunId ?? null;

      // Priority: explicit param > chosen finalized run > meetup activeRecommendationRunId > local same-meetup run when LOCKED
      const candidateRunId =
        explicitRunId && UUID_REGEX.test(explicitRunId)
          ? explicitRunId
          : meetup.chosenRunId ??
            (meetupActiveRunId && UUID_REGEX.test(meetupActiveRunId)
              ? meetupActiveRunId
              : undefined) ??
            (isSameMeetup && UUID_REGEX.test(prev.runId) && prefStatus === 'LOCKED'
              ? prev.runId
              : undefined);

      // IMPORTANT (BE v8.8): Never auto-POST createRun when entering a meetup without an active run;
      // members would receive 403 and organizers would prematurely lock COLLECTING preferences.
      if (!candidateRunId) {
        const idleViewerParticipant = meetup.participants.find(
          (p) => authUserId && p.userId.toLowerCase() === authUserId.toLowerCase()
        );
        const idleViewerId = idleViewerParticipant?.id ?? authUserId ?? state.currentViewerId;
        const latestNames = get().participantNamesById;
        const { meetupMembers, missingLocationMemberNames, includedMemberCount } =
          await fetchCandidateDetailsAndMemberLocations(
            meetupId,
            meetup,
            idleViewerId,
            latestNames,
            false,
            null
          );
        const idleParticipant = meetup.participants.find(
          (p) =>
            (authUserId && p.userId.toLowerCase() === authUserId.toLowerCase()) ||
            p.id.toLowerCase() === idleViewerId.toLowerCase()
        );
        const idleTravelMode = idleParticipant?.travelMode ?? null;
        const idleMaxTravelSeconds = idleParticipant?.maxTravelSeconds ?? null;
        set({
          activeMeetupId: meetupId,
          activeViewerUserId: authUserId ?? null,
          activeMeetupDetail: meetup,
          meetupMembers,
          missingLocationMemberNames,
          includedMemberCount,
          preferenceCollectionStatus: prefStatus,
          preferenceRound: prefRound,
          scheduleRevision,
          collectionCycle,
          scheduleStatus,
          preferenceDeadlineAt: prefDeadlineAt,
          preferenceClosedAt: prefClosedAt,
          preferenceDeadlinePassed: prefDeadlinePassed,
          activeRecommendationRunId: meetupActiveRunId,
          runId: '',
          runStatus: 'IDLE',
          runPreferenceRound: prefRound,
          runScheduleRevisionSnapshot: null,
          runCollectionCycleSnapshot: null,
          runFailureCode: null,
          runSearchRadius: null,
          runWarningsFromServer: [],
          scheduledAtSnapshot: meetup.scheduledAt ?? '',
          currentMeetupScheduledAt: meetup.scheduledAt ?? '',
          weatherPolicyRequested: 'WARN_ONLY',
          weatherPolicyEffective: 'WARN_ONLY',
          contextStatus: 'CURRENT_CONTEXT',
          myTravelMode: idleTravelMode,
          myMaxTravelSeconds: idleMaxTravelSeconds,
          currentViewerId: idleViewerId,
          basePlaces: [],
          votedCandidateKey: null,
          finalizedCandidateKey: null,
          favoriteCandidateKeys: favorites.map((f) => f.canonicalCandidateKey),
          isApiLoading: false,
          hasServerData: true,
          apiError: null,
        });
        return true;
      }

      const run = await recommendationService.getRun(meetupId, candidateRunId);
      const isCompleted = run.status === 'COMPLETED';
      const viewerParticipantFromMeetup = meetup.participants.find(
        (p) => authUserId && p.userId.toLowerCase() === authUserId.toLowerCase()
      );
      const viewerParticipantId =
        run.results.find((r) => r.viewerFeature)?.viewerFeature?.participantId ??
        viewerParticipantFromMeetup?.id ??
        authUserId ??
        state.currentViewerId;
      const latestNames = get().participantNamesById;
      const hasServerVoteCounts =
        isCompleted && run.results.some((r) => typeof r.voteCount === 'number');
      const nextVoteCounts = hasServerVoteCounts
        ? Object.fromEntries(
            run.results.map((r) => [
              r.candidate.canonicalCandidateKey,
              typeof r.voteCount === 'number' ? r.voteCount : 0,
            ])
          )
        : run.id === state.runId
          ? state.voteCountsByCandidateKey
          : {};
      const {
        candidateDetailsByProviderId,
        meetupMembers,
        missingLocationMemberNames,
        includedMemberCount,
      } = await fetchCandidateDetailsAndMemberLocations(
        meetupId,
        meetup,
        viewerParticipantId,
        latestNames,
        isCompleted,
        isCompleted ? run : null
      );

      const mappedPlaces = isCompleted
        ? run.results.map((r) =>
            mapApiResultToPlaceItem(
              r,
              meetup,
              viewerParticipantId,
              candidateDetailsByProviderId,
              latestNames,
              nextVoteCounts
            )
          )
        : [];

      const callerParticipantFromMeetup = meetup.participants.find(
        (p) =>
          (authUserId && p.userId.toLowerCase() === authUserId.toLowerCase()) ||
          p.id.toLowerCase() === (viewerParticipantId ?? '').toLowerCase()
      );
      const callerTravelModeFromMeetup = callerParticipantFromMeetup?.travelMode ?? null;
      const callerMaxTravelFromMeetup = callerParticipantFromMeetup?.maxTravelSeconds ?? null;

      const myVotedKey =
        run.myVoteRecommendationPlaceId !== undefined
          ? run.myVoteRecommendationPlaceId
            ? mappedPlaces.find(
                (p) =>
                  p.recommendationPlaceId === run.myVoteRecommendationPlaceId ||
                  p.placeId === run.myVoteRecommendationPlaceId
              )?.canonicalCandidateKey ?? null
            : null
          : run.id === state.runId
            ? state.votedCandidateKey
            : null;

      const finalizedPlace = meetup.chosenRecommendationPlaceId
        ? mappedPlaces.find(
            (p) =>
              p.recommendationPlaceId === meetup.chosenRecommendationPlaceId ||
              p.placeId === meetup.chosenRecommendationPlaceId
          )?.canonicalCandidateKey ?? null
        : null;

      const keepAiCache = get().aiExplanationsRunId === run.id;
      const keepPlaceDetailsCache = get().placeDetailsRunId === run.id;
      set({
        activeMeetupId: meetupId,
        activeViewerUserId: authUserId ?? null,
        activeMeetupDetail: meetup,
        meetupMembers,
        missingLocationMemberNames,
        includedMemberCount,
        voteCountsByCandidateKey: nextVoteCounts,
        preferenceCollectionStatus: prefStatus,
        preferenceRound: prefRound,
        scheduleRevision,
        collectionCycle,
        scheduleStatus,
        preferenceDeadlineAt: prefDeadlineAt,
        preferenceClosedAt: prefClosedAt,
        preferenceDeadlinePassed: prefDeadlinePassed,
        activeRecommendationRunId: meetupActiveRunId ?? run.id,
        runId: run.id,
        runStatus: run.status,
        runPreferenceRound: run.preferenceRound ?? null,
        runScheduleRevisionSnapshot: run.scheduleRevisionSnapshot ?? null,
        runCollectionCycleSnapshot: run.collectionCycleSnapshot ?? null,
        runFailureCode: run.failureCode ?? null,
        runSearchRadius: run.searchRadius ?? null,
        runWarningsFromServer: run.warnings ?? [],
        lastSyncedRunId: run.id,
        scheduledAtSnapshot: run.scheduledAtSnapshot,
        currentMeetupScheduledAt: meetup.scheduledAt ?? '',
        contextStatus: run.contextStatus,
        openingFilter: run.openingFilter,
        requestedRoutingPreference: run.routingPreferenceRequested,
        effectiveRoutingPreference: run.routingPreferenceEffective,
        weatherPolicy: run.weatherPolicyRequested ?? 'WARN_ONLY',
        weatherPolicyRequested: run.weatherPolicyRequested ?? 'WARN_ONLY',
        weatherPolicyEffective: run.weatherPolicyEffective ?? 'WARN_ONLY',
        myTravelMode: callerTravelModeFromMeetup,
        myMaxTravelSeconds: callerMaxTravelFromMeetup,
        currentViewerId: viewerParticipantId,
        basePlaces: mappedPlaces,
        votedCandidateKey: myVotedKey,
        finalizedCandidateKey: finalizedPlace,
        favoriteCandidateKeys: favorites.map((f) => f.canonicalCandidateKey),
        ...(keepAiCache
          ? {}
          : {
              aiExplanationsByCandidateKey: {},
              aiExplanationsRunId: null,
              aiExplanationsLanguage: null,
              aiExplanationError: null,
            }),
        ...(keepPlaceDetailsCache
          ? {}
          : {
              placeDetailsByCandidateKey: {},
              placeDetailsRunId: null,
              isPlaceDetailsLoading: false,
              placeDetailsError: null,
            }),
        isApiLoading: false,
        hasServerData: true,
        apiError: null,
      });
      return true;
    } catch (err) {
      set({
        isApiLoading: false,
        apiError: normalizeApiError(err),
      });
      return false;
    }
  },

  reopenPreferenceCollectionOnServer: async (
    meetupId: string,
    preferenceDeadlineAt?: string
  ) => {
    const state = get();
    const expectedRound = state.activeMeetupDetail?.preferenceRound ?? state.preferenceRound ?? 1;
    set({ isReopeningPreferenceRound: true, apiError: null });
    try {
      const updated = await recommendationService.reopenPreferenceCollection(
        meetupId,
        expectedRound,
        preferenceDeadlineAt
      );
      set((curr) => ({
        preferenceCollectionStatus: updated.preferenceCollectionStatus,
        preferenceRound: updated.preferenceRound,
        scheduleRevision: updated.scheduleRevision ?? curr.scheduleRevision,
        collectionCycle: updated.collectionCycle ?? curr.collectionCycle,
        preferenceDeadlineAt: updated.preferenceDeadlineAt ?? curr.preferenceDeadlineAt,
        preferenceClosedAt: updated.preferenceClosedAt ?? null,
        preferenceDeadlinePassed: false,
        activeRecommendationRunId: updated.activeRecommendationRunId,
        pendingRunIdempotency: null,
        isReopeningPreferenceRound: false,
        activeMeetupDetail: curr.activeMeetupDetail
          ? {
              ...curr.activeMeetupDetail,
              preferenceCollectionStatus: updated.preferenceCollectionStatus,
              preferenceRound: updated.preferenceRound,
              scheduleRevision:
                updated.scheduleRevision ?? curr.activeMeetupDetail.scheduleRevision,
              collectionCycle: updated.collectionCycle ?? curr.activeMeetupDetail.collectionCycle,
              preferenceDeadlineAt:
                updated.preferenceDeadlineAt ?? curr.activeMeetupDetail.preferenceDeadlineAt,
              preferenceClosedAt: updated.preferenceClosedAt,
              preferenceDeadlinePassed: false,
              activeRecommendationRunId: updated.activeRecommendationRunId,
            }
          : curr.activeMeetupDetail,
      }));
      return { ok: true, state: updated };
    } catch (err) {
      const normalized = normalizeApiError(err);
      set({
        isReopeningPreferenceRound: false,
        apiError: normalized,
      });
      if (
        normalized.serverCode === 'PREFERENCE_ROUND_MISMATCH' ||
        normalized.serverCode === 'MEETUP_COLLECTION_CYCLE_MISMATCH'
      ) {
        void get().loadRecommendationsForMeetup(meetupId);
      }
      return { ok: false };
    }
  },

  closePreferenceCollectionEarlyOnServer: async (meetupId: string) => {
    const state = get();
    const expectedRound = state.activeMeetupDetail?.preferenceRound ?? state.preferenceRound ?? 1;
    const expectedCycle = state.activeMeetupDetail?.collectionCycle ?? state.collectionCycle ?? 1;
    set({ isClosingPreferenceEarly: true, apiError: null });
    try {
      const closed = await meetupSchedulingService.closePreferenceCollectionEarly(meetupId, {
        expectedRound,
        ...(expectedCycle > 1 ? { expectedCollectionCycle: expectedCycle } : {}),
      });
      set((curr) => ({
        isClosingPreferenceEarly: false,
        preferenceCollectionStatus: closed.preferenceCollectionStatus,
        preferenceRound: closed.preferenceRound,
        scheduleRevision: closed.scheduleRevision ?? curr.scheduleRevision,
        collectionCycle: closed.collectionCycle ?? curr.collectionCycle,
        preferenceDeadlineAt: closed.preferenceDeadlineAt,
        preferenceClosedAt: closed.preferenceClosedAt ?? curr.preferenceClosedAt,
        activeRecommendationRunId: closed.activeRecommendationRunId,
        activeMeetupDetail: curr.activeMeetupDetail
          ? {
              ...curr.activeMeetupDetail,
              preferenceCollectionStatus: closed.preferenceCollectionStatus,
              preferenceRound: closed.preferenceRound,
              scheduleRevision:
                closed.scheduleRevision ?? curr.activeMeetupDetail.scheduleRevision,
              collectionCycle: closed.collectionCycle ?? curr.activeMeetupDetail.collectionCycle,
              preferenceDeadlineAt: closed.preferenceDeadlineAt,
              preferenceClosedAt: closed.preferenceClosedAt,
              activeRecommendationRunId: closed.activeRecommendationRunId,
            }
          : curr.activeMeetupDetail,
      }));
      return { ok: true };
    } catch (err) {
      const normalized = normalizeApiError(err);
      set({ isClosingPreferenceEarly: false, apiError: normalized });
      if (
        normalized.serverCode === 'PREFERENCE_ROUND_MISMATCH' ||
        normalized.serverCode === 'MEETUP_COLLECTION_CYCLE_MISMATCH' ||
        normalized.serverCode === 'PREFERENCE_COLLECTION_CLOSED' ||
        normalized.serverCode === 'MEETUP_TIME_POLL_FINALIZED'
      ) {
        void get().loadRecommendationsForMeetup(meetupId);
      }
      return { ok: false, error: normalized };
    }
  },

  startNewCollectionOnServer: async (
    meetupId: string,
    options: string[],
    preferenceDeadlineAt: string
  ) => {
    const state = get();
    const expectedScheduleRevision =
      state.activeMeetupDetail?.scheduleRevision ?? state.scheduleRevision ?? 0;
    const payload = {
      expectedScheduleRevision,
      options,
      preferenceDeadlineAt,
    };
    const payloadKey = JSON.stringify(payload);
    const reusedKey =
      state.pendingStartNewIdempotency &&
      state.pendingStartNewIdempotency.meetupId === meetupId &&
      state.pendingStartNewIdempotency.payloadKey === payloadKey
        ? state.pendingStartNewIdempotency.idempotencyKey
        : null;
    const idempotencyKey = reusedKey ?? generateUuidV4();
    set({
      isStartingNewCollection: true,
      apiError: null,
      pendingStartNewIdempotency: { meetupId, payloadKey, idempotencyKey },
    });

    try {
      const response = await meetupSchedulingService.startNewCollection(
        meetupId,
        payload,
        idempotencyKey
      );
      set({
        isStartingNewCollection: false,
        pendingStartNewIdempotency: null,
        pendingRunIdempotency: null,
        collectionCycle: response.collectionCycle,
        preferenceDeadlineAt: response.preferenceDeadlineAt,
        preferenceClosedAt: null,
        preferenceDeadlinePassed: false,
        scheduleStatus: 'PENDING',
        activeRecommendationRunId: null,
      });
      await get().loadRecommendationsForMeetup(meetupId);
      return { ok: true, response };
    } catch (err) {
      const normalized = normalizeApiError(err);
      const shouldResetIdempotency =
        normalized.serverCode === 'IDEMPOTENCY_KEY_REUSED' ||
        normalized.serverCode === 'MEETUP_SCHEDULE_REVISION_MISMATCH' ||
        normalized.serverCode === 'MEETUP_COLLECTION_CYCLE_MISMATCH' ||
        normalized.serverCode === 'RECOMMENDATION_RUN_IN_PROGRESS' ||
        normalized.serverCode === 'MEETUP_TIME_POLL_UNAVAILABLE';
      set({
        isStartingNewCollection: false,
        apiError: normalized,
        ...(shouldResetIdempotency ? { pendingStartNewIdempotency: null } : {}),
      });
      if (
        normalized.serverCode === 'MEETUP_SCHEDULE_REVISION_MISMATCH' ||
        normalized.serverCode === 'MEETUP_COLLECTION_CYCLE_MISMATCH'
      ) {
        void get().loadRecommendationsForMeetup(meetupId);
      }
      return { ok: false, error: normalized };
    }
  },

  pollActiveRun: async (meetupId: string, targetRunId: string) => {
    if (!UUID_REGEX.test(meetupId) || !UUID_REGEX.test(targetRunId)) {
      return 'ERROR';
    }
    try {
      const run = await recommendationService.getRun(meetupId, targetRunId);
      const curr = get();
      if (curr.activeMeetupId !== meetupId) {
        return run.status;
      }
      if (run.status === 'RUNNING') {
        set({
          runStatus: 'RUNNING',
          runPreferenceRound: run.preferenceRound ?? null,
          runScheduleRevisionSnapshot: run.scheduleRevisionSnapshot ?? null,
          runCollectionCycleSnapshot: run.collectionCycleSnapshot ?? null,
          runSearchRadius: run.searchRadius ?? null,
          runWarningsFromServer: run.warnings ?? [],
          weatherPolicy: run.weatherPolicyRequested ?? curr.weatherPolicy,
          weatherPolicyRequested: run.weatherPolicyRequested ?? curr.weatherPolicyRequested,
          weatherPolicyEffective: run.weatherPolicyEffective ?? curr.weatherPolicyEffective,
        });
        return 'RUNNING';
      }
      if (run.status === 'FAILED') {
        set({
          runStatus: 'FAILED',
          runFailureCode: run.failureCode ?? null,
          runScheduleRevisionSnapshot: run.scheduleRevisionSnapshot ?? null,
          runCollectionCycleSnapshot: run.collectionCycleSnapshot ?? null,
          runSearchRadius: run.searchRadius ?? null,
          runWarningsFromServer: run.warnings ?? [],
          weatherPolicy: run.weatherPolicyRequested ?? curr.weatherPolicy,
          weatherPolicyRequested: run.weatherPolicyRequested ?? curr.weatherPolicyRequested,
          weatherPolicyEffective: run.weatherPolicyEffective ?? curr.weatherPolicyEffective,
          pendingRunIdempotency: null,
        });
        return 'FAILED';
      }
      await get().loadRecommendationsForMeetup(meetupId, run.id);
      set({ pendingRunIdempotency: null });
      return 'COMPLETED';
    } catch {
      return 'ERROR';
    }
  },

  refreshRecommendationRun: async (meetupId: string, options) => {
    set({ isApiLoading: true, apiError: null, activeMeetupId: meetupId });
    try {
      let meetup = await recommendationService.getMeetupDetail(meetupId);
      const prefStatus = meetup.preferenceCollectionStatus ?? 'COLLECTING';
      const requestedMode =
        options?.mode ?? (options?.reopenIfLocked && prefStatus === 'LOCKED' ? 'reopen_and_rerun' : 'find');

      if (requestedMode === 'reopen_and_rerun' && prefStatus === 'LOCKED') {
        const expectedRound = meetup.preferenceRound ?? get().preferenceRound ?? 1;
        await recommendationService.reopenPreferenceCollection(meetupId, expectedRound);
        set({ pendingRunIdempotency: null });
        meetup = await recommendationService.getMeetupDetail(meetupId);
      } else if (requestedMode === 'find' && prefStatus === 'LOCKED') {
        set({
          isApiLoading: false,
          apiError: {
            code: 'unknown',
            status: 409,
            serverCode: 'PREFERENCE_COLLECTION_CLOSED',
          },
        });
        return false;
      }

      const state = get();
      const round = meetup.preferenceRound ?? state.preferenceRound ?? 1;
      const scheduleRevision = meetup.scheduleRevision ?? state.scheduleRevision ?? 0;
      const collectionCycle = meetup.collectionCycle ?? state.collectionCycle ?? 1;
      const radiusMeters = Math.min(
        MEETUP_RECOMMENDATION_MAX_RADIUS_M,
        Math.max(MEETUP_RADIUS_MIN_M, meetup.searchRadiusM || 5000)
      );
      const scopeFields =
        requestedMode === 'refresh'
          ? {
              refresh: true as const,
              expectedScheduleRevision: scheduleRevision,
              expectedCollectionCycle: collectionCycle,
              expectedPreferenceRound: round,
            }
          : {
              expectedScheduleRevision: scheduleRevision,
              expectedCollectionCycle: collectionCycle,
              expectedPreferenceRound: round,
            };
      const requestedWeatherPolicy: WeatherPolicy =
        state.weatherPolicy === 'OFF' ||
        state.weatherPolicy === 'WARN_ONLY' ||
        state.weatherPolicy === 'FILTER_OUTDOOR'
          ? state.weatherPolicy
          : 'WARN_ONLY';
      const payload: CreateRecommendationRunRequest =
        state.categoryMode === 'group_preferences'
          ? {
              ...scopeFields,
              topK: 5,
              categoryMode: 'group_preferences',
              filters: {
                openingFilter: state.openingFilter,
                weatherPolicy: requestedWeatherPolicy,
                radiusMeters,
              },
            }
          : {
              ...scopeFields,
              topK: 5,
              filters: {
                categories: normalizeLegacyCategories(
                  state.selectedLegacyCategories,
                  meetup.placeType ?? undefined
                ),
                openingFilter: state.openingFilter,
                weatherPolicy: requestedWeatherPolicy,
                radiusMeters,
              },
            };

      const payloadKey = JSON.stringify(payload);
      const reusedKey =
        state.pendingRunIdempotency &&
        state.pendingRunIdempotency.meetupId === meetupId &&
        state.pendingRunIdempotency.round === round &&
        state.pendingRunIdempotency.payloadKey === payloadKey
          ? state.pendingRunIdempotency.idempotencyKey
          : null;
      const idempotencyKey = reusedKey ?? generateUuidV4();
      set({
        pendingRunIdempotency: { meetupId, round, payloadKey, idempotencyKey },
      });

      const run = await recommendationService.createRun(
        meetupId,
        { ...payload, requestId: idempotencyKey },
        idempotencyKey
      );

      if (run.status === 'RUNNING') {
        set({
          activeMeetupId: meetupId,
          activeMeetupDetail: meetup,
          preferenceCollectionStatus: 'LOCKED',
          preferenceRound: round,
          scheduleRevision,
          collectionCycle,
          scheduleStatus: meetup.scheduleStatus ?? (meetup.scheduledAt ? null : 'PENDING'),
          preferenceDeadlineAt: meetup.preferenceDeadlineAt ?? null,
          preferenceClosedAt: meetup.preferenceClosedAt ?? null,
          preferenceDeadlinePassed: Boolean(meetup.preferenceDeadlinePassed),
          activeRecommendationRunId: run.id,
          runId: run.id,
          runStatus: 'RUNNING',
          runPreferenceRound: run.preferenceRound ?? null,
          runScheduleRevisionSnapshot: run.scheduleRevisionSnapshot ?? null,
          runCollectionCycleSnapshot: run.collectionCycleSnapshot ?? null,
          runFailureCode: null,
          runSearchRadius: run.searchRadius ?? null,
          runWarningsFromServer: run.warnings ?? [],
          weatherPolicy: run.weatherPolicyRequested ?? requestedWeatherPolicy,
          weatherPolicyRequested: run.weatherPolicyRequested ?? requestedWeatherPolicy,
          weatherPolicyEffective: run.weatherPolicyEffective ?? requestedWeatherPolicy,
          basePlaces: [],
          isApiLoading: false,
          hasServerData: true,
          apiError: null,
        });
        return true;
      }

      if (run.status === 'FAILED') {
        set({
          activeMeetupId: meetupId,
          activeMeetupDetail: meetup,
          runId: run.id,
          runStatus: 'FAILED',
          runPreferenceRound: run.preferenceRound ?? null,
          runScheduleRevisionSnapshot: run.scheduleRevisionSnapshot ?? null,
          runCollectionCycleSnapshot: run.collectionCycleSnapshot ?? null,
          runFailureCode: run.failureCode ?? null,
          runSearchRadius: run.searchRadius ?? null,
          runWarningsFromServer: run.warnings ?? [],
          weatherPolicy: run.weatherPolicyRequested ?? requestedWeatherPolicy,
          weatherPolicyRequested: run.weatherPolicyRequested ?? requestedWeatherPolicy,
          weatherPolicyEffective: run.weatherPolicyEffective ?? requestedWeatherPolicy,
          pendingRunIdempotency: null,
          isApiLoading: false,
          hasServerData: true,
          apiError: null,
        });
        return false;
      }

      const authUserId = useAuthStore.getState().user?.id;
      const viewerParticipantFromMeetup = meetup.participants.find(
        (p) => authUserId && p.userId.toLowerCase() === authUserId.toLowerCase()
      );
      const viewerParticipantId =
        run.results.find((r) => r.viewerFeature)?.viewerFeature?.participantId ??
        viewerParticipantFromMeetup?.id ??
        authUserId ??
        state.currentViewerId;
      const latestNames = get().participantNamesById;
      const {
        candidateDetailsByProviderId,
        meetupMembers,
        missingLocationMemberNames,
        includedMemberCount,
      } = await fetchCandidateDetailsAndMemberLocations(
        meetupId,
        meetup,
        viewerParticipantId,
        latestNames,
        true,
        run
      );

      const hasServerVoteCounts = run.results.some((r) => typeof r.voteCount === 'number');
      const nextVoteCounts = hasServerVoteCounts
        ? Object.fromEntries(
            run.results.map((r) => [
              r.candidate.canonicalCandidateKey,
              typeof r.voteCount === 'number' ? r.voteCount : 0,
            ])
          )
        : {};
      const mappedPlaces = run.results.map((r) =>
        mapApiResultToPlaceItem(
          r,
          meetup,
          viewerParticipantId,
          candidateDetailsByProviderId,
          latestNames,
          nextVoteCounts
        )
      );
      const myVotedKey = run.myVoteRecommendationPlaceId
        ? mappedPlaces.find(
            (p) =>
              p.recommendationPlaceId === run.myVoteRecommendationPlaceId ||
              p.placeId === run.myVoteRecommendationPlaceId
          )?.canonicalCandidateKey ?? null
        : null;

      set({
        activeMeetupId: meetupId,
        activeViewerUserId: authUserId ?? null,
        activeMeetupDetail: meetup,
        meetupMembers,
        missingLocationMemberNames,
        includedMemberCount,
        voteCountsByCandidateKey: nextVoteCounts,
        preferenceCollectionStatus: 'LOCKED',
        preferenceRound: round,
        scheduleRevision,
        collectionCycle,
        scheduleStatus: meetup.scheduleStatus ?? (meetup.scheduledAt ? null : 'PENDING'),
        preferenceDeadlineAt: meetup.preferenceDeadlineAt ?? null,
        preferenceClosedAt: meetup.preferenceClosedAt ?? null,
        preferenceDeadlinePassed: Boolean(meetup.preferenceDeadlinePassed),
        activeRecommendationRunId: run.id,
        runId: run.id,
        runStatus: 'COMPLETED',
        runPreferenceRound: run.preferenceRound ?? null,
        runScheduleRevisionSnapshot: run.scheduleRevisionSnapshot ?? null,
        runCollectionCycleSnapshot: run.collectionCycleSnapshot ?? null,
        runFailureCode: run.failureCode ?? null,
        runSearchRadius: run.searchRadius ?? null,
        runWarningsFromServer: run.warnings ?? [],
        pendingRunIdempotency: null,
        lastSyncedRunId: run.id,
        scheduledAtSnapshot: run.scheduledAtSnapshot,
        currentMeetupScheduledAt: meetup.scheduledAt ?? '',
        contextStatus: run.contextStatus,
        openingFilter: run.openingFilter,
        requestedRoutingPreference: run.routingPreferenceRequested,
        effectiveRoutingPreference: run.routingPreferenceEffective,
        weatherPolicy: run.weatherPolicyRequested ?? requestedWeatherPolicy,
        weatherPolicyRequested: run.weatherPolicyRequested ?? requestedWeatherPolicy,
        weatherPolicyEffective: run.weatherPolicyEffective ?? 'WARN_ONLY',
        currentViewerId: viewerParticipantId,
        basePlaces: mappedPlaces,
        votedCandidateKey: myVotedKey,
        finalizedCandidateKey: null,
        aiExplanationsByCandidateKey: {},
        aiExplanationsRunId: null,
        aiExplanationsLanguage: null,
        aiExplanationError: null,
        placeDetailsByCandidateKey: {},
        placeDetailsRunId: null,
        isPlaceDetailsLoading: false,
        placeDetailsError: null,
        isApiLoading: false,
        hasServerData: true,
        apiError: null,
      });
      return true;
    } catch (err) {
      const normalized = normalizeApiError(err);
      set({
        isApiLoading: false,
        apiError: normalized,
      });
      if (
        normalized.serverCode === 'PREFERENCE_ROUND_MISMATCH' ||
        normalized.serverCode === 'MEETUP_SCHEDULE_REVISION_MISMATCH' ||
        normalized.serverCode === 'MEETUP_COLLECTION_CYCLE_MISMATCH' ||
        normalized.serverCode === 'RECOMMENDATION_STALE_CONTEXT' ||
        normalized.serverCode === 'PREFERENCE_COLLECTION_CLOSED' ||
        normalized.serverCode === 'PREFERENCE_COLLECTION_OPEN' ||
        normalized.serverCode === 'MEETUP_SCHEDULE_REQUIRED' ||
        normalized.serverCode === 'IDEMPOTENCY_KEY_REUSED'
      ) {
        set({ pendingRunIdempotency: null });
        void get().loadRecommendationsForMeetup(meetupId);
      }
      return false;
    }
  },

  castVoteOnServer: async (meetupId: string, canonicalCandidateKey: string, rank?: number) => {
    const state = get();
    const place = state.basePlaces.find(
      (p) => p.canonicalCandidateKey === canonicalCandidateKey
    );
    if (!place || !UUID_REGEX.test(state.runId)) {
      return false;
    }

    const votePlaceId =
      place.recommendationPlaceId && UUID_REGEX.test(place.recommendationPlaceId)
        ? place.recommendationPlaceId
        : UUID_REGEX.test(place.placeId)
          ? place.placeId
          : null;
    if (!votePlaceId) {
      set({
        apiError: {
          code: 'unknown',
          status: 400,
          serverCode: 'INVALID_INPUT',
        },
      });
      return false;
    }

    try {
      const res = await recommendationService.castVote(
        meetupId,
        state.runId,
        votePlaceId
      );
      const actionType: Exclude<FeedbackActionType, 'RecommendationShown'> =
        state.votedCandidateKey ? 'VoteChanged' : 'PlaceVoted';
      get().recordFeedbackEvent(actionType, canonicalCandidateKey, rank);

      const prevVote = state.votedCandidateKey;
      const nextVoteCounts = {
        ...state.voteCountsByCandidateKey,
        [res.canonicalCandidateKey]: res.voteCount,
      };
      if (prevVote && prevVote !== res.canonicalCandidateKey) {
        const prevPlace = state.basePlaces.find((p) => p.canonicalCandidateKey === prevVote);
        const prevCount = nextVoteCounts[prevVote] ?? prevPlace?.voteCount ?? 0;
        nextVoteCounts[prevVote] = Math.max(0, prevCount - 1);
      }
      set({
        votedCandidateKey: res.canonicalCandidateKey,
        lastSyncedRunId: res.runId,
        apiError: null,
        voteCountsByCandidateKey: nextVoteCounts,
        basePlaces: state.basePlaces.map((p) => {
          if (p.canonicalCandidateKey === res.canonicalCandidateKey) {
            return { ...p, voteCount: res.voteCount };
          }
          if (prevVote && prevVote !== res.canonicalCandidateKey && p.canonicalCandidateKey === prevVote) {
            return { ...p, voteCount: Math.max(0, p.voteCount - 1) };
          }
          return p;
        }),
      });
      return true;
    } catch (err) {
      set({ apiError: normalizeApiError(err) });
      return false;
    }
  },

  finalizeOnServer: async (
    meetupId: string,
    canonicalCandidateKey?: string,
    rank?: number
  ) => {
    const state = get();
    if (!UUID_REGEX.test(state.runId)) {
      return false;
    }
    const targetPlace = canonicalCandidateKey
      ? state.basePlaces.find((p) => p.canonicalCandidateKey === canonicalCandidateKey)
      : undefined;
    const targetRecommendationPlaceId =
      targetPlace?.recommendationPlaceId && UUID_REGEX.test(targetPlace.recommendationPlaceId)
        ? targetPlace.recommendationPlaceId
        : targetPlace && UUID_REGEX.test(targetPlace.placeId)
          ? targetPlace.placeId
          : undefined;

    if (targetPlace && !targetRecommendationPlaceId) {
      set({
        apiError: {
          code: 'unknown',
          status: 400,
          serverCode: 'INVALID_INPUT',
        },
      });
      return false;
    }

    try {
      const res = await recommendationService.finalizeMeetup(
        meetupId,
        state.runId,
        targetRecommendationPlaceId
      );
      get().recordFeedbackEvent('MeetupPlaceSelected', res.canonicalCandidateKey, rank);
      set({
        finalizedCandidateKey: res.canonicalCandidateKey,
        lastSyncedRunId: res.runId,
        apiError: null,
        voteCountsByCandidateKey: {
          ...state.voteCountsByCandidateKey,
          [res.canonicalCandidateKey]: res.voteCount,
        },
        basePlaces: state.basePlaces.map((p) =>
          p.canonicalCandidateKey === res.canonicalCandidateKey
            ? { ...p, voteCount: res.voteCount }
            : p
        ),
      });
      return true;
    } catch (err) {
      set({ apiError: normalizeApiError(err) });
      return false;
    }
  },

  toggleFavoriteOnServer: async (canonicalCandidateKey: string, rank?: number) => {
    const state = get();
    const isFav = state.favoriteCandidateKeys.includes(canonicalCandidateKey);
    try {
      if (!isFav) {
        await recommendationService.addFavorite(canonicalCandidateKey);
        get().recordFeedbackEvent('FavoriteAdded', canonicalCandidateKey, rank);
        set({
          favoriteCandidateKeys: [...state.favoriteCandidateKeys, canonicalCandidateKey],
          apiError: null,
        });
      } else {
        await recommendationService.removeFavorite(canonicalCandidateKey);
        set({
          favoriteCandidateKeys: state.favoriteCandidateKeys.filter(
            (k) => k !== canonicalCandidateKey
          ),
          apiError: null,
        });
      }
      return true;
    } catch (err) {
      set({ apiError: normalizeApiError(err) });
      return false;
    }
  },

  sendImpressionToServer: async (
    meetupId: string,
    canonicalCandidateKey: string,
    rank: number
  ) => {
    const state = get();
    if (!UUID_REGEX.test(state.runId)) return;
    const targetRunId = state.runId;
    const dedupKey = `${targetRunId}:${canonicalCandidateKey}`;
    if (
      state.impressedCandidateKeys.includes(dedupKey) ||
      inFlightImpressionKeys.has(dedupKey)
    ) {
      return;
    }

    inFlightImpressionKeys.add(dedupKey);
    let recordedOnServer = false;
    try {
      const persisted = await ensureHydratedImpressionKeys();
      if (persisted.includes(dedupKey)) {
        recordedOnServer = true;
        const curr = get().impressedCandidateKeys;
        if (!curr.includes(dedupKey)) {
          set({ impressedCandidateKeys: [...curr, dedupKey] });
        }
        return;
      }

      const curr = get().impressedCandidateKeys;
      if (!curr.includes(dedupKey)) {
        set({ impressedCandidateKeys: [...curr, dedupKey] });
      }

      await recommendationService.recordImpression(meetupId, targetRunId, {
        eventId: generateUuidV4(),
        canonicalCandidateKey,
        rank,
        shownAt: new Date().toISOString(),
      });
      recordedOnServer = true;
      persistSentImpressionKey(dedupKey);
    } catch (err) {
      const normalized = normalizeApiError(err);
      // Persist dedup on server 409/500 conflicts (BUG-027) so retries never hammer duplicate inserts.
      if (normalized.status !== undefined) {
        recordedOnServer = true;
        persistSentImpressionKey(dedupKey);
      } else {
        set((curr) => ({
          impressedCandidateKeys: curr.impressedCandidateKeys.filter((k) => k !== dedupKey),
        }));
      }
    } finally {
      inFlightImpressionKeys.delete(dedupKey);
    }
  },

  sendFeedbackToServer: async (
    meetupId: string,
    eventType: RecommendationFeedbackEventType,
    canonicalCandidateKey?: string,
    rank?: number
  ) => {
    const state = get();
    if (eventType === 'NAVIGATION_OPENED' && canonicalCandidateKey) {
      get().recordFeedbackEvent('NavigationOpened', canonicalCandidateKey, rank);
    }
    if (!UUID_REGEX.test(state.runId)) return;
    try {
      await recommendationService.recordFeedback(meetupId, state.runId, {
        eventId: generateUuidV4(),
        eventType,
        ...(canonicalCandidateKey ? { canonicalCandidateKey } : {}),
        occurredAt: new Date().toISOString(),
      });
    } catch {
      // Post-display feedback errors are non-blocking
    }
  },

  replayRunOnServer: async (meetupId: string) => {
    const state = get();
    if (!UUID_REGEX.test(state.runId)) return null;
    try {
      return await recommendationService.replayRun(meetupId, state.runId);
    } catch (err) {
      set({ apiError: normalizeApiError(err) });
      return null;
    }
  },

  loadAiExplanationsForRun: async (
    meetupId: string,
    explicitRunId?: string,
    force = false,
    language?: string
  ) => {
    const state = get();
    const targetRunId = explicitRunId ?? state.runId;
    const targetLang: 'vi' | 'en' = language?.toLowerCase().startsWith('vi') ? 'vi' : 'en';
    if (!UUID_REGEX.test(meetupId) || !UUID_REGEX.test(targetRunId)) {
      return false;
    }
    if (
      !force &&
      state.aiExplanationsRunId === targetRunId &&
      state.aiExplanationsLanguage === targetLang &&
      Object.keys(state.aiExplanationsByCandidateKey).length > 0
    ) {
      return true;
    }
    set({
      isAiExplanationLoading: true,
      aiExplanationError: null,
      ...(state.aiExplanationsRunId !== targetRunId || state.aiExplanationsLanguage !== targetLang
        ? {
            aiExplanationsByCandidateKey: {},
            aiExplanationsRunId: null,
            aiExplanationsLanguage: null,
          }
        : {}),
    });
    try {
      const res = await recommendationService.getAiExplanations(meetupId, targetRunId, targetLang);
      const map: Record<string, AiExplanationItem['explanation']> = {};
      for (const item of res.items) {
        map[item.canonicalCandidateKey] = item.explanation;
      }
      set({
        aiExplanationsByCandidateKey: map,
        aiExplanationsRunId: res.runId,
        aiExplanationsLanguage: targetLang,
        isAiExplanationLoading: false,
        aiExplanationError: null,
      });
      return true;
    } catch (err) {
      set({
        isAiExplanationLoading: false,
        aiExplanationError: normalizeApiError(err),
      });
      return false;
    }
  },

  loadPlaceDetailsForRun: async (meetupId: string, explicitRunId?: string, force = false) => {
    const state = get();
    const targetRunId = explicitRunId ?? state.runId;
    if (!UUID_REGEX.test(meetupId) || !UUID_REGEX.test(targetRunId)) {
      return false;
    }
    if (!force && state.placeDetailsRunId === targetRunId) {
      return true;
    }
    if (!force && placeDetailsInFlight?.runId === targetRunId) {
      return placeDetailsInFlight.promise;
    }

    set({
      isPlaceDetailsLoading: true,
      placeDetailsError: null,
      ...(state.placeDetailsRunId !== targetRunId
        ? { placeDetailsByCandidateKey: {}, placeDetailsRunId: null }
        : {}),
    });

    const promise = (async () => {
      try {
        const res = await recommendationService.getRunPlaceDetails(meetupId, targetRunId);
        // Discard stale response if user navigated to another run/meetup while loading
        if (get().runId !== targetRunId) {
          return false;
        }
        const currDetails =
          get().placeDetailsRunId === targetRunId ? get().placeDetailsByCandidateKey : {};
        const map: Record<string, RecommendationPlaceDetail> = { ...currDetails };
        for (const item of res.items) {
          if (item.details) {
            const existing = map[item.canonicalCandidateKey];
            map[item.canonicalCandidateKey] = existing
              ? { ...existing, ...item.details }
              : item.details;
          }
        }
        set({
          placeDetailsByCandidateKey: map,
          placeDetailsRunId: res.runId,
          isPlaceDetailsLoading: false,
          placeDetailsError: null,
        });
        return true;
      } catch (err) {
        if (get().runId === targetRunId) {
          const normalized = normalizeApiError(err);
          // Decision A3: BE huy/feat has not merged place-details (PR #18) yet → suppress 404 cleanly
          if (normalized.status === 404) {
            set({
              placeDetailsRunId: targetRunId,
              isPlaceDetailsLoading: false,
              placeDetailsError: null,
            });
          } else {
            set({
              isPlaceDetailsLoading: false,
              placeDetailsError: normalized,
            });
          }
        }
        return false;
      }
    })();

    placeDetailsInFlight = { runId: targetRunId, promise };
    try {
      return await promise;
    } finally {
      if (placeDetailsInFlight?.promise === promise) {
        placeDetailsInFlight = null;
      }
    }
  },

  hydrateMissingPlaceDetailsFromDirectory: async (explicitPlaces) => {
    const state = get();
    if (!state.hasServerData || !UUID_REGEX.test(state.runId)) return;
    const targetRunId = state.runId;
    const sourcePlaces = explicitPlaces ?? state.basePlaces;
    if (sourcePlaces.length === 0) return;

    const currentMap =
      state.placeDetailsRunId === targetRunId ? state.placeDetailsByCandidateKey : {};
    const cacheKeyOf = (key: string) => `${targetRunId}:${key}`;
    const needsHydration = sourcePlaces.filter((place) => {
      const existing = currentMap[place.canonicalCandidateKey];
      const missingAddress = !place.address?.trim() && !existing?.formattedAddress?.trim();
      const hasKnownOpenNow =
        typeof place.opening.openNow === 'boolean' ||
        typeof existing?.openNow === 'boolean';
      const missingOpenNow = !hasKnownOpenNow;
      if (!missingAddress && !missingOpenNow) return false;
      return isGooglePlaceIdFormat(place.providerPlaceId);
    });
    if (needsHydration.length === 0) return;

    const updates: Record<string, RecommendationPlaceDetail> = {};
    const mergeDirectoryDetail = (
      candidateKey: string,
      fromDirectory: RecommendationPlaceDetail
    ) => {
      const prevMap =
        get().placeDetailsRunId === targetRunId ? get().placeDetailsByCandidateKey : {};
      const prevDetail = updates[candidateKey] ?? prevMap[candidateKey];
      updates[candidateKey] = prevDetail
        ? {
            ...fromDirectory,
            ...prevDetail,
            formattedAddress:
              prevDetail.formattedAddress?.trim() || fromDirectory.formattedAddress,
            openNow:
              typeof prevDetail.openNow === 'boolean' ? prevDetail.openNow : fromDirectory.openNow,
          }
        : fromDirectory;
    };

    // Đã có kết quả từ lần gọi trước (map vừa bị xóa) → áp lại ngay, không gọi API
    const pending: RecommendationPlaceItem[] = [];
    for (const place of needsHydration) {
      const cached = directoryDetailsCache.get(cacheKeyOf(place.canonicalCandidateKey));
      if (cached) {
        const existing = currentMap[place.canonicalCandidateKey];
        const addsSomething =
          !existing ||
          (!existing.formattedAddress?.trim() && !!cached.formattedAddress?.trim()) ||
          (typeof existing.openNow !== 'boolean' && typeof cached.openNow === 'boolean');
        if (addsSomething) mergeDirectoryDetail(place.canonicalCandidateKey, cached);
      } else if (!directoryHydrationInFlightKeys.has(cacheKeyOf(place.canonicalCandidateKey))) {
        pending.push(place);
      }
    }
    for (const p of pending) {
      directoryHydrationInFlightKeys.add(cacheKeyOf(p.canonicalCandidateKey));
    }

    const BATCH_SIZE = 3;
    try {
      for (let i = 0; i < pending.length; i += BATCH_SIZE) {
        const chunk = pending.slice(i, i + BATCH_SIZE);
        const settled = await Promise.allSettled(
          chunk.map((p) => placeSearchService.getPlaceDetails(p.providerPlaceId))
        );
        if (get().runId !== targetRunId) return;

        settled.forEach((outcome, idx) => {
          if (outcome.status !== 'fulfilled') return;
          const details = outcome.value;
          const candidate = chunk[idx];
          const weekdayDescriptions = details.regularOpeningHours?.weekdayDescriptions;
          const fromDirectory: RecommendationPlaceDetail = {
            providerPlaceId: candidate.providerPlaceId,
            name: details.displayName ?? candidate.name,
            categories: candidate.categories,
            latitude: details.location?.latitude ?? candidate.lat,
            longitude: details.location?.longitude ?? candidate.lng,
            formattedAddress: details.formattedAddress || candidate.address,
            googleMapsUri: details.googleMapsUri,
            rating: typeof details.rating === 'number' ? details.rating : undefined,
            userRatingCount:
              typeof details.userRatingCount === 'number' ? details.userRatingCount : undefined,
            ...(weekdayDescriptions && weekdayDescriptions.length > 0
              ? { weekdayDescriptions }
              : {}),
            ...(details.attributions && details.attributions.length > 0
              ? { attributions: details.attributions }
              : {}),
            openNow: computeOpenNowFromWeekdayDescriptions(weekdayDescriptions),
          };
          directoryDetailsCache.set(cacheKeyOf(candidate.canonicalCandidateKey), fromDirectory);
          mergeDirectoryDetail(candidate.canonicalCandidateKey, fromDirectory);
        });
      }
    } finally {
      // Lỗi mạng/timeout không khóa vĩnh viễn: lần hiển thị sau sẽ thử lại
      for (const p of pending) {
        directoryHydrationInFlightKeys.delete(cacheKeyOf(p.canonicalCandidateKey));
      }
    }

    if (get().runId !== targetRunId || Object.keys(updates).length === 0) return;
    set((curr) => {
      if (curr.runId !== targetRunId) return curr;
      const baseMap =
        curr.placeDetailsRunId === targetRunId ? curr.placeDetailsByCandidateKey : {};
      return {
        placeDetailsRunId: targetRunId,
        placeDetailsByCandidateKey: {
          ...baseMap,
          ...updates,
        },
      };
    });
  },

  setOpeningFilter: (openingFilter) => set({ openingFilter }),
  setSortBy: (sortBy) => set({ sortBy }),
  setWeatherPolicy: (weatherPolicy) => set({ weatherPolicy }),
  setCategoryMode: (categoryMode) => set({ categoryMode }),
  toggleLegacyCategory: (category) =>
    set((state) => {
      const exists = state.selectedLegacyCategories.includes(category);
      if (exists) {
        if (state.selectedLegacyCategories.length <= 1) return state;
        return {
          selectedLegacyCategories: state.selectedLegacyCategories.filter((c) => c !== category),
        };
      }
      if (state.selectedLegacyCategories.length >= 3) return state;
      return {
        selectedLegacyCategories: [...state.selectedLegacyCategories, category],
      };
    }),

  setMemberTravelMode: (participantId, mode) =>
    set((state) => ({
      memberTravelModes: {
        ...state.memberTravelModes,
        [participantId]: mode,
      },
    })),

  setCurrentViewerId: (currentViewerId) => set({ currentViewerId }),

  toggleStaleContextScenario: () =>
    set((state) => {
      if (state.contextStatus === 'CURRENT_CONTEXT') {
        return {
          contextStatus: 'STALE_CONTEXT',
          currentMeetupScheduledAt: '2026-11-05T21:30:00+07:00',
        };
      }
      return {
        contextStatus: 'CURRENT_CONTEXT',
        currentMeetupScheduledAt: state.scheduledAtSnapshot,
      };
    }),

  toggleTrafficFallbackScenario: () =>
    set((state) => ({
      effectiveRoutingPreference:
        state.effectiveRoutingPreference === 'TRAFFIC_AWARE'
          ? 'TRAFFIC_UNAWARE'
          : 'TRAFFIC_AWARE',
    })),

  toggleWeatherRelaxedScenario: () =>
    set((state) => {
      const next = !state.simulateWeatherFilterRelaxed;
      return {
        simulateWeatherFilterRelaxed: next,
        weatherPolicy: next ? 'FILTER_OUTDOOR' : state.weatherPolicy,
      };
    }),

  toggleSilentFeedbackError: () =>
    set((state) => ({
      simulateSilentFeedbackError: !state.simulateSilentFeedbackError,
    })),

  rerunForUpdatedContext: () =>
    set((state) => {
      const newRunId = makeUuidLike('run');
      return {
        runId: newRunId,
        lastSyncedRunId: newRunId,
        scheduledAtSnapshot: state.currentMeetupScheduledAt,
        contextStatus: 'CURRENT_CONTEXT',
        votedCandidateKey: null,
        finalizedCandidateKey: null,
        basePlaces: INITIAL_PLACES,
      };
    }),

  resetAllFiltersAndScenarios: () =>
    set((state) => {
      if (state.hasServerData) {
        return {
          openingFilter: 'OPEN_AT_SCHEDULED_TIME',
          sortBy: 'rank',
          weatherPolicy: 'WARN_ONLY',
          simulateWeatherFilterRelaxed: false,
        };
      }
      return {
        openingFilter: 'OPEN_AT_SCHEDULED_TIME',
        sortBy: 'rank',
        weatherPolicy: 'WARN_ONLY',
        weatherPolicyRequested: 'WARN_ONLY',
        weatherPolicyEffective: 'WARN_ONLY',
        simulateWeatherFilterRelaxed: false,
        contextStatus: 'CURRENT_CONTEXT',
        currentMeetupScheduledAt: '2026-11-05T19:00:00+07:00',
        scheduledAtSnapshot: '2026-11-05T19:00:00+07:00',
        effectiveRoutingPreference: 'TRAFFIC_AWARE',
        votedCandidateKey: null,
        finalizedCandidateKey: null,
        aiExplanationsByCandidateKey: {},
        aiExplanationsRunId: null,
        aiExplanationsLanguage: null,
        isAiExplanationLoading: false,
        aiExplanationError: null,
        placeDetailsByCandidateKey: {},
        placeDetailsRunId: null,
        isPlaceDetailsLoading: false,
        placeDetailsError: null,
        basePlaces: INITIAL_PLACES,
        memberTravelModes: {
          u1: 'TWO_WHEELER',
          u2: 'TWO_WHEELER',
          u3: 'TWO_WHEELER',
        },
      };
    }),

  recordImpressionIfNeeded: (visiblePlaces) => {
    const state = get();
    if (visiblePlaces.length === 0) return;

    // FE-22 Guardrail: Chống bắn trùng RecommendationShown trên cùng runId
    if (state.impressedRunIds.includes(state.runId)) {
      return;
    }

    const entry: FeedbackLogEntry = {
      eventId: makeUuidLike('evt-shown'),
      runId: state.runId,
      participantId: state.currentViewerId,
      actionType: 'RecommendationShown',
      itemCount: visiblePlaces.length,
      timestamp: new Date().toLocaleTimeString(),
      status: state.simulateSilentFeedbackError ? 'SILENT_RETRY_QUEUED' : 'RECORDED_OK',
    };

    set({
      impressedRunIds: [...state.impressedRunIds, state.runId],
      feedbackLogs: [entry, ...state.feedbackLogs].slice(0, 25),
    });
  },

  recordFeedbackEvent: (actionType, canonicalCandidateKey, rank) => {
    const state = get();
    const entry: FeedbackLogEntry = {
      eventId: makeUuidLike('evt-act'),
      runId: state.runId,
      participantId: state.currentViewerId,
      actionType,
      canonicalCandidateKey,
      rank,
      timestamp: new Date().toLocaleTimeString(),
      status: state.simulateSilentFeedbackError ? 'SILENT_RETRY_QUEUED' : 'RECORDED_OK',
    };

    set({
      feedbackLogs: [entry, ...state.feedbackLogs].slice(0, 25),
    });
  },

  toggleVotePlace: (canonicalCandidateKey, rank) => {
    const state = get();
    // FE-23: Khóa vote nếu run đang ở trạng thái STALE_CONTEXT hoặc đã chốt địa điểm
    if (state.contextStatus === 'STALE_CONTEXT' || state.finalizedCandidateKey !== null) {
      return false;
    }

    const previousVoteKey = state.votedCandidateKey;
    const hadPreviousVote = previousVoteKey !== null;
    const isUnvoting = previousVoteKey === canonicalCandidateKey;
    const nextVote = isUnvoting ? null : canonicalCandidateKey;

    const actionType: Exclude<FeedbackActionType, 'RecommendationShown'> = hadPreviousVote
      ? 'VoteChanged'
      : 'PlaceVoted';

    get().recordFeedbackEvent(actionType, canonicalCandidateKey, rank);

    const updatedBasePlaces = state.basePlaces.map((p) => {
      let nextCount = p.voteCount;
      if (previousVoteKey && p.canonicalCandidateKey === previousVoteKey) {
        nextCount = Math.max(0, nextCount - 1);
      }
      if (nextVote && p.canonicalCandidateKey === nextVote) {
        nextCount = nextCount + 1;
      }
      return nextCount === p.voteCount ? p : { ...p, voteCount: nextCount };
    });

    // FE-27 & BE-10: Đồng bộ lại trên CÙNG runId (mỗi người tối đa 1 vote, đổi vote cập nhật voteCount)
    set({
      votedCandidateKey: nextVote,
      basePlaces: updatedBasePlaces,
      lastSyncedRunId: state.runId,
    });
    return true;
  },

  finalizePlace: (canonicalCandidateKey, rank) => {
    const state = get();
    if (state.contextStatus === 'STALE_CONTEXT') {
      return false;
    }

    get().recordFeedbackEvent('MeetupPlaceSelected', canonicalCandidateKey, rank);

    const previousVoteKey = state.votedCandidateKey;
    const updatedBasePlaces = state.basePlaces.map((p) => {
      let nextCount = p.voteCount;
      if (
        previousVoteKey &&
        previousVoteKey !== canonicalCandidateKey &&
        p.canonicalCandidateKey === previousVoteKey
      ) {
        nextCount = Math.max(0, nextCount - 1);
      }
      if (
        previousVoteKey !== canonicalCandidateKey &&
        p.canonicalCandidateKey === canonicalCandidateKey
      ) {
        nextCount = nextCount + 1;
      }
      return nextCount === p.voteCount ? p : { ...p, voteCount: nextCount };
    });

    // FE-27: Sau khi chốt, đọc lại trên đúng runId đã chốt
    set({
      finalizedCandidateKey: canonicalCandidateKey,
      votedCandidateKey: canonicalCandidateKey,
      basePlaces: updatedBasePlaces,
      lastSyncedRunId: state.runId,
    });
    return true;
  },

  toggleFavoritePlace: (canonicalCandidateKey, rank) => {
    const state = get();
    const isFav = state.favoriteCandidateKeys.includes(canonicalCandidateKey);
    if (!isFav) {
      get().recordFeedbackEvent('FavoriteAdded', canonicalCandidateKey, rank);
      set({
        favoriteCandidateKeys: [...state.favoriteCandidateKeys, canonicalCandidateKey],
      });
    } else {
      set({
        favoriteCandidateKeys: state.favoriteCandidateKeys.filter(
          (k) => k !== canonicalCandidateKey
        ),
      });
    }
  },
}));

/**
 * Helper tính toán danh sách địa điểm hiển thị theo cấu hình Phương tiện (FE-24),
 * Traffic (FE-24), Giờ mở cửa (FE-23), Thời tiết (FE-25) và Người xem hiện tại (FE-27).
 * Tuyệt đối giữ nguyên nguyên tắc:
 * - Không bao giờ tự lọc bỏ hoặc đổi rank vì phạt đóng cửa sớm (CLOSING_SOON — FE-26).
 * - Chỉ trả về viewerFeature của riêng `currentViewerId` (FE-27).
 */
export function selectComputedRecommendations(state: RecommendationState): {
  places: (RecommendationPlaceItem & {
    viewerFeature: ViewerFeature;
  })[];
  runWarnings: RecommendationWarningCode[];
  openNowDataUnavailable: boolean;
} {
  const {
    basePlaces,
    hasServerData,
    runWarningsFromServer,
    memberTravelModes,
    requestedRoutingPreference,
    effectiveRoutingPreference,
    openingFilter,
    weatherPolicy,
    simulateWeatherFilterRelaxed,
    currentViewerId,
    sortBy,
    placeDetailsByCandidateKey,
    placeDetailsRunId,
    runId,
  } = state;

  const runWarnings: RecommendationWarningCode[] = [];
  for (const w of runWarningsFromServer) {
    const code = w as RecommendationWarningCode;
    if (!runWarnings.includes(code)) runWarnings.push(code);
  }
  const shouldSynthesizeTrafficFallback = hasServerData
    ? requestedRoutingPreference === 'TRAFFIC_AWARE' &&
      effectiveRoutingPreference === 'TRAFFIC_UNAWARE'
    : effectiveRoutingPreference === 'TRAFFIC_UNAWARE';
  if (
    shouldSynthesizeTrafficFallback &&
    !runWarnings.includes('TRAFFIC_DATA_UNAVAILABLE')
  ) {
    runWarnings.push('TRAFFIC_DATA_UNAVAILABLE');
  }
  if (
    !hasServerData &&
    weatherPolicy === 'FILTER_OUTDOOR' &&
    simulateWeatherFilterRelaxed &&
    !runWarnings.includes('WEATHER_FILTER_RELAXED')
  ) {
    runWarnings.push('WEATHER_FILTER_RELAXED');
  }

  // Bước 1: Đồng bộ dữ liệu Place Details + tính toán ETA theo ngữ cảnh mock/server
  const adjusted = basePlaces.map((place) => {
    const live =
      placeDetailsRunId === runId
        ? placeDetailsByCandidateKey[place.canonicalCandidateKey]
        : undefined;
    const mergedOpeningHours =
      live?.currentOpeningHours ?? live?.regularOpeningHours ?? place.liveOpeningHours;
    const memberEtas = place.memberEtas.map((m) => {
      if (hasServerData) {
        // Server đã tính ETA theo phương tiện hiệu lực tại lúc chạy; giữ nguyên ETA & privacy
        return m;
      }
      const mode = memberTravelModes[m.participantId] ?? m.travelMode ?? 'TWO_WHEELER';
      // DRIVE trong nội đô giờ cao điểm thường lâu hơn xe máy ~25%
      const modeMultiplier = mode === 'DRIVE' ? 1.25 : 1.0;
      const baseEta =
        effectiveRoutingPreference === 'TRAFFIC_AWARE'
          ? m.etaSeconds
          : m.staticDurationSeconds;
      const computedEtaSeconds = Math.round((baseEta * modeMultiplier) / 60) * 60;
      const computedStaticSeconds =
        Math.round((m.staticDurationSeconds * modeMultiplier) / 60) * 60;

      return {
        ...m,
        travelMode: mode,
        etaSeconds: computedEtaSeconds,
        staticDurationSeconds: computedStaticSeconds,
      };
    });

    const etas = memberEtas.map((m) => m.etaSeconds);
    const avgEtaSeconds =
      hasServerData || etas.length === 0
        ? place.avgEtaSeconds
        : Math.round(etas.reduce((a, b) => a + b, 0) / etas.length);
    const maxEtaSeconds =
      hasServerData || etas.length === 0 ? place.maxEtaSeconds : Math.max(...etas);
    const minEtaSeconds =
      hasServerData || etas.length === 0 ? place.avgEtaSeconds : Math.min(...etas);

    const firstViewerFeature = Object.values(place.viewerFeaturesByMember)[0];
    const fallbackEmptyViewer: ViewerFeature = {
      participantId: currentViewerId,
      etaSeconds: avgEtaSeconds,
      staticDurationSeconds: avgEtaSeconds,
      distanceMeters: 0,
      travelMode: 'TWO_WHEELER',
      matchedTags: [],
      travelUtility: 0,
      preferenceUtility: 0,
      placeQualityUtility: 0,
      memberUtility: 0,
    };
    const rawViewer =
      place.viewerFeaturesByMember[currentViewerId] ??
      place.viewerFeaturesByMember.u1 ??
      firstViewerFeature ??
      fallbackEmptyViewer;
    const viewerEtaItem = memberEtas.find((m) => m.participantId === currentViewerId) ??
      memberEtas[0] ?? {
        etaSeconds: rawViewer.etaSeconds,
        staticDurationSeconds: rawViewer.staticDurationSeconds,
        travelMode: rawViewer.travelMode,
      };

    // Mock simulator: điều chỉnh nhẹ travelUtility nếu đổi sang ô tô
    const viewerMode = viewerEtaItem.travelMode ?? rawViewer.travelMode;
    const travelPenalty = !hasServerData && viewerMode === 'DRIVE' ? -0.05 : 0;
    const adjustedTravelUtility = hasServerData
      ? rawViewer.travelUtility
      : Math.max(0.1, Math.min(0.99, Number((rawViewer.travelUtility + travelPenalty).toFixed(2))));
    const adjustedMemberUtility = hasServerData
      ? rawViewer.memberUtility
      : Math.max(
          0.1,
          Math.min(
            0.99,
            Number(
              (
                adjustedTravelUtility * 0.45 +
                rawViewer.preferenceUtility * 0.35 +
                rawViewer.placeQualityUtility * 0.2
              ).toFixed(2)
            )
          )
        );

    const viewerFeature: ViewerFeature = {
      ...rawViewer,
      participantId: currentViewerId,
      etaSeconds: viewerEtaItem.etaSeconds,
      staticDurationSeconds: viewerEtaItem.staticDurationSeconds,
      travelMode: viewerMode,
      travelUtility: adjustedTravelUtility,
      memberUtility: adjustedMemberUtility,
    };

    const liveResolvedOpenNow =
      typeof live?.openNow === 'boolean' ? live.openNow : place.opening.openNow;

    return {
      ...place,
      ...(live
        ? {
            address: live.formattedAddress || place.address,
            categories:
              live.categories.length > 0 ? live.categories : place.categories,
            rating: typeof live.rating === 'number' ? live.rating : place.rating,
            userRatingCount:
              typeof live.userRatingCount === 'number'
                ? live.userRatingCount
                : place.userRatingCount,
            lat: live.latitude,
            lng: live.longitude,
            ...(live.primaryTypeDisplayName
              ? { primaryTypeDisplayName: live.primaryTypeDisplayName }
              : {}),
            ...(live.priceLevel ? { priceLevel: live.priceLevel } : {}),
            ...(live.businessStatus ? { businessStatus: live.businessStatus } : {}),
            ...(live.nationalPhoneNumber
              ? { nationalPhoneNumber: live.nationalPhoneNumber }
              : {}),
            ...(live.websiteUri ? { websiteUri: live.websiteUri } : {}),
            ...(live.googleMapsUri ? { googleMapsUri: live.googleMapsUri } : {}),
            ...(mergedOpeningHours ? { liveOpeningHours: mergedOpeningHours } : {}),
            ...(live.weekdayDescriptions && live.weekdayDescriptions.length > 0
              ? { weekdayDescriptions: live.weekdayDescriptions }
              : {}),
            ...(live.attributions && live.attributions.length > 0
              ? { attributions: live.attributions }
              : {}),
          }
        : {}),
      ...(liveResolvedOpenNow !== place.opening.openNow
        ? { opening: { ...place.opening, openNow: liveResolvedOpenNow } }
        : {}),
      avgEtaSeconds,
      maxEtaSeconds,
      etaRangeSeconds: maxEtaSeconds - minEtaSeconds,
      memberEtas,
      viewerFeature,
    };
  });

  // Bước 2: Áp dụng bộ lọc Giờ mở cửa (FE-23)
  let filtered = adjusted.filter((place) => {
    if (openingFilter === 'OPEN_AT_SCHEDULED_TIME') {
      // Giữ các quán OPEN hoặc UNKNOWN (kèm cảnh báo), chỉ loại quán chắc chắn CLOSED tại giờ hẹn
      return place.opening.statusAtScheduled !== 'CLOSED';
    }
    if (openingFilter === 'OPEN_AT_REQUEST_TIME') {
      return place.opening.openNow === true;
    }
    return true; // 'ANY'
  });

  // Bước 3: Áp dụng chính sách Thời tiết (FE-25) — chỉ lọc client khi ở Mock Mode; Server Mode giữ nguyên results từ Backend
  if (!hasServerData && weatherPolicy === 'FILTER_OUTDOOR' && !simulateWeatherFilterRelaxed) {
    const withoutBadOutdoor = filtered.filter(
      (p) => !(p.weather.outdoorExposure === 'OUTDOOR' && p.weather.hasWeatherWarning)
    );
    if (withoutBadOutdoor.length > 0) {
      filtered = withoutBadOutdoor;
    } else if (!runWarnings.includes('WEATHER_FILTER_RELAXED')) {
      runWarnings.push('WEATHER_FILTER_RELAXED');
    }
  }

  // Bước 4: Sắp xếp hiển thị (Mặc định 'rank' giữ nguyên thứ tự chuẩn của Backend; không bao giờ tự đổi rank vì CLOSING_SOON)
  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === 'rank') return a.rank - b.rank;
    if (sortBy === 'avgEta') return a.avgEtaSeconds - b.avgEtaSeconds;
    if (sortBy === 'maxEta') return a.maxEtaSeconds - b.maxEtaSeconds;
    if (sortBy === 'rating') return (b.rating ?? 0) - (a.rating ?? 0);
    return a.rank - b.rank;
  });

  const openNowDataUnavailable =
    openingFilter === 'OPEN_AT_REQUEST_TIME' &&
    filtered.length === 0 &&
    adjusted.length > 0 &&
    adjusted.every((place) => place.opening.openNow === null);

  return { places: sorted, runWarnings, openNowDataUnavailable };
}

/**
 * Trạng thái ban đầu (kể cả action) — chụp ngay sau khi tạo store.
 * Phiên kết thúc → trả store về ban đầu: không để phiếu vote, yêu thích, cache AI, run của tài khoản trước
 * hiện sang tài khoản đăng nhập sau (vd. B thấy "Phiếu của bạn" là phiếu của A).
 */
const INITIAL_RECOMMENDATION_STATE = useRecommendationStore.getState();
onLogout(() => {
  placeDetailsInFlight = null;
  directoryHydrationInFlightKeys.clear();
  directoryDetailsCache.clear();
  inFlightImpressionKeys.clear();
  storedImpressionKeys = [];
  hydratedImpressionKeysPromise = null;
  void AsyncStorage.removeItem(IMPRESSION_STORAGE_KEY).catch(() => {});
  useRecommendationStore.setState(INITIAL_RECOMMENDATION_STATE, true);
});
