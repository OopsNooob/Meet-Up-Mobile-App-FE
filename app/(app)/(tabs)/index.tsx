import { memo, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ActivityIndicator,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ChevronDown,
  EyeOff,
  Lock,
  LocateFixed,
  MapPin,
  MapPinOff,
  Maximize2,
  Radar,
  Radio,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useFriends } from '@/hooks/useFriends';
import { useLocation } from '@/hooks/useLocation';
import { FriendMarker, Friend } from '@/components/map/FriendMarker';
import { FriendInfoModal } from '@/components/map/FriendInfoModal';
import { LiveFriendsModal } from '@/components/map/LiveFriendsModal';
import { Button, InlineAlert, useToast } from '@/components/common';
import { SkeletonBox } from '@/components/common/Skeleton';
import { useSocket } from '@/hooks/useSocket';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';
import { usePrivacyStore } from '@/store/usePrivacyStore';
import { locationService } from '@/services/locationService';
import { USE_MOCK_API, type ApiError } from '@/services/apiClient';
import { getApiErrorText, normalizeApiError } from '@/utils/apiError';
import { confirmLocationRationale } from '@/utils/locationRationale';
import { formatMeetupTime } from '@/utils/meetup';
import { useLocationStore } from '@/store/useLocationStore';
import type {
  FriendLocationUnavailablePayload,
  FriendLocationUpdatedPayload,
  ProjectedLocationResponse,
} from '@/types/api';
import { routes } from '@/constants/routes';
import type { LocationUpdatedPayload } from '@/hooks/useSocket';

const FRIEND_LOCATION_TTL_MS = 300_000;
const FRIEND_STALE_RETENTION_MS = 1_800_000;
const AUTO_SYNC_COOLDOWN_MS = 15_000;
const DEFAULT_REGION: Region = {
  latitude: 10.7769,
  longitude: 106.7009,
  latitudeDelta: 0.02,
  longitudeDelta: 0.02,
};

function areFriendListsEquivalent(prev: Friend[], next: Friend[]): boolean {
  if (prev.length !== next.length) return false;
  const prevById = new Map(prev.map((f) => [f.userId.toLowerCase(), f]));
  for (const f of next) {
    const match = prevById.get(f.userId.toLowerCase());
    if (!match) return false;
    if (
      Math.abs(match.lat - f.lat) > 1e-6 ||
      Math.abs(match.lng - f.lng) > 1e-6 ||
      Math.abs(match.accuracy - f.accuracy) > 1 ||
      match.isStale !== f.isStale ||
      match.precision !== f.precision ||
      Math.floor(match.updatedAt.getTime() / 60_000) !==
        Math.floor(f.updatedAt.getTime() / 60_000)
    ) {
      return false;
    }
  }
  return true;
}

function mapProjectedToFriend(
  ownerId: string,
  loc: ProjectedLocationResponse,
  metaName?: string
): Friend {
  const updatedAt = new Date(loc.recordedAt);
  return {
    userId: ownerId,
    name: metaName ?? `#${ownerId.slice(0, 6)}`,
    lat: loc.latitude,
    lng: loc.longitude,
    accuracy: loc.accuracy,
    updatedAt,
    isStale: Date.now() - updatedAt.getTime() > FRIEND_LOCATION_TTL_MS,
    precision: loc.isApproximate ? 'approximate' : 'precise',
  };
}

async function fetchActiveLiveLocations(): Promise<Friend[]> {
  const live = await locationService.listFriendLiveLocations();
  const nowMs = Date.now();
  return live.items
    .filter(
      (item) => nowMs - new Date(item.location.recordedAt).getTime() <= FRIEND_STALE_RETENTION_MS
    )
    .map((item) => mapProjectedToFriend(item.ownerId, item.location));
}

function mergeFriendMarkers(
  prev: Friend[],
  freshVisible: Friend[],
  nowMs: number,
  revokedIds: ReadonlySet<string>,
  acceptedFriendMeta: ReadonlyMap<string, string>,
  friendsLoaded: boolean
): Friend[] {
  const merged = new Map<string, Friend>();
  for (const item of freshVisible) {
    const lower = item.userId.toLowerCase();
    const isStale = nowMs - item.updatedAt.getTime() > FRIEND_LOCATION_TTL_MS;
    merged.set(lower, item.isStale === isStale ? item : { ...item, isStale });
  }
  for (const oldFriend of prev) {
    const lower = oldFriend.userId.toLowerCase();
    if (merged.has(lower)) continue;
    if (revokedIds.has(lower)) continue;
    if (friendsLoaded && !acceptedFriendMeta.has(lower)) continue;
    const ageMs = nowMs - oldFriend.updatedAt.getTime();
    if (ageMs <= FRIEND_STALE_RETENTION_MS) {
      const nextStale = ageMs > FRIEND_LOCATION_TTL_MS;
      merged.set(
        lower,
        oldFriend.isStale === nextStale ? oldFriend : { ...oldFriend, isStale: nextStale }
      );
    }
  }
  return Array.from(merged.values());
}

