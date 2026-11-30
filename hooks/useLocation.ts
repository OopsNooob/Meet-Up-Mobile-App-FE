/**
 * FE-05 & FE-06 — Hook quản lý GPS permission và phát vị trí qua Socket
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import type { ApiError } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { locationService } from '@/services/locationService';
import { useSocket } from './useSocket';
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

function toPermissionStatus(res: Location.LocationPermissionResponse): PermissionStatus {
  if (res.granted) return 'granted';
  if (!res.canAskAgain) return 'blocked';
  if (res.status === 'denied') return 'denied';
  return 'undetermined';
}

export function useLocation() {
  const [permission, setPermission] = useState<PermissionStatus>('undetermined');
  const [location, setLocation] = useState<LocationState | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [syncError, setSyncError] = useState<ApiError | null>(null);
  /** FE-19: đã có quyền nhưng không lấy được vị trí thật (GPS tắt / không có tín hiệu) */
  const [gpsUnavailable, setGpsUnavailable] = useState(false);
  const { emit, isConnected } = useSocket();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { isEffectiveSharingActive } = usePrivacyStore();
  const clearSyncError = useCallback(() => setSyncError(null), []);

  const refreshPermission = useCallback(() => {
    Location.getForegroundPermissionsAsync()
      .then((res) => setPermission(toPermissionStatus(res)))
      // FE-19: không đọc được quyền → không giả định đã được cấp
      .catch(() => setPermission('undetermined'));
  }, []);

  useEffect(() => {
    refreshPermission();
    // Người dùng có thể bật quyền trong Cài đặt rồi quay lại app
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshPermission();
    });
    return () => sub.remove();
  }, [refreshPermission]);

  useEffect(() => {
    const staleCheck = setInterval(() => {
      setLocation((prev) => {
        if (!prev) return prev;
        const isStale = Date.now() - prev.updatedAt.getTime() > STALE_TTL_MS;
        return { ...prev, isStale };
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
   * Dùng vị trí cuối đã biết thì giữ nguyên thời điểm đo để nhãn "vị trí cũ" trung thực.
   */
  const fetchRealSample = useCallback(
    async (useApproximateLocation: boolean): Promise<LocationState | null> => {
      let pos: Location.LocationObject | null = null;
      try {
        pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      } catch {
        pos = await Location.getLastKnownPositionAsync().catch(() => null);
      }
      if (!pos) return null;

      const updatedAt = new Date(pos.timestamp || Date.now());
      const isStale = Date.now() - updatedAt.getTime() > STALE_TTL_MS;
      const accuracy = pos.coords.accuracy ?? 15;

      if (useApproximateLocation) {
        return {
          lat: Math.round(pos.coords.latitude * 100) / 100,
          lng: Math.round(pos.coords.longitude * 100) / 100,
          accuracy: Math.max(accuracy, 1000),
          updatedAt,
          isStale,
          isApproximate: true,
        };
      }

      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy,
        updatedAt,
        isStale,
        isApproximate: false,
      };
    },
    []
  );

  const stopSharing = useCallback(() => {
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
    const sample = await fetchRealSample(store.settings.useApproximateLocation);
    setGpsUnavailable(sample === null);
    if (!sample) return null;
    setLocation(sample);
    const recordedAt = sample.updatedAt.toISOString();
    if (isConnected()) {
      emit('location:update', {
        latitude: sample.lat,
        longitude: sample.lng,
        accuracy: sample.accuracy,
        recordedAt,
      });
    }
    try {
      await locationService.publishLocation({
        latitude: sample.lat,
        longitude: sample.lng,
        accuracy: sample.accuracy,
        recordedAt,
      });
      setSyncError(null);
    } catch (err) {
      setSyncError(normalizeApiError(err));
    }
    return sample;
  }, [emit, isConnected, fetchRealSample, stopSharing]);

  const startSharing = useCallback(async () => {
    const granted = permission === 'granted' ? true : await requestPermission();
    if (!granted) return;
    if (!isEffectiveSharingActive()) return;

    await publishSingleSample();
    setIsSharing(true);

    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      void publishSingleSample();
    }, 30_000);
  }, [permission, requestPermission, isEffectiveSharingActive, publishSingleSample]);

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
