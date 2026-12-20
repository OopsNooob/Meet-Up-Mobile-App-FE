/**
 * Shared foreground location store & single-watcher GPS lifecycle (FE-05 / FE-06 / FE-19).
 * Uses a single removable `watchPositionAsync` subscription + single-flight fix deduplication
 * so native Android `ILocationCallback` binders never leak under repeated calls.
 */
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { create } from 'zustand';
import type { ApiError } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { locationService } from '@/services/locationService';
import { onLogout, useAuthStore } from '@/store/useAuthStore';
import { usePrivacyStore } from '@/store/usePrivacyStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';

export type LocationState = {
  lat: number;
  lng: number;
  accuracy: number;
  updatedAt: Date;
  isStale: boolean;
  isApproximate?: boolean;
};

export type PermissionStatus = 'granted' | 'denied' | 'blocked' | 'undetermined';
export type GpsStatus = 'ok' | 'services_off' | 'signal_unavailable';

export type LocateSelfResult = {
  location: LocationState | null;
  reason?: 'denied' | 'blocked' | 'services_off' | 'unavailable';
};

type RawLocationSnapshot = {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
};

type SampleConversion = {
  sample: LocationState;
  canPublish: boolean;
};

const STALE_TTL_MS = 5 * 60 * 1000;
const PUBLISH_MAX_AGE_MS = 290_000;
const LIVE_TIMESTAMP_DRIFT_MS = 60_000;
const LOCATE_TIMEOUT_MS = 10_000;
const RECENT_RAW_MS = 30_000;
const RECENT_LAST_KNOWN_MS = 60_000;
const FALLBACK_MAX_AGE_MS = 10 * 60_000;
const WATCH_TIME_INTERVAL_MS = 30_000;
const WATCH_DISTANCE_INTERVAL_M = 25;
const MIN_PUBLISH_INTERVAL_MS = 20_000;
const KEEPALIVE_INTERVAL_MS = 120_000;
const KEEPALIVE_STALE_GAP_MS = 110_000;

let locationSub: Location.LocationSubscription | null = null;
let watcherStarting: Promise<void> | null = null;
let shareSessionId = 0;
let keepaliveTimer: ReturnType<typeof setInterval> | null = null;
let staleTimer: ReturnType<typeof setInterval> | null = null;
let inFlightSingleFix: Promise<Location.LocationObject | null> | null = null;
let inFlightPublish: Promise<LocationState | null> | null = null;
let lastPublishedAtMs = 0;
let lastPublishedCoords: { lat: number; lng: number } | null = null;
let lastRawCoords: RawLocationSnapshot | null = null;

function toPermissionStatus(res: Location.LocationPermissionResponse): PermissionStatus {
  if (res.granted) return 'granted';
  if (!res.canAskAgain) return 'blocked';
  if (res.status === 'denied') return 'denied';
  return 'undetermined';
}

/**
 * GPS (Location services) của máy đang tắt thì không gọi watch/getCurrentPosition: trên Android các API này bật hộp thoại
 * "Location Accuracy"; bấm No thanks làm AppState về active → lại gọi → lặp vô hạn (BUG-005).
 */
async function locationServicesEnabled(): Promise<boolean> {
  return Location.hasServicesEnabledAsync().catch(() => true);
}

function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function toSampleFromCoords(
  coords: RawLocationSnapshot,
  useApproximateLocation: boolean,
  fromLiveFix: boolean
): SampleConversion | null {
  const { latitude, longitude, accuracy, timestamp } = coords;
  if (
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }

  const nowMs = Date.now();
  const rawTs = typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > 0 ? timestamp : nowMs;
  const rawAgeMs = nowMs - rawTs;
  const normalizedTs =
    fromLiveFix && (rawAgeMs < 0 || rawAgeMs > LIVE_TIMESTAMP_DRIFT_MS) ? nowMs : rawTs;
  const updatedAt = new Date(normalizedTs);
  const ageMs = nowMs - updatedAt.getTime();
  const isStale = ageMs > STALE_TTL_MS;
  const canPublish =
    fromLiveFix || (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < PUBLISH_MAX_AGE_MS);
  const baseAccuracy =
    typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : 15;

  if (useApproximateLocation) {
    return {
      sample: {
        lat: Math.round(latitude * 100) / 100,
        lng: Math.round(longitude * 100) / 100,
        accuracy: Math.max(baseAccuracy, 1000),
        updatedAt,
        isStale,
        isApproximate: true,
      },
      canPublish,
    };
  }

  return {
    sample: {
      lat: latitude,
      lng: longitude,
      accuracy: baseAccuracy,
      updatedAt,
      isStale,
      isApproximate: false,
    },
    canPublish,
  };
}

