import { useCallback, useEffect, useState } from 'react';
import { useSchedulingStore } from '@/store/useSchedulingStore';
import { useTimePollStore } from '@/store/useTimePollStore';
import { getFinalizedOption } from '@/utils/timePoll';

/**
 * FE-30 — đọc bình chọn giờ của meetup (mock) và đồng bộ trạng thái "Đang chọn giờ" sang useSchedulingStore
 * để màn gợi ý địa điểm (FE2) hiện "Chốt giờ hẹn để tìm địa điểm" khi chưa chốt giờ.
 * poll: undefined = đang tải · null = meetup hẹn giờ cố định.
 */
export function useMeetupTimePoll(meetupId: string | undefined) {
  const poll = useTimePollStore((s) => (meetupId ? s.polls[meetupId] : undefined));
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
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!meetupId || !poll) return;
    const chosen = getFinalizedOption(poll);
    useSchedulingStore.getState().setTimeSelection(meetupId, !chosen, chosen?.startsAt);
  }, [meetupId, poll]);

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
