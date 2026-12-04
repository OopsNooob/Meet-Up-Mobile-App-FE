/**
 * FE-14 — FCM, nhắc lịch và deep link
 * Hook quản lý:
 *   - Đăng ký FCM token + gửi lên backend
 *   - Xử lý notification ở foreground và background
 *   - Deep link điều hướng đến đúng màn hình meetup / gợi ý / bạn bè gần đây
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { EventSubscription } from 'expo-notifications';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { router } from 'expo-router';
import type { ApiError } from '@/services/apiClient';
import { normalizeApiError } from '@/utils/apiError';
import { notificationService } from '@/services/notificationService';
import { onLogout, useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';
import {
  registerOsReminderCancelHandler,
  useSchedulingStore,
} from '@/store/useSchedulingStore';
import type { ReminderCancelReason } from '@/types/scheduling';
import { routes } from '@/constants/routes';
import i18n from '@/locales/i18n';

// Web và Expo Go Android (SDK 53+) không hỗ trợ expo-notifications — import là lỗi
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

// ──── Cấu hình handler notification khi app ở foreground ──────────────────
Notifications?.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// ──── Deep link mapping theo notification type ────────────────────────────
export type NotifType =
  | 'meetup_invite'
  | 'meetup.invited'
  | 'meetup.updated'
  | 'meetup.time_finalized'
  | 'meetup.time_changed'
  | 'meetup.reminder_30m'
  | 'meetup_finalized'
  | 'meetup.finalized'
  | 'meetup_reminder'
  | 'meetup_cancelled'
  | 'meetup.cancelled'
  | 'recommendation_ready'
  | 'nearby_detected'
  | 'nearby.friend';

const NOTIFICATION_KEY_MAP: Record<NotifType, string> = {
  meetup_invite: 'meetup_invite',
  'meetup.invited': 'meetup_invite',
  'meetup.updated': 'meetup_updated',
  'meetup.time_finalized': 'meetup_time_finalized',
  'meetup.time_changed': 'meetup_time_changed',
  'meetup.reminder_30m': 'meetup_reminder_30m',
  meetup_finalized: 'meetup_finalized',
  'meetup.finalized': 'meetup_finalized',
  meetup_reminder: 'meetup_reminder',
  meetup_cancelled: 'meetup_cancelled',
  'meetup.cancelled': 'meetup_cancelled',
  recommendation_ready: 'recommendation_ready',
  nearby_detected: 'nearby_detected',
  'nearby.friend': 'nearby_detected',
};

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

function navigateFromNotification(data: Record<string, unknown>) {
  const type = data?.type as NotifType | undefined;
  const meetupId = (data?.meetupId as string | undefined) ?? 'meetup-1';
  const placeId = data?.placeId as string | undefined;
  const friendId = typeof data?.friendId === 'string' ? data.friendId : undefined;
  const payloadScheduledAt =
    typeof data?.scheduledAt === 'string' ? data.scheduledAt : undefined;

  if (!type) return;

  sanitizeReminderStateIfStale(meetupId, type, payloadScheduledAt);

  switch (type) {
    case 'meetup_invite':
    case 'meetup.invited':
    case 'meetup.updated':
    case 'meetup.time_finalized':
    case 'meetup.time_changed':
    case 'meetup.reminder_30m':
    case 'meetup_cancelled':
    case 'meetup.cancelled':
      // Always refresh latest meetup time & status before/as detail mounts, even on old pushes
      void useMeetupStore.getState().refreshDetail(meetupId);
      router.push(routes.meetupDetail(meetupId));
      break;
    case 'meetup_finalized':
    case 'meetup.finalized':
      void useMeetupStore.getState().refreshDetail(meetupId);
      if (placeId) {
        router.push(routes.placeDetail(placeId));
      } else {
        router.push(routes.meetupDetail(meetupId));
      }
      break;
    case 'meetup_reminder':
      void useMeetupStore.getState().refreshDetail(meetupId);
      router.push(routes.meetupChat(meetupId));
      break;
    case 'recommendation_ready':
      router.push(routes.meetupRecommendations(meetupId));
      break;
    case 'nearby_detected':
    case 'nearby.friend':
      if (friendId) {
        router.push({ pathname: routes.settingsNearby, params: { friendId } });
      } else {
        router.push(routes.settingsNearby);
      }
      break;
    default:
      router.push(routes.tabMeetups);
  }
}

export function openSimulatedNotificationPayload(data: Record<string, unknown>) {
  navigateFromNotification(data);
}

let cachedExpoPushToken: string | null = null;
let cachedDeviceTokenId: string | null = null;

onLogout(() => {
  const prevId = cachedDeviceTokenId;
  cachedDeviceTokenId = null;
  if (prevId) {
    void notificationService.revokeDeviceToken(prevId).catch(() => {});
  }
});

// ──── Hook chính ──────────────────────────────────────────────────────────
export function useFCM() {
  const token = useAuthStore((s) => s.accessToken);
  const notifListener = useRef<EventSubscription | null>(null);
  const responseListener = useRef<EventSubscription | null>(null);
  const [expoPushToken, setExpoPushToken] = useState<string | null>(cachedExpoPushToken);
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
      try {
        const res = cachedDeviceTokenId
          ? await notificationService.updateDeviceToken(cachedDeviceTokenId, {
              token: pushToken,
              platform,
            })
          : await notificationService.registerDeviceToken({
              token: pushToken,
              platform,
            });
        cachedDeviceTokenId = res.id;
        setRegisteredDeviceId(res.id);
        setRegistrationError(null);
        return res.id;
      } catch (err) {
        setRegistrationError(normalizeApiError(err));
        return null;
      }
    },
    []
  );

  const revokeCurrentDevice = useCallback(async (): Promise<boolean> => {
    const targetId = cachedDeviceTokenId ?? registeredDeviceId;
    if (!targetId) return true;
    try {
      await notificationService.revokeDeviceToken(targetId);
      cachedDeviceTokenId = null;
      setRegisteredDeviceId(null);
      setRegistrationError(null);
      return true;
    } catch (err) {
      setRegistrationError(normalizeApiError(err));
      return false;
    }
  }, [registeredDeviceId]);

  useEffect(() => {
    if (!Notifications) return;

    // 1. Xin quyền + lấy FCM token
    (async () => {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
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

      let pushToken: string;
      try {
        pushToken = (await Notifications.getExpoPushTokenAsync()).data;
      } catch (err) {
        // Build Android thiếu google-services.json → Firebase chưa khởi tạo. App vẫn chạy, chỉ không có thông báo đẩy.
        console.warn('[FCM] Push chưa cấu hình Firebase (thiếu google-services.json) — bỏ qua đăng ký thông báo đẩy.', err);
        return;
      }
      cachedExpoPushToken = pushToken;
      setExpoPushToken(pushToken);

      if (token) {
        await registerTokenWithBackend(pushToken);
      }
    })().catch((err) => console.warn('[FCM] Khởi tạo thông báo đẩy thất bại:', err));

    // 2. Foreground notification
    notifListener.current = Notifications.addNotificationReceivedListener((notification) => {
      console.log('[FCM] Foreground notification received:', notification);
      const data = notification.request.content.data as Record<string, unknown>;
      const type = data?.type as NotifType | undefined;
      const meetupId = typeof data?.meetupId === 'string' ? data.meetupId : undefined;
      const scheduledAt = typeof data?.scheduledAt === 'string' ? data.scheduledAt : undefined;
      if (type && meetupId) {
        sanitizeReminderStateIfStale(meetupId, type, scheduledAt);
      }
    });

    // 3. Background / killed state
    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      console.log('[FCM] User tapped notification:', response);
      const data = response.notification.request.content.data as Record<string, unknown>;
      navigateFromNotification(data);
    });

    return () => {
      notifListener.current?.remove();
      responseListener.current?.remove();
    };
  }, [token, registerTokenWithBackend]);

  return {
    expoPushToken,
    registeredDeviceId,
    registrationError,
    registerTokenWithBackend,
    revokeCurrentDevice,
  };
}

// ──── Lấy notification khi app mở từ killed state ─────────────────────────
export async function handleInitialNotification() {
  if (!Notifications) return;
  const lastResponse = await Notifications.getLastNotificationResponseAsync();
  if (lastResponse) {
    const data = lastResponse.notification.request.content.data as Record<string, unknown>;
    navigateFromNotification(data);
  }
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
  const normalizedType = NOTIFICATION_KEY_MAP[type] ?? type;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: i18n.t(`fe2.fcm.${normalizedType}_title` as any),
      body: i18n.t(`fe2.fcm.${normalizedType}_body` as any),
      data: { type, meetupId, ...extraData },
      sound: true,
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 2 },
  });
}
