/**
 * FE-13 / FE-15 / FE-32 — FCM, nhắc lịch và deep link (Phase 9.5)
 * Hook quản lý:
 *   - Đăng ký native FCM/APNs device push token lên Backend (/notifications/devices)
 *   - Xử lý notification ở foreground (chặn banner lặp khi đang mở đúng màn chat)
 *   - Deep link điều hướng có chờ auth hydrate xong + dedup theo notificationId
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { EventSubscription } from 'expo-notifications';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { router, useRootNavigationState } from 'expo-router';
import { USE_MOCK_API, type ApiError } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { getActiveChatTarget } from '@/utils/chatForegroundTracker';
import { notificationService } from '@/services/notificationService';
import { onBeforeLogout, onLogout, useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';
import { useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import {
  registerOsReminderCancelHandler,
  useSchedulingStore,
} from '@/store/useSchedulingStore';
import type { ReminderCancelReason } from '@/types/scheduling';
import { routes } from '@/constants/routes';
import i18n from '@/locales/i18n';

const DEVICE_TOKEN_ID_KEY = '@meetup_push_device_token_id_v1';
const MAX_SEEN_NOTIFICATIONS = 200;
const MOMENT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Web và Expo Go Android (SDK 53+) không hỗ trợ remote push notification
export const isNotificationsSupported =
  Platform.OS !== 'web' &&
  !(Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient);

const Notifications: typeof import('expo-notifications') | null = isNotificationsSupported
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('expo-notifications')
  : null;

if (!Notifications) {
  console.warn('[FCM] Notification bị tắt (web / Expo Go Android) — cần development build để test.');
} else {
  registerOsReminderCancelHandler(async (notificationId) => {
    await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => undefined);
  });
}

function isActiveChatTarget(data: Record<string, unknown> | undefined): boolean {
  if (!data) return false;
  const type = typeof data.type === 'string' ? data.type : undefined;
  const active = getActiveChatTarget();
  if (!active || !type) return false;
  return (
    (type === 'chat.meetup_message' &&
      active.type === 'meetup' &&
      typeof data.meetupId === 'string' &&
      data.meetupId === active.meetupId) ||
    (type === 'chat.direct_message' &&
      active.type === 'direct' &&
      typeof data.peerId === 'string' &&
      data.peerId === active.peerId)
  );
}

function shouldSuppressForegroundChatBanner(data: Record<string, unknown> | undefined): boolean {
  if (!isActiveChatTarget(data)) return false;
  getActiveChatTarget()?.refreshLatest();
  return true;
}

function getCurrentDeviceLocale(): 'vi' | 'en' {
  return i18n.language?.toLowerCase().startsWith('en') ? 'en' : 'vi';
}

function getLocalizedPushCopy(
  type: NotifType | undefined,
  fallbackTitle: string | null | undefined,
  fallbackBody: string | null | undefined
): { title: string; body: string } {
  switch (type) {
    case 'meetup_invite':
    case 'meetup.invited':
      return {
        title: i18n.t('fe2.push.meetup_invited_title'),
        body: i18n.t('fe2.push.meetup_invited_body'),
      };
    case 'meetup.updated':
      return {
        title: i18n.t('fe2.push.meetup_updated_title'),
        body: i18n.t('fe2.push.meetup_updated_body'),
      };
    case 'meetup.time_confirmed':
    case 'meetup.time_finalized':
      return {
        title: i18n.t('fe2.push.meetup_time_confirmed_title'),
        body: i18n.t('fe2.push.meetup_time_confirmed_body'),
      };
    case 'meetup.schedule_changed':
    case 'meetup.time_changed':
      return {
        title: i18n.t('fe2.push.meetup_schedule_changed_title'),
        body: i18n.t('fe2.push.meetup_schedule_changed_body'),
      };
    case 'meetup.reminder_30m':
    case 'meetup.reminder':
    case 'meetup_reminder':
      return {
        title: i18n.t('fe2.push.meetup_reminder_title'),
        body: i18n.t('fe2.push.meetup_reminder_body'),
      };
    case 'meetup.finalized':
    case 'meetup_finalized':
      return {
        title: i18n.t('fe2.push.meetup_finalized_title'),
        body: i18n.t('fe2.push.meetup_finalized_body'),
      };
    case 'meetup.cancelled':
    case 'meetup_cancelled':
      return {
        title: i18n.t('fe2.push.meetup_cancelled_title'),
        body: i18n.t('fe2.push.meetup_cancelled_body'),
      };
    case 'chat.meetup_message':
      return {
        title: i18n.t('fe2.push.chat_meetup_message_title'),
        body: i18n.t('fe2.push.chat_meetup_message_body'),
      };
    case 'chat.direct_message':
      return {
        title: i18n.t('fe2.push.chat_direct_message_title'),
        body: i18n.t('fe2.push.chat_direct_message_body'),
      };
    case 'nearby.friend':
    case 'nearby_detected':
      return {
        title: i18n.t('fe2.push.nearby_friend_title'),
        body: i18n.t('fe2.push.nearby_friend_body'),
      };
    case 'moment.comment':
      return {
        title: i18n.t('fe2.push.moment_comment_title'),
        body: i18n.t('fe2.push.moment_comment_body'),
      };
    case 'moment.comment_reply':
      return {
        title: i18n.t('fe2.push.moment_comment_reply_title'),
        body: i18n.t('fe2.push.moment_comment_reply_body'),
      };
    default:
      return {
        title: fallbackTitle || i18n.t('fe2.push.default_title'),
        body: fallbackBody || i18n.t('fe2.push.default_body'),
      };
  }
}

export type ForegroundBannerItem = {
  id: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
};

let currentForegroundBanner: ForegroundBannerItem | null = null;
const foregroundBannerListeners = new Set<() => void>();

function publishForegroundBanner(item: ForegroundBannerItem) {
  currentForegroundBanner = item;
  foregroundBannerListeners.forEach((listener) => listener());
}

function dismissForegroundBanner(id?: string) {
  if (!currentForegroundBanner) return;
  if (id && currentForegroundBanner.id !== id) return;
  currentForegroundBanner = null;
  foregroundBannerListeners.forEach((listener) => listener());
}

function getCurrentForegroundBanner(): ForegroundBannerItem | null {
  return currentForegroundBanner;
}

function subscribeForegroundBanner(listener: () => void): () => void {
  foregroundBannerListeners.add(listener);
  return () => {
    foregroundBannerListeners.delete(listener);
  };
}

/**
 * Hook tiêu thụ banner thông báo đẩy trong app (an toàn với React Compiler).
 * Tách riêng khỏi `takePendingNotification` (BUG-037).
 */
