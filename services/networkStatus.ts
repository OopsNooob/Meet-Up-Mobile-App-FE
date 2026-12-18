import { AppState } from 'react-native';
import * as Network from 'expo-network';

/**
 * FE-19 — trạng thái mạng của thiết bị, dùng chung cho UI (useNetworkStatus) và apiClient
 * (request lỗi khi máy đang mất mạng → báo `offline` thay vì "không kết nối được máy chủ").
 *
 * `null` = chưa biết (chưa đọc xong lần đầu) → không kết luận offline.
 */
export type NetworkSnapshot = { isOffline: boolean | null };

const OFFLINE_RECHECK_MS = 5_000;

let snapshot: NetworkSnapshot = { isOffline: null };
const listeners = new Set<() => void>();
let started = false;
let offlinePollTimer: ReturnType<typeof setInterval> | null = null;

function notify() {
  listeners.forEach((listener) => listener());
}

function updateOfflinePoll(offline: boolean | null) {
  if (offline === true && !offlinePollTimer) {
    offlinePollTimer = setInterval(() => {
      Network.getNetworkStateAsync().then(apply, () => {});
    }, OFFLINE_RECHECK_MS);
  } else if (offline !== true && offlinePollTimer) {
    clearInterval(offlinePollTimer);
    offlinePollTimer = null;
  }
}

function apply(state: Network.NetworkState) {
  // isInternetReachable có thể undefined trên một số máy → chỉ dựa vào giá trị đã biết
  const offline =
    state.isConnected === false ? true : state.isInternetReachable === false ? true : state.isConnected === true ? false : null;
  updateOfflinePoll(offline);
  if (offline === snapshot.isOffline) return;
  snapshot = { isOffline: offline };
  notify();
}

function refresh() {
  Network.getNetworkStateAsync().then(apply, () => {});
}

function start() {
  if (started) return;
  started = true;
  refresh();
  Network.addNetworkStateListener(apply);
  AppState.addEventListener('change', (nextState) => {
    if (nextState === 'active') refresh();
  });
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
  /** Gọi khi có phản hồi HTTP thành công từ server để bỏ cờ offline ngay không chờ Android NetInfo */
  markOnline: () => {
    updateOfflinePoll(false);
    if (snapshot.isOffline === false) return;
    snapshot = { isOffline: false };
    notify();
  },
  refresh,
  start,
};
