import { useEffect, useState } from 'react';
import { recommendationService } from '@/services/recommendationService';
import { toAppError, type AsyncState } from '@/types/async';
import type { Meetup } from '@/types/meetup';
import type { MapsDestination } from '@/utils/maps';
import { normalizeApiError } from '@/utils/apiError';

export interface ChosenPlace extends MapsDestination {
  canonicalCandidateKey: string;
  address: string | null;
}

type Result = { key: string; state: AsyncState<ChosenPlace> };

/**
 * FE-14 — địa điểm đã chốt của meetup (để dẫn đường / lưu yêu thích).
 * Đọc từ run đã chốt (`chosenRunId` + `chosenRecommendationPlaceId`); chưa chốt → `empty`.
 */
export function useChosenPlace(meetup: Pick<Meetup, 'id' | 'chosenRunId' | 'chosenRecommendationPlaceId'> | null) {
  const meetupId = meetup?.id;
  const runId = meetup?.chosenRunId ?? null;
  const placeId = meetup?.chosenRecommendationPlaceId ?? null;
  const key = `${meetupId}:${runId}:${placeId}`;
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const canLoad = !!meetupId && !!runId && !!placeId;

  useEffect(() => {
    if (!meetupId || !runId || !placeId) return;
    let active = true;
    recommendationService
      .getRun(meetupId, runId)
      .then((run) => {
        if (!active) return;
        const hit = run.results.find((r) => r.recommendationPlaceId === placeId);
        const state: AsyncState<ChosenPlace> = hit
          ? {
              status: 'success',
              data: {
                canonicalCandidateKey: hit.candidate.canonicalCandidateKey,
                name: hit.candidate.name,
                provider: hit.candidate.provider ?? null,
                providerPlaceId: hit.candidate.providerPlaceId,
                latitude: hit.candidate.latitude ?? null,
                longitude: hit.candidate.longitude ?? null,
                address: hit.candidate.formattedAddress ?? null,
              },
            }
          : { status: 'empty' };
        setResult({ key, state });
      })
      .catch((err: unknown) => {
        if (active) setResult({ key, state: { status: 'error', error: toAppError(normalizeApiError(err)) } });
      });
    return () => {
      active = false;
    };
  }, [meetupId, runId, placeId, key, attempt]);

  const state: AsyncState<ChosenPlace> = !canLoad
    ? { status: 'empty' }
    : result && result.key === key
      ? result.state
      : { status: 'loading' };

  return { state, reload: () => setAttempt((n) => n + 1) };
}
