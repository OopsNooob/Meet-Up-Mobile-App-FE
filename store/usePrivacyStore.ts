import { create } from 'zustand';
import type { ApiError } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { privacyService } from '@/services/privacyService';
import type { SavePrivacySettingsRequest } from '@/types/api';
import { PrivacySettings, SharingMode, SelectedFriend } from '../types/privacy';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const MOCK_FRIENDS: SelectedFriend[] = [
  { id: 'u2', displayName: 'Huy Tran', avatarUrl: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop' },
  { id: 'u3', displayName: 'Bao Linh', avatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&h=100&fit=crop' },
  { id: 'u4', displayName: 'Minh Khoa', avatarUrl: 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=100&h=100&fit=crop' },
  { id: 'u5', displayName: 'Thu Ha', avatarUrl: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=100&h=100&fit=crop' },
  { id: 'u6', displayName: 'Quoc Anh', avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop' },
  { id: 'u7', displayName: 'Phuong Thao', avatarUrl: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100&h=100&fit=crop' },
  { id: 'u8', displayName: 'Gia Huy', avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&h=100&fit=crop' },
  { id: 'u9', displayName: 'Khanh Vy', avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop' },
  { id: 'u10', displayName: 'Tuan Kiet', avatarUrl: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=100&h=100&fit=crop' },
  { id: 'u11', displayName: 'Ngoc Mai', avatarUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=100&h=100&fit=crop' },
  { id: 'u12', displayName: 'Duc Thinh', avatarUrl: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=100&h=100&fit=crop' },
  { id: 'u13', displayName: 'Thao Nguyen', avatarUrl: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=100&h=100&fit=crop' },
];

interface PrivacyStoreState {
  settings: PrivacySettings;
  availableFriends: SelectedFriend[];
  isSyncing: boolean;
  apiError: ApiError | null;
  clearApiError: () => void;
  setAvailableFriends: (friends: SelectedFriend[]) => void;
  fetchPrivacySettings: () => Promise<boolean>;
  savePrivacySettingsToServer: (partial?: Partial<PrivacySettings>) => Promise<boolean>;
  removeSelectedFriendFromServer: (friendId: string) => Promise<boolean>;
  // Local / synchronous actions (kept compatible)
  setSharingMode: (mode: SharingMode) => void;
  setSharingExpiresAt: (expiresAt: string | null) => void;
  setUseApproximateLocation: (val: boolean) => void;
  setNearbyFeatureEnabled: (val: boolean) => void;
  setFriendLiveLocationEnabled: (val: boolean) => void;
  addSelectedFriend: (friendId: string) => void;
  removeSelectedFriend: (friendId: string) => void;
  setSelectedFriends: (friendIds: string[]) => void;
  isEffectiveSharingActive: () => boolean;
}

function normalizePrivacySettings(
  raw: Partial<PrivacySettings> & Pick<PrivacySettings, 'sharingMode' | 'sharingExpiresAt' | 'useApproximateLocation' | 'nearbyFeatureEnabled' | 'selectedFriendIds' | 'isLocationSharingEnabled' | 'updatedAt'>
): PrivacySettings {
  return {
    ...raw,
    friendLiveLocationEnabled: Boolean(raw.friendLiveLocationEnabled),
  };
}

function buildSavePayload(
  next: PrivacySettings,
  fallbackFriendId?: string
): SavePrivacySettingsRequest {
  let sharingMode = next.sharingMode;
  let sharingExpiresAt = next.sharingExpiresAt;
  let selectedFriendIds = next.selectedFriendIds.filter((id) => UUID_REGEX.test(id));
  let friendLiveLocationEnabled = Boolean(next.friendLiveLocationEnabled);

  if (sharingMode === 'off') {
    sharingExpiresAt = null;
    selectedFriendIds = [];
    friendLiveLocationEnabled = false;
  } else if (sharingMode === 'meetup_only') {
    friendLiveLocationEnabled = false;
  } else if (sharingMode === 'selected_friends' && selectedFriendIds.length === 0) {
    if (fallbackFriendId && UUID_REGEX.test(fallbackFriendId)) {
      selectedFriendIds = [fallbackFriendId];
    } else {
      sharingMode = 'friends';
    }
  }

  // BE chỉ chấp nhận selectedFriendIds khi mode là selected_friends (BUG-007)
  if (sharingMode !== 'selected_friends') {
    selectedFriendIds = [];
  }

  return {
    sharingMode,
    sharingExpiresAt,
    useApproximateLocation: next.useApproximateLocation,
    nearbyFeatureEnabled: next.nearbyFeatureEnabled,
    friendLiveLocationEnabled,
    selectedFriendIds,
  };
}

export const usePrivacyStore = create<PrivacyStoreState>((set, get) => ({
  settings: {
    sharingMode: 'friends',
    sharingExpiresAt: null,
    isLocationSharingEnabled: true,
    useApproximateLocation: false,
    nearbyFeatureEnabled: true,
    friendLiveLocationEnabled: false,
    selectedFriendIds: [],
    updatedAt: null,
  },
  availableFriends: MOCK_FRIENDS,
  isSyncing: false,
  apiError: null,

  clearApiError: () => set({ apiError: null }),

  setAvailableFriends: (friends: SelectedFriend[]) => {
    set({ availableFriends: friends });
  },

  fetchPrivacySettings: async () => {
    set({ isSyncing: true, apiError: null });
    try {
      const serverSettings = await privacyService.getSettings();
      set({
        settings: normalizePrivacySettings(serverSettings),
        isSyncing: false,
        apiError: null,
      });
      return true;
    } catch (err) {
      set({
        isSyncing: false,
        apiError: normalizeApiError(err),
      });
      return false;
    }
  },

  savePrivacySettingsToServer: async (partial?: Partial<PrivacySettings>) => {
    const prev = get().settings;
    const partialNext = { ...partial };
    const prevAllowsFriendLive =
      prev.sharingMode === 'friends' || prev.sharingMode === 'selected_friends';
    const nextMode = partialNext.sharingMode ?? prev.sharingMode;
    const nextAllowsFriendLive = nextMode === 'friends' || nextMode === 'selected_friends';
    // Decision A3: bật chia sẻ cho bạn bè từ off/meetup_only mặc định bật marker trực tiếp trên bản đồ bạn bè
    if (
      partialNext.friendLiveLocationEnabled === undefined &&
      !prevAllowsFriendLive &&
      nextAllowsFriendLive
    ) {
      partialNext.friendLiveLocationEnabled = true;
    } else if (!nextAllowsFriendLive) {
      partialNext.friendLiveLocationEnabled = false;
    }

    const candidate: PrivacySettings = {
      ...prev,
      ...partialNext,
    };
    const fallbackFriendId = get().availableFriends[0]?.id;
    const payload = buildSavePayload(candidate, fallbackFriendId);

    set({ isSyncing: true, apiError: null });
    try {
      const updated = await privacyService.saveSettings(payload);
      set({
        settings: normalizePrivacySettings(updated),
        isSyncing: false,
        apiError: null,
      });
      return true;
    } catch (err) {
      set({
        isSyncing: false,
        apiError: normalizeApiError(err),
      });
      return false;
    }
  },

  removeSelectedFriendFromServer: async (friendId: string) => {
    set({ isSyncing: true, apiError: null });
    try {
      await privacyService.removeSelectedFriend(friendId);
      const updated = await privacyService.getSettings();
      set({
        settings: normalizePrivacySettings(updated),
        isSyncing: false,
        apiError: null,
      });
      return true;
    } catch (err) {
      set({
        isSyncing: false,
        apiError: normalizeApiError(err),
      });
      return false;
    }
  },

  setSharingMode: (mode: SharingMode) => {
    set((state) => {
      const now = new Date();
      let expiresAt = state.settings.sharingExpiresAt;
      let selectedIds = [...state.settings.selectedFriendIds];

      if (mode === 'off') {
        expiresAt = null;
        selectedIds = [];
      } else if (mode === 'selected_friends' && selectedIds.length === 0) {
        selectedIds = [state.availableFriends[0]?.id || 'u2'];
      }

      const isSharingEnabled =
        mode !== 'off' && (!expiresAt || new Date(expiresAt).getTime() > now.getTime());

      return {
        settings: {
          ...state.settings,
          sharingMode: mode,
          sharingExpiresAt: expiresAt,
          selectedFriendIds: selectedIds,
          isLocationSharingEnabled: isSharingEnabled,
          updatedAt: now.toISOString(),
        },
      };
    });
  },

  setSharingExpiresAt: (expiresAt: string | null) => {
    set((state) => {
      const now = new Date();
      const isSharingEnabled =
        state.settings.sharingMode !== 'off' &&
        (!expiresAt || new Date(expiresAt).getTime() > now.getTime());

      return {
        settings: {
          ...state.settings,
          sharingExpiresAt: expiresAt,
          isLocationSharingEnabled: isSharingEnabled,
          updatedAt: now.toISOString(),
        },
      };
    });
  },

  setUseApproximateLocation: (useApproximateLocation: boolean) => {
    set((state) => ({
      settings: {
        ...state.settings,
        useApproximateLocation,
        updatedAt: new Date().toISOString(),
      },
    }));
  },

  setNearbyFeatureEnabled: (nearbyFeatureEnabled: boolean) => {
    set((state) => ({
      settings: {
        ...state.settings,
        nearbyFeatureEnabled,
        updatedAt: new Date().toISOString(),
      },
    }));
  },

  setFriendLiveLocationEnabled: (friendLiveLocationEnabled: boolean) => {
    set((state) => ({
      settings: {
        ...state.settings,
        friendLiveLocationEnabled,
        updatedAt: new Date().toISOString(),
      },
    }));
  },

  addSelectedFriend: (friendId: string) => {
    set((state) => {
      if (state.settings.selectedFriendIds.includes(friendId)) return state;
      const updated = [...state.settings.selectedFriendIds, friendId];
      return {
        settings: {
          ...state.settings,
          selectedFriendIds: updated,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  },

  removeSelectedFriend: (friendId: string) => {
    set((state) => {
      const updated = state.settings.selectedFriendIds.filter((id) => id !== friendId);
      let mode = state.settings.sharingMode;

      if (mode === 'selected_friends' && updated.length === 0) {
        mode = 'friends';
      }

      return {
        settings: {
          ...state.settings,
          selectedFriendIds: updated,
          sharingMode: mode,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  },

  setSelectedFriends: (friendIds: string[]) => {
    set((state) => {
      let mode = state.settings.sharingMode;
      if (mode === 'selected_friends' && friendIds.length === 0) {
        mode = 'friends';
      }
      return {
        settings: {
          ...state.settings,
          selectedFriendIds: friendIds,
          sharingMode: mode,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  },

  isEffectiveSharingActive: () => {
    const s = get().settings;
    if (s.sharingMode === 'off') return false;
    if (!s.sharingExpiresAt) return true;
    return new Date(s.sharingExpiresAt).getTime() > Date.now();
  },
}));
