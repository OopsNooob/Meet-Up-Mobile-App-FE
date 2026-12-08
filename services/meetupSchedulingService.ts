/**
 * Shared HTTP service for Meetup Scheduling, Time Poll & Cycle Management (Phase 9.1–9.3).
 * Used by FE2 scheduling flows and available for FE1 time-poll integration (FE-30).
 */
import { apiClient } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { generateUuidV4 } from '@/utils/uuid';
import type {
  ChangeMeetupScheduleRequest,
  ChangeMeetupScheduleResponse,
  ClosePreferenceCollectionEarlyRequest,
  ClosePreferenceCollectionEarlyResponse,
  FinalizeTimePollRequest,
  FinalizeTimePollResponse,
  ReplaceTimePollVotesRequest,
  ReplaceTimePollVotesResponse,
  StartNewMeetupCollectionRequest,
  StartNewMeetupCollectionResponse,
  UUID,
} from '@/types/api';

async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export const meetupSchedulingService = {
  /** PATCH /meetups/:meetupId/schedule */
  changeSchedule(
    meetupId: UUID,
    payload: ChangeMeetupScheduleRequest
  ): Promise<ChangeMeetupScheduleResponse> {
    return call(async () => {
      const { data } = await apiClient.patch<ChangeMeetupScheduleResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/schedule`,
        payload
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/start-new (requires UUID v4 Idempotency-Key) */
  startNewCollection(
    meetupId: UUID,
    payload: StartNewMeetupCollectionRequest,
    idempotencyKey?: UUID
  ): Promise<StartNewMeetupCollectionResponse> {
    const key = idempotencyKey ?? generateUuidV4();
    return call(async () => {
      const { data } = await apiClient.post<StartNewMeetupCollectionResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/start-new`,
        payload,
        {
          headers: {
            'Idempotency-Key': key,
          },
        }
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/preference-collection/close-early */
  closePreferenceCollectionEarly(
    meetupId: UUID,
    payload: ClosePreferenceCollectionEarlyRequest
  ): Promise<ClosePreferenceCollectionEarlyResponse> {
    return call(async () => {
      const { data } = await apiClient.post<ClosePreferenceCollectionEarlyResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/preference-collection/close-early`,
        payload
      );
      return data;
    });
  },

  /** PUT /meetups/:meetupId/time-poll/votes/me */
  replaceTimePollVotes(
    meetupId: UUID,
    payload: ReplaceTimePollVotesRequest
  ): Promise<ReplaceTimePollVotesResponse> {
    return call(async () => {
      const { data } = await apiClient.put<ReplaceTimePollVotesResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/time-poll/votes/me`,
        payload
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/time-poll/finalize */
  finalizeTimePoll(
    meetupId: UUID,
    payload: FinalizeTimePollRequest
  ): Promise<FinalizeTimePollResponse> {
    return call(async () => {
      const { data } = await apiClient.post<FinalizeTimePollResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/time-poll/finalize`,
        payload
      );
      return data;
    });
  },
};

