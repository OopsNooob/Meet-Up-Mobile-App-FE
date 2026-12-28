import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  Camera,
  CheckCircle2,
  LogOut,
  Mail,
  MapPinOff,
  Pencil,
  XCircle,
} from 'lucide-react-native';
import { Button, Card, ConfirmDialog, InlineAlert, LoadingState, Screen, useToast } from '@/components/common';
import { ChosenPlaceCard } from '@/components/meetup/ChosenPlaceCard';
import { DirectPlacePickerModal } from '@/components/meetup/DirectPlacePickerModal';
import { InvitationResponseActions } from '@/components/meetup/InvitationResponseActions';
import { InviteLinkSection } from '@/components/meetup/InviteLinkSection';
import { MeetupErrorState } from '@/components/meetup/MeetupErrorState';
import { MeetupFeatureLinks } from '@/components/meetup/MeetupFeatureLinks';
import { MeetupInfoCard } from '@/components/meetup/MeetupInfoCard';
import { MeetupMembersSection } from '@/components/meetup/MeetupMembersSection';
import { MeetupPreferenceSection } from '@/components/meetup/MeetupPreferenceSection';
import { MeetupScheduleSection } from '@/components/meetup/MeetupScheduleSection';
import { PostFinalizeLeaveModal } from '@/components/meetup/PostFinalizeLeaveModal';
import { RescheduleSheet } from '@/components/meetup/RescheduleSheet';
import {
  canCancelMeetup,
  canEditMeetup,
  canFinishMeetup,
  canLeaveAfterFinalize,
  canLeaveMeetup,
  getMyMember,
  isMeetupActive,
  isMeetupOrganizer,
  isMeetupScheduleOverdue,
  isFinishTimeReached,
  isPendingInvitation,
} from '@/constants/meetup';
import { routes, type MeetupRouteParams } from '@/constants/routes';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { useMeetupMembers } from '@/hooks/useMeetupMembers';
import { useMeetupRealtime } from '@/hooks/useMeetupRealtime';
import { useMeetupTimePoll, useNow } from '@/hooks/useMeetupTimePoll';
import { useSocket } from '@/hooks/useSocket';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API, type ApiError } from '@/services/apiClient';
import { meetupSchedulingService } from '@/services/meetupSchedulingService';
import { meetupService, toMeetupError } from '@/services/meetupService';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useSchedulingStore } from '@/store/useSchedulingStore';
import { fontSize, fontWeight, spacing } from '@/theme';
import type { MeetupDetail, MeetupSelectedPlaceFormValue } from '@/types/meetup';
import type { MeetupMemberLeaveEvent } from '@/types/scheduling';
import {
  formatMeetupDateTime,
  getMeetupErrorMessage,
  isDirectMeetup,
  isMeetupSchedulePending,
} from '@/utils/meetup';
import { getTimePollPhase } from '@/utils/timePoll';

type ConfirmAction = 'cancel' | 'leave' | 'finish';
const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_LEAVE_NOTICES: MeetupMemberLeaveEvent[] = [];