export function useForegroundPushBanner() {
  const banner = useSyncExternalStore(
    subscribeForegroundBanner,
    getCurrentForegroundBanner,
    () => null
  );
  const dismiss = useCallback((id?: string) => {
    dismissForegroundBanner(id);
  }, []);
  const open = useCallback(() => {
    const active = getCurrentForegroundBanner();
    if (!active) return;
    dismissForegroundBanner(active.id);
    queueOrNavigateNotification(active.data);
  }, []);
  return { banner, dismiss, open };
}

// ──── Cấu hình handler notification khi app ở foreground ──────────────────
Notifications?.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification.request.content.data as Record<string, unknown> | undefined;
    if (shouldSuppressForegroundChatBanner(data)) {
      return {
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: false,
      };
    }
    return {
      shouldPlaySound: true,
      shouldSetBadge: true,
      // Hiển thị bằng ForegroundPushBanner trong app để tránh 2 banner đè nhau
      shouldShowBanner: false,
      shouldShowList: true,
    };
  },
});

// ──── Deep link mapping theo notification type (Phase 9.5 + Legacy Aliases) ─
export type NotifType =
  | 'meetup.time_confirmed'
  | 'meetup.schedule_changed'
  | 'meetup.reminder'
  | 'meetup.cancelled'
  | 'meetup.finalized'
  | 'chat.meetup_message'
  | 'chat.direct_message'
  | 'nearby.friend'
  | 'meetup_invite'
  | 'meetup.invited'
  | 'meetup.updated'
  | 'meetup.time_finalized'
  | 'meetup.time_changed'
  | 'meetup.reminder_30m'
  | 'meetup_finalized'
  | 'meetup_reminder'
  | 'meetup_cancelled'
  | 'recommendation_ready'
  | 'nearby_detected'
  | 'moment.comment'
  | 'moment.comment_reply';

