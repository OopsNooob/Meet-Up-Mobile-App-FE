import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';

export type CursorMergeDirection = 'latest' | 'older';

export interface UseCursorListOptions<T, TCursor> {
  /** Scope identifier (e.g. meetupId, peerId, feedId); changing it resets state for the new thread. */
  scopeKey: string;
  /** Number of items requested per cursor page. */
  pageSize: number;
  /** Fetches latest items when `cursor === null`, or older/next items when `cursor` is provided. */
  fetchPage: (cursor: TCursor | null, limit: number) => Promise<T[]>;
  /** Computes cursor for the next older/next page from the current items list. */
  getNextCursor: (items: readonly T[]) => TCursor | null;
  /** Merges incoming items with existing items in chronological or feed order. */
  mergeItems: (existing: T[], incoming: T[], direction: CursorMergeDirection) => T[];
  /** Optional custom error normalizer (defaults to `normalizeApiError`). */
  normalizeError?: (err: unknown) => ApiError;
}

export interface UseCursorListResult<T> {
  items: T[];
  setItems: (updater: T[] | ((prev: T[]) => T[])) => void;
  isInitialLoading: boolean;
  isRefreshing: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  initialError: ApiError | null;
  loadMoreError: ApiError | null;
  loadMore: () => Promise<void>;
  refresh: () => Promise<void>;
  refreshLatest: () => Promise<void>;
  retryInitial: () => Promise<void>;
}

interface CursorListState<T> {
  scopeKey: string;
  items: T[];
  loaded: boolean;
  hasMore: boolean;
  olderPagesCount: number;
  initialError: ApiError | null;
  loadMoreError: ApiError | null;
}

const EMPTY_ITEMS: never[] = [];

/**
 * Shared cursor-pagination hook for reverse-chronological chats and cursor-based feeds.
 * Keeps `hasMore` intact when realtime/refresh updates merge latest items, guards against
 * duplicate in-flight cursor requests, and isolates load-more errors from initial screen errors.
 */