export default function MeetupDetailScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { meetupId } = useLocalSearchParams<MeetupRouteParams>();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const myName = useAuthStore((s) => s.user?.name ?? null);
  const { state, reload, refresh } = useMeetupDetail(meetupId);
  const [refreshing, setRefreshing] = useState(false);
  // FE-07: hộp xác nhận đang mở (hủy / rời / kết thúc)
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [postFinalizeLeaveVisible, setPostFinalizeLeaveVisible] = useState(false);
  const [rescheduleVisible, setRescheduleVisible] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<ApiError | null>(null);
  const [rescheduleConflict, setRescheduleConflict] = useState(false);
  const [directPickerVisible, setDirectPickerVisible] = useState(false);
  const [finalizeDirectConfirmVisible, setFinalizeDirectConfirmVisible] = useState(false);
  const [isFinalizingDirect, setIsFinalizingDirect] = useState(false);

  const scheduleOverride = useSchedulingStore((s) => s.byMeetupId[meetupId]);
  const hydrateSchedulingState = useSchedulingStore((s) => s.hydrateSchedulingState);
  const leftMemberIds = useMeetupMembershipStore(
    (s) => s.leftMemberIdsByMeetup[meetupId] ?? EMPTY_STRING_ARRAY
  );
  const selfLeftStore = useMeetupMembershipStore((s) =>
    s.selfLeftMeetupIds.some((id) => id.toLowerCase() === meetupId.toLowerCase())
  );
  const leaveNotices = useMeetupMembershipStore(
    (s) => s.leaveNoticesByMeetup[meetupId] ?? EMPTY_LEAVE_NOTICES
  );
  const linkJoinedUserIds = useMeetupMembershipStore(
    (s) => s.linkJoinedUserIdsByMeetup[meetupId] ?? EMPTY_STRING_ARRAY
  );
  const markMeetupSharingActive = useMeetupMembershipStore((s) => s.markMeetupSharingActive);
  const leaveAfterFinalize = useMeetupMembershipStore((s) => s.leaveAfterFinalize);
  const dismissLeaveNotice = useMeetupMembershipStore((s) => s.dismissLeaveNotice);
  const applyMemberLeftRealtime = useMeetupMembershipStore((s) => s.applyMemberLeftRealtime);

  const { status: socketStatus, on, off } = useSocket();
  // FE-30: bình chọn giờ (dữ liệu đã được useMeetupDetail tải & đồng bộ vào useTimePollStore)
  const { poll: timePoll } = useMeetupTimePoll(meetupId, { skipInitialFetch: true });
  const now = useNow(15_000);

  useEffect(() => {
    void hydrateSchedulingState();
  }, [hydrateSchedulingState]);

  const rawMeetup = state.status === 'success' ? state.data : null;

  const meetup = useMemo(() => {
    if (!rawMeetup) return null;
    const overriddenStatus =
      USE_MOCK_API && scheduleOverride?.meetupStatus === 'cancelled'
        ? ('cancelled' as const)
        : rawMeetup.status;
    const overriddenScheduledAt =
      USE_MOCK_API &&
      scheduleOverride &&
      scheduleOverride.rescheduleCount > 0 &&
      scheduleOverride.scheduledAt
        ? scheduleOverride.scheduledAt
        : rawMeetup.scheduledAt;

    if (
      leftMemberIds.length === 0 &&
      overriddenStatus === rawMeetup.status &&
      overriddenScheduledAt === rawMeetup.scheduledAt
    ) {
      return rawMeetup;
    }

    const leftSet = new Set(leftMemberIds);
    return {
      ...rawMeetup,
      status: overriddenStatus,
      scheduledAt: overriddenScheduledAt,
      members: rawMeetup.members.map((m) =>
        leftSet.has(m.userId) ? { ...m, status: 'left' as const } : m
      ),
    };
  }, [rawMeetup, scheduleOverride, leftMemberIds]);

  const { members, organizer } = useMeetupMembers(meetup);
  const selfLeft =
    selfLeftStore || (meetup ? getMyMember(meetup, myId)?.status === 'left' : false);
  const membersRef = useRef(members);
  useEffect(() => {
    membersRef.current = members;
  }, [members]);

  const leavingRef = useRef(false);
  const meetupTitleRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    meetupTitleRef.current = meetup?.title;
  }, [meetup?.title]);

  const exitAfterSelfLeft = useCallback(
    (targetMeetupId: string, title?: string) => {
      if (leavingRef.current) return;
      leavingRef.current = true;
      setPostFinalizeLeaveVisible(false);
      toast.show(
        title
          ? t('meetup.leave_after_finalize.left_toast', { title })
          : t('meetup.leave_after_finalize.left_banner_title'),
        { tone: 'success' }
      );
      router.replace(routes.tabMeetups);
      useMeetupStore.getState().removeMeetup(targetMeetupId);
    },
    [toast, t]
  );

  useEffect(() => {
    if (!meetup || meetup.status !== 'selected' || !myId) return;
    const member = getMyMember(meetup, myId);
    if ((isMeetupOrganizer(meetup, myId) || member?.status === 'accepted') && !selfLeft) {
      markMeetupSharingActive(meetup.id);
    }
  }, [meetup, myId, selfLeft, markMeetupSharingActive]);

  useEffect(() => {
    if (!meetupId || socketStatus !== 'connected') return;
    const handleMemberChanged = (payload: {
      meetupId?: string;
      userId?: string;
      membershipStatus?: string;
      displayName?: string;
      status?: string;
      action?: string;
      changeType?: string;
    }) => {
      if (payload?.meetupId && payload.meetupId.toLowerCase() !== meetupId.toLowerCase()) return;
      const nextStatus = (
        payload?.membershipStatus ??
        payload?.status ??
        payload?.action ??
        payload?.changeType
      )?.toLowerCase();

      if (payload?.userId && nextStatus === 'left') {
        const isSelf = Boolean(myId && payload.userId.toLowerCase() === myId.toLowerCase());
        if (isSelf) {
          useMeetupMembershipStore.getState().markSelfLeftMeetup(meetupId);
          exitAfterSelfLeft(meetupId, meetupTitleRef.current);
          return;
        }
        const matchedMember = membersRef.current.find(
          (m) => m.member.userId.toLowerCase() === payload.userId?.toLowerCase()
        );
        const displayName =
          payload.displayName ?? matchedMember?.user.name ?? t('meetup.member_unknown');
        applyMemberLeftRealtime(meetupId, payload.userId, displayName, true, {
          hideOnFriendMap: USE_MOCK_API,
        });
        toast.show(t('meetup.leave_after_finalize.member_left_toast', { name: displayName }), {
          tone: 'info',
        });
        if (!leavingRef.current) void refresh();
        return;
      }

      if (!leavingRef.current) void refresh();
    };

    on('MeetupMemberChanged', handleMemberChanged);
    on('MeetupMemberChanged.v1', handleMemberChanged);
    return () => {
      off('MeetupMemberChanged');
      off('MeetupMemberChanged.v1');
    };
  }, [
    meetupId,
    socketStatus,
    myId,
    on,
    off,
    applyMemberLeftRealtime,
    toast,
    t,
    refresh,
    exitAfterSelfLeft,
  ]);

  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      const hasLeft = useMeetupMembershipStore
        .getState()
        .selfLeftMeetupIds.some((id) => id.toLowerCase() === meetupId.toLowerCase());
      if (focusedOnce.current && !leavingRef.current && !hasLeft) {
        void refresh();
      }
      focusedOnce.current = true;
    }, [meetupId, refresh]),
  );

  useMeetupRealtime(meetupId, () => {
    const hasLeft = useMeetupMembershipStore
      .getState()
      .selfLeftMeetupIds.some((id) => id.toLowerCase() === meetupId.toLowerCase());
    if (leavingRef.current || hasLeft) return;
    void refresh();
  });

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
    leavingRef.current = true;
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
    leavingRef.current = true;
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
    leavingRef.current = true;
    setConfirm(null);
    toast.show(t('meetup.toast.finished'), { tone: 'success' });
  };

  const handleOpenPostFinalizeLeave = useSinglePress(() => {
    setPostFinalizeLeaveVisible(true);
  }, 450);

  const handleOpenReschedule = useSinglePress(() => {
    setRescheduleError(null);
    setRescheduleConflict(false);
    setRescheduleVisible(true);
  }, 450);

  const handleConfirmReschedule = async ({
    newScheduledAtIso,
    invitationDeadlineAt,
    voteDeadlineAt,
  }: {
    newScheduledAtIso: string;
    invitationDeadlineAt?: string;
    voteDeadlineAt?: string | null;
    simulateSaveError: boolean;
    simulateVoteDeadlineConflict: boolean;
  }) => {
    if (!meetup || rescheduling) return;
    setRescheduling(true);
    setRescheduleError(null);
    setRescheduleConflict(false);
    try {
      const dto = await meetupSchedulingService.changeSchedule(meetup.id, {
        expectedScheduleRevision: meetup.scheduleRevision ?? 0,
        scheduledAt: newScheduledAtIso,
        ...(invitationDeadlineAt ? { invitationDeadlineAt } : {}),
        ...(meetup.placeSelectionMode !== 'DIRECT' && voteDeadlineAt !== undefined
          ? { voteDeadlineAt }
          : {}),
      });
      const updatedDetail = await meetupService.get(dto.id).catch(() => null);
      if (updatedDetail) {
        useMeetupStore.getState().setDetail(updatedDetail);
      } else {
        void refresh();
      }
      useSchedulingStore
        .getState()
        .setTimeSelection(meetup.id, false, updatedDetail?.scheduledAt ?? newScheduledAtIso);
      setRescheduleVisible(false);
      toast.show(t('scheduling.toast.time_saved'), { tone: 'success' });
    } catch (err) {
      const apiErr = err as ApiError;
      setRescheduleError(apiErr);
      if (apiErr.serverCode === 'MEETUP_TIME_DEADLINE_CONFLICT') {
        setRescheduleConflict(true);
      }
      if (apiErr.serverCode === 'MEETUP_SCHEDULE_REVISION_MISMATCH') {
        void refresh();
      }
    } finally {
      setRescheduling(false);
    }
  };

  const handleSelectDirectPlace = useCallback(
    async (picked: MeetupSelectedPlaceFormValue) => {
      if (!meetup) return;
      try {
        const updated = await meetupService.changeSelectedPlace(meetup.id, {
          provider: 'GOOGLE_PLACES',
          placeId: picked.placeId,
        });
        useMeetupStore.getState().setDetail(updated);
        toast.show(t('meetup.detail.direct_place_updated_toast'), { tone: 'success' });
      } catch (err) {
        toast.show(getMeetupErrorMessage(t, err), { tone: 'danger' });
      }
    },
    [meetup, toast, t],
  );

  const handleConfirmFinalizeDirect = useCallback(async () => {
    if (!meetup || isFinalizingDirect) return;
    setIsFinalizingDirect(true);
    try {
      const updated = await meetupService.finalizeDirect(meetup.id);
      useMeetupStore.getState().setDetail(updated);
      setFinalizeDirectConfirmVisible(false);
      toast.show(t('meetup.detail.direct_finalized_toast'), { tone: 'success' });
    } catch (err) {
      const error = toMeetupError(err);
      if (error.meetupCode === 'not_editable') void refresh();
      toast.show(getMeetupErrorMessage(t, error), { tone: 'danger' });
      setFinalizeDirectConfirmVisible(false);
    } finally {
      setIsFinalizingDirect(false);
    }
  }, [meetup, isFinalizingDirect, refresh, toast, t]);

  const handleSubmitPostFinalizeLeave = useCallback(
    async ({ simulateError }: { simulateError: boolean }) => {
      if (!meetup || !myId) {
        return { ok: false, errorMessageKey: 'meetup.leave_after_finalize.error_message' };
      }
      const res = await leaveAfterFinalize(meetup.id, myId, myName ?? t('fe2.common.you'), {
        simulateError,
        tryServerLeave: () => meetupService.leave(meetup.id),
        hideOnFriendMap: USE_MOCK_API,
      });
      if (res.ok) {
        exitAfterSelfLeft(meetup.id, meetup.title);
      }
      return res;
    },
    [meetup, myId, myName, leaveAfterFinalize, t, exitAfterSelfLeft]
  );

  const handleDismissLeaveNotice = useCallback(
    (eventId: string) => {
      if (!meetup) return;
      dismissLeaveNotice(meetup.id, eventId);
    },
    [meetup, dismissLeaveNotice]
  );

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
  const isDirect = isDirectMeetup(meetup);
  const canEdit = canEditMeetup(meetup, myId, now);
  const canCancel = canCancelMeetup(meetup, myId);
  const canLeave = canLeaveMeetup(meetup, myId);
  const canLeavePostFinalize = canLeaveAfterFinalize(meetup, myId) && !selfLeft;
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
  // FE-14: đã chốt/kết thúc → dẫn đường + lưu yêu thích (chú ý giữ địa điểm hiển thị ngay cả khi đã rời sau chốt)
  const timePollPhase = timePoll ? getTimePollPhase(timePoll, now) : null;
  const timeSelecting = timePoll
    ? timePollPhase === 'voting' || timePollPhase === 'awaiting_host'
    : isMeetupSchedulePending(meetup);
  const isOverdue = !timeSelecting && isMeetupScheduleOverdue(meetup, now);
  const canRescheduleOverdue =
    isOrganizer && isOverdue && (meetup.status === 'inviting' || meetup.status === 'choosing');
  const canManageDirectPlace =
    isDirect &&
    isOrganizer &&
    active &&
    meetup.status !== 'selected' &&
    meetup.status !== 'cancelled' &&
    meetup.status !== 'finished';
  const canFinalizeDirect =
    canManageDirectPlace && !timeSelecting && Boolean(meetup.scheduledAt);
  const showChosenPlace =
    ((meetup.status === 'selected' || meetup.status === 'finished') ||
      (isDirect && Boolean(meetup.selectedPlace?.placeId))) &&
    (isOrganizer || myStatus === 'accepted' || selfLeft);

  return (
    <Screen
      scroll
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      footer={
        canEdit || canRescheduleOverdue || canCancel || canLeave || canLeavePostFinalize || canFinish ? (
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
            {canLeavePostFinalize && (
              <Button
                label={t('meetup.leave_after_finalize.action_btn')}
                icon={LogOut}
                variant="danger"
                style={styles.flex}
                onPress={handleOpenPostFinalizeLeave}
                testID="meetup-leave-after-finalize"
              />
            )}
            {canRescheduleOverdue && !canEdit && (
              <Button
                label={t('scheduling.actions.change_time')}
                icon={CalendarClock}
                variant="primary"
                style={styles.flex}
                onPress={handleOpenReschedule}
                testID="meetup-overdue-reschedule"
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
      <StatusBanner meetup={meetup} isOrganizer={isOrganizer} isOverdue={isOverdue} />

      {selfLeft && (
        <InlineAlert
          tone="info"
          icon={MapPinOff}
          title={t('meetup.leave_after_finalize.left_banner_title')}
          message={t('meetup.leave_after_finalize.left_message')}
        />
      )}

      {/* BUG-016: meetup đã hủy/kết thúc → banner trạng thái đã báo, không gợi ý "Chấp nhận để…" nữa */}
      {invitedPending && meetup.status !== 'cancelled' && meetup.status !== 'finished' && (
        <InvitationPanel meetup={meetup} organizerName={organizerName} />
      )}
      {!isOrganizer && myStatus === 'declined' && (
        <InlineAlert tone="info" icon={XCircle} title={t('meetup.invitation.declined_title')} message={t('meetup.invitation.declined_message')} />
      )}

      {showChosenPlace && (
        <ChosenPlaceCard
          meetup={meetup}
          onChangePlace={canManageDirectPlace ? () => setDirectPickerVisible(true) : undefined}
          onFinalizeDirect={
            canManageDirectPlace
              ? () => {
                  if (!canFinalizeDirect) {
                    toast.show(t('meetup.detail.finalize_direct_need_time'), { tone: 'warning' });
                    return;
                  }
                  setFinalizeDirectConfirmVisible(true);
                }
              : undefined
          }
          isFinalizingDirect={isFinalizingDirect}
          canFinalizeDirect={canFinalizeDirect}
        />
      )}

      {timePoll && (
        <MeetupScheduleSection
          meetupId={meetup.id}
          poll={timePoll}
          scheduledAt={meetup.scheduledAt}
          myId={myId}
          isOrganizer={isOrganizer}
          canParticipate={isOrganizer || myStatus === 'accepted'}
          active={active}
          now={now}
        />
      )}

      <MeetupInfoCard
        meetup={meetup}
        organizer={organizer ?? { id: meetup.organizerId, name: organizerName }}
        isOrganizerMe={isOrganizer}
        scheduleText={timeSelecting ? t(`time_poll.phase.${timePollPhase}`) : undefined}
      />

      <MeetupMembersSection
        members={members}
        meetupStatus={meetup.status}
        leaveNotices={leaveNotices}
        linkJoinedUserIds={linkJoinedUserIds}
        onDismissLeaveNotice={handleDismissLeaveNotice}
      />

      {!isDirect && <MeetupPreferenceSection meetup={meetup} myId={myId} />}

      {showInviteLink && <InviteLinkSection meetup={meetup} />}

      {showFeatures && (
        <MeetupFeatureLinks
          meetupId={meetup.id}
          meetupStatus={meetup.status}
          placeSelectionMode={meetup.placeSelectionMode}
        />
      )}
      {/* FE-34: meetup đã kết thúc vẫn mở lại được album cho thành viên */}
      {!active && meetup.status === 'finished' && (isOrganizer || myStatus === 'accepted') && (
        <Button
          label={t('screens.meetup_moments')}
          icon={Camera}
          variant="secondary"
          fullWidth
          onPress={() => router.push(routes.meetupMoments(meetup.id))}
          testID="meetup-open-moments"
        />
      )}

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
      <PostFinalizeLeaveModal
        visible={postFinalizeLeaveVisible}
        meetupTitle={meetup.title}
        onClose={() => setPostFinalizeLeaveVisible(false)}
        onSubmitLeave={handleSubmitPostFinalizeLeave}
      />
      <RescheduleSheet
        visible={rescheduleVisible}
        placeSelectionMode={meetup.placeSelectionMode}
        currentScheduledAt={meetup.scheduledAt}
        currentVoteDeadlineAt={meetup.voteDeadlineAt}
        currentInvitationDeadlineAt={meetup.invitationDeadlineAt}
        hasExistingOrRunningRun={Boolean(meetup.latestRunId)}
        showSimulationTools={false}
        deadlineConflict={rescheduleConflict}
        serverError={rescheduleError}
        isSaving={rescheduling}
        onClose={() => setRescheduleVisible(false)}
        onConfirmSave={handleConfirmReschedule}
      />
      <DirectPlacePickerModal
        visible={directPickerVisible}
        initialSelectedPlace={
          meetup.selectedPlace?.placeId
            ? {
                provider: 'GOOGLE_PLACES',
                placeId: meetup.selectedPlace.placeId,
                name: meetup.selectedPlace.name,
              }
            : null
        }
        onClose={() => setDirectPickerVisible(false)}
        onSelect={handleSelectDirectPlace}
      />
      <ConfirmDialog
        visible={finalizeDirectConfirmVisible}
        title={t('meetup.detail.finalize_direct_confirm_title', {
          name: meetup.selectedPlace?.name || t('history.direct_place_fallback'),
        })}
        message={t('meetup.detail.finalize_direct_confirm_message')}
        confirmLabel={t('meetup.detail.finalize_direct_btn')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setFinalizeDirectConfirmVisible(false)}
        onConfirm={handleConfirmFinalizeDirect}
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

function StatusBanner({
  meetup,
  isOrganizer,
  isOverdue,
}: {
  meetup: MeetupDetail;
  isOrganizer: boolean;
  isOverdue: boolean;
}) {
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
      if (isOverdue) {
        return (
          <InlineAlert
            tone="warning"
            icon={AlertTriangle}
            title={t('meetup.overdue.banner_title')}
            message={
              isOrganizer
                ? meetup.placeSelectionMode === 'DIRECT'
                  ? t('meetup.overdue.banner_organizer_direct')
                  : t('meetup.overdue.banner_organizer')
                : t('meetup.overdue.banner_member')
            }
          />
        );
      }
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