function getMockNotificationCopy(type: NotifType): { title: string; body: string } {
  switch (type) {
    case 'meetup_invite':
    case 'meetup.invited':
      return {
        title: i18n.t('fe2.fcm.meetup_invite_title'),
        body: i18n.t('fe2.fcm.meetup_invite_body'),
      };
    case 'meetup.updated':
      return {
        title: i18n.t('fe2.fcm.meetup_updated_title'),
        body: i18n.t('fe2.fcm.meetup_updated_body'),
      };
    case 'meetup.time_confirmed':
      return {
        title: i18n.t('fe2.fcm.meetup_time_confirmed_title'),
        body: i18n.t('fe2.fcm.meetup_time_confirmed_body'),
      };
    case 'meetup.time_finalized':
      return {
        title: i18n.t('fe2.fcm.meetup_time_finalized_title'),
        body: i18n.t('fe2.fcm.meetup_time_finalized_body'),
      };
    case 'meetup.schedule_changed':
      return {
        title: i18n.t('fe2.fcm.meetup_schedule_changed_title'),
        body: i18n.t('fe2.fcm.meetup_schedule_changed_body'),
      };
    case 'meetup.time_changed':
      return {
        title: i18n.t('fe2.fcm.meetup_time_changed_title'),
        body: i18n.t('fe2.fcm.meetup_time_changed_body'),
      };
    case 'meetup.reminder_30m':
      return {
        title: i18n.t('fe2.fcm.meetup_reminder_30m_title'),
        body: i18n.t('fe2.fcm.meetup_reminder_30m_body'),
      };
    case 'meetup.reminder':
    case 'meetup_reminder':
      return {
        title: i18n.t('fe2.fcm.meetup_reminder_title'),
        body: i18n.t('fe2.fcm.meetup_reminder_body'),
      };
    case 'meetup.finalized':
    case 'meetup_finalized':
      return {
        title: i18n.t('fe2.fcm.meetup_finalized_title'),
        body: i18n.t('fe2.fcm.meetup_finalized_body'),
      };
    case 'meetup.cancelled':
    case 'meetup_cancelled':
      return {
        title: i18n.t('fe2.fcm.meetup_cancelled_title'),
        body: i18n.t('fe2.fcm.meetup_cancelled_body'),
      };
    case 'chat.meetup_message':
      return {
        title: i18n.t('fe2.fcm.chat_meetup_message_title'),
        body: i18n.t('fe2.fcm.chat_meetup_message_body'),
      };
    case 'chat.direct_message':
      return {
        title: i18n.t('fe2.fcm.chat_direct_message_title'),
        body: i18n.t('fe2.fcm.chat_direct_message_body'),
      };
    case 'recommendation_ready':
      return {
        title: i18n.t('fe2.fcm.recommendation_ready_title'),
        body: i18n.t('fe2.fcm.recommendation_ready_body'),
      };
    case 'nearby.friend':
    case 'nearby_detected':
      return {
        title: i18n.t('fe2.fcm.nearby_detected_title'),
        body: i18n.t('fe2.fcm.nearby_detected_body'),
      };
    case 'moment.comment':
    case 'moment.comment_reply':
      return {
        title: i18n.t('moments.comments.title', { count: 1 }),
        body: i18n.t('moments.comments.placeholder'),
      };
  }
}

