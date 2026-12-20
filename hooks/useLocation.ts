/**
 * FE-05 & FE-06 — Hook quản lý GPS permission và đồng bộ vị trí qua HTTP (/locations)
 */
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { isMeetupActive } from '@/constants/meetup';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { usePrivacyStore } from '@/store/usePrivacyStore';
import {
  useLocationStore,
  type GpsStatus,
  type LocateSelfResult,
  type LocationState,
  type PermissionStatus,
} from '@/store/useLocationStore';

export type { GpsStatus, LocateSelfResult, LocationState, PermissionStatus };

/**
 * Foreground-only GPS sync mounted once in AppLayout.
 * Uses a single `watchPositionAsync` subscription when active, and tears it down
 * immediately on background/inactive, logout, or when location sharing is turned off.
 */
export function useForegroundLocationSync() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const sharingMode = usePrivacyStore((s) => s.settings.sharingMode);
  const sharingExpiresAt = usePrivacyStore((s) => s.settings.sharingExpiresAt);
  const fetchPrivacySettings = usePrivacyStore((s) => s.fetchPrivacySettings);

  const permission = useLocationStore((s) => s.permission);
  const refreshPermission = useLocationStore((s) => s.refreshPermission);
  const publishSingleSample = useLocationStore((s) => s.publishSingleSample);
  const startSharing = useLocationStore((s) => s.startSharing);
  const stopSharing = useLocationStore((s) => s.stopSharing);

  useEffect(() => {
    if (!accessToken) return;
    void refreshPermission();
    void fetchPrivacySettings();
  }, [accessToken, refreshPermission, fetchPrivacySettings]);

  // BUG-006 / BUG-017: khi bật chế độ meetup_only, tải danh sách & chi tiết meetup đang hoạt động để đồng bộ activeMeetupSharingIds
  const meetupMetaStatus = useMeetupStore((s) => s.meta.status);
  const meetupsCount = useMeetupStore((s) => s.meetups.length);
  const activeMeetupSharingKey = useMeetupMembershipStore((s) =>
    s.activeMeetupSharingIds.join(',')
  );
  useEffect(() => {
    if (
      !accessToken ||
      sharingMode !== 'meetup_only' ||
      permission !== 'granted' ||
      !activeMeetupSharingKey ||
      AppState.currentState !== 'active'
    ) {
      return;
    }
    void publishSingleSample({ force: true });
  }, [accessToken, sharingMode, permission, activeMeetupSharingKey, publishSingleSample]);

  useEffect(() => {
    if (!accessToken || sharingMode !== 'meetup_only') return;
    const meetupStore = useMeetupStore.getState();
    if (meetupStore.meta.status === 'idle') {
      void meetupStore.loadMine();
      return;
    }
    if (meetupStore.meta.status === 'success') {
      const myId = useAuthStore.getState().user?.id;
      const unresolved = meetupStore.meetups
        .filter((m) => isMeetupActive(m.status) && m.organizerId !== myId && !meetupStore.details[m.id])
        .slice(0, 10);
      for (const m of unresolved) {
        void meetupStore.refreshDetail(m.id);
      }
    }
  }, [accessToken, sharingMode, meetupMetaStatus, meetupsCount]);

  useEffect(() => {
    if (!accessToken) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshPermission().then((nextPerm) => {
          if (
            nextPerm === 'granted' &&
            usePrivacyStore.getState().isEffectiveSharingActive()
          ) {
            void startSharing({ requestIfNeeded: false });
            void publishSingleSample();
          }
        });
      } else {
        stopSharing();
      }
    });
    return () => sub.remove();
  }, [accessToken, refreshPermission, publishSingleSample, startSharing, stopSharing]);

  // GPS tắt thì startSharing không mở watcher (BUG-005). Bật lại GPS từ thanh thông báo không đổi AppState,
  // nên tự thử lại mỗi 30 giây (đúng câu "Sẽ tự thử lại sau 30 giây" trên Bản đồ). Kiểm GPS không bật hộp thoại.
  const gpsUnavailable = useLocationStore((s) => s.gpsUnavailable);
  useEffect(() => {
    if (!accessToken || !gpsUnavailable || permission !== 'granted') return;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      if (!usePrivacyStore.getState().isEffectiveSharingActive()) return;
      void startSharing({ requestIfNeeded: false });
    }, 30_000);
    return () => clearInterval(timer);
  }, [accessToken, gpsUnavailable, permission, startSharing]);

  useEffect(() => {
    if (!accessToken) {
      stopSharing();
      return;
    }
    const expiresMs = sharingExpiresAt ? new Date(sharingExpiresAt).getTime() : null;
    const sharingActive =
      sharingMode !== 'off' && (expiresMs === null || expiresMs > Date.now());
    if (permission === 'granted' && sharingActive && AppState.currentState === 'active') {
      void startSharing({ requestIfNeeded: false });
    } else {
      stopSharing();
    }
  }, [accessToken, permission, sharingMode, sharingExpiresAt, startSharing, stopSharing]);
}

export function useLocation(_options?: { enabled?: boolean }) {
  const permission = useLocationStore((s) => s.permission);
  const setPermission = useLocationStore((s) => s.setPermission);
  const location = useLocationStore((s) => s.location);
  const gpsStatus = useLocationStore((s) => s.gpsStatus);
  const gpsUnavailable = useLocationStore((s) => s.gpsUnavailable);
  const isSharing = useLocationStore((s) => s.isSharing);
  const isLocating = useLocationStore((s) => s.isLocating);
  const syncError = useLocationStore((s) => s.syncError);
  const clearSyncError = useLocationStore((s) => s.clearSyncError);
  const requestPermission = useLocationStore((s) => s.requestPermission);
  const locateSelf = useLocationStore((s) => s.locateSelf);
  const publishSingleSample = useLocationStore((s) => s.publishSingleSample);
  const storeStartSharing = useLocationStore((s) => s.startSharing);
  const stopSharing = useLocationStore((s) => s.stopSharing);

  const startSharing = useCallback(
    (options?: { requestIfNeeded?: boolean }) =>
      storeStartSharing({ requestIfNeeded: options?.requestIfNeeded ?? true }),
    [storeStartSharing]
  );

  return {
    permission,
    setPermission,
    location,
    gpsStatus,
    gpsUnavailable,
    isSharing,
    isLocating,
    syncError,
    clearSyncError,
    requestPermission,
    locateSelf,
    publishSingleSample,
    startSharing,
    stopSharing,
  };
}
