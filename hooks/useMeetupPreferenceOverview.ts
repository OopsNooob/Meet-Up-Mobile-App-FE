import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useSocket, type SocketEvent } from '@/hooks/useSocket';
import { meetupPreferenceService, toPreferenceError } from '@/services/meetupPreferenceService';
import { useAuthStore } from '@/store/useAuthStore';
import type { AsyncState } from '@/types/async';
import type { MeetupPreferenceOverview } from '@/types/preference';

/** Backend chỉ gửi reference (`meetupId`, `participantId`) → nhận event thì refetch REST */
const PREFERENCE_EVENTS: SocketEvent[] = ['PreferenceUpdated.v1', 'PreferenceUpdated'];
const COALESCE_MS = 400;

/**
 * FE-09 — tình trạng sở thích của mình + số thành viên đã đặt, cho section ở màn chi tiết meetup.
 * - Realtime: lắng nghe `PreferenceUpdated(.v1)` khi màn mount và socket đã nối; gỡ listener khi rời màn.
 *   `useSocket()` giữ map listener theo từng hook → không nhân đôi, không đụng listener của màn khác.
 * - Quay lại màn (vd. vừa lưu ở màn Sở thích) → refetch.
 * - `refreshKey` đổi (vd. số thành viên tham gia đổi) → refetch.
 */
export function useMeetupPreferenceOverview(meetupId: string | undefined, enabled: boolean, refreshKey?: string) {
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const [state, setState] = useState<AsyncState<MeetupPreferenceOverview>>({ status: 'loading' });
  const requestId = useRef(0);
  const { status: socketStatus, on, off, joinMeetup } = useSocket();

  const fetchOverview = useCallback(
    async (silent: boolean) => {
      if (!meetupId || !enabled) return;
      const id = ++requestId.current;
      if (!silent) setState({ status: 'loading' });
      try {
        const data = await meetupPreferenceService.getOverview(meetupId, myId);
        if (id === requestId.current) setState({ status: 'success', data, updatedAt: new Date().toISOString() });
      } catch (err) {
        if (id !== requestId.current) return;
        // Refetch ngầm lỗi → giữ dữ liệu cũ, đánh dấu cũ
        setState((prev) =>
          silent && prev.status === 'success' ? { ...prev, isStale: true } : { status: 'error', error: toPreferenceError(err) },
        );
      }
    },
    [meetupId, enabled, myId],
  );

  const reload = useCallback(() => fetchOverview(false), [fetchOverview]);
  const refresh = useCallback(() => fetchOverview(true), [fetchOverview]);

  useEffect(() => {
    void fetchOverview(false);
  }, [fetchOverview]);

  const refreshKeyRef = useRef(refreshKey);
  useEffect(() => {
    if (refreshKeyRef.current === refreshKey) return;
    refreshKeyRef.current = refreshKey;
    void refresh();
  }, [refreshKey, refresh]);

  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) void refresh();
      focusedOnce.current = true;
    }, [refresh]),
  );

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  const connected = socketStatus === 'connected';
  const wasConnected = useRef(false);
  useEffect(() => {
    if (!meetupId || !enabled || !connected) return;
    joinMeetup(meetupId);
    // Nối lại sau khi rớt mạng → có thể đã lỡ event, refetch một lần
    if (wasConnected.current) void refreshRef.current();
    wasConnected.current = true;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = (payload: { meetupId?: string } | null) => {
      if (payload?.meetupId && payload.meetupId !== meetupId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refreshRef.current(), COALESCE_MS);
    };
    PREFERENCE_EVENTS.forEach((event) => on(event, handler));
    return () => {
      if (timer) clearTimeout(timer);
      PREFERENCE_EVENTS.forEach((event) => off(event));
    };
  }, [meetupId, enabled, connected, on, off, joinMeetup]);

  return { state, reload, refresh };
}
