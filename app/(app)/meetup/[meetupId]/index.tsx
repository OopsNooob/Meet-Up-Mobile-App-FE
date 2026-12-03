import { useCallback, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ban, CheckCircle2, LogOut, Mail, Pencil, XCircle } from 'lucide-react-native';
import { Button, Card, ConfirmDialog, InlineAlert, LoadingState, Screen, useToast } from '@/components/common';
import { ChosenPlaceCard } from '@/components/meetup/ChosenPlaceCard';
import { InvitationResponseActions } from '@/components/meetup/InvitationResponseActions';
import { InviteLinkSection } from '@/components/meetup/InviteLinkSection';
import { MeetupErrorState } from '@/components/meetup/MeetupErrorState';
import { MeetupFeatureLinks } from '@/components/meetup/MeetupFeatureLinks';
import { MeetupInfoCard } from '@/components/meetup/MeetupInfoCard';
import { MeetupMembersSection } from '@/components/meetup/MeetupMembersSection';
import { MeetupPreferenceSection } from '@/components/meetup/MeetupPreferenceSection';
import {
  canCancelMeetup,
  canEditMeetup,
  canFinishMeetup,
  canLeaveMeetup,
  getMyMember,
  isMeetupActive,
  isMeetupOrganizer,
  isFinishTimeReached,
  isPendingInvitation,
} from '@/constants/meetup';
import { routes, type MeetupRouteParams } from '@/constants/routes';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { useMeetupMembers } from '@/hooks/useMeetupMembers';
import { useMeetupRealtime } from '@/hooks/useMeetupRealtime';
import { useTheme } from '@/hooks/useTheme';
import { meetupService, toMeetupError } from '@/services/meetupService';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { fontSize, fontWeight, spacing } from '@/theme';
import type { MeetupDetail } from '@/types/meetup';
import { formatMeetupDateTime, getMeetupErrorMessage } from '@/utils/meetup';

type ConfirmAction = 'cancel' | 'leave' | 'finish';

