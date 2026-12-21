import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Clock, Link2Off, LogIn, ShieldCheck } from 'lucide-react-native';
import { Button, Card, ErrorState, InlineAlert, LoadingState, Screen, useToast } from '@/components/common';
import { routes, type MeetupInviteRouteParams } from '@/constants/routes';
import { useTheme } from '@/hooks/useTheme';
import { getInviteErrorKind, getInviteErrorText, meetupInviteService, type InviteErrorKind } from '@/services/meetupInviteService';
import { useMeetupStore } from '@/store/useMeetupStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { MeetupInvitePreviewResponse } from '@/types/api';
import { toAppError } from '@/types/async';
import { normalizeApiError } from '@/utils/apiError';
import { formatMeetupDateTime } from '@/utils/meetup';

type PreviewState =
  | { status: 'loading' }
  | { status: 'error'; kind: InviteErrorKind; title: string; description: string; raw: unknown }
  | { status: 'success'; data: MeetupInvitePreviewResponse };

/**
 * FE-28 — mở link mời meetup (deep link `mobile://invite/<token>`).
 * - Preview tối thiểu: tiêu đề + giờ hẹn + hạn link (KHÔNG có thành viên/vị trí).
 * - "Tham gia" gửi đúng 1 lần (khóa nút + cờ in-flight); backend idempotent (`alreadyMember`).
 * - Báo rõ: link hết hạn / bị thu hồi / meetup đã hủy hoặc đã chốt / thao tác quá nhanh.
 * - Token không bao giờ được log hay hiển thị.
 */
export default function MeetupInviteScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { token } = useLocalSearchParams<MeetupInviteRouteParams>();
  const [preview, setPreview] = useState<PreviewState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [acceptError, setAcceptError] = useState<{ kind: InviteErrorKind; title: string; description: string } | null>(null);
  const [openedAt] = useState(() => Date.now());
  const accepting = useRef(false);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let active = true;
    if (!token) return;
    meetupInviteService
      .preview(token)
      .then((data) => active && setPreview({ status: 'success', data }))
      .catch((err: unknown) => {
        if (!active) return;
        setPreview({ status: 'error', kind: getInviteErrorKind(err), ...getInviteErrorText(t, err), raw: err });
      });
    return () => {
      active = false;
    };
  }, [token, attempt, t]);

  const retry = () => {
    setPreview({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  const leave = () => (router.canGoBack() ? router.back() : router.replace(routes.tabMeetups));

  const accept = async () => {
    if (!token || accepting.current) return;
    accepting.current = true;
    setJoining(true);
    setAcceptError(null);
    try {
      const result = await meetupInviteService.accept(token);
      toast.show(t(result.alreadyMember ? 'invite.toast_already_member' : 'invite.toast_joined'), { tone: 'success' });
      void useMeetupStore.getState().loadMine();
      router.replace(routes.meetupDetail(result.meetupId));
    } catch (err) {
      setAcceptError({ kind: getInviteErrorKind(err), ...getInviteErrorText(t, err) });
      accepting.current = false;
      setJoining(false);
    }
  };

  if (!token) {
    return (
      <Screen>
        <InvalidLink onBack={leave} />
      </Screen>
    );
  }

  if (preview.status === 'loading') {
    return (
      <Screen>
        <LoadingState message={t('invite.loading')} />
      </Screen>
    );
  }

  if (preview.status === 'error') {
    if (
      preview.kind === 'link_invalid' ||
      preview.kind === 'meetup_cancelled' ||
      preview.kind === 'meetup_finalized' ||
      preview.kind === 'meetup_closed'
    ) {
      return (
        <Screen>
          <InvalidLink title={preview.title} description={preview.description} onBack={leave} />
        </Screen>
      );
    }
    return (
      <Screen>
        <ErrorState error={toAppError(normalizeApiError(preview.raw))} title={preview.title} message={preview.description} onRetry={retry} />
      </Screen>
    );
  }

  const { data } = preview;
  const expired = new Date(data.expiresAt).getTime() <= openedAt;
  const blocked =
    expired ||
    acceptError?.kind === 'link_invalid' ||
    acceptError?.kind === 'meetup_cancelled' ||
    acceptError?.kind === 'meetup_finalized' ||
    acceptError?.kind === 'meetup_closed';

  return (
    <Screen
      scroll
      footer={
        <View style={styles.footer}>
          <Button label={t('invite.later')} variant="ghost" style={styles.flex} onPress={leave} disabled={joining} />
          <Button
            label={t('invite.join')}
            icon={LogIn}
            style={styles.flex}
            disabled={blocked}
            loading={joining}
            onPress={accept}
            testID="invite-accept"
          />
        </View>
      }
    >
      <Card style={styles.card}>
        <Text style={[styles.kicker, { color: colors.subtext }]}>{t('invite.preview_kicker')}</Text>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {data.title}
        </Text>
        <View style={styles.row}>
          <CalendarClock size={iconSize.sm} color={colors.subtext} />
          <Text style={{ color: colors.text }}>
            {data.timeSelection?.status === 'selecting' ||
            data.scheduleStatus === 'PENDING' ||
            !data.scheduledAt
              ? t('time_poll.phase.voting')
              : formatMeetupDateTime(data.scheduledAt, i18n.language)}
          </Text>
        </View>
        {data.timeSelection?.status === 'selecting' && (
          <Text style={[styles.note, { color: colors.subtext }]}>
            {t(
              new Date(data.timeSelection.voteDeadlineAt).getTime() > openedAt
                ? 'time_poll.invite.selecting_until'
                : 'time_poll.invite.selecting_closed',
              { time: formatMeetupDateTime(data.timeSelection.voteDeadlineAt, i18n.language) },
            )}
          </Text>
        )}
        <View style={styles.row}>
          <Clock size={iconSize.sm} color={expired ? colors.danger : colors.subtext} />
          <Text style={{ color: expired ? colors.danger : colors.subtext }}>
            {t(expired ? 'invite.link_expired_at' : 'invite.link_valid_until', {
              time: formatMeetupDateTime(data.expiresAt, i18n.language),
            })}
          </Text>
        </View>
      </Card>

      <InlineAlert tone="info" icon={ShieldCheck} title={t('invite.privacy_title')} message={t('invite.privacy_message')} />

      {expired && (
        <InlineAlert tone="warning" title={t('invite.errors.link_invalid_title')} message={t('invite.errors.link_invalid_message')} />
      )}
      {acceptError && <InlineAlert tone="danger" title={acceptError.title} message={acceptError.description} />}
    </Screen>
  );
}

function InvalidLink({ title, description, onBack }: { title?: string; description?: string; onBack: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={styles.center}>
      <Link2Off size={iconSize.xl} color={colors.warning} />
      <Text style={[styles.centerTitle, { color: colors.text }]}>{title ?? t('invite.errors.link_invalid_title')}</Text>
      <Text style={[styles.centerText, { color: colors.subtext }]}>{description ?? t('invite.errors.link_invalid_message')}</Text>
      <Button label={t('invite.back')} variant="secondary" onPress={onBack} style={styles.centerAction} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  kicker: { fontSize: fontSize.xs, fontWeight: fontWeight.semibold, textTransform: 'uppercase' },
  title: { fontSize: fontSize.xl, fontWeight: fontWeight.bold },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  note: { fontSize: fontSize.sm },
  footer: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  centerTitle: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold, textAlign: 'center' },
  centerText: { fontSize: fontSize.sm, textAlign: 'center', lineHeight: fontSize.sm * 1.5 },
  centerAction: { marginTop: spacing.md, alignSelf: 'center' },
});
