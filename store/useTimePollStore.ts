import { create } from 'zustand';
import { meetupTimePollService } from '@/services/meetupTimePollService';
import { onLogout } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useSchedulingStore } from '@/store/useSchedulingStore';
import type { CreateTimePollInput, MeetupTimePoll } from '@/types/timePoll';

/**
 * FE-30 — cache bình chọn giờ theo meetup để thẻ danh sách, chi tiết và màn bình chọn đọc cùng một nguồn.
 * `null` = meetup hẹn giờ cố định (không có bình chọn); `undefined` = chưa tải.
 */
interface TimePollState {
  polls: Record<string, MeetupTimePoll | null>;
  setFromDetail: (meetupId: string, poll: MeetupTimePoll | null) => void;
  load: (meetupId: string) => Promise<MeetupTimePoll | null>;
  create: (meetupId: string, input: CreateTimePollInput) => Promise<MeetupTimePoll>;
  saveAvailability: (
    meetupId: string,
    userId: string,
    optionIds: string[],
    expectedCollectionCycle?: number,
  ) => Promise<MeetupTimePoll>;
  finalize: (
    meetupId: string,
    optionId: string,
    options?: {
      expectedCollectionCycle?: number;
      invitationDeadlineAt?: string;
      voteDeadlineAt?: string | null;
    },
  ) => Promise<MeetupTimePoll>;
  closeEarlyAndFinalize: (
    meetupId: string,
    optionId: string,
    options: {
      expectedRound: number;
      expectedCollectionCycle?: number;
      invitationDeadlineAt?: string;
      voteDeadlineAt?: string | null;
    },
  ) => Promise<MeetupTimePoll>;
  devExpireNow: (meetupId: string) => Promise<void>;
  devAddSampleVotes: (meetupId: string) => Promise<void>;
  reset: () => void;
}

export const useTimePollStore = create<TimePollState>((set) => {
  const put = (poll: MeetupTimePoll) => {
    set((s) => ({ polls: { ...s.polls, [poll.meetupId]: poll } }));
    return poll;
  };

  return {
    polls: {},

    setFromDetail: (meetupId, poll) => {
      set((s) => ({ polls: { ...s.polls, [meetupId]: poll } }));
    },

    load: async (meetupId) => {
      const poll = await meetupTimePollService.get(meetupId);
      set((s) => ({ polls: { ...s.polls, [meetupId]: poll } }));
      return poll;
    },

    create: async (meetupId, input) => put(await meetupTimePollService.create(meetupId, input)),

    saveAvailability: async (meetupId, userId, optionIds, expectedCollectionCycle) =>
      put(await meetupTimePollService.saveAvailability(meetupId, userId, optionIds, expectedCollectionCycle)),

    finalize: async (meetupId, optionId, options) => {
      const { poll, detail } = await meetupTimePollService.finalize(meetupId, optionId, options);
      put(poll);
      if (detail) {
        useMeetupStore.getState().setDetail(detail);
        useSchedulingStore
          .getState()
          .setTimeSelection(meetupId, false, detail.scheduledAt ?? undefined);
      }
      return poll;
    },

    closeEarlyAndFinalize: async (meetupId, optionId, options) => {
      const { poll, detail } = await meetupTimePollService.closeEarlyAndFinalize(
        meetupId,
        optionId,
        options,
      );
      put(poll);
      if (detail) {
        useMeetupStore.getState().setDetail(detail);
        useSchedulingStore
          .getState()
          .setTimeSelection(meetupId, false, detail.scheduledAt ?? undefined);
      }
      return poll;
    },

    devExpireNow: async (meetupId) => {
      put(await meetupTimePollService.dev.expireNow(meetupId));
    },

    devAddSampleVotes: async (meetupId) => {
      put(await meetupTimePollService.dev.addSampleVotes(meetupId));
    },

    reset: () => set({ polls: {} }),
  };
});

onLogout(() => useTimePollStore.getState().reset());
