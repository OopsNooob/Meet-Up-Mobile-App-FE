import { useCallback, useEffect, useRef, useState } from 'react';
import { friendshipService, toFriendError } from '@/services/friendshipService';
import { getMyUserId, useFriendStore } from '@/store/useFriendStore';
import { asyncFromData, type AsyncState } from '@/types/async';
import type { FriendError, UserSearchResult } from '@/types/friend';

export const SEARCH_MIN_LENGTH = 2;
const SEARCH_DEBOUNCE_MS = 350;

const LOADING: AsyncState<never> = { status: 'loading' };

type SearchEntry = {
  query: string;
  items: UserSearchResult[];
  total: number;
  status: 'loading' | 'success' | 'error';
  error?: FriendError;
  loadingMore: boolean;
  loadMoreError: FriendError | null;
};

/**
 * Tìm người dùng theo tên/email (FE-03): debounce, phân trang offset từ BE,
 * bỏ kết quả của request cũ khi từ khóa thay đổi.
 */
export function useUserSearch(query: string) {
  const trimmed = query.trim();
  const [result, setResult] = useState<SearchEntry | null>(null);
  const requestId = useRef(0);
  const loadingMoreRef = useRef(false);

  const search = useCallback(async (q: string) => {
    const id = ++requestId.current;
    loadingMoreRef.current = false;
    setResult({
      query: q,
      items: [],
      total: 0,
      status: 'loading',
      loadingMore: false,
      loadMoreError: null,
    });
    try {
      const page = await friendshipService.searchPage(q, getMyUserId(), 0);
      if (id !== requestId.current) return;
      setResult({
        query: q,
        items: page.items,
        total: page.total,
        status: 'success',
        loadingMore: false,
        loadMoreError: null,
      });
      useFriendStore.getState().reconcileSearchResults(page.items);
    } catch (err) {
      if (id === requestId.current) {
        setResult({
          query: q,
          items: [],
          total: 0,
          status: 'error',
          error: toFriendError(err),
          loadingMore: false,
          loadMoreError: null,
        });
      }
    }
  }, []);

  useEffect(() => {
    requestId.current += 1;
    loadingMoreRef.current = false;
    if (trimmed.length < SEARCH_MIN_LENGTH) return;
    const timer = setTimeout(() => void search(trimmed), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmed, search]);

  const activeResult =
    trimmed.length >= SEARCH_MIN_LENGTH && result?.query === trimmed ? result : null;

  const loadMore = useCallback(async (): Promise<FriendError | null> => {
    if (
      !activeResult ||
      activeResult.status !== 'success' ||
      loadingMoreRef.current ||
      activeResult.items.length >= activeResult.total
    ) {
      return null;
    }
    const q = activeResult.query;
    const offset = activeResult.items.length;
    const id = requestId.current;
    loadingMoreRef.current = true;
    setResult((prev) =>
      prev && prev.query === q ? { ...prev, loadingMore: true, loadMoreError: null } : prev,
    );
    try {
      const page = await friendshipService.searchPage(q, getMyUserId(), offset);
      if (id !== requestId.current) return null;
      loadingMoreRef.current = false;
      setResult((prev) => {
        if (!prev || prev.query !== q) return prev;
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
          prev && prev.query === q ? { ...prev, loadingMore: false, loadMoreError: error } : prev,
        );
      }
      return error;
    }
  }, [activeResult]);

  const retry = useCallback(() => search(trimmed), [search, trimmed]);

  const state: AsyncState<UserSearchResult[]> | null =
    trimmed.length < SEARCH_MIN_LENGTH
      ? null
      : !activeResult || activeResult.status === 'loading'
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

  return { state, total, hasMore, loadingMore, loadMoreError, loadMore, retry };
}
