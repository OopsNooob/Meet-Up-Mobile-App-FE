import * as Network from 'expo-network';

/**
 * FE-19 — trạng thái mạng của thiết bị, dùng chung cho UI (useNetworkStatus) và apiClient
 * (request lỗi khi máy đang mất mạng → báo `offline` thay vì "không kết nối được máy chủ").
 *
 * `null` = chưa biết (chưa đọc xong lần đầu) → không kết luận offline.
 */
export type NetworkSnapshot = { isOffline: boolean | null };

let snapshot: NetworkSnapshot = { isOffline: null };
const listeners = new Set<() => void>();
let started = false;

function apply(state: Network.NetworkState) {
  // isInternetReachable có thể undefined trên một số máy → chỉ dựa vào giá trị đã biết
  const offline =
    state.isConnected === false ? true : state.isInternetReachable === false ? true : state.isConnected === true ? false : null;
  if (offline === snapshot.isOffline) return;
  snapshot = { isOffline: offline };
  listeners.forEach((listener) => listener());
}

function start() {
  if (started) return;
  started = true;
  Network.getNetworkStateAsync().then(apply, () => {});
  Network.addNetworkStateListener(apply);
}

export const networkStatus = {
  subscribe(listener: () => void) {
    start();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: (): NetworkSnapshot => snapshot,
  /** true chỉ khi CHẮC CHẮN đang mất mạng */
  isOffline: () => snapshot.isOffline === true,
  start,
};