function sanitizeReminderStateIfStale(
  meetupId: string,
  payloadType: NotifType,
  payloadScheduledAt?: string
) {
  const schedulingStore = useSchedulingStore.getState();
  const membershipStore = useMeetupMembershipStore.getState();
  const currentSchedule = schedulingStore.byMeetupId[meetupId];
  const hasLeft = membershipStore.selfLeftMeetupIds.includes(meetupId);

  if (
    payloadType === 'meetup.cancelled' ||
    payloadType === 'meetup_cancelled' ||
    currentSchedule?.meetupStatus === 'cancelled'
  ) {
    schedulingStore.invalidateReminder(meetupId, 'cancelled');
    return;
  }

  if (hasLeft) {
    schedulingStore.invalidateReminder(meetupId, 'member_left');
    return;
  }

  if (
    payloadScheduledAt &&
    currentSchedule?.scheduledAt &&
    payloadScheduledAt !== currentSchedule.scheduledAt
  ) {
    schedulingStore.invalidateReminder(meetupId, 'stale');
  }
}

export async function cancelMeetupReminder30m(
  meetupId: string,
  reason: ReminderCancelReason
): Promise<void> {
  useSchedulingStore.getState().invalidateReminder(meetupId, reason);
}

export async function scheduleMeetupReminder30m(
  meetupId: string,
  meetupTitle: string,
  scheduledAtIso: string
): Promise<string | null> {
  const schedulingStore = useSchedulingStore.getState();
  const membershipStore = useMeetupMembershipStore.getState();

  if (membershipStore.selfLeftMeetupIds.includes(meetupId)) {
    schedulingStore.invalidateReminder(meetupId, 'member_left');
    return null;
  }
  if (schedulingStore.byMeetupId[meetupId]?.meetupStatus === 'cancelled') {
    schedulingStore.invalidateReminder(meetupId, 'cancelled');
    return null;
  }

  const targetMs = new Date(scheduledAtIso).getTime() - 30 * 60_000;
  if (!Number.isFinite(targetMs)) return null;

  let notificationId: string | null = `local_rem_${meetupId}_${Date.now()}`;
  const secondsUntilTrigger = Math.max(3, Math.round((targetMs - Date.now()) / 1000));

  if (Notifications) {
    try {
      notificationId = await Notifications.scheduleNotificationAsync({
        content: {
          title: i18n.t('fe2.fcm.meetup_reminder_30m_title'),
          body: i18n.t('fe2.fcm.meetup_reminder_30m_body_named', {
            title: meetupTitle,
          }),
          data: {
            type: 'meetup.reminder_30m',
            meetupId,
            scheduledAt: scheduledAtIso,
          },
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: secondsUntilTrigger,
        },
      });
    } catch {
      // Fallback to prototype record ID if notification scheduling isn't supported
    }
  }

  schedulingStore.recordReminder({
    meetupId,
    scheduledForIso: scheduledAtIso,
    notificationId,
    active: true,
  });

  return notificationId;
}

const seenForegroundNotifIds = new Set<string>();
const seenTappedNotifIds = new Set<string>();

function recordDedupId(bucket: Set<string>, id: string | undefined): boolean {
  if (!id) return false;
  if (bucket.has(id)) return true;
  bucket.add(id);
  if (bucket.size > MAX_SEEN_NOTIFICATIONS) {
    const oldest = bucket.values().next().value;
    if (oldest) bucket.delete(oldest);
  }
  return false;
}