export default function MeetupDetailScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { meetupId } = useLocalSearchParams<MeetupRouteParams>();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const { state, reload, refresh } = useMeetupDetail(meetupId);
  const [refreshing, setRefreshing] = useState(false);
  // FE-07: hộp xác nhận đang mở (hủy / rời / kết thúc)
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);

  const meetup = state.status === 'success' ? state.data : null;
  const { members, organizer } = useMeetupMembers(meetup);

  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) void refresh();
      focusedOnce.current = true;
    }, [refresh]),
  );

  useMeetupRealtime(meetupId, () => void refresh());

  const onRefresh = async () => {
    setRefreshing(true);
    const error = await refresh();
    setRefreshing(false);
    if (error) toast.show(getMeetupErrorMessage(t, error), { tone: 'danger' });
  };

  const handleCancel = async () => {
    if (!meetup) return;
    try {
      await meetupService.cancel(meetup.id);
    } catch (err) {
      const error = toMeetupError(err);
      if (error.meetupCode === 'not_editable') void refresh();
      throw { code: 'unknown', message: getMeetupErrorMessage(t, error) };
    }
    setConfirm(null);
    toast.show(t('meetup.toast.cancelled'), { tone: 'success' });
    void refresh();
  };

  /** FE-07: rời xong BE không cho mình xem meetup nữa (GET → 404) → thoát màn rồi mới xóa khỏi store */
  const handleLeave = async () => {
    if (!meetup) return;
    try {
      await meetupService.leave(meetup.id);
    } catch (err) {
      const error = toMeetupError(err);
      if (error.meetupCode === 'leave_unavailable') void refresh();
      throw { code: 'unknown', message: getMeetupErrorMessage(t, error) };
    }
    setConfirm(null);
    toast.show(t('meetup.toast.left', { title: meetup.title }), { tone: 'success' });
    if (router.canGoBack()) router.back();
    else router.replace(routes.tabMeetups);
    useMeetupStore.getState().removeMeetup(meetup.id);
  };

  const handleFinish = async () => {
    if (!meetup) return;
    let detail: MeetupDetail;
    try {
      detail = await meetupService.finish(meetup.id);
    } catch (err) {
      const error = toMeetupError(err);
      if (error.meetupCode === 'finish_unavailable') void refresh();
      throw { code: 'unknown', message: getMeetupErrorMessage(t, error) };
    }
    useMeetupStore.getState().setDetail(detail);
    setConfirm(null);
    toast.show(t('meetup.toast.finished'), { tone: 'success' });
  };

  if (state.status === 'loading') {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (state.status !== 'success' || !meetup) {
    return (
      <Screen>
        <MeetupErrorState error={state.status === 'error' ? state.error : undefined} onRetry={reload} />
      </Screen>
    );
  }

  const isOrganizer = isMeetupOrganizer(meetup, myId);
  const canEdit = canEditMeetup(meetup, myId);
  const canCancel = canCancelMeetup(meetup, myId);
  const canLeave = canLeaveMeetup(meetup, myId);
  const canFinish = canFinishMeetup(meetup, myId);
  // BE từ chối kết thúc trước giờ hẹn → khóa nút + giải thích (kéo để làm mới khi đã tới giờ)
  const finishReady = canFinish && isFinishTimeReached(meetup);
  const active = isMeetupActive(meetup.status);
  const myStatus = getMyMember(meetup, myId)?.status;
  const invitedPending = isPendingInvitation(meetup, myId);
  const organizerName = organizer?.name ?? t('meetup.member_unknown');
  const showFeatures = active && (isOrganizer || myStatus === 'accepted');
  // FE-28: chỉ người tạo, khi meetup còn nhận thành viên
  const showInviteLink = isOrganizer && (meetup.status === 'inviting' || meetup.status === 'choosing');
  // FE-14: đã chốt/kết thúc → dẫn đường + lưu yêu thích (thành viên đã tham gia)
  const showChosenPlace =
    (meetup.status === 'selected' || meetup.status === 'finished') && (isOrganizer || myStatus === 'accepted');

  return (
    <Screen
      scroll
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      footer={
        canEdit || canCancel || canLeave || canFinish ? (
          <View style={styles.footerColumn}>
            {canFinish && !finishReady && (
              <Text style={[styles.footerHint, { color: colors.subtext }]} testID="meetup-finish-hint">
                {t('meetup.finish_hint', { time: formatMeetupDateTime(meetup.scheduledAt, i18n.language) })}
              </Text>
            )}
            <View style={styles.footer}>
            {canFinish && (
              <Button
                label={t('meetup.action.finish')}
                icon={CheckCircle2}
                style={styles.flex}
                disabled={!finishReady}
                onPress={() => setConfirm('finish')}
                testID="meetup-finish"
              />
            )}
            {canLeave && (
              <Button
                label={t('meetup.action.leave')}
                icon={LogOut}
                variant="danger"
                style={styles.flex}
                onPress={() => setConfirm('leave')}
                testID="meetup-leave"
              />
            )}
            {canEdit && (
              <Button
                label={t('meetup.action.edit')}
                icon={Pencil}
                variant="secondary"
                style={styles.flex}
                onPress={() => router.push(routes.meetupEdit(meetup.id))}
                testID="meetup-edit"
              />
            )}
            {canCancel && (
              <Button
                label={t('meetup.action.cancel')}
                icon={Ban}
                variant="danger"
                style={styles.flex}
                onPress={() => setConfirm('cancel')}
                testID="meetup-cancel"
              />
            )}
            </View>
          </View>
        ) : undefined
      }
    >
      <StatusBanner meetup={meetup} isOrganizer={isOrganizer} />

      {invitedPending && <InvitationPanel meetup={meetup} organizerName={organizerName} />}
      {!isOrganizer && myStatus === 'declined' && (
        <InlineAlert tone="info" icon={XCircle} title={t('meetup.invitation.declined_title')} message={t('meetup.invitation.declined_message')} />
      )}

      {showChosenPlace && <ChosenPlaceCard meetup={meetup} />}

      <MeetupInfoCard meetup={meetup} organizer={organizer ?? { id: meetup.organizerId, name: organizerName }} isOrganizerMe={isOrganizer} />

      <MeetupMembersSection members={members} />

      <MeetupPreferenceSection meetup={meetup} myId={myId} />

      {showInviteLink && <InviteLinkSection meetup={meetup} />}

      {showFeatures && <MeetupFeatureLinks meetupId={meetup.id} />}

      <ConfirmDialog
        visible={confirm === 'cancel'}
        title={t('meetup.cancel_confirm.title')}
        message={t('meetup.cancel_confirm.message', { title: meetup.title })}
        confirmLabel={t('meetup.cancel_confirm.confirm')}
        cancelLabel={t('meetup.cancel_confirm.keep')}
        tone="danger"
        onCancel={() => setConfirm(null)}
        onConfirm={handleCancel}
      />
      <ConfirmDialog
        visible={confirm === 'leave'}
        title={t('meetup.leave_confirm.title')}
        message={t('meetup.leave_confirm.message', { title: meetup.title })}
        confirmLabel={t('meetup.leave_confirm.confirm')}
        cancelLabel={t('meetup.leave_confirm.keep')}
        tone="danger"
        onCancel={() => setConfirm(null)}
        onConfirm={handleLeave}
      />
      <ConfirmDialog
        visible={confirm === 'finish'}
        title={t('meetup.finish_confirm.title')}
        message={t('meetup.finish_confirm.message', { title: meetup.title })}
        confirmLabel={t('meetup.finish_confirm.confirm')}
        cancelLabel={t('meetup.finish_confirm.keep')}
        onCancel={() => setConfirm(null)}
        onConfirm={handleFinish}
      />
    </Screen>
  );
}