export function useCursorList<T, TCursor>({
  scopeKey,
  pageSize,
  fetchPage,
  getNextCursor,
  mergeItems,
  normalizeError = normalizeApiError,
}: UseCursorListOptions<T, TCursor>): UseCursorListResult<T> {
  const [state, setState] = useState<CursorListState<T>>(() => ({
    scopeKey,
    items: [],
    loaded: false,
    hasMore: false,
    olderPagesCount: 0,
    initialError: null,
    loadMoreError: null,
  }));
  const [refreshState, setRefreshState] = useState<{ scopeKey: string; active: boolean }>({
    scopeKey,
    active: false,
  });
  const [loadMoreState, setLoadMoreState] = useState<{ scopeKey: string; active: boolean }>({
    scopeKey,
    active: false,
  });

  const callbacksRef = useRef({
    fetchPage,
    getNextCursor,
    mergeItems,
    normalizeError,
  });
  const scopeKeyRef = useRef(scopeKey);
  const pageSizeRef = useRef(pageSize);
  const stateRef = useRef(state);
  const seqRef = useRef(0);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    callbacksRef.current = {
      fetchPage,
      getNextCursor,
      mergeItems,
      normalizeError,
    };
  }, [fetchPage, getNextCursor, mergeItems, normalizeError]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    pageSizeRef.current = pageSize;
  }, [pageSize]);

  const fetchLatest = useCallback(async (targetScope: string, requestSeq: number) => {
    const limit = pageSizeRef.current;
    try {
      const rows = await callbacksRef.current.fetchPage(null, limit);
      if (requestSeq !== seqRef.current || scopeKeyRef.current !== targetScope) {
        return;
      }
      setState((prev) => {
        const isFirstSuccessForScope =
          prev.scopeKey !== targetScope || !prev.loaded || prev.initialError !== null;
        const baseItems = prev.scopeKey === targetScope ? prev.items : [];
        const nextItems = callbacksRef.current.mergeItems(
          isFirstSuccessForScope ? [] : baseItems,
          rows,
          'latest'
        );
        // Never flip `hasMore` back to true once older pages were exhausted for this scope.
        const nextHasMore = isFirstSuccessForScope
          ? rows.length >= limit
          : prev.hasMore && (prev.olderPagesCount > 0 || rows.length >= limit);
        const nextState: CursorListState<T> = {
          scopeKey: targetScope,
          items: nextItems,
          loaded: true,
          hasMore: nextHasMore,
          olderPagesCount: isFirstSuccessForScope ? 0 : prev.olderPagesCount,
          initialError: null,
          loadMoreError: prev.scopeKey === targetScope ? prev.loadMoreError : null,
        };
        stateRef.current = nextState;
        return nextState;
      });
    } catch (err) {
      if (requestSeq !== seqRef.current || scopeKeyRef.current !== targetScope) {
        return;
      }
      const normalized = callbacksRef.current.normalizeError(err);
      setState((prev) => {
        const sameScope = prev.scopeKey === targetScope;
        const nextState: CursorListState<T> = {
          scopeKey: targetScope,
          items: sameScope ? prev.items : [],
          loaded: true,
          hasMore: sameScope ? prev.hasMore : false,
          olderPagesCount: sameScope ? prev.olderPagesCount : 0,
          initialError: normalized,
          loadMoreError: sameScope ? prev.loadMoreError : null,
        };
        stateRef.current = nextState;
        return nextState;
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    scopeKeyRef.current = scopeKey;
    loadingMoreRef.current = false;
    const requestSeq = ++seqRef.current;
    void Promise.resolve().then(() => {
      if (active) {
        void fetchLatest(scopeKey, requestSeq);
      }
    });
    return () => {
      active = false;
    };
  }, [scopeKey, fetchLatest]);

  const loadMore = useCallback(async () => {
    const targetScope = scopeKeyRef.current;
    const current = stateRef.current;
    if (
      loadingMoreRef.current ||
      current.scopeKey !== targetScope ||
      !current.loaded ||
      !current.hasMore
    ) {
      return;
    }

    const cursor = callbacksRef.current.getNextCursor(current.items);
    if (cursor === null) {
      return;
    }

    const limit = pageSizeRef.current;
    const requestSeq = seqRef.current;
    loadingMoreRef.current = true;
    setLoadMoreState({ scopeKey: targetScope, active: true });
    setState((prev) =>
      prev.scopeKey === targetScope ? { ...prev, loadMoreError: null } : prev
    );

    try {
      const rows = await callbacksRef.current.fetchPage(cursor, limit);
      if (requestSeq !== seqRef.current || scopeKeyRef.current !== targetScope) {
        return;
      }
      setState((prev) => {
        if (prev.scopeKey !== targetScope) return prev;
        const nextItems = callbacksRef.current.mergeItems(prev.items, rows, 'older');
        const nextState: CursorListState<T> = {
          ...prev,
          items: nextItems,
          hasMore: rows.length >= limit,
          olderPagesCount: prev.olderPagesCount + 1,
          loadMoreError: null,
        };
        stateRef.current = nextState;
        return nextState;
      });
    } catch (err) {
      if (requestSeq !== seqRef.current || scopeKeyRef.current !== targetScope) {
        return;
      }
      const normalized = callbacksRef.current.normalizeError(err);
      setState((prev) => {
        if (prev.scopeKey !== targetScope) return prev;
        const nextState: CursorListState<T> = {
          ...prev,
          // Keep `hasMore` true on failure so user can tap Retry.
          loadMoreError: normalized,
        };
        stateRef.current = nextState;
        return nextState;
      });
    } finally {
      if (scopeKeyRef.current === targetScope) {
        loadingMoreRef.current = false;
        setLoadMoreState({ scopeKey: targetScope, active: false });
      }
    }
  }, []);

  const refreshLatest = useCallback(async () => {
    const targetScope = scopeKeyRef.current;
    const requestSeq = seqRef.current;
    await fetchLatest(targetScope, requestSeq);
  }, [fetchLatest]);

  const refresh = useCallback(async () => {
    const targetScope = scopeKeyRef.current;
    const requestSeq = seqRef.current;
    setRefreshState({ scopeKey: targetScope, active: true });
    try {
      await fetchLatest(targetScope, requestSeq);
    } finally {
      if (scopeKeyRef.current === targetScope) {
        setRefreshState({ scopeKey: targetScope, active: false });
      }
    }
  }, [fetchLatest]);

  const retryInitial = useCallback(async () => {
    const targetScope = scopeKeyRef.current;
    const requestSeq = ++seqRef.current;
    setState((prev) => {
      const nextState: CursorListState<T> = {
        scopeKey: targetScope,
        items: prev.scopeKey === targetScope ? prev.items : [],
        loaded: false,
        hasMore: false,
        olderPagesCount: 0,
        initialError: null,
        loadMoreError: null,
      };
      stateRef.current = nextState;
      return nextState;
    });
    await fetchLatest(targetScope, requestSeq);
  }, [fetchLatest]);

  const setItems = useCallback((updater: T[] | ((prev: T[]) => T[])) => {
    const targetScope = scopeKeyRef.current;
    setState((prev) => {
      const baseItems = prev.scopeKey === targetScope ? prev.items : [];
      const nextItems =
        typeof updater === 'function'
          ? (updater as (current: T[]) => T[])(baseItems)
          : updater;
      const nextState: CursorListState<T> = {
        ...prev,
        scopeKey: targetScope,
        items: nextItems,
      };
      stateRef.current = nextState;
      return nextState;
    });
  }, []);

  const isCurrentScope = state.scopeKey === scopeKey;

  return {
    items: isCurrentScope ? state.items : (EMPTY_ITEMS as T[]),
    setItems,
    isInitialLoading: !isCurrentScope || !state.loaded,
    isRefreshing: refreshState.scopeKey === scopeKey && refreshState.active,
    isLoadingMore: loadMoreState.scopeKey === scopeKey && loadMoreState.active,
    hasMore: isCurrentScope ? state.hasMore : false,
    initialError: isCurrentScope ? state.initialError : null,
    loadMoreError: isCurrentScope ? state.loadMoreError : null,
    loadMore,
    refresh,
    refreshLatest,
    retryInitial,
  };
}

export default useCursorList;

