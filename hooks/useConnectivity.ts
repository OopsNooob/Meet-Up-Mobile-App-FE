import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSocket } from '@/hooks/useSocket';
import { networkStatus } from '@/services/networkStatus';

/** FE-19 — `true` khi chắc chắn thiết bị mất mạng (null/chưa biết → false). */
export function useIsOffline(): boolean {
  const snapshot = useSyncExternalStore(networkStatus.subscribe, networkStatus.getSnapshot, networkStatus.getSnapshot);
  return snapshot.isOffline === true;
}

/** Không báo "mất realtime" khi socket chỉ chớp tắt vài giây */
const REALTIME_GRACE_MS = 5_000;

export type ConnectivityState = 'online' | 'offline' | 'realtime_lost';

/**
 * FE-19 — trạng thái kết nối tổng hợp cho banner toàn app:
 * - `offline`: thiết bị mất mạng → dữ liệu đang hiển thị có thể đã cũ
 * - `realtime_lost`: có mạng nhưng socket đã từng kết nối rồi rớt > 5 giây → dữ liệu không còn tự cập nhật
 *   (chưa từng kết nối — vd. chạy mock — thì không báo, tránh cảnh báo giả)
 */
export function useConnectivity(): ConnectivityState {
  const isOffline = useIsOffline();
  const { status } = useSocket();
  const everConnected = useRef(false);
  const [realtimeLost, setRealtimeLost] = useState(false);

  useEffect(() => {
    if (status === 'connected') {
      everConnected.current = true;
      const reset = setTimeout(() => setRealtimeLost(false), 0);
      return () => clearTimeout(reset);
    }
    if (!everConnected.current) return;
    const timer = setTimeout(() => setRealtimeLost(true), REALTIME_GRACE_MS);
    return () => clearTimeout(timer);
  }, [status]);

  if (isOffline) return 'offline';
  if (realtimeLost && status !== 'connected') return 'realtime_lost';
  return 'online';
}
