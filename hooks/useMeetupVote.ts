import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useSocket, type SocketEvent } from '@/hooks/useSocket';
import { meetupVoteService, toVoteError } from '@/services/meetupVoteService';
import { toMeetupError } from '@/services/meetupService';
import { useRecommendationStore } from '@/store/useRecommendationStore';
import type { AsyncState } from '@/types/async';
import type { MeetupDetail, MeetupError, VoteBoard, VoteOption } from '@/types/meetup';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VOTE_EVENTS: SocketEvent[] = ['VoteUpdated', 'VoteUpdated.v1'];
const FINALIZED_EVENTS: SocketEvent[] = ['MeetupFinalized', 'MeetupFinalized.v1'];
const RUN_EVENTS: SocketEvent[] = ['RecommendationReady', 'RecommendationReady.v1'];
const COALESCE_MS = 400;

/**
 * Phiếu của mình theo run (trong phiên chạy app).
 * TODO BE: backend chưa trả "phiếu của tôi" → mở lại app sẽ không biết mình đã vote nơi nào
 * (vote lại vẫn đúng vì PUT thay phiếu cũ, không cộng thêm).
 */
const myVotes = new Map<string, string>();
const voteKey = (userId: string | null, runId: string) => `${userId ?? '-'}:${runId}`;

export type VoteBoardState = AsyncState<VoteBoard> & { error?: MeetupError };
export type VoteActionResult = { ok: true; changed: boolean } | { ok: false; error: MeetupError };
type Pending = { kind: 'vote' | 'finalize'; placeId: string } | null;

/**
 * FE-12 — bảng vote của một meetup.
 *
 * Run dùng để vote:
 *   1. `meetup.chosenRunId` (đã chốt) → 2. run người dùng chọn (khi có kết quả gợi ý mới)
 *   → 3. `meetup.latestRunId` (= `activeRecommendationRunId` của BE PR #19) → 4. run đang mở ở màn Gợi ý (FE2 store).
 *   Không có → `runId = null`, màn hình hướng người dùng sang màn Gợi ý. Hook này KHÔNG tự tạo run mới.
 *
 * Realtime: `VoteUpdated` → refetch số phiếu; `MeetupFinalized` → refetch; `RecommendationReady` run khác → báo có kết quả mới.
 */