function readNonEmptyId(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function refreshMomentPostFromPush(postId: string | undefined) {
  if (USE_MOCK_API || !postId || !MOMENT_UUID_REGEX.test(postId)) return;
  const store = useMomentsMediaStore.getState();
  void store.loadServerPost(postId);
  void store.loadServerComments(postId);
}

function navigateFromNotification(data: Record<string, unknown>) {
  const type = data?.type as NotifType | undefined;
  const notificationId =
    readNonEmptyId(data?.notificationId) ?? readNonEmptyId(data?.__responseId);
  if (!type || recordDedupId(seenTappedNotifIds, notificationId)) return;

  const meetupId = readNonEmptyId(data?.meetupId);
  const placeId = readNonEmptyId(data?.placeId);
  const peerId = readNonEmptyId(data?.peerId);
  const friendId = readNonEmptyId(data?.friendId);
  const postId = readNonEmptyId(data?.postId);
  const commentId = readNonEmptyId(data?.commentId);
  const payloadScheduledAt = readNonEmptyId(data?.scheduledAt);

  if (meetupId) {
    sanitizeReminderStateIfStale(meetupId, type, payloadScheduledAt);
  }

  switch (type) {
    case 'meetup.time_confirmed':
    case 'meetup.schedule_changed':
    case 'meetup.reminder':
    case 'meetup.cancelled':
    case 'meetup_invite':
    case 'meetup.invited':
    case 'meetup.updated':
    case 'meetup.time_finalized':
    case 'meetup.time_changed':
    case 'meetup.reminder_30m':
    case 'meetup_reminder':
    case 'meetup_cancelled':
      if (!meetupId) return;
      void useMeetupStore.getState().refreshDetail(meetupId);
      router.push(routes.meetupDetail(meetupId));
      break;
    case 'meetup_finalized':
    case 'meetup.finalized':
      if (!meetupId) {
        if (placeId) router.push(routes.placeDetail(placeId));
        return;
      }
      void useMeetupStore.getState().refreshDetail(meetupId);
      router.push(routes.meetupDetail(meetupId));
      break;
    case 'chat.meetup_message':
      if (!meetupId) return;
      router.push(routes.meetupChat(meetupId));
      break;
    case 'chat.direct_message':
      if (!peerId) return;
      router.push(routes.directChat(peerId, readNonEmptyId(data?.peerName)));
      break;
    case 'recommendation_ready':
      if (!meetupId) return;
      router.push(routes.meetupRecommendations(meetupId));
      break;
    case 'nearby_detected':
    case 'nearby.friend':
      router.push(
        friendId ? { pathname: routes.settingsNearby, params: { friendId } } : routes.settingsNearby
      );
      break;
    case 'moment.comment':
    case 'moment.comment_reply':
      if (!postId) return;
      refreshMomentPostFromPush(postId);
      router.push(routes.momentPost(postId, commentId));
      break;
    default:
      router.push(routes.tabMeetups);
  }
}

let pendingNotificationData: Record<string, unknown> | null = null;
const pendingNotificationListeners = new Set<() => void>();
let initialColdStartChecked = false;

type NotificationResponse = import('expo-notifications').NotificationResponse;

/**
 * Lấy data của push từ response. Android: push FCM do hệ thống hiển thị (app đã tắt hẳn) có thể để
 * data trong trigger.remoteMessage.data thay vì content.data. Gắn thêm id của request để dedup
 * khi BE không gửi notificationId (getLastNotificationResponse và listener có thể cùng báo 1 lần chạm).
 */
function extractResponseData(response: NotificationResponse): Record<string, unknown> | null {
  const request = response.notification.request;
  const contentData = request.content.data as Record<string, unknown> | null | undefined;
  const trigger = request.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | null;
  const data =
    contentData && Object.keys(contentData).length > 0 ? contentData : trigger?.remoteMessage?.data;
  if (!data) return null;
  return { ...data, __responseId: request.identifier };
}

/**
 * Lấy và xóa push đang chờ. Phải là hàm thường ngoài hook: React Compiler (app.json reactCompiler)
 * coi biến module là bất biến nên trong hook nó thay `queued` bằng `pendingNotificationData`,
 * khiến lệnh điều hướng sau `pendingNotificationData = null` không bao giờ chạy (BUG-037).
 */
function takePendingNotification(): Record<string, unknown> | null {
  const queued = pendingNotificationData;
  pendingNotificationData = null;
  return queued;
}

function hasPendingNotification(): boolean {
  return pendingNotificationData !== null;
}

function queueOrNavigateNotification(data: Record<string, unknown>) {
  // Luôn xếp hàng: chỉ useConsumePendingNotification (gọi trong layout nhóm (app)) mới điều hướng.
  // Mở nguội, Stack.Protected ở root chuyển (auth) → (app) sau khi getMe xong và đặt lại về Bản đồ;
  // router.push gọi từ root trước/cùng lúc đó bị ghi đè (BUG-037).
  pendingNotificationData = data;
  pendingNotificationListeners.forEach((listener) => listener());
}

/** Đọc push đã chạm lúc mở nguội càng sớm càng tốt (trước khi nhóm (app) mount). */
function readColdStartNotificationOnce() {
  if (!Notifications || initialColdStartChecked) return;
  initialColdStartChecked = true;
  try {
    const lastResponse = Notifications.getLastNotificationResponse();
    if (lastResponse) {
      // Xóa để lần mở app sau không điều hướng lại theo push cũ
      Notifications.clearLastNotificationResponse();
      const data = extractResponseData(lastResponse);
      if (data) queueOrNavigateNotification(data);
    }
  } catch (err) {
    console.warn('[FCM] Không đọc được push đã chạm lúc mở app:', err);
  }
}

/**
 * Gọi ở RootLayout: chỉ đọc push đã chạm lúc mở nguội để xếp hàng.
 * Việc điều hướng do useConsumePendingNotification trong layout (app) đảm nhận.
 */
export function usePendingNotification() {
  useEffect(() => {
    readColdStartNotificationOnce();
  }, []);
}

/** Chờ thêm sau khi nhóm (app) vừa mount để navigator xử lý xong chuyển nhóm từ (auth). */
const APP_GROUP_SETTLE_MS = 400;

/**
 * Gọi trong app/(app)/_layout.tsx. Layout này chỉ mount khi đã đăng nhập (Stack.Protected),
 * nên lúc effect chạy navigator đã ở nhóm (app) → push màn đích không bị reset về Bản đồ.
 * App chạy nền: layout đã mount từ trước → điều hướng ngay.
 */
export function useConsumePendingNotification() {
  const [queueVersion, setQueueVersion] = useState(0);
  const [mountedAt] = useState(() => Date.now());
  const rootNavigationState = useRootNavigationState();
  const isNavigationReady = Boolean(rootNavigationState?.key);

  useEffect(() => {
    const listener = () => setQueueVersion((v) => v + 1);
    pendingNotificationListeners.add(listener);
    // Phòng khi RootLayout chưa kịp đọc; effect bên dưới chạy sau trong cùng lượt nên thấy hàng đợi
    readColdStartNotificationOnce();
    return () => {
      pendingNotificationListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!isNavigationReady || !hasPendingNotification()) return;
    const sinceMount = Date.now() - mountedAt;
    const delay = Math.max(0, APP_GROUP_SETTLE_MS - sinceMount);
    const timer = setTimeout(() => {
      const queued = takePendingNotification();
      if (queued) navigateFromNotification(queued);
    }, delay);
    return () => clearTimeout(timer);
  }, [isNavigationReady, queueVersion, mountedAt]);
}

export function openSimulatedNotificationPayload(data: Record<string, unknown>) {
  navigateFromNotification(data);
}

let cachedDevicePushToken: string | null = null;
// Chỉ hiện hộp thoại xin quyền thông báo 1 lần mỗi phiên app (BUG-023)
let notificationPermissionPrompted = false;
let cachedDeviceTokenId: string | null = null;
const LOGOUT_REVOKE_TIMEOUT_MS = 5_000;

async function revokeStoredDeviceTokenForLogout(): Promise<void> {
  const targetId =
    cachedDeviceTokenId ??
    (await AsyncStorage.getItem(DEVICE_TOKEN_ID_KEY).catch(() => null));
  cachedDeviceTokenId = null;
  await AsyncStorage.removeItem(DEVICE_TOKEN_ID_KEY).catch(() => undefined);
  if (!targetId || !useAuthStore.getState().accessToken) return;
  await notificationService
    .revokeDeviceToken(targetId, { timeout: LOGOUT_REVOKE_TIMEOUT_MS })
    .catch(() => undefined);
}

onBeforeLogout(async (reason) => {
  if (reason !== 'user') return;
  await revokeStoredDeviceTokenForLogout();
});

onLogout(() => {
  cachedDeviceTokenId = null;
  pendingNotificationData = null;
  dismissForegroundBanner();
  seenForegroundNotifIds.clear();
  seenTappedNotifIds.clear();
  void AsyncStorage.removeItem(DEVICE_TOKEN_ID_KEY).catch(() => undefined);
});

// ──── Hook chính ──────────────────────────────────────────────────────────
export function useFCM() {
  const token = useAuthStore((s) => s.accessToken);
  const notifListener = useRef<EventSubscription | null>(null);
  const responseListener = useRef<EventSubscription | null>(null);
  const [devicePushToken, setDevicePushToken] = useState<string | null>(cachedDevicePushToken);
  const [registeredDeviceId, setRegisteredDeviceId] = useState<string | null>(
    cachedDeviceTokenId
  );
  const [registrationError, setRegistrationError] = useState<ApiError | null>(null);

  const registerTokenWithBackend = useCallback(
    async (pushToken: string): Promise<string | null> => {
      if (!useAuthStore.getState().accessToken || pushToken.length < 20) {
        return null;
      }
      const platform = Platform.OS === 'ios' ? 'ios' : 'android';
      const locale = getCurrentDeviceLocale();
      try {
        let existingId = cachedDeviceTokenId;
        if (!existingId) {
          existingId = await AsyncStorage.getItem(DEVICE_TOKEN_ID_KEY).catch(() => null);
          if (existingId) cachedDeviceTokenId = existingId;
        }

        let resId: string;
        if (existingId) {
          try {
            const updated = await notificationService.updateDeviceToken(existingId, {
              token: pushToken,
              platform,
              locale,
            });
            resId = updated.id;
          } catch (updateErr) {
            const normUpdate = normalizeApiError(updateErr);
            if (normUpdate.status !== 403 && normUpdate.status !== 404) {
              throw updateErr;
            }
            cachedDeviceTokenId = null;
            await AsyncStorage.removeItem(DEVICE_TOKEN_ID_KEY).catch(() => undefined);
            const created = await notificationService.registerDeviceToken({
              token: pushToken,
              platform,
              locale,
            });
            resId = created.id;
          }
        } else {
          const created = await notificationService.registerDeviceToken({
            token: pushToken,
            platform,
            locale,
          });
          resId = created.id;
        }

        cachedDeviceTokenId = resId;
        await AsyncStorage.setItem(DEVICE_TOKEN_ID_KEY, resId).catch(() => undefined);
        setRegisteredDeviceId(resId);
        setRegistrationError(null);
        return resId;
      } catch (err) {
        setRegistrationError(normalizeApiError(err));
        return null;
      }
    },
    []
  );

  const revokeCurrentDevice = useCallback(async (): Promise<boolean> => {
    const targetId =
      cachedDeviceTokenId ??
      registeredDeviceId ??
      (await AsyncStorage.getItem(DEVICE_TOKEN_ID_KEY).catch(() => null));
    if (!targetId) return true;
    try {
      await notificationService.revokeDeviceToken(targetId);
      cachedDeviceTokenId = null;
      await AsyncStorage.removeItem(DEVICE_TOKEN_ID_KEY).catch(() => undefined);
      setRegisteredDeviceId(null);
      setRegistrationError(null);
      return true;
    } catch (err) {
      setRegistrationError(normalizeApiError(err));
      return false;
    }
  }, [registeredDeviceId]);

  useEffect(() => {
    if (!token) {
      setRegisteredDeviceId(null);
      setRegistrationError(null);
      return;
    }
    let active = true;
    AsyncStorage.getItem(DEVICE_TOKEN_ID_KEY)
      .then((storedId) => {
        if (active && storedId && !cachedDeviceTokenId) {
          cachedDeviceTokenId = storedId;
          setRegisteredDeviceId(storedId);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const handleLanguageChanged = () => {
      if (cachedDevicePushToken && useAuthStore.getState().accessToken) {
        void registerTokenWithBackend(cachedDevicePushToken);
      }
    };
    i18n.on('languageChanged', handleLanguageChanged);
    return () => {
      i18n.off('languageChanged', handleLanguageChanged);
    };
  }, [token, registerTokenWithBackend]);

  useEffect(() => {
    if (!Notifications) return;

    // 1. Xin quyền + lấy native FCM/APNs device push token
    (async () => {
      const { status: existingStatus, canAskAgain } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      // Effect chạy lại khi token đổi (null → có giá trị lúc khởi động); không hỏi lại trong cùng phiên
      if (existingStatus !== 'granted' && canAskAgain && !notificationPermissionPrompted) {
        notificationPermissionPrompted = true;
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        console.warn('[FCM] Notification permission denied');
        return;
      }

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'MeetUp Notifications',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
        });
      }

      let rawDeviceToken = '';
      try {
        const tokenObj = await Notifications.getDevicePushTokenAsync();
        rawDeviceToken = typeof tokenObj.data === 'string' ? tokenObj.data : '';
      } catch (err) {
        // Build Android thiếu google-services.json → Firebase chưa khởi tạo. App vẫn chạy, chỉ không có thông báo đẩy.
        console.warn(
          '[FCM] Chưa lấy được native FCM/APNs token (thiếu google-services.json hoặc đang ở simulator) — bỏ qua đăng ký đẩy.',
          err
        );
        return;
      }

      if (!rawDeviceToken || rawDeviceToken.length < 20) {
        console.warn('[FCM] Native device push token rỗng hoặc không hợp lệ — bỏ qua đăng ký.');
        return;
      }

      cachedDevicePushToken = rawDeviceToken;
      setDevicePushToken(rawDeviceToken);

      if (token) {
        await registerTokenWithBackend(rawDeviceToken);
      }
    })().catch((err) => console.warn('[FCM] Khởi tạo thông báo đẩy thất bại:', err));

    // 2. Foreground notification
    notifListener.current = Notifications.addNotificationReceivedListener((notification) => {
      const request = notification.request;
      const contentData = request.content.data as Record<string, unknown> | null | undefined;
      const trigger = request.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | null;
      const data =
        contentData && Object.keys(contentData).length > 0
          ? contentData
          : trigger?.remoteMessage?.data ?? {};
      const notifId = readNonEmptyId(data?.notificationId);
      if (recordDedupId(seenForegroundNotifIds, notifId)) return;

      const type = data?.type as NotifType | undefined;
      const meetupId = readNonEmptyId(data?.meetupId);
      const postId = readNonEmptyId(data?.postId);
      const scheduledAt = readNonEmptyId(data?.scheduledAt);
      if (type && meetupId) {
        sanitizeReminderStateIfStale(meetupId, type, scheduledAt);
        if (
          type === 'meetup.time_confirmed' ||
          type === 'meetup.schedule_changed' ||
          type === 'meetup.cancelled' ||
          type === 'meetup.finalized' ||
          type === 'meetup.reminder'
        ) {
          void useMeetupStore.getState().refreshDetail(meetupId);
        }
      }
      if ((type === 'moment.comment' || type === 'moment.comment_reply') && postId) {
        refreshMomentPostFromPush(postId);
      }
      if (!isActiveChatTarget(data)) {
        const copy = getLocalizedPushCopy(type, request.content.title, request.content.body);
        publishForegroundBanner({
          id: notifId ?? request.identifier,
          title: copy.title,
          body: copy.body,
          data: { ...data, __responseId: request.identifier },
        });
      }
    });

    // 3. Background / killed state tap
    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = extractResponseData(response);
      if (data) queueOrNavigateNotification(data);
    });

    return () => {
      notifListener.current?.remove();
      responseListener.current?.remove();
    };
  }, [token, registerTokenWithBackend]);

  return {
    devicePushToken,
    hasNativePushToken: Boolean(devicePushToken && devicePushToken.length >= 20),
    registeredDeviceId,
    registrationError,
    registerTokenWithBackend,
    revokeCurrentDevice,
  };
}

// ──── Mock: tạo local notification để test UI ─────────────────────────────
export async function scheduleMockNotification(
  type: NotifType,
  meetupId = 'meetup-1',
  extraData?: Record<string, unknown>
) {
  if (!Notifications) {
    return;
  }
  const copy = getMockNotificationCopy(type);
  await Notifications.scheduleNotificationAsync({
    content: {
      title: copy.title,
      body: copy.body,
      data: { type, meetupId, ...extraData },
      sound: true,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 2 },
  });
}