const SelfLocationMarker = memo(function SelfLocationMarker({
  lat,
  lng,
  title,
  primaryColor,
  haloColor,
}: {
  lat: number;
  lng: number;
  title: string;
  primaryColor: string;
  haloColor: string;
}) {
  const [tracksChanges, setTracksChanges] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setTracksChanges(false), 350);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      title={title}
      zIndex={150}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracksChanges}
    >
      <View style={[selfMarkerStyles.dotOuter, { backgroundColor: haloColor }]} collapsable={false}>
        <View style={[selfMarkerStyles.dotInner, { backgroundColor: primaryColor }]} />
      </View>
    </Marker>
  );
});

const selfMarkerStyles = StyleSheet.create({
  dotOuter: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotInner: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    borderColor: '#fff',
  },
});

export default function FriendMapScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const mapRef = useRef<MapView>(null);

  const [friends, setFriends] = useState<Friend[]>([]);
  const [locationError, setLocationError] = useState<ApiError | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [hasLoadedLiveLocations, setHasLoadedLiveLocations] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState<Friend | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [liveFriendsModalVisible, setLiveFriendsModalVisible] = useState(false);
  const [isMapFocused, setIsMapFocused] = useState(true);
  const [savedRegion, setSavedRegion] = useState<Region>(DEFAULT_REGION);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasAutoCenteredRef = useRef(false);
  const lastRegionRef = useRef<Region>(DEFAULT_REGION);
  const lastAutoSyncAtRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const { status: socketStatus, on, off } = useSocket();
  const sharingMode = usePrivacyStore((s) => s.settings.sharingMode);
  const sharingExpiresAt = usePrivacyStore((s) => s.settings.sharingExpiresAt);
  const useApproximateLocation = usePrivacyStore((s) => s.settings.useApproximateLocation);
  const friendLiveLocationEnabled = usePrivacyStore((s) => s.settings.friendLiveLocationEnabled);
  const fetchPrivacySettings = usePrivacyStore((s) => s.fetchPrivacySettings);
  const savePrivacySettingsToServer = usePrivacyStore((s) => s.savePrivacySettingsToServer);
  const isEffectiveSharingActive = usePrivacyStore((s) => s.isEffectiveSharingActive);
  const hiddenMapUserIds = useMeetupMembershipStore((s) => s.hiddenMapUserIds);
  const activeMeetupSharingIds = useMeetupMembershipStore((s) => s.activeMeetupSharingIds);
  const selfLeftMeetupIds = useMeetupMembershipStore((s) => s.selfLeftMeetupIds);
  const sharingStoppedBannerDismissed = useMeetupMembershipStore(
    (s) => s.sharingStoppedBannerDismissed
  );
  const dismissSharingStoppedBanner = useMeetupMembershipStore(
    (s) => s.dismissSharingStoppedBanner
  );
  const myUserId = useAuthStore((s) => s.user?.id ?? null);
  const markSelfLeftMeetup = useMeetupMembershipStore((s) => s.markSelfLeftMeetup);
  const applyMemberLeftRealtime = useMeetupMembershipStore((s) => s.applyMemberLeftRealtime);
  const { state: friendsState, friends: friendList, refresh: refreshFriends } = useFriends();
  const toast = useToast();
  const {
    permission: gpsPermission,
    requestPermission: requestGpsPermission,
    location: myLocation,
    gpsStatus,
    gpsUnavailable,
    isLocating,
    syncError: publishError,
    clearSyncError,
    locateSelf,
    publishSingleSample,
    startSharing,
  } = useLocation();
  const isSharingEnabled =
    sharingMode !== 'off' &&
    (!sharingExpiresAt ||
      new Date(sharingExpiresAt).getTime() > nowMs);
  // BUG-009: hết thời hạn khác với người dùng tự tắt → báo rõ "đã hết hạn"
  const sharingExpired = sharingMode !== 'off' && Boolean(sharingExpiresAt) && !isSharingEnabled;

  const friendMetaById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of friendList) {
      map.set(item.user.id.toLowerCase(), item.user.name);
    }
    return map;
  }, [friendList]);
  const friendMetaByIdRef = useRef(friendMetaById);
  const friendsLoadedRef = useRef(friendsState.status === 'success');
  const revokedFriendIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    revokedFriendIdsRef.current.clear();
  }, [myUserId]);
  const friendsLoaded = friendsState.status === 'success' || friendList.length > 0;
  useEffect(() => {
    friendMetaByIdRef.current = friendMetaById;
    friendsLoadedRef.current = friendsLoaded;
  }, [friendMetaById, friendsLoaded]);

  const displayedFriends = useMemo(() => {
    const hiddenSet = USE_MOCK_API
      ? new Set(hiddenMapUserIds.map((id) => id.toLowerCase()))
      : null;
    return friends
      .filter((friend) => {
        const lowerId = friend.userId.toLowerCase();
        if (hiddenSet && hiddenSet.has(lowerId)) return false;
        if (friendsLoaded && friend.isStale && !friendMetaById.has(lowerId)) return false;
        return true;
      })
      .map((friend) => ({
        ...friend,
        name: friendMetaById.get(friend.userId.toLowerCase()) ?? friend.name,
      }));
  }, [friends, friendMetaById, friendsLoaded, hiddenMapUserIds]);

  const activeSelectedFriend = useMemo(() => {
    if (!selectedFriend) return null;
    return (
      displayedFriends.find(
        (f) => f.userId.toLowerCase() === selectedFriend.userId.toLowerCase()
      ) ?? selectedFriend
    );
  }, [displayedFriends, selectedFriend]);

  const isSelectedFriendVisible =
    modalVisible &&
    Boolean(
      activeSelectedFriend &&
        displayedFriends.some(
          (f) => f.userId.toLowerCase() === activeSelectedFriend.userId.toLowerCase()
        )
    );

  useEffect(() => {
    if (!myLocation || hasAutoCenteredRef.current || !isMapFocused) return;
    hasAutoCenteredRef.current = true;
    const targetRegion: Region = {
      latitude: myLocation.lat,
      longitude: myLocation.lng,
      latitudeDelta: 0.015,
      longitudeDelta: 0.015,
    };
    lastRegionRef.current = targetRegion;
    mapRef.current?.animateToRegion(targetRegion, 500);
  }, [myLocation, isMapFocused]);

  // Hiện chấm "Bạn" cả khi chưa bật chia sẻ: đã có quyền GPS → lấy vị trí cục bộ (locateSelf KHÔNG gửi lên server,
  // không hỏi quyền lại). Đang chia sẻ thì watcher của startSharing đã cập nhật vị trí nên bỏ qua.
  const localFixRequestedRef = useRef(false);
  useEffect(() => {
    if (!isMapFocused || gpsPermission !== 'granted' || isSharingEnabled || myLocation) return;
    if (localFixRequestedRef.current) return;
    localFixRequestedRef.current = true;
    void locateSelf();
  }, [isMapFocused, gpsPermission, isSharingEnabled, myLocation, locateSelf]);
  useEffect(() => {
    // Mỗi lần mở lại tab bản đồ được thử lấy vị trí cục bộ một lần nữa
    if (!isMapFocused) localFixRequestedRef.current = false;
  }, [isMapFocused]);

  const loadFriendLocations = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && hasLoadedRef.current && now - lastAutoSyncAtRef.current < AUTO_SYNC_COOLDOWN_MS) {
      return;
    }
    lastAutoSyncAtRef.current = now;
    try {
      const visible = await fetchActiveLiveLocations();
      hasLoadedRef.current = true;
      const syncNowMs = Date.now();
      for (const item of visible) {
        revokedFriendIdsRef.current.delete(item.userId.toLowerCase());
      }
      setFriends((prev) => {
        const merged = mergeFriendMarkers(
          prev,
          visible,
          syncNowMs,
          revokedFriendIdsRef.current,
          friendMetaByIdRef.current,
          friendsLoadedRef.current
        );
        return areFriendListsEquivalent(prev, merged) ? prev : merged;
      });
      setLocationError(null);
      setHasLoadedLiveLocations(true);
    } catch (err) {
      setLocationError(normalizeApiError(err));
    } finally {
      setIsInitialLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setIsMapFocused(true);
      const now = Date.now();
      if (!hasLoadedRef.current || now - lastAutoSyncAtRef.current >= AUTO_SYNC_COOLDOWN_MS) {
        void fetchPrivacySettings();
        void refreshFriends();
        void loadFriendLocations(true);
      }
      return () => {
        setSavedRegion(lastRegionRef.current);
        setIsMapFocused(false);
      };
    }, [fetchPrivacySettings, refreshFriends, loadFriendLocations])
  );

  useEffect(() => {
    if (socketStatus !== 'connected' || !isMapFocused) return;
    const now = Date.now();
    if (hasLoadedRef.current && now - lastAutoSyncAtRef.current < AUTO_SYNC_COOLDOWN_MS) {
      return;
    }
    let active = true;
    lastAutoSyncAtRef.current = now;
    fetchActiveLiveLocations()
      .then((visible) => {
        if (!active) return;
        hasLoadedRef.current = true;
        const syncNowMs = Date.now();
        for (const item of visible) {
          revokedFriendIdsRef.current.delete(item.userId.toLowerCase());
        }
        setFriends((prev) => {
          const merged = mergeFriendMarkers(
            prev,
            visible,
            syncNowMs,
            revokedFriendIdsRef.current,
            friendMetaByIdRef.current,
            friendsLoadedRef.current
          );
          return areFriendListsEquivalent(prev, merged) ? prev : merged;
        });
        setLocationError(null);
        setHasLoadedLiveLocations(true);
      })
      .catch((err) => {
        if (!active) return;
        setLocationError(normalizeApiError(err));
      })
      .finally(() => {
        if (active) setIsInitialLoading(false);
      });
    return () => {
      active = false;
    };
  }, [socketStatus, isMapFocused]);

  useEffect(() => {
    const expiryTimer = setInterval(() => {
      const currentMs = Date.now();
      if (sharingExpiresAt !== null) {
        setNowMs(currentMs);
      }
      setFriends((prev) => {
        let changed = false;
        const next: Friend[] = [];
        for (const f of prev) {
          const lower = f.userId.toLowerCase();
          if (revokedFriendIdsRef.current.has(lower)) {
            changed = true;
            continue;
          }
          const ageMs = currentMs - f.updatedAt.getTime();
          if (ageMs > FRIEND_STALE_RETENTION_MS) {
            changed = true;
            continue;
          }
          const nextStale = ageMs > FRIEND_LOCATION_TTL_MS;
          if (nextStale !== f.isStale) {
            changed = true;
            next.push({ ...f, isStale: nextStale });
          } else {
            next.push(f);
          }
        }
        return changed ? next : prev;
      });
    }, 30_000);
    return () => clearInterval(expiryTimer);
  }, [sharingExpiresAt]);

  useEffect(() => {
    const upsertProjectedLocation = (ownerId: string, loc: ProjectedLocationResponse) => {
      const targetLower = ownerId.toLowerCase();
      revokedFriendIdsRef.current.delete(targetLower);
      const mapped = mapProjectedToFriend(ownerId, loc);
      setFriends((prev) => {
        const exists = prev.some((f) => f.userId.toLowerCase() === targetLower);
        return exists
          ? prev.map((f) => (f.userId.toLowerCase() === targetLower ? mapped : f))
          : [...prev, mapped];
      });
    };

    const handleFriendLiveUpdated = (payload: FriendLocationUpdatedPayload) => {
      if (!payload?.ownerId || !payload?.location) return;
      upsertProjectedLocation(payload.ownerId, payload.location);
    };

    const handleFriendLiveUnavailable = (payload: FriendLocationUnavailablePayload) => {
      if (!payload?.ownerId) return;
      const targetLower = payload.ownerId.toLowerCase();
      revokedFriendIdsRef.current.add(targetLower);
      setFriends((prev) => prev.filter((f) => f.userId.toLowerCase() !== targetLower));
      setSelectedFriend((prev) =>
        prev && prev.userId.toLowerCase() === targetLower ? null : prev
      );
    };

    const applyRealtimePayload = (
      payload: LocationUpdatedPayload & { precision?: 'precise' | 'approximate' }
    ) => {
      const targetId = payload.ownerId ?? payload.userId;
      if (!targetId) return;
      const targetLower = targetId.toLowerCase();

      const lat = payload.location?.latitude ?? payload.lat;
      const lng = payload.location?.longitude ?? payload.lng;
      const accuracy = payload.location?.accuracy ?? payload.accuracy ?? 15;
      const recordedAt = payload.location?.recordedAt ?? payload.updatedAt;
      const isApprox = payload.location?.isApproximate;

      if (typeof lat === 'number' && typeof lng === 'number') {
        revokedFriendIdsRef.current.delete(targetLower);
        const precision =
          isApprox === true || payload.precision === 'approximate' || accuracy >= 1000
            ? 'approximate'
            : 'precise';
        const updatedAt = recordedAt ? new Date(recordedAt) : new Date();
        setFriends((prev) => {
          const exists = prev.some((f) => f.userId.toLowerCase() === targetLower);
          if (exists) {
            return prev.map((f) =>
              f.userId.toLowerCase() === targetLower
                ? { ...f, lat, lng, accuracy, updatedAt, isStale: false, precision }
                : f
            );
          }
          return [
            ...prev,
            {
              userId: targetId,
              name: `#${targetId.slice(0, 6)}`,
              lat,
              lng,
              accuracy,
              updatedAt,
              isStale: false,
              precision,
            },
          ];
        });
        return;
      }

      // Integration event LocationUpdated.v1 only references ownerId → refetch projected location
      void locationService
        .getProjectedLocation({ ownerId: targetId, scope: 'friends' })
        .then((loc) => {
          if (!loc) return;
          upsertProjectedLocation(targetId, loc);
        })
        .catch(() => {});
    };

    const handleMeetupMemberChanged = (payload: {
      meetupId?: string;
      userId?: string;
      membershipStatus?: string;
      displayName?: string;
      status?: string;
      action?: string;
      changeType?: string;
    }) => {
      const nextStatus = (
        payload?.membershipStatus ??
        payload?.status ??
        payload?.action ??
        payload?.changeType
      )?.toLowerCase();
      if (!payload?.userId || nextStatus !== 'left') {
        return;
      }
      const targetUserId = payload.userId;
      const targetLower = targetUserId.toLowerCase();
      if (!USE_MOCK_API) {
        if (myUserId && targetLower === myUserId.toLowerCase()) {
          if (payload.meetupId) {
            markSelfLeftMeetup(payload.meetupId);
          }
          return;
        }
        const displayName =
          payload.displayName ??
          friendMetaByIdRef.current.get(targetLower) ??
          t('meetup.member_unknown');
        if (payload.meetupId) {
          applyMemberLeftRealtime(payload.meetupId, targetUserId, displayName, true, {
            hideOnFriendMap: false,
          });
        }
        void loadFriendLocations(true);
        return;
      }
      const displayName =
        payload.displayName ??
        friendMetaByIdRef.current.get(targetLower) ??
        t('meetup.member_unknown');
      setFriends((prev) => prev.filter((f) => f.userId.toLowerCase() !== targetLower));
      setSelectedFriend((prev) =>
        prev && prev.userId.toLowerCase() === targetLower ? null : prev
      );
      applyMemberLeftRealtime(payload.meetupId ?? 'meetup', targetUserId, displayName, true, {
        hideOnFriendMap: true,
      });
      toast.show(t('fe2.map.member_left_removed_toast', { name: displayName }), {
        tone: 'info',
      });
    };

    const registered: Parameters<typeof off>[0][] = [];
    const subscribe = <T,>(event: Parameters<typeof on<T>>[0], handler: (data: T) => void) => {
      registered.push(event);
      on(event, handler);
    };

    subscribe('friend:location:updated', handleFriendLiveUpdated);
    subscribe('friend:location:unavailable', handleFriendLiveUnavailable);
    subscribe('location:updated', applyRealtimePayload);
    subscribe('LocationUpdated', applyRealtimePayload);
    subscribe('LocationUpdated.v1', applyRealtimePayload);
    subscribe('MeetupMemberChanged', handleMeetupMemberChanged);
    subscribe('MeetupMemberChanged.v1', handleMeetupMemberChanged);

    return () => {
      registered.forEach((event) => off(event));
    };
  }, [
    on,
    off,
    socketStatus,
    myUserId,
    markSelfLeftMeetup,
    applyMemberLeftRealtime,
    loadFriendLocations,
    toast,
    t,
  ]);

  const handleFriendPress = useSinglePress((friend: Friend) => {
    setSelectedFriend(friend);
    setModalVisible(true);
    void locationService
      .checkPermission({ ownerId: friend.userId, scope: 'friends' })
      .then((perm) => {
        if (!perm.allowed || !perm.precision) return;
        const nextPrecision = perm.precision;
        setSelectedFriend((prev) =>
          prev && prev.userId === friend.userId
            ? { ...prev, precision: nextPrecision }
            : prev
        );
        setFriends((prev) =>
          prev.map((item) =>
            item.userId === friend.userId
              ? { ...item, precision: nextPrecision }
              : item
          )
        );
      })
      .catch(() => {});
  }, 400);

  // FE-19: dùng locateSelf (timeout + fallback + local update), không tự bật mock tọa độ
  const handleCenterMyLocation = useSinglePress(async () => {
    // BUG-004: chưa có quyền thì giải thích trước, rồi mới để locateSelf hiện hộp xin quyền của hệ thống
    if (gpsPermission !== 'granted') {
      const currentPermission = await useLocationStore.getState().refreshPermission();
      if (!(await confirmLocationRationale(t, currentPermission))) return;
    }
    const res = await locateSelf();
    if (!res.location) {
      if (res.reason === 'denied' || res.reason === 'blocked') {
        toast.show(t('fe2.map.gps_denied_toast'), { tone: 'warning' });
      } else if (res.reason === 'services_off') {
        toast.show(t('fe2.map.gps_services_off_toast'), { tone: 'warning' });
      } else {
        toast.show(t('fe2.map.gps_unavailable_toast'), { tone: 'warning' });
      }
      return;
    }
    const targetRegion: Region = {
      latitude: res.location.lat,
      longitude: res.location.lng,
      latitudeDelta: 0.012,
      longitudeDelta: 0.012,
    };
    hasAutoCenteredRef.current = true;
    lastRegionRef.current = targetRegion;
    mapRef.current?.animateToRegion(targetRegion, 500);
    if (isEffectiveSharingActive()) {
      void publishSingleSample();
    }
  }, 500);

  const handleEnableLiveMap = useSinglePress(async () => {
    const ok = await savePrivacySettingsToServer({ friendLiveLocationEnabled: true });
    if (ok) {
      toast.show(t('fe2.map.live_map_enabled_toast'), { tone: 'success' });
      void publishSingleSample();
      void loadFriendLocations(true);
    }
  }, 600);

  const handleFitAllMarkers = useSinglePress(() => {
    const coords = [
      ...displayedFriends.map((f) => ({ latitude: f.lat, longitude: f.lng })),
      ...(myLocation ? [{ latitude: myLocation.lat, longitude: myLocation.lng }] : []),
    ];
    if (coords.length >= 2) {
      mapRef.current?.fitToCoordinates(coords, {
        edgePadding: { top: 84, right: 56, bottom: 130, left: 56 },
        animated: true,
      });
    } else if (coords.length === 1) {
      const targetRegion: Region = {
        latitude: coords[0].latitude,
        longitude: coords[0].longitude,
        latitudeDelta: 0.015,
        longitudeDelta: 0.015,
      };
      lastRegionRef.current = targetRegion;
      mapRef.current?.animateToRegion(targetRegion, 400);
    }
  }, 400);

  const handleFocusFriendFromSheet = useSinglePress((friend: Friend) => {
    const targetRegion: Region = {
      latitude: friend.lat,
      longitude: friend.lng,
      latitudeDelta: 0.012,
      longitudeDelta: 0.012,
    };
    lastRegionRef.current = targetRegion;
    mapRef.current?.animateToRegion(targetRegion, 450);
  }, 350);

  const handleSelectFriendInfoFromSheet = useSinglePress((friend: Friend) => {
    const targetRegion: Region = {
      latitude: friend.lat,
      longitude: friend.lng,
      latitudeDelta: 0.012,
      longitudeDelta: 0.012,
    };
    lastRegionRef.current = targetRegion;
    mapRef.current?.animateToRegion(targetRegion, 450);
    setSelectedFriend(friend);
    setModalVisible(true);
  }, 350);

  const handleOpenLiveFriendsSheet = useSinglePress(() => {
    setLiveFriendsModalVisible(true);
  }, 350);

  const handleGpsAction = useSinglePress(async () => {
    if (gpsPermission === 'blocked') {
      await Linking.openSettings().catch(() =>
        toast.show(t('permission.open_settings_failed'), { tone: 'warning' })
      );
      return;
    }
    if (!(await confirmLocationRationale(t, gpsPermission))) return;
    const granted = await requestGpsPermission();
    if (granted && isEffectiveSharingActive()) await startSharing();
  }, 500);

  const handleGoPrivacy = useSinglePress(() => {
    router.push(routes.settingsLocation);
  }, 500);

  const handleGoNearby = useSinglePress(() => {
    router.push(routes.settingsNearby);
  }, 500);

  const handleRefreshLocations = useSinglePress(async () => {
    clearSyncError();
    await fetchPrivacySettings();
    await refreshFriends();
    await loadFriendLocations(true);
    if (usePrivacyStore.getState().isEffectiveSharingActive()) {
      await startSharing({ requestIfNeeded: false });
      await publishSingleSample({ force: true });
    }
  }, 500);

  const STATUS_LABEL: Record<typeof socketStatus, string> = {
    connected: t('fe2.map.socket_connected'),
    disconnected: t('fe2.map.socket_disconnected'),
  };

  const STATUS_COLORS = {
    connected: { bg: colors.successLight, dot: colors.success },
    disconnected: { bg: colors.dangerLight, dot: colors.danger },
  };

  const activeError =
    locationError ??
    publishError ??
    (!hasLoadedLiveLocations && friendsState.status === 'error' ? friendsState.error : null);
  const activeErrorText = useMemo(
    () => (activeError ? getApiErrorText(t, activeError) : null),
    [activeError, t]
  );

  const gpsBlockedOrDenied = gpsPermission === 'denied' || gpsPermission === 'blocked';
  const needsLiveMapOptIn =
    isSharingEnabled &&
    !gpsBlockedOrDenied &&
    (sharingMode === 'friends' || sharingMode === 'selected_friends') &&
    !friendLiveLocationEnabled;
  // isStale do useLocationStore tự tính lại mỗi 30s; ở đây chỉ hiển thị giờ đo gần nhất
  const myLocationStaleAt = myLocation?.isStale
    ? myLocation.updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  const myPrivacyStatus = useMemo((): { label: string; Icon: LucideIcon; color: string } => {
    if (sharingExpired) return { label: t('fe2.map.my_status_expired'), Icon: Lock, color: colors.warning };
    if (!isSharingEnabled) return { label: t('fe2.map.my_status_off'), Icon: Lock, color: colors.subtext };
    // FE-19: bật chia sẻ nhưng không có GPS → không ghi "Chính xác" như thể đang chia sẻ
    if (gpsBlockedOrDenied || gpsUnavailable) {
      return { label: t('fe2.map.my_status_no_gps'), Icon: AlertTriangle, color: colors.warning };
    }
    if (needsLiveMapOptIn) return { label: t('fe2.map.my_status_hidden_map'), Icon: EyeOff, color: colors.subtext };
    if (useApproximateLocation) return { label: t('fe2.map.my_status_approx'), Icon: ShieldCheck, color: colors.purple };
    return { label: t('fe2.map.my_status_precise'), Icon: MapPin, color: colors.primary };
  }, [
    colors,
    isSharingEnabled,
    sharingExpired,
    useApproximateLocation,
    gpsBlockedOrDenied,
    gpsUnavailable,
    needsLiveMapOptIn,
    t,
  ]);

  return (
    <View style={styles.container}>
      {/* Top Status & Quick Action Bar */}
      <View style={[styles.statusBar, { backgroundColor: STATUS_COLORS[socketStatus].bg }]}>
        <TouchableOpacity
          style={styles.statusLeft}
          onPress={handleRefreshLocations}
          activeOpacity={0.75}
        >
          <View style={[styles.statusDot, { backgroundColor: STATUS_COLORS[socketStatus].dot }]} />
          <Text style={styles.statusText} numberOfLines={1} ellipsizeMode="tail">
            {STATUS_LABEL[socketStatus]}
          </Text>
        </TouchableOpacity>

        <View style={styles.statusActions}>
          <TouchableOpacity
            style={[
              styles.myPrivacyPill,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={handleGoPrivacy}
          >
            <myPrivacyStatus.Icon size={14} color={myPrivacyStatus.color} />
            <Text style={[styles.myPrivacyText, { color: colors.text }]} numberOfLines={1}>
              {myPrivacyStatus.label}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.movePill, { backgroundColor: colors.primary }]}
            onPress={handleRefreshLocations}
          >
            <RefreshCw size={11} color="#fff" />
            <Text style={styles.movePillText} numberOfLines={1}>
              {t('fe2.common.retry')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {activeErrorText && (
        <View style={{ paddingHorizontal: 10, paddingTop: 6 }}>
          <InlineAlert
            tone="danger"
            title={activeErrorText.title}
            message={activeErrorText.description}
          />
        </View>
      )}

      {/* Meetup-scoped location sharing badge / stopped indicator (FE-33) */}
      {activeMeetupSharingIds.length > 0 ? (
        <View
          style={[
            styles.meetupSharingBar,
            { backgroundColor: colors.infoLight, borderBottomColor: colors.info },
          ]}
        >
          <Radio size={14} color={colors.info} />
          <Text style={[styles.meetupSharingText, { color: colors.text }]} numberOfLines={1}>
            {t('fe2.map.meetup_sharing_active', {
              count: activeMeetupSharingIds.length,
            })}
          </Text>
        </View>
      ) : selfLeftMeetupIds.length > 0 && !sharingStoppedBannerDismissed ? (
        <View
          style={[
            styles.meetupSharingBar,
            { backgroundColor: colors.warningLight, borderBottomColor: colors.warning },
          ]}
        >
          <MapPinOff size={14} color={colors.warning} />
          <Text style={[styles.meetupSharingText, { color: colors.text }]} numberOfLines={2}>
            {t('fe2.map.meetup_sharing_stopped')}
          </Text>
          <TouchableOpacity
            onPress={dismissSharingStoppedBanner}
            style={{ padding: 4 }}
            accessibilityLabel={t('common.close')}
          >
            <X size={14} color={colors.subtext} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* FE-19: lý do vị trí của tôi không được chia sẻ / không cập nhật */}
      {gpsBlockedOrDenied ? (
        <View style={styles.alertWrap}>
          <InlineAlert
            tone="warning"
            title={t(`permission.location.${gpsPermission}_title`)}
            message={t('fe2.map.gps_denied_message')}
          />
          <Button
            size="sm"
            variant="secondary"
            label={t(gpsPermission === 'blocked' ? 'permission.open_settings' : 'permission.ask_again')}
            onPress={handleGpsAction}
            style={styles.alertAction}
          />
        </View>
      ) : gpsUnavailable && isSharingEnabled ? (
        <View style={styles.alertWrap}>
          <InlineAlert
            tone="warning"
            title={t(
              gpsStatus === 'services_off' ? 'errors.gps_off.title' : 'fe2.map.gps_signal_title'
            )}
            message={t(
              gpsStatus === 'services_off'
                ? 'fe2.map.gps_unavailable_message'
                : 'fe2.map.gps_signal_message'
            )}
          />
        </View>
      ) : sharingExpired && sharingExpiresAt ? (
        <View style={styles.alertWrap}>
          <InlineAlert
            tone="warning"
            title={t('fe2.map.sharing_expired_title')}
            message={t('fe2.map.sharing_expired_message', {
              time: formatMeetupTime(new Date(sharingExpiresAt), i18n.language, sharingExpiresAt),
            })}
          />
          <Button
            size="sm"
            variant="secondary"
            label={t('fe2.location.screen_title')}
            onPress={handleGoPrivacy}
            style={styles.alertAction}
          />
        </View>
      ) : myLocationStaleAt !== null && isSharingEnabled ? (
        <View style={styles.alertWrap}>
          <InlineAlert
            tone="warning"
            title={t('fe2.map.my_location_stale_title')}
            message={t('fe2.map.my_location_stale_message', { time: myLocationStaleAt })}
          />
        </View>
      ) : null}

      {needsLiveMapOptIn && (
        <View style={styles.alertWrap}>
          <InlineAlert
            tone="warning"
            title={t('fe2.map.live_map_off_title')}
            message={t('fe2.map.live_map_off_desc')}
          />
          <Button
            size="sm"
            variant="primary"
            fullWidth
            label={t('fe2.map.live_map_off_enable_btn')}
            onPress={handleEnableLiveMap}
          />
        </View>
      )}

      {isInitialLoading && displayedFriends.length === 0 && (
        <View
          style={[
            styles.loadingBanner,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SkeletonBox width={14} height={14} borderRadius={7} />
          <Text style={[styles.loadingBannerText, { color: colors.subtext }]}>
            {t('fe2.map.loading_live_locations')}
          </Text>
        </View>
      )}

      <View style={styles.mapWrap}>
        {isMapFocused ? (
          <MapView
            ref={mapRef}
            provider={PROVIDER_GOOGLE}
            style={styles.map}
            showsUserLocation={false}
            showsMyLocationButton={false}
            showsBuildings={false}
            showsIndoors={false}
            showsIndoorLevelPicker={false}
            showsTraffic={false}
            showsCompass={false}
            toolbarEnabled={false}
            pitchEnabled={false}
            rotateEnabled={false}
            moveOnMarkerPress={false}
            initialRegion={savedRegion}
            onRegionChangeComplete={(region) => {
              lastRegionRef.current = region;
            }}
          >
            {myLocation && (
              <SelfLocationMarker
                key={`${t('fe2.common.you')}|${colors.primary}`}
                lat={myLocation.lat}
                lng={myLocation.lng}
                title={t('fe2.common.you')}
                primaryColor={colors.primary}
                haloColor={colors.primaryLight}
              />
            )}

            {displayedFriends.map((friend) => (
              <FriendMarker key={friend.userId} friend={friend} onPress={handleFriendPress} />
            ))}
          </MapView>
        ) : (
          <View style={[styles.mapPlaceholder, { backgroundColor: colors.background }]}>
            <Text style={[styles.emptyLiveText, { color: colors.placeholder }]}>
              {t('fe2.map.map_resuming')}
            </Text>
          </View>
        )}

        {/* Compact 2-button top bar or empty hint overlay */}
        {displayedFriends.length > 0 ? (
          <View style={styles.liveHeaderOverlay} pointerEvents="box-none">
            <TouchableOpacity
              style={[
                styles.livePillBtn,
                styles.liveFriendsBtn,
                { backgroundColor: colors.surface, borderColor: colors.primary },
              ]}
              onPress={handleOpenLiveFriendsSheet}
            >
              <Users size={13} color={colors.primary} />
              <Text style={[styles.livePillText, { color: colors.primary }]} numberOfLines={1}>
                {t('fe2.map.friends_online_count', { count: displayedFriends.length })}
              </Text>
              <ChevronDown size={13} color={colors.primary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.livePillBtn,
                styles.fitAllBtn,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              onPress={handleFitAllMarkers}
            >
              <Maximize2 size={13} color={colors.text} />
              <Text style={[styles.livePillText, { color: colors.text }]} numberOfLines={1}>
                {t('fe2.map.fit_all_markers')}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          hasLoadedLiveLocations &&
          !isInitialLoading &&
          !activeErrorText &&
          !needsLiveMapOptIn && (
            <View pointerEvents="none" style={styles.emptyLiveOverlay}>
              <View
                style={[
                  styles.emptyLivePill,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.emptyLiveText, { color: colors.subtext }]}>
                  {t('fe2.map.no_friends_live_hint')}
                </Text>
              </View>
            </View>
          )
        )}

        {/* Floating Action Buttons (FABs) */}
        <View style={styles.fabColumn}>
          <TouchableOpacity
            style={[styles.fab, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={handleGoPrivacy}
            accessibilityLabel={t('fe2.map.settings_shortcut')}
          >
            <ShieldCheck size={20} color={colors.primary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.fab, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={handleGoNearby}
            accessibilityLabel={t('fe2.map.nearby_shortcut')}
          >
            <Radar size={20} color={colors.purple} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.fab, { backgroundColor: colors.primary, borderColor: colors.primary }]}
            onPress={handleCenterMyLocation}
            accessibilityLabel={t('fe2.map.my_location')}
          >
            {isLocating ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <LocateFixed size={20} color="#fff" />
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.legend}>
          {[
            { color: colors.primary, label: t('fe2.map.legend_fresh') },
            { color: colors.purple, label: t('fe2.map.legend_approximate') },
            { color: colors.warning, label: t('fe2.map.legend_stale') },
            { color: colors.placeholder, label: t('fe2.map.legend_offline') },
          ].map(({ color, label }) => (
            <View key={label} style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: color }]} />
              <Text style={styles.legendText}>{label}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Live Friends Bottom Sheet */}
      <LiveFriendsModal
        visible={liveFriendsModalVisible}
        friends={displayedFriends}
        onClose={() => setLiveFriendsModalVisible(false)}
        onFocusFriend={handleFocusFriendFromSheet}
        onSelectFriendInfo={handleSelectFriendInfoFromSheet}
      />

      {/* Friend Detail Bottom Sheet Modal */}
      <FriendInfoModal
        visible={isSelectedFriendVisible}
        friend={activeSelectedFriend}
        onClose={() => setModalVisible(false)}
      />
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1 },
    mapWrap: { flex: 1, position: 'relative' },
    map: { flex: 1 },
    mapPlaceholder: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    liveHeaderOverlay: {
      position: 'absolute',
      top: 10,
      left: 12,
      right: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    livePillBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 18,
      borderWidth: 1,
      elevation: 3,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.16,
      shadowRadius: 2,
    },
    liveFriendsBtn: {
      flexShrink: 1,
    },
    fitAllBtn: {
      flexShrink: 0,
    },
    livePillText: {
      fontSize: 12,
      fontWeight: '600',
    },
    emptyLiveOverlay: {
      position: 'absolute',
      top: 10,
      left: 12,
      right: 12,
      alignItems: 'center',
    },
    emptyLivePill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 16,
      borderWidth: 1,
      elevation: 3,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.15,
      shadowRadius: 2,
    },
    emptyLiveText: { fontSize: 12, fontWeight: '500', textAlign: 'center' },
    alertWrap: { paddingHorizontal: 10, paddingTop: 6, gap: 6 },
    alertAction: { alignSelf: 'flex-start' },
    loadingBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderBottomWidth: 1,
    },
    loadingBannerText: { fontSize: 12, fontWeight: '500' },
    meetupSharingBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderBottomWidth: 1,
    },
    meetupSharingText: { flex: 1, fontSize: 12, fontWeight: '600' },
    statusBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 10,
      paddingVertical: 7,
      gap: 6,
    },
    statusLeft: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    statusDot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },
    statusText: { flexShrink: 1, fontSize: 12, color: c.subtext, fontWeight: '600' },
    statusActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0,
    },
    myPrivacyPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 12,
      borderWidth: 1,
    },
    myPrivacyText: { fontSize: 11, fontWeight: '600' },
    movePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 12,
    },
    movePillText: { color: '#fff', fontSize: 11, fontWeight: '700' },
    legend: {
      position: 'absolute',
      bottom: 24,
      left: 12,
      backgroundColor: c.surface,
      borderRadius: 10,
      padding: 10,
      gap: 6,
      elevation: 5,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.2,
      shadowRadius: 3,
    },
    legendRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    legendDot: { width: 10, height: 10, borderRadius: 5 },
    legendText: { fontSize: 11, color: c.subtext },
    fabColumn: {
      position: 'absolute',
      right: 16,
      bottom: 24,
      gap: 12,
      alignItems: 'center',
    },
    fab: {
      width: 44,
      height: 44,
      borderRadius: 22,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      elevation: 4,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.2,
      shadowRadius: 3,
    },
  });
