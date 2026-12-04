import { create } from 'zustand';
import { toApiError } from '@/services/apiClient';
import { onLogout } from '@/store/useAuthStore';
import { useSchedulingStore } from '@/store/useSchedulingStore';
import type { MeetupMemberLeaveEvent } from '@/types/scheduling';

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
    }
  ) => Promise<{ ok: boolean; errorMessageKey?: string }>;
  applyMemberLeftRealtime: (
    meetupId: string,
    userId: string,
    displayName: string,
    afterFinalize?: boolean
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
        await options.tryServerLeave();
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
          };
        }
        // Current backend returns 409/leave_unavailable after finalize; continue applying
        // prototype post-finalize leave state cleanly until BE milestone enables it.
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
      hiddenMapUserIds: appendUnique(state.hiddenMapUserIds, userId),
      sharingStoppedBannerDismissed: false,
    }));

    useSchedulingStore.getState().invalidateReminder(meetupId, 'member_left');
    return { ok: true };
  },

  applyMemberLeftRealtime: (meetupId, userId, displayName, afterFinalize = true) =>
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
      return {
        leftMemberIdsByMeetup: {
          ...state.leftMemberIdsByMeetup,
          [meetupId]: appendUnique(state.leftMemberIdsByMeetup[meetupId], userId),
        },
        hiddenMapUserIds: appendUnique(state.hiddenMapUserIds, userId),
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

