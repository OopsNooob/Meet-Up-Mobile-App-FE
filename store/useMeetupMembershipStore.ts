import { create } from 'zustand';
import { USE_MOCK_API, toApiError, type ApiError } from '@/services/apiClient';
import { onLogout } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useSchedulingStore } from '@/store/useSchedulingStore';
import type { MeetupDetail } from '@/types/meetup';
import type { MeetupMemberLeaveEvent } from '@/types/scheduling';

function isMeetupDetailResponse(value: unknown): value is MeetupDetail {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof (value as { id?: unknown }).id === 'string' &&
    'members' in value &&
    Array.isArray((value as { members?: unknown }).members)
  );
}

interface MeetupMembershipState {
  leftMemberIdsByMeetup: Record<string, string[]>;
  selfLeftMeetupIds: string[];
  activeMeetupSharingIds: string[];
  leaveNoticesByMeetup: Record<string, MeetupMemberLeaveEvent[]>;
  directInvitedUserIdsByMeetup: Record<string, string[]>;
  linkJoinedUserIdsByMeetup: Record<string, string[]>;
  hiddenMapUserIds: string[];
  sharingStoppedBannerDismissed: boolean;

  markMeetupSharingActive: (meetupId: string) => void;
  recordLinkJoinedMember: (meetupId: string, userId: string) => void;
  recordDirectInvitedMembers: (meetupId: string, userIds: string[]) => void;
  leaveAfterFinalize: (
    meetupId: string,
    userId: string,
    displayName: string,
    options?: {
      simulateError?: boolean;
      tryServerLeave?: () => Promise<unknown>;
      hideOnFriendMap?: boolean;
    }
  ) => Promise<{ ok: boolean; errorMessageKey?: string; apiError?: ApiError }>;
  markSelfLeftMeetup: (meetupId: string) => void;
  applyMemberLeftRealtime: (
    meetupId: string,
    userId: string,
    displayName: string,
    afterFinalize?: boolean,
    options?: { hideOnFriendMap?: boolean }
  ) => void;
  dismissLeaveNotice: (meetupId: string, eventId: string) => void;
  dismissSharingStoppedBanner: () => void;
  resetMeetupPrototypeLeave: (meetupId: string) => void;
  reset: () => void;
}

const appendUnique = (list: string[] | undefined, value: string): string[] =>
  list && list.includes(value) ? list : [...(list ?? []), value];

