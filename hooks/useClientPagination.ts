import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface UseClientPaginationOptions {
  /** Number of items visible on the initial page. */
  initialCount: number;
  /** Number of additional items appended on each `loadMore` step. */
  pageSize: number;
  /** Optional simulated async skeleton delay in ms (cleaned up safely on unmount). */
  delayMs?: number;
  /** Changing this key resets visible count and cancels pending load timers cleanly. */
  resetKey?: string | number | boolean;
}

export interface UseClientPaginationResult<T> {
  visibleItems: T[];
  visibleCount: number;
  totalCount: number;
  remainingCount: number;
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMore: () => void;
  reset: () => void;
  showAll: () => void;
}

/**
 * Stepped client-side list pagination hook for both FE1 and FE2.
 * Cleans up pending timers on unmount/resetKey changes and safely clamps counts
 * when the underlying filtered list shrinks.
 */
export function useClientPagination<T>(
  items: readonly T[],
  { initialCount, pageSize, delayMs = 0, resetKey = 'default' }: UseClientPaginationOptions
): UseClientPaginationResult<T> {
  const [pageState, setPageState] = useState<{
    key: string | number | boolean;
    count: number;
  }>(() => ({
    key: resetKey,
    count: initialCount,
  }));
  const [loadingState, setLoadingState] = useState<{
    key: string | number | boolean;
    loading: boolean;
  }>(() => ({
    key: resetKey,
    loading: false,
  }));

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadingRef = useRef(false);
  const totalCountRef = useRef(items.length);
  const resetKeyRef = useRef(resetKey);

  useEffect(() => {
    totalCountRef.current = items.length;
  }, [items.length]);

  useEffect(() => {
    resetKeyRef.current = resetKey;
    loadingRef.current = false;
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      loadingRef.current = false;
    };
  }, [resetKey]);

  const effectiveRequestedCount = pageState.key === resetKey ? pageState.count : initialCount;
  const clampedCount = Math.min(effectiveRequestedCount, items.length);
  const isLoadingMore = loadingState.key === resetKey && loadingState.loading;
  const hasMore = clampedCount < items.length;
  const remainingCount = Math.max(0, items.length - clampedCount);

  const visibleItems = useMemo(() => items.slice(0, clampedCount), [items, clampedCount]);

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    loadingRef.current = false;
  }, []);

  const loadMore = useCallback(() => {
    const activeKey = resetKeyRef.current;
    const total = totalCountRef.current;
    if (loadingRef.current) return;

    setPageState((prev) => {
      const currentCount = prev.key === activeKey ? prev.count : initialCount;
      if (currentCount >= total) return prev;

      if (delayMs > 0) {
        return prev;
      }
      return {
        key: activeKey,
        count: Math.min(currentCount + pageSize, total),
      };
    });

    if (delayMs <= 0) {
      return;
    }

    // Check remaining items against latest state via reading before scheduling timer.
    const currentEffective = pageState.key === activeKey ? pageState.count : initialCount;
    if (currentEffective >= total) return;

    clearPendingTimer();
    loadingRef.current = true;
    setLoadingState({ key: activeKey, loading: true });

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      loadingRef.current = false;
      if (resetKeyRef.current !== activeKey) return;
      const latestTotal = totalCountRef.current;
      setPageState((prev) => {
        const baseCount = prev.key === activeKey ? prev.count : initialCount;
        return {
          key: activeKey,
          count: Math.min(baseCount + pageSize, latestTotal),
        };
      });
      setLoadingState({ key: activeKey, loading: false });
    }, delayMs);
  }, [clearPendingTimer, delayMs, initialCount, pageSize, pageState.count, pageState.key]);

  const reset = useCallback(() => {
    const activeKey = resetKeyRef.current;
    clearPendingTimer();
    setLoadingState({ key: activeKey, loading: false });
    setPageState({ key: activeKey, count: initialCount });
  }, [clearPendingTimer, initialCount]);

  const showAll = useCallback(() => {
    const activeKey = resetKeyRef.current;
    clearPendingTimer();
    setLoadingState({ key: activeKey, loading: false });
    setPageState({ key: activeKey, count: totalCountRef.current });
  }, [clearPendingTimer]);

  return {
    visibleItems,
    visibleCount: clampedCount,
    totalCount: items.length,
    remainingCount,
    hasMore,
    isLoadingMore,
    loadMore,
    reset,
    showAll,
  };
}

export default useClientPagination;