function InvitationPanel({ meetup, organizerName }: { meetup: MeetupDetail; organizerName: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Card style={styles.invitation} testID="meetup-invitation-panel">
      <View style={styles.invitationHeader}>
        <Mail size={fontSize.lg} color={colors.primary} />
        <Text style={[styles.invitationTitle, { color: colors.text }]} accessibilityRole="header">
          {t('meetup.invitation.detail_title')}
        </Text>
      </View>
      <Text style={{ color: colors.subtext, fontSize: fontSize.sm }}>
        {t('meetup.invitation.detail_message', { name: organizerName })}
      </Text>
      <InvitationResponseActions meetup={meetup} size="md" />
    </Card>
  );
}

function StatusBanner({ meetup, isOrganizer }: { meetup: MeetupDetail; isOrganizer: boolean }) {
  const { t, i18n } = useTranslation();
  switch (meetup.status) {
    case 'cancelled':
      return (
        <InlineAlert
          tone="danger"
          icon={Ban}
          title={t('meetup.banner.cancelled_title')}
          message={
            meetup.cancelledAt
              ? t('meetup.banner.cancelled_at', { time: formatMeetupDateTime(meetup.cancelledAt, i18n.language) })
              : t('meetup.banner.cancelled_message')
          }
        />
      );
    case 'selected':
      return (
        <InlineAlert
          tone="success"
          title={t('meetup.banner.selected_title')}
          message={isOrganizer ? t('meetup.banner.selected_organizer') : t('meetup.banner.selected_message')}
        />
      );
    case 'finished':
      return <InlineAlert tone="info" title={t('meetup.banner.finished_title')} message={t('meetup.banner.finished_message')} />;
    default:
      return null;
  }
}

const styles = StyleSheet.create({
  footerColumn: { gap: spacing.sm },
  footerHint: { fontSize: fontSize.sm, textAlign: 'center' },
  footer: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  invitation: { gap: spacing.sm },
  invitationHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  invitationTitle: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
});
