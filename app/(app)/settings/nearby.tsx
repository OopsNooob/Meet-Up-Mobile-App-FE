import { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Switch,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Lock, MapPin, ShieldCheck, Sparkles } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useFriends } from '@/hooks/useFriends';
import { useSocket } from '@/hooks/useSocket';
import { usePrivacyStore } from '@/store/usePrivacyStore';
import { useSinglePress } from '@/hooks/useSinglePress';
import { InlineAlert } from '@/components/common/InlineAlert';
import { NearbySkeleton } from '@/components/common/Skeleton';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { NearbyDetectedModal, NearbyFriendItem } from '@/components/settings/NearbyDetectedModal';
import { routes } from '@/constants/routes';
import { getApiErrorText } from '@/utils/apiError';

interface NearbyDetectedSocketPayload {
  friendId?: string;
  userId?: string;
  peerId?: string;
}

export default function NearbyScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { friendId: detectedFriendId } = useLocalSearchParams<{ friendId?: string }>();
  const { friends: loadedFriends, refresh: refreshFriends } = useFriends();

  const { settings, apiError, fetchPrivacySettings, savePrivacySettingsToServer } =
    usePrivacyStore();
  const { on, off, status: socketStatus } = useSocket();
  const optIn = settings.nearbyFeatureEnabled;
  const [realtimeFriendIds, setRealtimeFriendIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [disableDialogVisible, setDisableDialogVisible] = useState(false);

  const detectedFriendIds = useMemo(() => {
    const ids = new Set<string>(realtimeFriendIds);
    if (detectedFriendId) ids.add(detectedFriendId);
    return Array.from(ids);
  }, [detectedFriendId, realtimeFriendIds]);

  const detectedFriends = useMemo<NearbyFriendItem[]>(() => {
    return detectedFriendIds.map((id) => {
      const matched = loadedFriends.find((item) => item.user.id === id);
      return {
        id,
        name: matched?.user.name ?? `#${id.slice(0, 6)}`,
        avatarUrl: matched?.user.avatarUrl,
        approxDistance: t('fe2.nearby.approx_nearby_label'),
      };
    });
  }, [detectedFriendIds, loadedFriends, t]);

  useEffect(() => {
    let active = true;
    (async () => {
      await fetchPrivacySettings();
      if (active) setIsLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [fetchPrivacySettings]);

  useEffect(() => {
    on<NearbyDetectedSocketPayload>('NearbyDetected.v1', (payload) => {
      const id = payload?.friendId ?? payload?.peerId ?? payload?.userId;
      if (!id) return;
      setRealtimeFriendIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    });
    return () => {
      off('NearbyDetected.v1');
    };
  }, [on, off, socketStatus]);

  const handleRefresh = useSinglePress(async () => {
    setIsRefreshing(true);
    await Promise.all([fetchPrivacySettings(), refreshFriends()]);
    setIsRefreshing(false);
  }, 800);

  const handleCreateMeetup = useSinglePress(() => router.push(routes.meetupCreate), 600);
  const handleOpenDetectedModal = useSinglePress(() => {
    if (detectedFriends.length === 0) return;
    setModalVisible(true);
  }, 400);

  const handleOptInToggle = async (value: boolean) => {
    if (!value) {
      setDisableDialogVisible(true);
    } else {
      await savePrivacySettingsToServer({ nearbyFeatureEnabled: true });
    }
  };

  const apiErrorText = useMemo(
    () => (apiError ? getApiErrorText(t, apiError) : null),
    [apiError, t]
  );

  return (
    <ScrollView
      style={styles.container}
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
      {isLoading ? (
        <NearbySkeleton />
      ) : (
        <>
          {apiError && apiErrorText && (
            <View style={{ gap: 8 }}>
              <InlineAlert
                tone="danger"
                title={apiErrorText.title}
                message={apiErrorText.description}
              />
              <TouchableOpacity
                style={[styles.createBtn, { backgroundColor: colors.primary }]}
                onPress={handleRefresh}
              >
                <Text style={styles.createBtnText}>{t('fe2.common.retry')}</Text>
              </TouchableOpacity>
            </View>
          )}
          <View style={styles.card}>
            <View style={styles.titleRow}>
              <MapPin size={18} color={colors.primary} />
              <Text style={styles.cardTitle}>{t('fe2.nearby.intro_title')}</Text>
            </View>
            <Text style={styles.cardDesc}>{t('fe2.nearby.intro_desc')}</Text>
            <View
              style={[
                styles.privacyWarnRow,
                { backgroundColor: colors.warningLight, borderColor: colors.warning },
              ]}
            >
              <AlertTriangle size={15} color={colors.warning} style={styles.warnIcon} />
              <Text style={[styles.privacyWarnText, { color: colors.text }]}>
                {t('fe2.nearby.intro_privacy_warning')}
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.row}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.label}>{t('fe2.nearby.opt_in_label')}</Text>
                <Text style={styles.sublabel}>{t('fe2.nearby.opt_in_sub')}</Text>
              </View>
              <Switch
                value={optIn}
                onValueChange={handleOptInToggle}
                accessibilityRole="switch"
                accessibilityLabel={t('fe2.nearby.opt_in_label')}
                accessibilityHint={t('fe2.nearby.opt_in_sub')}
                accessibilityState={{ checked: optIn }}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.policyHeader}>
              <ShieldCheck size={16} color={colors.primary} />
              <Text style={styles.label}>{t('fe2.nearby.policy_title')}</Text>
            </View>
            <Text style={styles.policyItem}>• {t('fe2.nearby.policy_radius')}</Text>
            <Text style={styles.policyItem}>• {t('fe2.nearby.policy_mutual')}</Text>
            <Text style={styles.policyItem}>• {t('fe2.nearby.policy_cooldown')}</Text>
            <Text style={styles.policyItem}>• {t('fe2.nearby.policy_privacy')}</Text>
          </View>

          {optIn && detectedFriends.length > 0 && (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.successLight,
                  borderWidth: 1,
                  borderColor: colors.success,
                },
              ]}
            >
              <View style={styles.titleRow}>
                <Sparkles size={16} color={colors.success} />
                <Text style={[styles.label, { color: colors.success, flex: 1 }]}>
                  {t('fe2.nearby.detected_title')}
                </Text>
              </View>
              <Text style={[styles.sublabel, { color: colors.text }]}>
                {t('fe2.nearby.detected_friend_hint', {
                  name: detectedFriends.map((f) => f.name).join(', '),
                })}
              </Text>
              <TouchableOpacity
                style={[styles.createBtn, { backgroundColor: colors.success }]}
                onPress={handleOpenDetectedModal}
              >
                <Text style={styles.createBtnText}>{t('fe2.nearby.create_meetup')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {optIn && detectedFriends.length === 0 && (
            <View style={[styles.card, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.sublabel, { textAlign: 'center', paddingVertical: 8 }]}>
                {t('fe2.nearby.empty_idle_hint')}
              </Text>
            </View>
          )}

          <View style={styles.privacyNoteRow}>
            <Lock size={13} color={colors.placeholder} style={styles.privacyNoteIcon} />
            <Text style={styles.privacyNote}>{t('fe2.nearby.privacy_note')}</Text>
          </View>
        </>
      )}

      {/* Disable Confirmation Dialog */}
      <ConfirmDialog
        visible={disableDialogVisible}
        title={t('fe2.nearby.disable_title')}
        message={t('fe2.nearby.disable_body')}
        confirmLabel={t('fe2.nearby.disable_confirm')}
        cancelLabel={t('fe2.nearby.cancel')}
        tone="danger"
        onConfirm={async () => {
          setDisableDialogVisible(false);
          await savePrivacySettingsToServer({ nearbyFeatureEnabled: false });
        }}
        onCancel={() => setDisableDialogVisible(false)}
      />

      {/* Nearby Friends Detected Modal (Real data only) */}
      <NearbyDetectedModal
        visible={modalVisible && detectedFriends.length > 0}
        onClose={() => setModalVisible(false)}
        friends={detectedFriends}
        onInviteMeetup={() => {
          setModalVisible(false);
          handleCreateMeetup();
        }}
      />
    </ScrollView>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    content: { padding: 16, gap: 12, paddingBottom: 32 },
    card: { backgroundColor: c.surface, borderRadius: 14, padding: 16, gap: 8 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    cardTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: c.text },
    cardDesc: { fontSize: 13, color: c.subtext, lineHeight: 20 },
    privacyWarnRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: 10,
      borderRadius: 10,
      borderWidth: 1,
      marginTop: 2,
    },
    warnIcon: { marginTop: 2 },
    privacyWarnText: { flex: 1, fontSize: 12, lineHeight: 18 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    policyHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    policyItem: { fontSize: 12, color: c.subtext, lineHeight: 18 },
    label: { fontSize: 14, fontWeight: '600', color: c.text },
    sublabel: { fontSize: 12, color: c.placeholder, marginTop: 2 },
    createBtn: { borderRadius: 10, paddingVertical: 11, alignItems: 'center', marginTop: 6 },
    createBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
    privacyNoteRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 12,
    },
    privacyNoteIcon: { marginTop: 2 },
    privacyNote: {
      flexShrink: 1,
      fontSize: 11,
      color: c.placeholder,
      lineHeight: 17,
    },
  });
