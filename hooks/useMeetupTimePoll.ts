import { useCallback, useEffect, useState } from 'react';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useSchedulingStore } from '@/store/useSchedulingStore';
import { useTimePollStore } from '@/store/useTimePollStore';
import { getFinalizedOption } from '@/utils/timePoll';

/**
 * FE-30 — đọc bình chọn giờ của meetup và đồng bộ trạng thái "Đang chọn giờ" sang useSchedulingStore
 * để màn gợi ý địa điểm (FE2) hiện "Chốt giờ hẹn để tìm địa điểm" khi chưa chốt giờ.
 * poll: undefined = đang tải · null = meetup hẹn giờ cố định.
 */
export function useMeetupTimePoll(
  meetupId: string | undefined,
  options?: { skipInitialFetch?: boolean },
) {
  const skipInitialFetch = options?.skipInitialFetch ?? false;
  const poll = useTimePollStore((s) => (meetupId ? s.polls[meetupId] : undefined));
  const meetupScheduledAt = useMeetupStore((s) => (meetupId ? s.details[meetupId]?.scheduledAt : undefined));
  const [error, setError] = useState(false);

  const reload = useCallback(async () => {
    if (!meetupId) return;
    setError(false);
    try {
      await useTimePollStore.getState().load(meetupId);
    } catch {
      setError(true);
    }
  }, [meetupId]);

  useEffect(() => {
    if (skipInitialFetch) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return reload();
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [reload, skipInitialFetch]);

  useEffect(() => {
    if (!meetupId) return;
    if (!poll) {
      if (useSchedulingStore.getState().byMeetupId[meetupId]?.selectingTime) {
        useSchedulingStore.getState().setTimeSelection(meetupId, false);
      }
      return;
    }
    const chosen = getFinalizedOption(poll);
    if (chosen) {
      useSchedulingStore
        .getState()
        .setTimeSelection(meetupId, false, meetupScheduledAt ?? chosen.startsAt);
    } else {
      useSchedulingStore.getState().setTimeSelection(meetupId, true);
    }
  }, [meetupId, poll, meetupScheduledAt]);

  return { poll, error, reload };
}

/** Đồng hồ cập nhật định kỳ — để hạn bình chọn qua lúc đang mở màn thì UI tự chuyển chỉ đọc */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
