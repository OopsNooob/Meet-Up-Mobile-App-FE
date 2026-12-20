import { apiClient } from '@/services/apiClient';
import { onLogout } from '@/store/useAuthStore';
import type {
  PlaceDetailsResponse,
  SearchPlacesRequest,
  SearchPlacesResponse,
} from '@/types/api';
import { normalizeApiError } from '@/utils/apiError';

const GOOGLE_PLACE_ID_REGEX = /^[A-Za-z0-9_-]{1,300}$/;

const detailsCache = new Map<string, PlaceDetailsResponse>();
const inFlightDetails = new Map<string, Promise<PlaceDetailsResponse>>();

onLogout(() => {
  detailsCache.clear();
  inFlightDetails.clear();
});

export function isGooglePlaceIdFormat(placeId?: string | null): boolean {
  if (!placeId) return false;
  const trimmed = placeId.trim();
  if (!trimmed || trimmed.toLowerCase().startsWith('mock')) return false;
  return GOOGLE_PLACE_ID_REGEX.test(trimmed);
}

export function getCachedPlaceDetails(placeId?: string | null): PlaceDetailsResponse | undefined {
  if (!placeId) return undefined;
  return detailsCache.get(placeId.trim());
}

/**
 * Shared HTTP client for BE PR #23 Place Search & Place Details (`/places/search`, `/places/:placeId`).
 * Used by DIRECT meetup pickers/cards as well as missing-address/openNow enrichment.
 */
export const placeSearchService = {
  async searchPlaces(request: SearchPlacesRequest): Promise<SearchPlacesResponse> {
    const query = request.query.trim();
    const payload: SearchPlacesRequest = {
      query,
      ...(typeof request.pageSize === 'number' ? { pageSize: request.pageSize } : {}),
      ...(request.pageToken ? { pageToken: request.pageToken } : {}),
    };
    try {
      const { data } = await apiClient.post<SearchPlacesResponse>('/places/search', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  async getPlaceDetails(
    placeId: string,
    options?: { forceRefresh?: boolean }
  ): Promise<PlaceDetailsResponse> {
    const trimmed = placeId.trim();
    if (!options?.forceRefresh) {
      const cached = detailsCache.get(trimmed);
      if (cached) return cached;
      const inflight = inFlightDetails.get(trimmed);
      if (inflight) return inflight;
    }

    let promise: Promise<PlaceDetailsResponse> | null = null;
    promise = (async () => {
      try {
        const { data } = await apiClient.get<PlaceDetailsResponse>(
          `/places/${encodeURIComponent(trimmed)}`
        );
        detailsCache.set(trimmed, data);
        return data;
      } catch (err) {
        throw normalizeApiError(err);
      } finally {
        if (promise && inFlightDetails.get(trimmed) === promise) {
          inFlightDetails.delete(trimmed);
        }
      }
    })();

    inFlightDetails.set(trimmed, promise);
    return promise;
  },
};

