import { useEffect, useState } from 'react';
import { placeSearchService } from '@/services/placeSearchService';
import { recommendationService } from '@/services/recommendationService';
import type { MeetupPlaceSelectionMode, PlaceSearchResult } from '@/types/api';
import { toAppError, type AsyncState } from '@/types/async';
import type { Meetup } from '@/types/meetup';
import { normalizeApiError } from '@/utils/apiError';
import type { MapsDestination } from '@/utils/maps';

export interface ChosenPlace extends MapsDestination {
  canonicalCandidateKey: string | null;
  address: string | null;
  placeSelectionMode: MeetupPlaceSelectionMode;
  rating?: number | null;
  userRatingCount?: number | null;
  weekdayDescriptions?: string[];
  attributions?: PlaceSearchResult['attributions'];
}

type ChosenPlaceMeetupInput = Pick<
  Meetup,
  'id' | 'status' | 'placeSelectionMode' | 'selectedPlace' | 'chosenRunId' | 'chosenRecommendationPlaceId'
>;

type Result = { key: string; state: AsyncState<ChosenPlace> };

/**
 * FE-14 / PR #23 / BUG-025 — resolved place for both RECOMMENDATION & DIRECT meetups.
 * - DIRECT: loads details from GET /places/:placeId (falls back to selectedPlace summary on lookup failure).
 * - RECOMMENDATION (selected): loads from GET /recommendation-runs/:runId, falling back to selectedPlace on 403/404.
 * - RECOMMENDATION (finished — BUG-025): uses meetup.selectedPlace from GET /meetups/:id + GET /places/:placeId
 *   instead of calling GET /recommendation-runs/:runId (which returns 403 after finish).
 */
export function useChosenPlace(meetup: ChosenPlaceMeetupInput | null) {
  const meetupId = meetup?.id;
  const status = meetup?.status ?? null;
  const mode: MeetupPlaceSelectionMode = meetup?.placeSelectionMode ?? 'RECOMMENDATION';
  const selectedPlaceId = meetup?.selectedPlace?.placeId ?? null;
  const selectedPlaceName = meetup?.selectedPlace?.name ?? null;
  const selectedPlaceProvider = meetup?.selectedPlace?.provider ?? 'GOOGLE_PLACES';
  const runId = meetup?.chosenRunId ?? null;
  const placeId = meetup?.chosenRecommendationPlaceId ?? null;
  const key = `${meetupId}:${status}:${mode}:${selectedPlaceId}:${runId}:${placeId}`;
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  const canUseDirect = mode === 'DIRECT' && Boolean(selectedPlaceId);
  const canUseRun = mode !== 'DIRECT' && status !== 'finished' && Boolean(runId) && Boolean(placeId);
  const canUseSelectedSummary = Boolean(selectedPlaceId);
  const canLoad = Boolean(meetupId) && (canUseDirect || canUseRun || canUseSelectedSummary);

  useEffect(() => {
    if (!meetupId || !canLoad) return;
    let active = true;

    const loadViaSelectedSummary = async (fallbackName: string | null): Promise<ChosenPlace> => {
      if (!selectedPlaceId) {
        throw new Error('Missing selectedPlaceId');
      }
      try {
        const details = await placeSearchService.getPlaceDetails(selectedPlaceId);
        return {
          canonicalCandidateKey: null,
          placeSelectionMode: mode,
          name: details.displayName || fallbackName || selectedPlaceId,
          provider: selectedPlaceProvider,
          providerPlaceId: details.placeId || selectedPlaceId,
          latitude: details.location?.latitude ?? null,
          longitude: details.location?.longitude ?? null,
          address: details.formattedAddress ?? null,
          googleMapsUri: details.googleMapsUri ?? null,
          rating: details.rating ?? null,
          userRatingCount: details.userRatingCount ?? null,
          weekdayDescriptions: details.regularOpeningHours?.weekdayDescriptions,
          attributions: details.attributions,
        };
      } catch (err) {
        if (fallbackName) {
          return {
            canonicalCandidateKey: null,
            placeSelectionMode: mode,
            name: fallbackName,
            provider: selectedPlaceProvider,
            providerPlaceId: selectedPlaceId,
            latitude: null,
            longitude: null,
            address: null,
          };
        }
        throw err;
      }
    };

    const load = async () => {
      try {
        if (canUseDirect) {
          const data = await loadViaSelectedSummary(selectedPlaceName);
          if (active) setResult({ key, state: { status: 'success', data } });
          return;
        }

        if (canUseRun && runId && placeId) {
          try {
            const run = await recommendationService.getRun(meetupId, runId);
            if (!active) return;
            const hit = run.results.find((r) => r.recommendationPlaceId === placeId);
            if (hit) {
              setResult({
                key,
                state: {
                  status: 'success',
                  data: {
                    canonicalCandidateKey: hit.candidate.canonicalCandidateKey,
                    placeSelectionMode: mode,
                    name: hit.candidate.name,
                    provider: hit.candidate.provider ?? null,
                    providerPlaceId: hit.candidate.providerPlaceId,
                    latitude: hit.candidate.latitude ?? null,
                    longitude: hit.candidate.longitude ?? null,
                    address: hit.candidate.formattedAddress ?? null,
                    rating: hit.candidate.rating0To5 ?? null,
                    userRatingCount: hit.candidate.userRatingCount ?? null,
                  },
                },
              });
              return;
            }
          } catch (runErr) {
            const normalized = normalizeApiError(runErr);
            // Fall back to meetup.selectedPlace when recommendation run returns 403/404 (BUG-025)
            if (!canUseSelectedSummary || (normalized.status !== 403 && normalized.status !== 404)) {
              throw runErr;
            }
          }
        }

        if (canUseSelectedSummary) {
          const data = await loadViaSelectedSummary(selectedPlaceName);
          if (active) setResult({ key, state: { status: 'success', data } });
          return;
        }

        if (active) setResult({ key, state: { status: 'empty' } });
      } catch (err: unknown) {
        if (active) {
          setResult({ key, state: { status: 'error', error: toAppError(normalizeApiError(err)) } });
        }
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [
    meetupId,
    canLoad,
    canUseDirect,
    canUseRun,
    canUseSelectedSummary,
    mode,
    runId,
    placeId,
    selectedPlaceId,
    selectedPlaceName,
    selectedPlaceProvider,
    key,
    attempt,
  ]);

  const state: AsyncState<ChosenPlace> = !canLoad
    ? { status: 'empty' }
    : result && result.key === key
      ? result.state
      : { status: 'loading' };

  return { state, reload: () => setAttempt((n) => n + 1) };
}
