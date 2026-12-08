import { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  RefreshCw,
  BellOff,
  ChevronRight,
  CalendarClock,
  Clapperboard,
  Clock,
  AlertTriangle,
} from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import {
  NotifType,
  cancelMeetupReminder30m,
  openSimulatedNotificationPayload,
  scheduleMeetupReminder30m,
  scheduleMockNotification,
  useFCM,
} from '@/hooks/useFCM';
import { useFriends } from '@/hooks/useFriends';
import { useSinglePress } from '@/hooks/useSinglePress';
import { recommendationService } from '@/services/recommendationService';
import { useSchedulingStore } from '@/store/useSchedulingStore';
import { InlineAlert } from '@/components/common/InlineAlert';
import { InAppNotificationBanner } from '@/components/common/InAppNotificationBanner';
import { SkeletonBox } from '@/components/common/Skeleton';
import { routes } from '@/constants/routes';
import { getApiErrorText } from '@/utils/apiError';
import { formatMeetupDateTime } from '@/utils/meetup';
import { generateUuidV4 } from '@/utils/uuid';

type RecentNotifItem = {
  id: string;
  type: NotifType;
  title: string;
  body: string;
  time: string;
  scheduledAt?: string;
  extraData?: Record<string, unknown>;
};

export default function NotificationsTestScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const {
    devicePushToken,
    hasNativePushToken,
    registeredDeviceId,
    registrationError,
    registerTokenWithBackend,
    revokeCurrentDevice,
  } = useFCM();
  const { friends } = useFriends();
  const samplePeerId = friends[0]?.user.id ?? 'u2';

  const deviceRegistered = Boolean(registeredDeviceId);
  const registrationErrorText = useMemo(
    () => (registrationError ? getApiErrorText(t, registrationError) : null),
    [registrationError, t]
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [targetMeetupId, setTargetMeetupId] = useState('meetup-1');

  const reminderRecord = useSchedulingStore(
    (s) => s.remindersByMeetupId[targetMeetupId]
  );
  const currentSchedule = useSchedulingStore(
    (s) => s.byMeetupId[targetMeetupId]
  );
  const hydrateSchedulingState = useSchedulingStore((s) => s.hydrateSchedulingState);
  const ensureMeetupSchedule = useSchedulingStore((s) => s.ensureMeetupSchedule);

  useEffect(() => {
    void hydrateSchedulingState();
  }, [hydrateSchedulingState]);

  useEffect(() => {
    let active = true;
    recommendationService
      .listMeetups({ limit: 1 })
      .then((res) => {
        const firstId = res.items?.[0]?.id;
        if (active && firstId) {
          setTargetMeetupId(firstId);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setIsInitialLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    ensureMeetupSchedule(targetMeetupId);
  }, [targetMeetupId, ensureMeetupSchedule]);
  const [recentList, setRecentList] = useState<RecentNotifItem[]>([]);
  const [bannerInfo, setBannerInfo] = useState<{
    visible: boolean;
    title: string;
    body: string;
    type?: NotifType;
    scheduledAt?: string;
    extraData?: Record<string, unknown>;
  } | null>(null);

  const handleRefresh = useSinglePress(async () => {
    setIsRefreshing(true);
    if (devicePushToken && hasNativePushToken) {
      await registerTokenWithBackend(devicePushToken);
    }
    setIsRefreshing(false);
  }, 700);

  const navigateByType = useSinglePress(
    (type?: NotifType, scheduledAt?: string, extraData?: Record<string, unknown>) => {
      if (type) {
        openSimulatedNotificationPayload({
          type,
          meetupId: targetMeetupId,
          ...(scheduledAt ? { scheduledAt } : {}),
          ...(extraData ?? {}),
        });
        return;
      }
      router.push(routes.meetupDetail(targetMeetupId));
    },
    600
  );

  const handleRegisterDevice = useSinglePress(async () => {
    if (!devicePushToken || !hasNativePushToken) return;
    await registerTokenWithBackend(devicePushToken);
  }, 400);
  const handleUnregisterDevice = useSinglePress(async () => {
    await revokeCurrentDevice();
  }, 400);

  const handleTest = useSinglePress(
    (type: NotifType, scheduledAtOverride?: string, extraDataOverride?: Record<string, unknown>) => {
      const payloadExtra: Record<string, unknown> = {
        notificationId: generateUuidV4(),
        ...(scheduledAtOverride ? { scheduledAt: scheduledAtOverride } : {}),
        ...(extraDataOverride ?? {}),
      };
      scheduleMockNotification(type, targetMeetupId, payloadExtra);

      const inviteMeta = {
        title: t('fe2.dev_notifications.invite_title'),
        body: t('fe2.dev_notifications.invite_body'),
      };
      const finalizedMeta = {
        title: t('fe2.dev_notifications.finalized_title'),
        body: t('fe2.dev_notifications.finalized_body'),
      };
      const cancelledMeta = {
        title: t('fe2.dev_notifications.cancelled_title'),
        body: t('fe2.dev_notifications.cancelled_body'),
      };
      const nearbyMeta = {
        title: t('fe2.dev_notifications.nearby_title'),
        body: t('fe2.dev_notifications.nearby_body'),
      };

      const TITLES: Record<NotifType, { title: string; body: string }> = {
        meetup_invite: inviteMeta,
        'meetup.invited': inviteMeta,
        'meetup.updated': {
          title: t('fe2.fcm.meetup_updated_title'),
          body: t('fe2.fcm.meetup_updated_body'),
        },
        'meetup.time_confirmed': {
          title: t('fe2.fcm.meetup_time_confirmed_title'),
          body: t('fe2.fcm.meetup_time_confirmed_body'),
        },
        'meetup.schedule_changed': {
          title: t('fe2.fcm.meetup_schedule_changed_title'),
          body: t('fe2.fcm.meetup_schedule_changed_body'),
        },
        'meetup.time_finalized': {
          title: t('fe2.fcm.meetup_time_finalized_title'),
          body: t('fe2.fcm.meetup_time_finalized_body'),
        },
        'meetup.time_changed': {
          title: t('fe2.fcm.meetup_time_changed_title'),
          body: t('fe2.fcm.meetup_time_changed_body'),
        },
        'meetup.reminder_30m': {
          title: t('fe2.fcm.meetup_reminder_30m_title'),
          body: t('fe2.fcm.meetup_reminder_30m_body'),
        },
        'meetup.reminder': {
          title: t('fe2.fcm.meetup_reminder_title'),
          body: t('fe2.fcm.meetup_reminder_body'),
        },
        meetup_finalized: finalizedMeta,
        'meetup.finalized': finalizedMeta,
        meetup_reminder: {
          title: t('fe2.dev_notifications.reminder_title'),
          body: t('fe2.dev_notifications.reminder_body'),
        },
        meetup_cancelled: cancelledMeta,
        'meetup.cancelled': cancelledMeta,
        'chat.meetup_message': {
          title: t('fe2.fcm.chat_meetup_message_title'),
          body: t('fe2.fcm.chat_meetup_message_body'),
        },
        'chat.direct_message': {
          title: t('fe2.fcm.chat_direct_message_title'),
          body: t('fe2.fcm.chat_direct_message_body'),
        },
        recommendation_ready: {
          title: t('fe2.dev_notifications.recommendations_title'),
          body: t('fe2.dev_notifications.recommendations_body'),
        },
        nearby_detected: nearbyMeta,
        'nearby.friend': nearbyMeta,
      };

      const item = TITLES[type];
      setBannerInfo({
        visible: true,
        title: item.title,
        body: item.body,
        type,
        scheduledAt: scheduledAtOverride,
        extraData: extraDataOverride,
      });

      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setRecentList((prev) => [
        {
          id: `n_${Date.now()}`,
          type,
          title: item.title,
          body: item.body,
          time: nowStr,
          scheduledAt: scheduledAtOverride,
          extraData: extraDataOverride,
        },
        ...prev.slice(0, 5),
      ]);
    },
    600
  );

  const handleArm30mReminder = useSinglePress(async () => {
    const targetIso =
      currentSchedule?.scheduledAt ??
      new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    await scheduleMeetupReminder30m(targetMeetupId, 'MeetUp', targetIso);
    handleTest('meetup.reminder_30m', targetIso);
  }, 500);

  const handleTestStalePushAfterTimeChange = useSinglePress(async () => {
    const old18 = new Date(Date.now() + 60 * 60_000);
    old18.setHours(18, 0, 0, 0);
    const new21 = new Date(old18.getTime() + 3 * 60 * 60_000);
    await useSchedulingStore
      .getState()
      .saveRescheduledTime(targetMeetupId, new21.toISOString());
    handleTest('meetup.reminder_30m', old18.toISOString());
  }, 500);

  const handleTestPushAfterCancel = useSinglePress(async () => {
    await cancelMeetupReminder30m(targetMeetupId, 'cancelled');
    handleTest('meetup.cancelled');
  }, 500);

  const handleOpenMomentsMediaTest = useSinglePress(() => {
    router.push(routes.meetupMomentsMedia(targetMeetupId));
  }, 500);

  return (
    <View style={styles.container}>
      <InAppNotificationBanner
        visible={!!bannerInfo?.visible}
        title={bannerInfo?.title || ''}
        body={bannerInfo?.body || ''}
        onDismiss={() => setBannerInfo(null)}
        onPress={() => {
          const type = bannerInfo?.type;
          const scheduledAt = bannerInfo?.scheduledAt;
          const extraData = bannerInfo?.extraData;
          setBannerInfo(null);
          navigateByType(type, scheduledAt, extraData);
        }}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        <Text style={styles.title}>{t('fe2.dev_notifications.screen_title')}</Text>
        <Text style={styles.subtitle}>{t('fe2.dev_notifications.screen_subtitle')}</Text>

        {/* Push Notification Device Status Card */}
        {isInitialLoading ? (
          <View style={styles.card}>
            <SkeletonBox width={160} height={16} borderRadius={6} />
            <SkeletonBox width="75%" height={14} borderRadius={6} />
            <SkeletonBox width={140} height={34} borderRadius={10} />
          </View>
        ) : (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Bell size={18} color={deviceRegistered ? colors.success : colors.placeholder} />
            <Text style={styles.cardTitle}>
              {t('fe2.dev_notifications.device_status_section')}
            </Text>
          </View>
          <Text
            style={[
              styles.statusText,
              { color: deviceRegistered ? colors.success : colors.subtext },
            ]}
          >
            {deviceRegistered
              ? t('fe2.dev_notifications.device_registered')
              : t('fe2.dev_notifications.device_unregistered')}
          </Text>
          <Text style={[styles.tokenHintText, { color: colors.subtext }]}>
            {hasNativePushToken
              ? t('fe2.dev_notifications.token_ready_native')
              : t('fe2.dev_notifications.token_missing_native')}
          </Text>
          {registrationError && registrationErrorText && (
            <InlineAlert
              tone="danger"
              title={registrationErrorText.title}
              message={registrationErrorText.description}
            />
          )}
          <View style={styles.deviceActions}>
            <TouchableOpacity
              style={[
                styles.smallBtn,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primary,
                  opacity: hasNativePushToken ? 1 : 0.45,
                },
              ]}
              onPress={handleRegisterDevice}
              disabled={!hasNativePushToken}
            >
              <RefreshCw size={13} color={colors.primary} />
              <Text style={[styles.smallBtnText, { color: colors.primary }]}>
                {deviceRegistered
                  ? t('fe2.dev_notifications.btn_refresh_token')
                  : t('fe2.dev_notifications.btn_register_token')}
              </Text>
            </TouchableOpacity>

            {deviceRegistered && (
              <TouchableOpacity
                style={[
                  styles.smallBtn,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                ]}
                onPress={handleUnregisterDevice}
              >
                <BellOff size={13} color={colors.subtext} />
                <Text style={[styles.smallBtnText, { color: colors.subtext }]}>
                  {t('fe2.dev_notifications.btn_unregister_token')}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
        )}

        {/* Scheduling & 30-Minute Reminder Push Events */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <CalendarClock size={18} color={colors.primary} />
            <Text style={styles.cardTitle}>
              {t('fe2.dev_notifications.scheduling_section')}
            </Text>
          </View>
          <Text style={[styles.statusText, { color: colors.subtext }]}>
            {reminderRecord?.active
              ? t('fe2.dev_notifications.reminder_active_status', {
                  time: formatMeetupDateTime(reminderRecord.scheduledForIso, i18n.language),
                })
              : reminderRecord?.cancelReason
                ? t('fe2.dev_notifications.reminder_cancelled_status', {
                    reason: t(`scheduling.reminder_cancel_reason.${reminderRecord.cancelReason}`),
                  })
                : t('fe2.dev_notifications.reminder_idle_status')}
          </Text>

          <View style={{ gap: 8 }}>
            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.primary }]}
              onPress={() => handleTest('meetup.time_confirmed')}
            >
              <Text style={styles.buttonText}>
                {t('fe2.dev_notifications.btn_time_confirmed')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.purple }]}
              onPress={() => handleTest('meetup.schedule_changed')}
            >
              <Text style={styles.buttonText}>
                {t('fe2.dev_notifications.btn_schedule_changed')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.info }]}
              onPress={() =>
                handleTest('chat.meetup_message', undefined, {
                  conversationId: generateUuidV4(),
                  messageId: generateUuidV4(),
                })
              }
            >
              <Text style={styles.buttonText}>
                {t('fe2.dev_notifications.btn_chat_meetup')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.primary }]}
              onPress={() =>
                handleTest('chat.direct_message', undefined, {
                  peerId: samplePeerId,
                  conversationId: generateUuidV4(),
                  messageId: generateUuidV4(),
                })
              }
            >
              <Text style={styles.buttonText}>
                {t('fe2.dev_notifications.btn_chat_direct')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.warning }]}
              onPress={handleArm30mReminder}
            >
              <Text style={styles.buttonText}>
                {t('fe2.dev_notifications.btn_reminder_30m')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.danger }]}
              onPress={handleTestPushAfterCancel}
            >
              <Text style={styles.buttonText}>
                {t('fe2.dev_notifications.btn_cancelled')}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.staleTestBox, { backgroundColor: colors.surfaceAlt }]}>
            <View style={styles.cardHeader}>
              <AlertTriangle size={15} color={colors.warning} />
              <Text style={[styles.smallBtnText, { color: colors.text }]}>
                {t('fe2.dev_notifications.stale_push_section')}
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.smallBtn,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              onPress={handleTestStalePushAfterTimeChange}
            >
              <Clock size={13} color={colors.primary} />
              <Text style={[styles.smallBtnText, { color: colors.primary }]}>
                {t('fe2.dev_notifications.btn_test_stale_push')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.smallBtn,
                { backgroundColor: colors.purpleLight, borderColor: colors.purple },
              ]}
              onPress={handleOpenMomentsMediaTest}
            >
              <Clapperboard size={13} color={colors.purple} />
              <Text style={[styles.smallBtnText, { color: colors.purple }]}>
                {t('fe2.dev_notifications.btn_open_moments_media')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Notification Trigger Buttons */}
        <View style={{ gap: 10 }}>
          <TouchableOpacity style={styles.button} onPress={() => handleTest('meetup_invite')}>
            <Text style={styles.buttonText}>{t('fe2.dev_notifications.btn_invite')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.purple }]}
            onPress={() => handleTest('recommendation_ready')}
          >
            <Text style={styles.buttonText}>
              {t('fe2.dev_notifications.btn_recommendations')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.success }]}
            onPress={() => handleTest('meetup_finalized')}
          >
            <Text style={styles.buttonText}>{t('fe2.dev_notifications.btn_finalized')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.warning }]}
            onPress={() => handleTest('meetup_reminder')}
          >
            <Text style={styles.buttonText}>{t('fe2.dev_notifications.btn_reminder')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.info }]}
            onPress={() => handleTest('nearby_detected')}
          >
            <Text style={styles.buttonText}>{t('fe2.dev_notifications.btn_nearby')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.danger }]}
            onPress={() => handleTest('meetup_cancelled')}
          >
            <Text style={styles.buttonText}>{t('fe2.dev_notifications.btn_cancelled')}</Text>
          </TouchableOpacity>
        </View>

        {/* Recent Notifications List */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('fe2.dev_notifications.recent_section')}</Text>
          {recentList.length === 0 ? (
            <Text style={styles.emptyText}>{t('fe2.dev_notifications.recent_empty')}</Text>
          ) : (
            recentList.map((item) => (
              <TouchableOpacity
                key={item.id}
                style={[styles.recentItem, { borderColor: colors.border }]}
                onPress={() => navigateByType(item.type, item.scheduledAt, item.extraData)}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={styles.recentTitle}>{item.title}</Text>
                    <Text style={styles.recentTime}>{item.time}</Text>
                  </View>
                  <Text style={styles.recentBody} numberOfLines={2}>
                    {item.body}
                  </Text>
                </View>
                <ChevronRight size={16} color={colors.placeholder} />
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    content: { padding: 16, gap: 16, paddingBottom: 36 },
    title: { fontSize: 20, fontWeight: 'bold', color: c.text },
    subtitle: { fontSize: 13, color: c.subtext, lineHeight: 19 },
    card: {
      backgroundColor: c.surface,
      borderRadius: 14,
      padding: 16,
      gap: 10,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    cardTitle: { fontSize: 15, fontWeight: '700', color: c.text },
    statusText: { fontSize: 13, fontWeight: '600' },
    tokenHintText: { fontSize: 12, lineHeight: 17 },
    deviceActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 2,
    },
    smallBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1,
    },
    smallBtnText: { fontSize: 12, fontWeight: '700' },
    button: {
      backgroundColor: c.primary,
      paddingVertical: 14,
      paddingHorizontal: 16,
      borderRadius: 12,
      alignItems: 'center',
    },
    buttonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
    emptyText: { fontSize: 12, color: c.placeholder, fontStyle: 'italic' },
    recentItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    recentTitle: { fontSize: 13, fontWeight: '700', color: c.text },
    recentTime: { fontSize: 11, color: c.placeholder },
    recentBody: { fontSize: 12, color: c.subtext, lineHeight: 17 },
    staleTestBox: {
      borderRadius: 10,
      padding: 12,
      gap: 8,
      marginTop: 4,
    },
  });