function recordRawPosition(pos: Location.LocationObject): RawLocationSnapshot {
  const snapshot: RawLocationSnapshot = {
    latitude: pos.coords.latitude,
    longitude: pos.coords.longitude,
    accuracy:
      typeof pos.coords.accuracy === 'number' &&
      Number.isFinite(pos.coords.accuracy) &&
      pos.coords.accuracy >= 0
        ? pos.coords.accuracy
        : 15,
    timestamp:
      typeof pos.timestamp === 'number' && Number.isFinite(pos.timestamp) && pos.timestamp > 0
        ? pos.timestamp
        : Date.now(),
  };
  lastRawCoords = snapshot;
  return snapshot;
}

async function raceWithTimeout<T>(promise: Promise<T>, waitMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race<T | null>([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), waitMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function getSingleFixWithDedupe(waitMs = LOCATE_TIMEOUT_MS): Promise<Location.LocationObject | null> {
  if (!inFlightSingleFix) {
    inFlightSingleFix = (async () => {
      try {
        const balanced = await raceWithTimeout(
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
          Math.min(waitMs, 4_500)
        );
        if (balanced) return balanced;
        if (!(await locationServicesEnabled())) return null;
        return await raceWithTimeout(
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null),
          Math.max(4_000, waitMs - 4_500)
        );
      } catch {
        return null;
      }
    })().finally(() => {
      inFlightSingleFix = null;
    });
  }
  return raceWithTimeout(inFlightSingleFix, waitMs);
}

function shouldCommitLocation(prev: LocationState | null, next: LocationState): boolean {
  if (!prev) return true;
  if (
    Math.abs(prev.lat - next.lat) > 1e-6 ||
    Math.abs(prev.lng - next.lng) > 1e-6 ||
    Math.abs(prev.accuracy - next.accuracy) > 1 ||
    prev.isStale !== next.isStale ||
    prev.isApproximate !== next.isApproximate
  ) {
    return true;
  }
  return next.updatedAt.getTime() - prev.updatedAt.getTime() >= 60_000;
}

function ensureStaleTimer() {
  if (staleTimer) return;
  staleTimer = setInterval(() => {
    const curr = useLocationStore.getState().location;
    if (!curr) return;
    const isStale = Date.now() - curr.updatedAt.getTime() > STALE_TTL_MS;
    if (curr.isStale !== isStale) {
      useLocationStore.setState({ location: { ...curr, isStale } });
    }
  }, 30_000);
}

async function postSampleToServer(
  sample: LocationState,
  force = false,
  forceMeetupId?: string
): Promise<void> {
  const privacyState = usePrivacyStore.getState();
  if (!useAuthStore.getState().accessToken || !privacyState.isEffectiveSharingActive()) {
    return;
  }
  const nowMs = Date.now();
  if (
    !force &&
    !forceMeetupId &&
    lastPublishedAtMs > 0 &&
    nowMs - lastPublishedAtMs < MIN_PUBLISH_INTERVAL_MS &&
    lastPublishedCoords &&
    haversineMeters(lastPublishedCoords, sample) < WATCH_DISTANCE_INTERVAL_M
  ) {
    return;
  }

  // BE từ chối mọi sample có recordedAt < privacy_settings.updatedAt (location-access.service.ts:95).
  // Khi user vừa bật/đổi chia sẻ vị trí mà fix GPS lấy được vài giây trước đó, nâng recordedAt lên nowMs (<= hiện tại).
  let recordedMs = Math.min(sample.updatedAt.getTime(), nowMs);
  const privacyUpdatedRaw = privacyState.settings.updatedAt;
  if (privacyUpdatedRaw) {
    const privacyUpdatedMs = new Date(privacyUpdatedRaw).getTime();
    if (Number.isFinite(privacyUpdatedMs) && recordedMs < privacyUpdatedMs && nowMs >= privacyUpdatedMs) {
      recordedMs = nowMs;
    }
  }

  // meetup_only: BE chỉ nhận vị trí kèm meetupId; gửi chung sẽ bị 403 LOCATION_ACCESS_DENIED (BUG-006)
  const sharingMode = privacyState.settings.sharingMode;
  const activeIds = useMeetupMembershipStore.getState().activeMeetupSharingIds;
  const targetMeetupIds: (string | undefined)[] =
    sharingMode === 'meetup_only'
      ? forceMeetupId && !activeIds.includes(forceMeetupId)
        ? [...activeIds, forceMeetupId]
        : activeIds
      : [undefined];
  if (targetMeetupIds.length === 0) return;

  try {
    const base = {
      latitude: sample.lat,
      longitude: sample.lng,
      accuracy: sample.accuracy,
      recordedAt: new Date(recordedMs).toISOString(),
    };
    if (sharingMode === 'meetup_only') {
      const results = await Promise.allSettled(
        targetMeetupIds.map((meetupId) =>
          locationService.publishLocation(meetupId ? { ...base, meetupId } : base)
        )
      );
      const staleIds: string[] = [];
      let anySuccess = false;
      let firstError: ApiError | null = null;
      results.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          anySuccess = true;
          return;
        }
        const err = normalizeApiError(res.reason);
        const targetId = targetMeetupIds[idx];
        if ((err.status === 403 || err.status === 404) && targetId) {
          staleIds.push(targetId);
        } else if (!firstError) {
          firstError = err;
        }
      });
      if (staleIds.length > 0) {
        const staleSet = new Set(staleIds);
        const currentIds = useMeetupMembershipStore.getState().activeMeetupSharingIds;
        useMeetupMembershipStore
          .getState()
          .syncActiveMeetupSharingIds(currentIds.filter((id) => !staleSet.has(id)));
      }
      if (!anySuccess && firstError) {
        useLocationStore.setState({ syncError: firstError });
        return;
      }
      if (anySuccess) {
        lastPublishedAtMs = Date.now();
        lastPublishedCoords = { lat: sample.lat, lng: sample.lng };
      }
      if (useLocationStore.getState().syncError !== null) {
        useLocationStore.setState({ syncError: null });
      }
      return;
    }

    await locationService.publishLocation(base);
    lastPublishedAtMs = Date.now();
    lastPublishedCoords = { lat: sample.lat, lng: sample.lng };
    if (useLocationStore.getState().syncError !== null) {
      useLocationStore.setState({ syncError: null });
    }
  } catch (err) {
    useLocationStore.setState({ syncError: normalizeApiError(err) });
  }
}