export const useMeetupMembershipStore = create<MeetupMembershipState>((set) => ({
  leftMemberIdsByMeetup: {},
  selfLeftMeetupIds: [],
  activeMeetupSharingIds: [],
  leaveNoticesByMeetup: {},
  directInvitedUserIdsByMeetup: {},
  linkJoinedUserIdsByMeetup: {},
  hiddenMapUserIds: [],
  sharingStoppedBannerDismissed: false,

  markMeetupSharingActive: (meetupId) =>
    set((state) => {
      if (
        state.selfLeftMeetupIds.includes(meetupId) ||
        state.activeMeetupSharingIds.includes(meetupId)
      ) {
        return state;
      }
      return {
        activeMeetupSharingIds: [...state.activeMeetupSharingIds, meetupId],
        sharingStoppedBannerDismissed: false,
      };
    }),

  recordLinkJoinedMember: (meetupId, userId) =>
    set((state) => ({
      linkJoinedUserIdsByMeetup: {
        ...state.linkJoinedUserIdsByMeetup,
        [meetupId]: appendUnique(state.linkJoinedUserIdsByMeetup[meetupId], userId),
      },
    })),

  recordDirectInvitedMembers: (meetupId, userIds) =>
    set((state) => {
      const existing = state.directInvitedUserIdsByMeetup[meetupId] ?? [];
      const merged = [...new Set([...existing, ...userIds])];
      return {
        directInvitedUserIdsByMeetup: {
          ...state.directInvitedUserIdsByMeetup,
          [meetupId]: merged,
        },
      };
    }),

  leaveAfterFinalize: async (meetupId, userId, displayName, options) => {
    if (options?.simulateError) {
      await new Promise((r) => setTimeout(r, 350));
      return {
        ok: false,
        errorMessageKey: 'meetup.leave_after_finalize.error_message',
      };
    }

    if (options?.tryServerLeave) {
      try {
        const response = await options.tryServerLeave();
        if (isMeetupDetailResponse(response)) {
          useMeetupStore.getState().setDetail(response);
        }
      } catch (err) {
        const apiError = toApiError(err);
        if (
          apiError.code === 'offline' ||
          apiError.code === 'network' ||
          apiError.code === 'timeout'
        ) {
          return {
            ok: false,
            errorMessageKey: 'meetup.leave_after_finalize.error_network',
            apiError,
          };
        }
        if (!USE_MOCK_API) {
          return {
            ok: false,
            errorMessageKey: 'meetup.leave_after_finalize.error_message',
            apiError,
          };
        }
      }
    } else {
      await new Promise((r) => setTimeout(r, 300));
    }

    const leaveEvent: MeetupMemberLeaveEvent = {
      id: `leave_${Date.now()}_${userId}`,
      meetupId,
      userId,
      displayName,
      leftAt: new Date().toISOString(),
      afterFinalize: true,
    };

    const shouldHideOnFriendMap = options?.hideOnFriendMap ?? USE_MOCK_API;

    set((state) => ({
      leftMemberIdsByMeetup: {
        ...state.leftMemberIdsByMeetup,
        [meetupId]: appendUnique(state.leftMemberIdsByMeetup[meetupId], userId),
      },
      selfLeftMeetupIds: appendUnique(state.selfLeftMeetupIds, meetupId),
      activeMeetupSharingIds: state.activeMeetupSharingIds.filter((id) => id !== meetupId),
      leaveNoticesByMeetup: {
        ...state.leaveNoticesByMeetup,
        [meetupId]: [leaveEvent, ...(state.leaveNoticesByMeetup[meetupId] ?? []).slice(0, 4)],
      },
      hiddenMapUserIds: shouldHideOnFriendMap
        ? appendUnique(state.hiddenMapUserIds, userId)
        : state.hiddenMapUserIds,
      sharingStoppedBannerDismissed: false,
    }));

    useSchedulingStore.getState().invalidateReminder(meetupId, 'member_left');
    return { ok: true };
  },

  markSelfLeftMeetup: (meetupId) =>
    set((state) => ({
      selfLeftMeetupIds: appendUnique(state.selfLeftMeetupIds, meetupId),
      activeMeetupSharingIds: state.activeMeetupSharingIds.filter((id) => id !== meetupId),
    })),

  applyMemberLeftRealtime: (meetupId, userId, displayName, afterFinalize = true, options) =>
    set((state) => {
      const existingNotices = state.leaveNoticesByMeetup[meetupId] ?? [];
      const alreadyNoticedRecently = existingNotices.some(
        (n) => n.userId === userId && Date.now() - new Date(n.leftAt).getTime() < 5000
      );
      const notice: MeetupMemberLeaveEvent = {
        id: `rt_leave_${Date.now()}_${userId}`,
        meetupId,
        userId,
        displayName,
        leftAt: new Date().toISOString(),
        afterFinalize,
      };
      const shouldHideOnFriendMap = options?.hideOnFriendMap ?? USE_MOCK_API;
      return {
        leftMemberIdsByMeetup: {
          ...state.leftMemberIdsByMeetup,
          [meetupId]: appendUnique(state.leftMemberIdsByMeetup[meetupId], userId),
        },
        hiddenMapUserIds: shouldHideOnFriendMap
          ? appendUnique(state.hiddenMapUserIds, userId)
          : state.hiddenMapUserIds,
        leaveNoticesByMeetup: alreadyNoticedRecently
          ? state.leaveNoticesByMeetup
          : {
              ...state.leaveNoticesByMeetup,
              [meetupId]: [notice, ...existingNotices.slice(0, 4)],
            },
      };
    }),

  dismissLeaveNotice: (meetupId, eventId) =>
    set((state) => ({
      leaveNoticesByMeetup: {
        ...state.leaveNoticesByMeetup,
        [meetupId]: (state.leaveNoticesByMeetup[meetupId] ?? []).filter(
          (item) => item.id !== eventId
        ),
      },
    })),

  dismissSharingStoppedBanner: () => set({ sharingStoppedBannerDismissed: true }),

  resetMeetupPrototypeLeave: (meetupId) =>
    set((state) => {
      const { [meetupId]: removedIds, ...restLeft } = state.leftMemberIdsByMeetup;
      const { [meetupId]: _removedNotices, ...restNotices } = state.leaveNoticesByMeetup;
      const removedSet = new Set(removedIds ?? []);
      return {
        leftMemberIdsByMeetup: restLeft,
        selfLeftMeetupIds: state.selfLeftMeetupIds.filter((id) => id !== meetupId),
        leaveNoticesByMeetup: restNotices,
        hiddenMapUserIds: state.hiddenMapUserIds.filter((id) => !removedSet.has(id)),
      };
    }),

  reset: () =>
    set({
      leftMemberIdsByMeetup: {},
      selfLeftMeetupIds: [],
      activeMeetupSharingIds: [],
      leaveNoticesByMeetup: {},
      directInvitedUserIdsByMeetup: {},
      linkJoinedUserIdsByMeetup: {},
      hiddenMapUserIds: [],
      sharingStoppedBannerDismissed: false,
    }),
}));

onLogout(() => useMeetupMembershipStore.getState().reset());

