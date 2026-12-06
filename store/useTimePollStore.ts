import { create } from 'zustand';
import { meetupTimePollService } from '@/services/meetupTimePollService';
import { onLogout } from '@/store/useAuthStore';
import type { CreateTimePollInput, MeetupTimePoll } from '@/types/timePoll';

/**
 * FE-30 — cache bình chọn giờ theo meetup để thẻ danh sách, chi tiết và màn bình chọn đọc cùng một nguồn.
 * `null` = meetup hẹn giờ cố định (không có bình chọn); `undefined` = chưa tải.
 */
interface TimePollState {
  polls: Record<string, MeetupTimePoll | null>;
  load: (meetupId: string) => Promise<MeetupTimePoll | null>;
  create: (meetupId: string, input: CreateTimePollInput) => Promise<MeetupTimePoll>;
  saveAvailability: (meetupId: string, userId: string, optionIds: string[]) => Promise<MeetupTimePoll>;
  finalize: (meetupId: string, optionId: string) => Promise<MeetupTimePoll>;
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

    load: async (meetupId) => {
      const poll = await meetupTimePollService.get(meetupId);
      set((s) => ({ polls: { ...s.polls, [meetupId]: poll } }));
      return poll;
    },

    create: async (meetupId, input) => put(await meetupTimePollService.create(meetupId, input)),

    saveAvailability: async (meetupId, userId, optionIds) =>
      put(await meetupTimePollService.saveAvailability(meetupId, userId, optionIds)),

    finalize: async (meetupId, optionId) => put(await meetupTimePollService.finalize(meetupId, optionId)),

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