interface LocationStoreState {
  permission: PermissionStatus;
  location: LocationState | null;
  gpsStatus: GpsStatus;
  gpsUnavailable: boolean;
  isSharing: boolean;
  isLocating: boolean;
  syncError: ApiError | null;
  setPermission: (permission: PermissionStatus) => void;
  clearSyncError: () => void;
  refreshPermission: () => Promise<PermissionStatus>;
  requestPermission: () => Promise<boolean>;
  locateSelf: () => Promise<LocateSelfResult>;
  publishSingleSample: (options?: {
    forceMeetupId?: string;
    force?: boolean;
  }) => Promise<LocationState | null>;
  startSharing: (options?: { requestIfNeeded?: boolean }) => Promise<void>;
  stopSharing: () => void;
}

export const useLocationStore = create<LocationStoreState>((set, get) => ({
  permission: 'undetermined',
  location: null,
  gpsStatus: 'ok',
  gpsUnavailable: false,
  isSharing: false,
  isLocating: false,
  syncError: null,

  setPermission: (permission) => set({ permission }),
  clearSyncError: () => set({ syncError: null }),

  refreshPermission: async () => {
    try {
      const res = await Location.getForegroundPermissionsAsync();
      const status = toPermissionStatus(res);
      if (get().permission !== status) set({ permission: status });
      return status;
    } catch {
      set({ permission: 'undetermined' });
      return 'undetermined';
    }
  },

  requestPermission: async () => {
    try {
      const res = await Location.requestForegroundPermissionsAsync();
      const status = toPermissionStatus(res);
      set({ permission: status });
      return res.granted;
    } catch {
      set({ permission: 'denied' });
      return false;
    }
  },

  locateSelf: async () => {
    set({ isLocating: true });
    try {
      let granted = false;
      let status: PermissionStatus = 'denied';
      try {
        const res = await Location.requestForegroundPermissionsAsync();
        granted = res.granted;
        status = toPermissionStatus(res);
      } catch {
        granted = false;
        status = 'denied';
      }
      set({ permission: status });
      if (!granted) {
        return {
          location: null,
          reason: status === 'blocked' ? 'blocked' : 'denied',
        };
      }

      if (!(await locationServicesEnabled())) {
        set({ gpsStatus: 'services_off', gpsUnavailable: true });
        return { location: null, reason: 'services_off' };
      }

      const useApprox = usePrivacyStore.getState().settings.useApproximateLocation;

      // Fast path 1: fresh coordinate from active watchPositionAsync (< 30s)
      if (lastRawCoords && Date.now() - lastRawCoords.timestamp <= RECENT_RAW_MS) {
        const converted = toSampleFromCoords(lastRawCoords, useApprox, true);
        if (converted) {
          ensureStaleTimer();
          set({
            gpsStatus: 'ok',
            gpsUnavailable: false,
            ...(shouldCommitLocation(get().location, converted.sample)
              ? { location: converted.sample }
              : {}),
          });
          return { location: converted.sample };
        }
      }

      // Fast path 2: cached system fix (< 60s), zero native callback spawned
      const recentKnown = await Location.getLastKnownPositionAsync({
        maxAge: RECENT_LAST_KNOWN_MS,
      }).catch(() => null);
      if (recentKnown) {
        const snap = recordRawPosition(recentKnown);
        const converted = toSampleFromCoords(snap, useApprox, false);
        if (converted) {
          ensureStaleTimer();
          set({
            gpsStatus: 'ok',
            gpsUnavailable: false,
            ...(shouldCommitLocation(get().location, converted.sample)
              ? { location: converted.sample }
              : {}),
          });
          return { location: converted.sample };
        }
      }

      // Single-flight live fix (at most 1 concurrent getCurrentPositionAsync app-wide)
      const livePos = await getSingleFixWithDedupe(LOCATE_TIMEOUT_MS);
      if (livePos) {
        const snap = recordRawPosition(livePos);
        const converted = toSampleFromCoords(snap, useApprox, true);
        if (converted) {
          ensureStaleTimer();
          set({
            gpsStatus: 'ok',
            gpsUnavailable: false,
            ...(shouldCommitLocation(get().location, converted.sample)
              ? { location: converted.sample }
              : {}),
          });
          return { location: converted.sample };
        }
      }

      const olderKnown = await Location.getLastKnownPositionAsync({
        maxAge: FALLBACK_MAX_AGE_MS,
      }).catch(() => null);
      if (olderKnown) {
        const snap = recordRawPosition(olderKnown);
        const converted = toSampleFromCoords(snap, useApprox, false);
        if (converted) {
          ensureStaleTimer();
          set({
            gpsStatus: 'ok',
            gpsUnavailable: false,
            ...(shouldCommitLocation(get().location, converted.sample)
              ? { location: converted.sample }
              : {}),
          });
          return { location: converted.sample };
        }
      }

      const anyKnown = await Location.getLastKnownPositionAsync().catch(() => null);
      if (anyKnown) {
        const snap = recordRawPosition(anyKnown);
        const converted = toSampleFromCoords(snap, useApprox, true);
        if (converted) {
          ensureStaleTimer();
          set({
            gpsStatus: 'ok',
            gpsUnavailable: false,
            ...(shouldCommitLocation(get().location, converted.sample)
              ? { location: converted.sample }
              : {}),
          });
          return { location: converted.sample };
        }
      }

      const cached = get().location;
      if (cached && Date.now() - cached.updatedAt.getTime() <= FALLBACK_MAX_AGE_MS) {
        set({ gpsStatus: 'ok', gpsUnavailable: false });
        return { location: cached };
      }

      const servicesOn = await locationServicesEnabled();
      set({
        gpsStatus: servicesOn ? 'signal_unavailable' : 'services_off',
        gpsUnavailable: true,
      });
      return { location: null, reason: servicesOn ? 'unavailable' : 'services_off' };
    } finally {
      set({ isLocating: false });
    }
  },

  publishSingleSample: async (options) => {
    const token = useAuthStore.getState().accessToken;
    const privacy = usePrivacyStore.getState();
    if (!token || !privacy.isEffectiveSharingActive()) {
      get().stopSharing();
      return null;
    }
    const force = Boolean(options?.force || options?.forceMeetupId);
    if (inFlightPublish && !force) {
      return inFlightPublish;
    }

    const promise = (async (): Promise<LocationState | null> => {
      ensureStaleTimer();
      if (!(await locationServicesEnabled())) {
        set({ gpsStatus: 'services_off', gpsUnavailable: true });
        return null;
      }
      const useApprox = usePrivacyStore.getState().settings.useApproximateLocation;

      let converted: SampleConversion | null = null;
      if (lastRawCoords && Date.now() - lastRawCoords.timestamp <= RECENT_RAW_MS) {
        converted = toSampleFromCoords(lastRawCoords, useApprox, true);
      }
      if (!converted) {
        const recentKnown = await Location.getLastKnownPositionAsync({
          maxAge: RECENT_LAST_KNOWN_MS,
        }).catch(() => null);
        if (recentKnown) {
          converted = toSampleFromCoords(recordRawPosition(recentKnown), useApprox, true);
        }
      }
      if (!converted) {
        const livePos = await getSingleFixWithDedupe(LOCATE_TIMEOUT_MS);
        if (livePos) {
          converted = toSampleFromCoords(recordRawPosition(livePos), useApprox, true);
        }
      }
      if (!converted) {
        const olderKnown = await Location.getLastKnownPositionAsync({
          maxAge: FALLBACK_MAX_AGE_MS,
        }).catch(() => null);
        if (olderKnown) {
          converted = toSampleFromCoords(recordRawPosition(olderKnown), useApprox, true);
        }
      }
      if (!converted) {
        const anyKnown = await Location.getLastKnownPositionAsync().catch(() => null);
        if (anyKnown) {
          converted = toSampleFromCoords(recordRawPosition(anyKnown), useApprox, true);
        }
      }

      if (!converted) {
        const servicesOn = await locationServicesEnabled();
        set({
          gpsStatus: servicesOn ? 'signal_unavailable' : 'services_off',
          gpsUnavailable: true,
        });
        return null;
      }

      set({ gpsStatus: 'ok', gpsUnavailable: false });

      if (shouldCommitLocation(get().location, converted.sample)) {
        set({ location: converted.sample });
      }
      if (!converted.canPublish) {
        set({ syncError: null });
        return converted.sample;
      }

      await postSampleToServer(converted.sample, true, options?.forceMeetupId);
      return converted.sample;
    })();

    inFlightPublish = promise;
    try {
      return await promise;
    } finally {
      if (inFlightPublish === promise) {
        inFlightPublish = null;
      }
    }
  },

  startSharing: async (options) => {
    const requestIfNeeded = options?.requestIfNeeded ?? false;
    if (!useAuthStore.getState().accessToken) return;
    if (!usePrivacyStore.getState().isEffectiveSharingActive()) {
      get().stopSharing();
      return;
    }
    if (AppState.currentState !== 'active') return;

    const currPermission = get().permission;
    const granted =
      currPermission === 'granted'
        ? true
        : requestIfNeeded
          ? await get().requestPermission()
          : (await get().refreshPermission()) === 'granted';
    if (!granted) return;
    if (
      !useAuthStore.getState().accessToken ||
      !usePrivacyStore.getState().isEffectiveSharingActive() ||
      AppState.currentState !== 'active'
    ) {
      return;
    }

    if (!(await locationServicesEnabled())) {
      // Không mở watcher khi GPS tắt; lần AppState active tiếp theo sẽ kiểm lại
      set({ gpsStatus: 'services_off', gpsUnavailable: true });
      return;
    }

    ensureStaleTimer();
    if (locationSub) {
      if (!get().isSharing) set({ isSharing: true });
      if (get().gpsUnavailable || Date.now() - lastPublishedAtMs >= WATCH_TIME_INTERVAL_MS) {
        void get().publishSingleSample();
      }
      return;
    }
    if (watcherStarting) return watcherStarting;

    const sessionAtStart = ++shareSessionId;
    watcherStarting = (async () => {
      try {
        const sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: WATCH_TIME_INTERVAL_MS,
            distanceInterval: WATCH_DISTANCE_INTERVAL_M,
          },
          (pos) => {
            if (AppState.currentState !== 'active') return;
            if (!useAuthStore.getState().accessToken || !usePrivacyStore.getState().isEffectiveSharingActive()) {
              useLocationStore.getState().stopSharing();
              return;
            }
            const snap = recordRawPosition(pos);
            const useApprox = usePrivacyStore.getState().settings.useApproximateLocation;
            const converted = toSampleFromCoords(snap, useApprox, true);
            if (!converted) return;
            ensureStaleTimer();
            const state = useLocationStore.getState();
            if (state.gpsUnavailable || shouldCommitLocation(state.location, converted.sample)) {
              useLocationStore.setState({
                gpsStatus: 'ok',
                gpsUnavailable: false,
                ...(shouldCommitLocation(state.location, converted.sample)
                  ? { location: converted.sample }
                  : {}),
              });
            }
            if (converted.canPublish) {
              void postSampleToServer(converted.sample, false);
            }
          },
          () => {
            void locationServicesEnabled().then((enabled) => {
              useLocationStore.setState({
                gpsStatus: enabled ? 'signal_unavailable' : 'services_off',
                gpsUnavailable: true,
              });
            });
          }
        );

        const stillValid =
          sessionAtStart === shareSessionId &&
          Boolean(useAuthStore.getState().accessToken) &&
          usePrivacyStore.getState().isEffectiveSharingActive() &&
          AppState.currentState === 'active';
        if (!stillValid) {
          sub.remove();
          return;
        }

        locationSub = sub;
        set({ isSharing: true });

        if (!keepaliveTimer) {
          keepaliveTimer = setInterval(() => {
            if (AppState.currentState !== 'active') return;
            if (!useAuthStore.getState().accessToken || !usePrivacyStore.getState().isEffectiveSharingActive()) {
              useLocationStore.getState().stopSharing();
              return;
            }
            if (Date.now() - lastPublishedAtMs < KEEPALIVE_STALE_GAP_MS) return;

            void Location.getLastKnownPositionAsync({ maxAge: FALLBACK_MAX_AGE_MS })
              .catch(() => null)
              .then((pos) => {
                const useApprox = usePrivacyStore.getState().settings.useApproximateLocation;
                if (pos) {
                  const converted = toSampleFromCoords(recordRawPosition(pos), useApprox, false);
                  if (converted?.canPublish) {
                    return postSampleToServer(converted.sample, true);
                  }
                }
                if (locationSub && lastRawCoords) {
                  const heartbeat = toSampleFromCoords(
                    { ...lastRawCoords, timestamp: Date.now() },
                    useApprox,
                    true
                  );
                  if (heartbeat?.canPublish) {
                    return postSampleToServer(heartbeat.sample, true);
                  }
                }
                return undefined;
              });
          }, KEEPALIVE_INTERVAL_MS);
        }

        if (Date.now() - lastPublishedAtMs >= MIN_PUBLISH_INTERVAL_MS) {
          void get().publishSingleSample();
        }
      } catch {
        const enabled = await locationServicesEnabled();
        set({
          gpsStatus: enabled ? 'signal_unavailable' : 'services_off',
          gpsUnavailable: true,
          isSharing: false,
        });
      } finally {
        watcherStarting = null;
      }
    })();

    return watcherStarting;
  },

  stopSharing: () => {
    shareSessionId += 1;
    if (locationSub) {
      locationSub.remove();
      locationSub = null;
    }
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
    if (get().isSharing) {
      set({ isSharing: false });
    }
  },
}));

const INITIAL_LOCATION_STATE = useLocationStore.getState();
onLogout(() => {
  shareSessionId += 1;
  if (locationSub) {
    locationSub.remove();
    locationSub = null;
  }
  watcherStarting = null;
  if (keepaliveTimer) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
  if (staleTimer) {
    clearInterval(staleTimer);
    staleTimer = null;
  }
  inFlightSingleFix = null;
  inFlightPublish = null;
  lastPublishedAtMs = 0;
  lastPublishedCoords = null;
  lastRawCoords = null;
  useLocationStore.setState(INITIAL_LOCATION_STATE, true);
});
