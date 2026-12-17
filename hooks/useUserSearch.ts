import { useCallback, useEffect, useRef, useState } from 'react';
import { friendshipService, toFriendError } from '@/services/friendshipService';
import { getMyUserId, useFriendStore } from '@/store/useFriendStore';
import { asyncFromData, type AsyncState } from '@/types/async';
import type { FriendError, UserSearchResult } from '@/types/friend';

export const SEARCH_MIN_LENGTH = 1;
const SEARCH_DEBOUNCE_MS = 350;

const LOADING: AsyncState<never> = { status: 'loading' };

export type UserSearchMode = 'discover' | 'search';

type SearchEntry = {
  mode: UserSearchMode;
  query: string;
  items: UserSearchResult[];
  total: number;
  status: 'loading' | 'success' | 'error';
  error?: FriendError;
  loadingMore: boolean;
  loadMoreError: FriendError | null;
};

/**
 * Khám phá người có thể kết bạn khi ô tìm kiếm trống (GET /friends/discover)
 * và tìm kiếm thu gọn theo tên/email khi nhập từ khóa (GET /friends/search).
 */
export function useUserSearch(query: string) {
  const trimmed = query.trim();
  const mode: UserSearchMode = trimmed.length >= SEARCH_MIN_LENGTH ? 'search' : 'discover';
  const activeQuery = mode === 'search' ? trimmed : '';

  const [result, setResult] = useState<SearchEntry | null>(null);
  const requestId = useRef(0);
  const loadingMoreRef = useRef(false);

  const fetchFirst = useCallback(
    async (
      targetMode: UserSearchMode,
      q: string,
      keepData: boolean,
    ): Promise<FriendError | null> => {
      const id = ++requestId.current;
      loadingMoreRef.current = false;
      if (!keepData) {
        setResult({
          mode: targetMode,
          query: q,
          items: [],
          total: 0,
          status: 'loading',
          loadingMore: false,
          loadMoreError: null,
        });
      }
      try {
        const myId = getMyUserId();
        const page =
          targetMode === 'discover'
            ? await friendshipService.discoverPage(myId, 0)
            : await friendshipService.searchPage(q, myId, 0);
        if (id !== requestId.current) return null;
        setResult({
          mode: targetMode,
          query: q,
          items: page.items,
          total: page.total,
          status: 'success',
          loadingMore: false,
          loadMoreError: null,
        });
        useFriendStore.getState().reconcileSearchResults(page.items);
        return null;
      } catch (err) {
        const error = toFriendError(err);
        if (id !== requestId.current) return null;
        if (!keepData) {
          setResult({
            mode: targetMode,
            query: q,
            items: [],
            total: 0,
            status: 'error',
            error,
            loadingMore: false,
            loadMoreError: null,
          });
        }
        return error;
      }
    },
    [],
  );

  useEffect(() => {
    requestId.current += 1;
    loadingMoreRef.current = false;
    if (mode === 'discover') {
      let active = true;
      // Gọi trong microtask để không setState đồng bộ trong effect
      void Promise.resolve().then(() => {
        if (active) void fetchFirst('discover', '', false);
      });
      return () => {
        active = false;
      };
    }
    const timer = setTimeout(() => void fetchFirst('search', activeQuery, false), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [mode, activeQuery, fetchFirst]);

  const activeResult =
    result?.mode === mode && result.query === activeQuery ? result : null;

  const loadMore = useCallback(async (): Promise<FriendError | null> => {
    if (
      !activeResult ||
      activeResult.status !== 'success' ||
      loadingMoreRef.current ||
      activeResult.items.length >= activeResult.total
    ) {
      return null;
    }
    const targetMode = activeResult.mode;
    const q = activeResult.query;
    const offset = activeResult.items.length;
    const id = requestId.current;
    loadingMoreRef.current = true;
    setResult((prev) =>
      prev && prev.mode === targetMode && prev.query === q
        ? { ...prev, loadingMore: true, loadMoreError: null }
        : prev,
    );
    try {
      const myId = getMyUserId();
      const page =
        targetMode === 'discover'
          ? await friendshipService.discoverPage(myId, offset)
          : await friendshipService.searchPage(q, myId, offset);
      if (id !== requestId.current) return null;
      loadingMoreRef.current = false;
      setResult((prev) => {
        if (!prev || prev.mode !== targetMode || prev.query !== q) return prev;
        const seen = new Set(prev.items.map((item) => item.user.id));
        const nextItems = [...prev.items];
        for (const item of page.items) {
          if (!seen.has(item.user.id)) {
            seen.add(item.user.id);
            nextItems.push(item);
          }
        }
        return {
          ...prev,
          items: nextItems,
          total: page.total,
          loadingMore: false,
          loadMoreError: null,
        };
      });
      useFriendStore.getState().reconcileSearchResults(page.items);
      return null;
    } catch (err) {
      const error = toFriendError(err);
      if (id === requestId.current) {
        loadingMoreRef.current = false;
        setResult((prev) =>
          prev && prev.mode === targetMode && prev.query === q
            ? { ...prev, loadingMore: false, loadMoreError: error }
            : prev,
        );
      }
      return error;
    }
  }, [activeResult]);

  const retry = useCallback(
    () => fetchFirst(mode, activeQuery, false),
    [fetchFirst, mode, activeQuery],
  );

  const refresh = useCallback(
    () => fetchFirst(mode, activeQuery, activeResult?.status === 'success'),
    [fetchFirst, mode, activeQuery, activeResult?.status],
  );

  const state: AsyncState<UserSearchResult[]> =
    !activeResult || activeResult.status === 'loading'
      ? LOADING
      : activeResult.status === 'error'
        ? { status: 'error', error: activeResult.error ?? { code: 'unknown' } }
        : asyncFromData(activeResult.items);

  const total = activeResult?.status === 'success' ? activeResult.total : 0;
  const hasMore =
    activeResult?.status === 'success' &&
    activeResult.items.length < activeResult.total &&
    activeResult.items.length > 0;
  const loadingMore = activeResult?.loadingMore ?? false;
  const loadMoreError = activeResult?.loadMoreError ?? null;

  return {
    mode,
    state,
    total,
    hasMore,
    loadingMore,
    loadMoreError,
    loadMore,
    retry,
    refresh,
  };
}
