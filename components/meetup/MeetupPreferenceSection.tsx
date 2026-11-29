import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, CircleDashed, Eye, SlidersHorizontal, UserRound, Users, type LucideIcon } from 'lucide-react-native';
import { AsyncView, Badge, Button, Card, SkeletonBox } from '@/components/common';
import { getPreferenceLockReason } from '@/constants/meetup';
import { routes } from '@/constants/routes';
import { useMeetupPreferenceOverview } from '@/hooks/useMeetupPreferenceOverview';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, spacing, type Tone } from '@/theme';
import type { MeetupDetail } from '@/types/meetup';
import type { MeetupPreferenceStatus } from '@/types/preference';

const STATUS_STYLE: Record<MeetupPreferenceStatus, { tone: Tone; icon: LucideIcon }> = {
  set: { tone: 'success', icon: CheckCircle2 },
  profile_default: { tone: 'info', icon: UserRound },
  not_set: { tone: 'warning', icon: CircleDashed },
};

/**
 * FE-09 — section ngắn ở màn chi tiết: mình đã đặt sở thích chưa + số thành viên đã đặt.
 * Không hiển thị sở thích của người khác. Chỉ render cho thành viên đã tham gia (accepted / người tạo).
 */
export function MeetupPreferenceSection({ meetup, myId }: { meetup: MeetupDetail; myId: string | null }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const lockReason = getPreferenceLockReason(meetup, myId);
  const isParticipant = lockReason !== 'not_accepted';
  const acceptedCount = meetup.members.filter((m) => m.status === 'accepted').length;
  const { state, reload } = useMeetupPreferenceOverview(meetup.id, isParticipant, `${acceptedCount}:${meetup.status}`);

  if (!isParticipant) return null;
  const editable = lockReason === null;

  return (
    <Card style={styles.card} testID="meetup-preference-section">
      <View style={styles.header}>
        <SlidersHorizontal size={iconSize.md} color={colors.primary} />
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          {t('meetup.preferences.section_title')}
        </Text>
      </View>

      <AsyncView
        state={state}
        onRetry={reload}
        loading={{ skeleton: <SkeletonBox height={fontSize.xl} width="60%" /> }}
      >
        {({ me, group }) => {
          const status: MeetupPreferenceStatus = me?.status ?? 'not_set';
          const { tone, icon } = STATUS_STYLE[status];
          return (
            <View style={styles.body}>
              <Badge label={t(`meetup.preferences.status.${status}`)} tone={tone} icon={icon} />
              <Text style={[styles.hint, { color: colors.subtext }]}>
                {t(`meetup.preferences.status_hint.${status}`, { count: me?.tagCount ?? 0 })}
              </Text>
              {group && (
                <View style={styles.groupRow}>
                  <Users size={iconSize.sm} color={colors.subtext} />
                  <Text style={[styles.hint, { color: colors.subtext }]} testID="meetup-preference-count">
                    {t('meetup.preferences.group_count', { submitted: group.submittedCount, total: group.totalParticipants })}
                  </Text>
                </View>
              )}
              {group && group.fallbackCount > 0 && (
                <Text style={[styles.hint, { color: colors.subtext }]} testID="meetup-preference-fallback-count">
                  {t('meetup.preferences.group_fallback', { count: group.fallbackCount })}
                </Text>
              )}
            </View>
          );
        }}
      </AsyncView>

      <Button
        label={t(editable ? 'meetup.preferences.open_edit' : 'meetup.preferences.open_view')}
        icon={editable ? SlidersHorizontal : Eye}
        variant={editable ? 'primary' : 'secondary'}
        fullWidth
        onPress={() => router.push(routes.meetupPreferences(meetup.id))}
        testID="meetup-preference-open"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  body: { gap: spacing.sm },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  hint: { fontSize: fontSize.sm, lineHeight: fontSize.sm * 1.4 },
});
