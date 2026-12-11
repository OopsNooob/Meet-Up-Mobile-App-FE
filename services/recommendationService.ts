/**
 * Recommendation, voting, finalization, and favorite place HTTP service.
 */
import { apiClient } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { generateUuidV4 } from '@/utils/uuid';
import type {
  AiExplanationListResponse,
  CandidateSearchResponse,
  CastMeetupVoteResponse,
  CreateRecommendationRunRequest,
  FavoritePlaceResponse,
  FinalizeMeetupResponse,
  ISODateTime,
  MeetupDetailResponse,
  MeetupListResponse,
  MeetupMemberPreferenceResponse,
  MeetupPageParams,
  RecommendationEventReceiptResponse,
  RecommendationPlaceDetailsResponse,
  RecommendationRunResponse,
  RecordRecommendationFeedbackRequest,
  RecordRecommendationImpressionRequest,
  ReopenPreferenceCollectionResponse,
  ReplayRecommendationRunResponse,
  SetMeetupPreferencesRequest,
  UUID,
} from '@/types/api';

async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export const recommendationService = {
  /** GET /meetups */
  listMeetups(params?: MeetupPageParams): Promise<MeetupListResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MeetupListResponse>('/meetups', { params });
      return data;
    });
  },

  /** GET /meetups/:meetupId */
  getMeetupDetail(meetupId: UUID): Promise<MeetupDetailResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MeetupDetailResponse>(
        `/meetups/${encodeURIComponent(meetupId)}`
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/recommendations/candidates */
  searchCandidates(meetupId: UUID): Promise<CandidateSearchResponse> {
    return call(async () => {
      const { data } = await apiClient.post<CandidateSearchResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendations/candidates`,
        undefined,
        { timeout: 8_000 }
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/preference-collection/reopen */
  reopenPreferenceCollection(
    meetupId: UUID,
    expectedRound: number,
    preferenceDeadlineAt?: ISODateTime
  ): Promise<ReopenPreferenceCollectionResponse> {
    return call(async () => {
      const { data } = await apiClient.post<ReopenPreferenceCollectionResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/preference-collection/reopen`,
        {
          expectedRound,
          ...(preferenceDeadlineAt ? { preferenceDeadlineAt } : {}),
        }
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/recommendation-runs */
  createRun(
    meetupId: UUID,
    payload: CreateRecommendationRunRequest,
    idempotencyKey?: UUID
  ): Promise<RecommendationRunResponse> {
    const key = idempotencyKey ?? payload.requestId ?? generateUuidV4();
    return call(async () => {
      const { data } = await apiClient.post<RecommendationRunResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs`,
        {
          ...payload,
          requestId: payload.requestId ?? key,
        },
        {
          timeout: 45_000,
          headers: {
            'Idempotency-Key': key,
          },
        }
      );
      return data;
    });
  },

  /** GET /meetups/:meetupId/recommendation-runs/:runId */
  getRun(meetupId: UUID, runId: UUID): Promise<RecommendationRunResponse> {
    return call(async () => {
      const { data } = await apiClient.get<RecommendationRunResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs/${encodeURIComponent(runId)}`,
        { timeout: 30_000 }
      );
      return data;
    });
  },

  /** GET /meetups/:meetupId/recommendation-runs/:runId/place-details */
  getRunPlaceDetails(meetupId: UUID, runId: UUID): Promise<RecommendationPlaceDetailsResponse> {
    return call(async () => {
      const { data } = await apiClient.get<RecommendationPlaceDetailsResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs/${encodeURIComponent(runId)}/place-details`
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/recommendation-runs/:runId/impressions */
  recordImpression(
    meetupId: UUID,
    runId: UUID,
    payload: RecordRecommendationImpressionRequest
  ): Promise<RecommendationEventReceiptResponse> {
    return call(async () => {
      const { data } = await apiClient.post<RecommendationEventReceiptResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs/${encodeURIComponent(runId)}/impressions`,
        payload
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/recommendation-runs/:runId/feedback-events */
  recordFeedback(
    meetupId: UUID,
    runId: UUID,
    payload: RecordRecommendationFeedbackRequest
  ): Promise<RecommendationEventReceiptResponse> {
    return call(async () => {
      const { data } = await apiClient.post<RecommendationEventReceiptResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs/${encodeURIComponent(runId)}/feedback-events`,
        payload
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/recommendation-runs/:runId/replay */
  replayRun(meetupId: UUID, runId: UUID): Promise<ReplayRecommendationRunResponse> {
    return call(async () => {
      const { data } = await apiClient.post<ReplayRecommendationRunResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs/${encodeURIComponent(runId)}/replay`
      );
      return data;
    });
  },

  /** GET /meetups/:meetupId/recommendation-runs/:runId/ai-explanations */
  getAiExplanations(
    meetupId: UUID,
    runId: UUID,
    language?: string
  ): Promise<AiExplanationListResponse> {
    const normalizedLang = language
      ? language.toLowerCase().startsWith('vi')
        ? 'vi'
        : 'en'
      : undefined;
    return call(async () => {
      const { data } = await apiClient.get<AiExplanationListResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs/${encodeURIComponent(runId)}/ai-explanations`,
        {
          ...(normalizedLang
            ? {
                params: { language: normalizedLang },
                headers: { 'Accept-Language': normalizedLang },
              }
            : {}),
          timeout: 30_000,
        }
      );
      return data;
    });
  },

  /** GET /meetups/:meetupId/preferences (FE2 travelMode read) */
  getMyMeetupPreferences(meetupId: UUID): Promise<MeetupMemberPreferenceResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MeetupMemberPreferenceResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/preferences`
      );
      return data;
    });
  },

  /** PUT /meetups/:meetupId/preferences (FE2 travelMode update, preserving tags & budget) */
  saveMyMeetupPreferences(
    meetupId: UUID,
    payload: SetMeetupPreferencesRequest
  ): Promise<MeetupMemberPreferenceResponse> {
    return call(async () => {
      const { data } = await apiClient.put<MeetupMemberPreferenceResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/preferences`,
        payload
      );
      return data;
    });
  },

  /** PUT /meetups/:meetupId/recommendation-runs/:runId/vote */
  castVote(
    meetupId: UUID,
    runId: UUID,
    recommendationPlaceId: UUID
  ): Promise<CastMeetupVoteResponse> {
    return call(async () => {
      const { data } = await apiClient.put<CastMeetupVoteResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs/${encodeURIComponent(runId)}/vote`,
        { recommendationPlaceId }
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/recommendation-runs/:runId/finalize */
  finalizeMeetup(
    meetupId: UUID,
    runId: UUID,
    recommendationPlaceId?: UUID
  ): Promise<FinalizeMeetupResponse> {
    return call(async () => {
      const { data } = await apiClient.post<FinalizeMeetupResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/recommendation-runs/${encodeURIComponent(runId)}/finalize`,
        recommendationPlaceId ? { recommendationPlaceId } : {}
      );
      return data;
    });
  },

  /** GET /favorites/places */
  listFavorites(): Promise<FavoritePlaceResponse[]> {
    return call(async () => {
      const { data } = await apiClient.get<FavoritePlaceResponse[]>('/favorites/places');
      return data;
    });
  },

  /** POST /favorites/places */
  addFavorite(placeId: string): Promise<FavoritePlaceResponse> {
    return call(async () => {
      const { data } = await apiClient.post<FavoritePlaceResponse>('/favorites/places', {
        placeId,
      });
      return data;
    });
  },

  /** DELETE /favorites/places/:placeId */
  removeFavorite(placeId: string): Promise<void> {
    return call(async () => {
      await apiClient.delete(`/favorites/places/${encodeURIComponent(placeId)}`);
    });
  },
};

