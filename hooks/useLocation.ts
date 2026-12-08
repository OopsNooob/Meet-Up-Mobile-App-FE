/**
 * FE-05 & FE-06 — Hook quản lý GPS permission và cập nhật vị trí qua HTTP (/locations)
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Location from 'expo-location';
import type { ApiError } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { locationService } from '@/services/locationService';
import { usePrivacyStore } from '../store/usePrivacyStore';

export type LocationState = {
  lat: number;
  lng: number;
  accuracy: number;
  updatedAt: Date;
  isStale: boolean;
  isApproximate?: boolean;
};

export type PermissionStatus = 'granted' | 'denied' | 'blocked' | 'undetermined';

const STALE_TTL_MS = 5 * 60 * 1000;
const PUBLISH_MAX_AGE_MS = 290_000;
const LIVE_TIMESTAMP_DRIFT_MS = 60_000;

type RealSampleResult = {
  sample: LocationState;
  canPublish: boolean;
};

function toPermissionStatus(res: Location.LocationPermissionResponse): PermissionStatus {
  if (res.granted) return 'granted';
  if (!res.canAskAgain) return 'blocked';
  if (res.status === 'denied') return 'denied';
  return 'undetermined';
}

export function useLocation(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const [permission, setPermission] = useState<PermissionStatus>('undetermined');
  const [location, setLocation] = useState<LocationState | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [syncError, setSyncError] = useState<ApiError | null>(null);
  /** FE-19: đã có quyền nhưng không lấy được vị trí thật (GPS tắt / không có tín hiệu) */
  const [gpsUnavailable, setGpsUnavailable] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightPublishRef = useRef(false);
  const isSharingRef = useRef(false);
  const enabledRef = useRef(enabled);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  const { isEffectiveSharingActive } = usePrivacyStore();
  const clearSyncError = useCallback(() => setSyncError(null), []);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  const refreshPermission = useCallback(() => {
    Location.getForegroundPermissionsAsync()
      .then((res) => setPermission(toPermissionStatus(res)))
      // FE-19: không đọc được quyền → không giả định đã được cấp
      .catch(() => setPermission('undetermined'));
  }, []);

  useEffect(() => {
    const staleCheck = setInterval(() => {
      setLocation((prev) => {
        if (!prev) return prev;
        const isStale = Date.now() - prev.updatedAt.getTime() > STALE_TTL_MS;
        return prev.isStale === isStale ? prev : { ...prev, isStale };
      });
    }, 30_000);
    return () => clearInterval(staleCheck);
  }, []);

  const requestPermission = useCallback(async () => {
    try {
      const res = await Location.requestForegroundPermissionsAsync();
      if (res.granted) {
        setPermission('granted');
        return true;
      }
      setPermission(res.canAskAgain ? 'denied' : 'blocked');
      return false;
    } catch {
      setPermission('denied');
      return false;
    }
  }, []);

  /**
   * FE-19: chỉ trả về vị trí THẬT. Không lấy được (GPS tắt, không tín hiệu) → null,
   * tuyệt đối không thay bằng tọa độ mặc định rồi gửi đi như vị trí của người dùng.
   * Với live GPS trên Emulator có thể giữ nguyên timestamp đóng băng quá lâu hoặc lệch giờ:
   * chuẩn hóa `recordedAt` về `now` cho mẫu live để tránh lỗi `INVALID_LOCATION_SAMPLE`,
   * còn mẫu fallback cache cũ (>5 phút) chỉ dùng để cảnh báo trên UI chứ không POST lên server.
   */
  const fetchRealSample = useCallback(
    async (useApproximateLocation: boolean): Promise<RealSampleResult | null> => {
      let pos: Location.LocationObject | null = null;
      let fromLiveFix = false;
      try {
        pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        fromLiveFix = pos !== null;
      } catch {
        pos = null;
      }
      if (!pos) {
        pos = await Location.getLastKnownPositionAsync().catch(() => null);
        fromLiveFix = false;
      }
      if (!pos) return null;

      const { latitude, longitude } = pos.coords;
      if (
        !Number.isFinite(latitude) ||
        Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) ||
        Math.abs(longitude) > 180
      ) {
        return null;
      }

      const nowMs = Date.now();
      const rawTs =
        typeof pos.timestamp === 'number' && Number.isFinite(pos.timestamp) && pos.timestamp > 0
          ? pos.timestamp
          : nowMs;
      const rawAgeMs = nowMs - rawTs;
      const normalizedTs =
        fromLiveFix && (rawAgeMs < 0 || rawAgeMs > LIVE_TIMESTAMP_DRIFT_MS) ? nowMs : rawTs;
      const updatedAt = new Date(normalizedTs);
      const ageMs = nowMs - updatedAt.getTime();
      const isStale = ageMs > STALE_TTL_MS;
      const canPublish =
        fromLiveFix || (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < PUBLISH_MAX_AGE_MS);
      const baseAccuracy =
        typeof pos.coords.accuracy === 'number' &&
        Number.isFinite(pos.coords.accuracy) &&
        pos.coords.accuracy >= 0
          ? pos.coords.accuracy
          : 15;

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
    },
    []
  );

  const stopSharing = useCallback(() => {
    isSharingRef.current = false;
    setIsSharing(false);
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const publishSingleSample = useCallback(async (): Promise<LocationState | null> => {
    const store = usePrivacyStore.getState();
    if (!store.isEffectiveSharingActive()) {
      stopSharing();
      return null;
    }
    if (inFlightPublishRef.current) {
      return null;
    }
    inFlightPublishRef.current = true;
    try {
      const result = await fetchRealSample(store.settings.useApproximateLocation);
      setGpsUnavailable(result === null);
      if (!result) return null;

      setLocation(result.sample);
      if (!result.canPublish) {
        setSyncError(null);
        return result.sample;
      }

      const recordedAt = result.sample.updatedAt.toISOString();
      try {
        await locationService.publishLocation({
          latitude: result.sample.lat,
          longitude: result.sample.lng,
          accuracy: result.sample.accuracy,
          recordedAt,
        });
        setSyncError(null);
      } catch (err) {
        setSyncError(normalizeApiError(err));
      }
      return result.sample;
    } finally {
      inFlightPublishRef.current = false;
    }
  }, [fetchRealSample, stopSharing]);

  const startSharing = useCallback(async () => {
    if (!enabledRef.current) return;
    const granted = permission === 'granted' ? true : await requestPermission();
    if (!granted) return;
    if (!isEffectiveSharingActive()) return;

    isSharingRef.current = true;
    setIsSharing(true);
    await publishSingleSample();

    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      if (!enabledRef.current || appStateRef.current !== 'active') return;
      void publishSingleSample();
    }, 30_000);
  }, [permission, requestPermission, isEffectiveSharingActive, publishSingleSample]);

  useEffect(() => {
    refreshPermission();
    // Người dùng có thể bật quyền trong Cài đặt rồi quay lại app; tạm dừng gửi khi app ra nền
    const sub = AppState.addEventListener('change', (next) => {
      appStateRef.current = next;
      if (next === 'active') {
        refreshPermission();
        if (enabledRef.current && isSharingRef.current) {
          void publishSingleSample();
        }
      }
    });
    return () => sub.remove();
  }, [refreshPermission, publishSingleSample]);

  return {
    permission,
    setPermission,
    location,
    gpsUnavailable,
    isSharing,
    syncError,
    clearSyncError,
    requestPermission,
    publishSingleSample,
    startSharing,
    stopSharing,
  };
}
