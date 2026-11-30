import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import type { OffsetPage } from '@/types/api';
import { asyncFromData, toAppError, type AppError, type AsyncState } from '@/types/async';
import { normalizeApiError } from '@/utils/apiError';

type Snapshot<T> = { items: T[]; total: number; updatedAt: string; isStale: boolean };

/**
 * Danh sách phân trang offset (`OffsetPage<T>`) dùng cho Lịch sử (FE-14) và Admin (FE-18).
 *
 * - `reload()`: tải lại từ đầu, hiện loading toàn màn.
 * - `refresh()`: kéo để làm mới — lỗi thì GIỮ dữ liệu cũ và đánh dấu `isStale` (FE-19: không giả vờ mới nhất).
 * - `loadMore()`: trang kế tiếp; lỗi trả về để màn hình báo toast, không xóa danh sách.
 * - `updateItem()`: cập nhật lạc quan một phần tử (vd. khóa tài khoản) không cần tải lại.
 */
export function usePagedList<T>(fetchPage: (offset: number) => Promise<OffsetPage<T>>, deps: DependencyList) {
  const [snapshot, setSnapshot] = useState<Snapshot<T> | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const fetchRef = useRef(fetchPage);
  const seq = useRef(0);

  useEffect(() => {
    fetchRef.current = fetchPage;
  });

  const fetchFirst = useCallback(async (keepData: boolean): Promise<AppError | null> => {
    const id = ++seq.current;
    if (!keepData) {
      setSnapshot(null);
      setError(null);
    }
    try {
      const page = await fetchRef.current(0);
      if (id !== seq.current) return null;
      setSnapshot({ items: page.items, total: page.total, updatedAt: new Date().toISOString(), isStale: false });
      setError(null);
      return null;
    } catch (err) {
      const appError = toAppError(normalizeApiError(err));
      if (id !== seq.current) return null;
      if (keepData) setSnapshot((prev) => (prev ? { ...prev, isStale: true } : prev));
      setError(appError);
      return appError;
    }
  }, []);

  useEffect(() => {
    let active = true;
    // Gọi trong microtask để không setState đồng bộ trong effect
    void Promise.resolve().then(() => {
      if (active) void fetchFirst(false);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const loadMore = useCallback(async (): Promise<AppError | null> => {
    if (!snapshot || loadingMore || snapshot.items.length >= snapshot.total) return null;
    const id = seq.current;
    setLoadingMore(true);
    try {
      const page = await fetchRef.current(snapshot.items.length);
      if (id !== seq.current) return null;
      setSnapshot((prev) => (prev ? { ...prev, items: [...prev.items, ...page.items], total: page.total } : prev));
      return null;
    } catch (err) {
      return toAppError(normalizeApiError(err));
    } finally {
      setLoadingMore(false);
    }
  }, [snapshot, loadingMore]);

  const updateItem = useCallback((predicate: (item: T) => boolean, patch: (item: T) => T) => {
    setSnapshot((prev) => (prev ? { ...prev, items: prev.items.map((i) => (predicate(i) ? patch(i) : i)) } : prev));
  }, []);

  let state: AsyncState<T[]>;
  if (snapshot) state = asyncFromData(snapshot.items, { updatedAt: snapshot.updatedAt, isStale: snapshot.isStale });
  else if (error) state = { status: 'error', error };
  else state = { status: 'loading' };

  return {
    state,
    total: snapshot?.total ?? 0,
    hasMore: !!snapshot && snapshot.items.length < snapshot.total,
    loadingMore,
    loadMore,
    reload: () => fetchFirst(false),
    refresh: () => fetchFirst(true),
    updateItem,
  };
}