export function useMeetupVote(meetup: MeetupDetail | null, myId: string | null, onMeetupChanged: () => void) {
  const meetupId = meetup?.id;
  const storeRunId = useRecommendationStore((s) =>
    meetupId && s.activeMeetupId === meetupId && s.hasServerData && UUID_REGEX.test(s.runId) ? s.runId : null,
  );
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const runId = meetup?.chosenRunId ?? selectedRunId ?? meetup?.latestRunId ?? storeRunId;

  const [board, setBoard] = useState<VoteBoardState>({ status: 'loading' });
  const [myVoteId, setMyVoteId] = useState<string | null>(null);
  const [newerRunId, setNewerRunId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const pendingRef = useRef(false);
  const requestId = useRef(0);

  const fetchBoard = useCallback(
    async (silent: boolean) => {
      if (!meetupId || !runId) return;
      const id = ++requestId.current;
      if (!silent) setBoard({ status: 'loading' });
      try {
        const data = await meetupVoteService.getBoard(meetupId, runId);
        if (id !== requestId.current) return;
        setBoard({ status: 'success', data, updatedAt: new Date().toISOString() });
        // Đồng bộ phiếu của mình: ưu tiên myVoteRecommendationPlaceId từ backend, fallback bộ nhớ phiên / FE2 store
        let resolvedMyVoteId: string | null;
        if (data.myVoteRecommendationPlaceId !== undefined) {
          resolvedMyVoteId = data.myVoteRecommendationPlaceId;
          if (resolvedMyVoteId) {
            myVotes.set(voteKey(myId, runId), resolvedMyVoteId);
          } else {
            myVotes.delete(voteKey(myId, runId));
          }
        } else {
          const remembered = myVotes.get(voteKey(myId, runId));
          const store = useRecommendationStore.getState();
          const fromStore =
            store.runId === runId && store.votedCandidateKey
              ? data.options.find((o) => o.canonicalCandidateKey === store.votedCandidateKey)?.recommendationPlaceId
              : undefined;
          resolvedMyVoteId = remembered ?? fromStore ?? null;
        }
        setMyVoteId(resolvedMyVoteId);

        const recStore = useRecommendationStore.getState();
        if (recStore.activeMeetupId === meetupId && recStore.runId === runId) {
          const nextCounts: Record<string, number> = { ...recStore.voteCountsByCandidateKey };
          const nextByPlaceId = new Map<string, number>();
          for (const opt of data.options) {
            nextCounts[opt.canonicalCandidateKey] = opt.voteCount;
            nextByPlaceId.set(opt.recommendationPlaceId, opt.voteCount);
          }
          const nextVotedKey =
            resolvedMyVoteId !== null
              ? data.options.find((o) => o.recommendationPlaceId === resolvedMyVoteId)?.canonicalCandidateKey ?? null
              : data.myVoteRecommendationPlaceId === null
                ? null
                : recStore.votedCandidateKey;
          useRecommendationStore.setState({
            voteCountsByCandidateKey: nextCounts,
            votedCandidateKey: nextVotedKey,
            basePlaces: recStore.basePlaces.map((p) => {
              const pid = p.recommendationPlaceId ?? p.placeId;
              const count = nextByPlaceId.get(pid);
              return typeof count === 'number' && count !== p.voteCount ? { ...p, voteCount: count } : p;
            }),
          });
        }
      } catch (err) {
        if (id !== requestId.current) return;
        const error = toMeetupError(err);
        setBoard((prev) => (silent && prev.status === 'success' ? { ...prev, isStale: true } : { status: 'error', error }));
      }
    },
    [meetupId, runId, myId],
  );

  const reload = useCallback(() => fetchBoard(false), [fetchBoard]);
  const refresh = useCallback(() => fetchBoard(true), [fetchBoard]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return fetchBoard(false);
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [fetchBoard]);

  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) void refresh();
      focusedOnce.current = true;
    }, [refresh]),
  );

  // ── Realtime ────────────────────────────────────────────────────────────
  const { status: socketStatus, on, off, joinMeetup } = useSocket();
  const handlersRef = useRef({ refresh, onMeetupChanged, runId });
  useEffect(() => {
    handlersRef.current = { refresh, onMeetupChanged, runId };
  });

  const connected = socketStatus === 'connected';
  const wasConnected = useRef(false);
  useEffect(() => {
    if (!meetupId || !connected) return;
    joinMeetup(meetupId);
    if (wasConnected.current) void handlersRef.current.refresh();
    wasConnected.current = true;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void handlersRef.current.refresh(), COALESCE_MS);
    };
    const sameMeetup = (p: { meetupId?: string } | null) => !p?.meetupId || p.meetupId === meetupId;

    const onVote = (p: { meetupId?: string; runId?: string; placeId?: string; voteCount?: number } | null) => {
      if (!sameMeetup(p)) return;
      if (p?.runId && p.runId !== handlersRef.current.runId) return;
      if (p?.placeId && typeof p.voteCount === 'number') {
        const updatedPlaceId = p.placeId;
        const updatedVoteCount = p.voteCount;
        setBoard((prev) => {
          if (prev.status !== 'success') return prev;
          let touched = false;
          const options = prev.data.options.map((o) => {
            if (o.recommendationPlaceId !== updatedPlaceId) return o;
            touched = true;
            return o.voteCount === updatedVoteCount ? o : { ...o, voteCount: updatedVoteCount };
          });
          if (!touched) return prev;
          return {
            ...prev,
            data: {
              ...prev.data,
              options,
              totalVotes: options.reduce((s, o) => s + o.voteCount, 0),
            },
          };
        });
        useRecommendationStore.getState().applyRealtimeVoteUpdate(p);
      }
      schedule();
    };
    const onFinalized = (p: { meetupId?: string } | null) => {
      if (!sameMeetup(p)) return;
      handlersRef.current.onMeetupChanged();
      schedule();
    };
    const onRun = (p: { meetupId?: string; runId?: string } | null) => {
      if (!sameMeetup(p) || !p?.runId) return;
      if (p.runId !== handlersRef.current.runId) setNewerRunId(p.runId);
    };

    VOTE_EVENTS.forEach((e) => on(e, onVote));
    FINALIZED_EVENTS.forEach((e) => on(e, onFinalized));
    RUN_EVENTS.forEach((e) => on(e, onRun));
    return () => {
      if (timer) clearTimeout(timer);
      [...VOTE_EVENTS, ...FINALIZED_EVENTS, ...RUN_EVENTS].forEach((e) => off(e));
    };
  }, [meetupId, connected, on, off, joinMeetup]);

  const switchToNewerRun = useCallback(() => {
    if (!newerRunId) return;
    setSelectedRunId(newerRunId);
    setNewerRunId(null);
  }, [newerRunId]);

  // ── Hành động ───────────────────────────────────────────────────────────
  /** Đồng bộ sang store FE2 để màn Gợi ý / Chi tiết địa điểm hiện đúng phiếu, số phiếu, nơi đã chốt + gửi feedback FE-22 */
  const syncRecommendationStore = (kind: 'vote' | 'finalize', option: VoteOption, voteCount: number, changedFrom: boolean) => {
    const store = useRecommendationStore.getState();
    if (store.activeMeetupId !== meetupId || store.runId !== runId) return;
    store.applyRealtimeVoteUpdate({ meetupId, runId, placeId: option.recommendationPlaceId, voteCount });
    if (kind === 'vote') {
      useRecommendationStore.setState({ votedCandidateKey: option.canonicalCandidateKey });
      store.recordFeedbackEvent(changedFrom ? 'VoteChanged' : 'PlaceVoted', option.canonicalCandidateKey, option.rank);
    } else {
      store.applyRealtimeMeetupFinalized({ meetupId, runId, canonicalCandidateKey: option.canonicalCandidateKey });
      store.recordFeedbackEvent('MeetupPlaceSelected', option.canonicalCandidateKey, option.rank);
    }
  };

  const run = async (kind: 'vote' | 'finalize', option: VoteOption): Promise<VoteActionResult> => {
    if (!meetupId || !runId || pendingRef.current) return { ok: false, error: { code: 'unknown' } };
    pendingRef.current = true;
    setPending({ kind, placeId: option.recommendationPlaceId });
    try {
      if (kind === 'vote') {
        const previous = myVoteId;
        const res = await meetupVoteService.castVote(meetupId, runId, option.recommendationPlaceId);
        myVotes.set(voteKey(myId, runId), res.recommendationPlaceId);
        setMyVoteId(res.recommendationPlaceId);
        // Cập nhật ngay số phiếu (phiếu cũ -1, phiếu mới = số backend trả), rồi refetch cho chính xác
        setBoard((prev) => {
          if (prev.status !== 'success') return prev;
          const options = prev.data.options.map((o) => {
            if (o.recommendationPlaceId === res.recommendationPlaceId) return { ...o, voteCount: res.voteCount };
            if (previous && previous !== res.recommendationPlaceId && o.recommendationPlaceId === previous) {
              return { ...o, voteCount: Math.max(0, o.voteCount - 1) };
            }
            return o;
          });
          return { ...prev, data: { ...prev.data, options, totalVotes: options.reduce((s, o) => s + o.voteCount, 0) } };
        });
        syncRecommendationStore('vote', option, res.voteCount, !!previous && previous !== res.recommendationPlaceId);
        void refresh();
        return { ok: true, changed: res.changed || (!!previous && previous !== res.recommendationPlaceId) };
      }

      const res = await meetupVoteService.finalize(meetupId, runId, option.recommendationPlaceId);
      syncRecommendationStore('finalize', option, res.voteCount, false);
      onMeetupChanged();
      void refresh();
      return { ok: true, changed: false };
    } catch (err) {
      const error = toVoteError(err, kind);
      // Meetup vừa đổi trạng thái (đã chốt/hủy/hết hạn) → lấy lại để khóa đúng
      if (error.meetupCode === 'vote_closed' || error.meetupCode === 'meetup_not_found') {
        onMeetupChanged();
        void refresh();
      }
      return { ok: false, error };
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  };

  return {
    runId,
    board,
    myVoteId,
    newerRunId,
    pending,
    reload,
    refresh,
    switchToNewerRun,
    vote: (option: VoteOption) => run('vote', option),
    finalize: (option: VoteOption) => run('finalize', option),
  };
}
