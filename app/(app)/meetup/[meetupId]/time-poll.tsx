import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CalendarCheck, CheckCircle2, Clock, Globe2, Save, Search, Wrench, XCircle } from 'lucide-react-native';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  Screen,
  useToast,
} from '@/components/common';
import { MeetupErrorState } from '@/components/meetup/MeetupErrorState';
import { TimePollPhaseBadge } from '@/components/meetup/MeetupScheduleSection';
import { TimeOptionRow } from '@/components/meetup/TimeOptionRow';
import { DEFAULT_MEETUP_RADIUS_M, getMyMember, isMeetupActive, isMeetupOrganizer } from '@/constants/meetup';
import { routes, type MeetupRouteParams } from '@/constants/routes';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { useMeetupTimePoll, useNow } from '@/hooks/useMeetupTimePoll';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { meetupService, getActiveInviteeIds } from '@/services/meetupService';
import { meetupTimePollService } from '@/services/meetupTimePollService';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { useTimePollStore } from '@/store/useTimePollStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { MeetupDetail } from '@/types/meetup';
import type { MeetupTimePoll } from '@/types/timePoll';
import { formatMeetupDate, formatMeetupDateTime } from '@/utils/meetup';
import {
  canShowVoteCounts,
  formatOptionLabel,
  formatTimezoneLabel,
  getFinalizedOption,
  getMyOptionIds,
  getResponderCount,
  getTimePollErrorMessage,
  getTimePollPhase,
  getVoteCount,
  isOptionInPast,
  isTimePollError,
  optionsSpanMultipleDays,
  resolveTimePollDeadlineAdjustments,
} from '@/utils/timePoll';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const STALE_REFRESH_CODES = new Set([
  'time_poll_closed',
  'time_poll_finalized',
  'time_option_past',
  'round_mismatch',
  'deadline_conflict',
  'close_early_unavailable',
]);

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * FE-30 — Bình chọn giờ rảnh (thành viên) và Chốt giờ (host). Dữ liệu mẫu, chưa gắn API.
 * - Trước hạn: chọn nhiều checkbox, bỏ chọn hết, trạng thái chưa lưu / đang lưu / đã lưu / lưu lỗi.
 * - Hạn qua lúc đang thao tác → chuyển chỉ đọc + giải thích lựa chọn chưa lưu không được nhận.
 * - Sau hạn: kết quả chỉ đọc (0 phiếu vẫn hiện); host chọn một giờ tương lai rồi xác nhận chốt.
 */
export default function MeetupTimePollScreen() {
  const { t } = useTranslation();
  const { meetupId } = useLocalSearchParams<MeetupRouteParams>();
  const { state, reload: reloadMeetup } = useMeetupDetail(meetupId);
  const { poll, error: pollError, reload: reloadPoll } = useMeetupTimePoll(meetupId);

  if (state.status === 'loading' || (poll === undefined && !pollError)) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (state.status !== 'success') {
    return (
      <Screen>
        <MeetupErrorState error={state.status === 'error' ? state.error : undefined} onRetry={reloadMeetup} />
      </Screen>
    );
  }
  if (pollError) {
    return (
      <Screen>
        <ErrorState title={t('time_poll.load_failed')} onRetry={reloadPoll} />
      </Screen>
    );
  }
  if (!poll) {
    return (
      <Screen>
        <EmptyState
          icon={CalendarCheck}
          title={t('time_poll.no_poll_title')}
          description={t('time_poll.no_poll_description')}
          actionLabel={t('meetup.edit_locked.back_to_detail')}
          onAction={() => router.replace(routes.meetupDetail(state.data.id))}
        />
      </Screen>
    );
  }

  return <TimePollContent meetup={state.data} poll={poll} />;
}

function TimePollContent({ meetup, poll }: { meetup: MeetupDetail; poll: MeetupTimePoll }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const locale = i18n.language;
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const now = useNow();

  const isOrganizer = isMeetupOrganizer(meetup, myId);
  const canParticipate = isOrganizer || getMyMember(meetup, myId)?.status === 'accepted';
  const active = isMeetupActive(meetup.status);
  const phase = getTimePollPhase(poll, now);
  const savedIds = useMemo(() => getMyOptionIds(poll, myId), [poll, myId]);

  const [selected, setSelected] = useState<string[]>(savedIds);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [expiredWithUnsaved, setExpiredWithUnsaved] = useState(false);
  const [finalChoice, setFinalChoice] = useState<string | null>(null);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [earlyPickMode, setEarlyPickMode] = useState(false);
  const [earlyConfirmVisible, setEarlyConfirmVisible] = useState(false);
  const savingRef = useRef(false);

  const dirty = !sameSet(selected, savedIds);
  const canEditVotes = active && canParticipate && phase === 'voting' && !earlyPickMode;
  const showVoteCounts = canShowVoteCounts(poll, isOrganizer);

  const [trackedSavedIds, setTrackedSavedIds] = useState(savedIds);
  if (!sameSet(trackedSavedIds, savedIds)) {
    setTrackedSavedIds(savedIds);
    setSelected(savedIds);
  }

  // Hạn bình chọn qua lúc đang thao tác: lựa chọn chưa lưu không được nhận → báo rõ, trả về bản đã lưu
  const [trackedPhase, setTrackedPhase] = useState(phase);
  if (trackedPhase !== phase) {
    if (trackedPhase === 'voting') {
      if (dirty) setExpiredWithUnsaved(true);
      setSelected(savedIds);
      setEarlyPickMode(false);
      setEarlyConfirmVisible(false);
    }
    setTrackedPhase(phase);
  }

  const sortedOptions = useMemo(
    () => [...poll.options].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [poll.options],
  );
  const withDate = optionsSpanMultipleDays(sortedOptions);
  const tz = formatTimezoneLabel();
  const responders = getResponderCount(poll);

  const toggle = (optionId: string) => {
    setSelected((prev) => (prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]));
    if (saveStatus !== 'saving') setSaveStatus('idle');
    setSaveError(null);
  };

  const handleSave = async () => {
    if (!myId || savingRef.current) return;
    savingRef.current = true;
    setSaveStatus('saving');
    setSaveError(null);
    try {
      await useTimePollStore.getState().saveAvailability(meetup.id, myId, selected, meetup.collectionCycle);
      setSaveStatus('saved');
      setSavedAt(Date.now());
    } catch (err) {
      setSaveStatus('error');
      setSaveError(getTimePollErrorMessage(t, err));
      // Hạn vừa qua phía máy chủ → tải lại để chuyển chỉ đọc
      void useTimePollStore.getState().load(meetup.id);
    } finally {
      savingRef.current = false;
    }
  };

  const finalOption = poll.options.find((o) => o.id === finalChoice);
  const deadlineAdjustments = useMemo(
    () => (finalOption ? resolveTimePollDeadlineAdjustments(meetup, finalOption.startsAt) : null),
    [meetup, finalOption],
  );
  const deadlineAdjustmentNotice = useMemo(() => {
    if (!finalOption || !deadlineAdjustments) return null;
    if (deadlineAdjustments.adjustInvitationDeadline && deadlineAdjustments.clearVoteDeadline) {
      return t('time_poll.deadline_adjust.both', {
        time: formatMeetupDateTime(finalOption.startsAt, locale),
      });
    }
    if (deadlineAdjustments.adjustInvitationDeadline) {
      return t('time_poll.deadline_adjust.invitation_only', {
        time: formatMeetupDateTime(finalOption.startsAt, locale),
      });
    }
    if (deadlineAdjustments.clearVoteDeadline) {
      return t('time_poll.deadline_adjust.vote_only');
    }
    return null;
  }, [finalOption, deadlineAdjustments, t, locale]);

  const refreshMeetupAndPoll = () => {
    void useMeetupStore.getState().refreshDetail(meetup.id);
    void useTimePollStore.getState().load(meetup.id);
  };

  const handleFinalize = async () => {
    if (!finalChoice) return;
    try {
      const updated = await useTimePollStore.getState().finalize(meetup.id, finalChoice, {
        expectedCollectionCycle: meetup.collectionCycle,
        ...(deadlineAdjustments?.invitationDeadlineAt !== undefined
          ? { invitationDeadlineAt: deadlineAdjustments.invitationDeadlineAt }
          : {}),
        ...(deadlineAdjustments?.voteDeadlineAt !== undefined
          ? { voteDeadlineAt: deadlineAdjustments.voteDeadlineAt }
          : {}),
      });
      if (USE_MOCK_API) {
        const option = updated.options.find((o) => o.id === finalChoice);
        if (option) {
          try {
            await meetupService.update(meetup, {
              title: meetup.title,
              scheduledAt: new Date(option.startsAt),
              placeType: meetup.placeType,
              searchRadiusM: meetup.searchRadiusM ?? DEFAULT_MEETUP_RADIUS_M,
              inviteeIds: getActiveInviteeIds(meetup),
            });
            meetupService
              .get(meetup.id)
              .then((d) => useMeetupStore.getState().setDetail(d))
              .catch(() => {});
          } catch {
            toast.show(t('time_poll.toast.sync_failed'), { tone: 'warning' });
          }
        }
      }
    } catch (err) {
      const msg = getTimePollErrorMessage(t, err);
      const code = isTimePollError(err) ? err.code : undefined;
      if (code && STALE_REFRESH_CODES.has(code)) {
        refreshMeetupAndPoll();
      }
      throw { code: 'unknown', message: msg };
    }
    setConfirmVisible(false);
    toast.show(t('time_poll.toast.finalized'), { tone: 'success' });
  };

  const handleCloseEarlyAndFinalize = async () => {
    if (!finalChoice) return;
    try {
      await useTimePollStore.getState().closeEarlyAndFinalize(meetup.id, finalChoice, {
        expectedRound: meetup.preferenceRound ?? 1,
        expectedCollectionCycle: meetup.collectionCycle,
        ...(deadlineAdjustments?.invitationDeadlineAt !== undefined
          ? { invitationDeadlineAt: deadlineAdjustments.invitationDeadlineAt }
          : {}),
        ...(deadlineAdjustments?.voteDeadlineAt !== undefined
          ? { voteDeadlineAt: deadlineAdjustments.voteDeadlineAt }
          : {}),
      });
    } catch (err) {
      const msg = getTimePollErrorMessage(t, err);
      const code = isTimePollError(err) ? err.code : undefined;
      if (code && STALE_REFRESH_CODES.has(code)) {
        refreshMeetupAndPoll();
      }
      if (code === 'time_poll_closed' || code === 'time_poll_finalized') {
        setEarlyPickMode(false);
        setEarlyConfirmVisible(false);
        toast.show(msg, { tone: 'warning' });
        return;
      }
      throw { code: 'unknown', message: msg };
    }
    setEarlyConfirmVisible(false);
    setEarlyPickMode(false);
    toast.show(t('time_poll.toast.finalized'), { tone: 'success' });
  };

  const finalizedOption = useMemo(() => getFinalizedOption(poll), [poll]);
  const rescheduledAfterPoll = Boolean(
    meetup.scheduledAt &&
      finalizedOption &&
      Math.abs(new Date(meetup.scheduledAt).getTime() - new Date(finalizedOption.startsAt).getTime()) >= 60_000,
  );
  const allPast = sortedOptions.every((o) => isOptionInPast(o, now));

  const footer =
    earlyPickMode && active && isOrganizer && phase === 'voting' ? (
      <View style={styles.footerRow}>
        <Button
          label={t('common.cancel')}
          variant="ghost"
          style={styles.cancelBtn}
          onPress={() => {
            setEarlyPickMode(false);
            setFinalChoice(null);
          }}
        />
        <Button
          label={t('time_poll.action.close_early_confirm')}
          icon={CalendarCheck}
          style={styles.confirmBtn}
          disabled={!finalChoice || allPast}
          onPress={() => setEarlyConfirmVisible(true)}
          testID="time-poll-close-early-confirm"
        />
      </View>
    ) : canEditVotes ? (
      <View style={styles.footerColumn}>
        <SaveStatusLine status={saveStatus} dirty={dirty} savedAt={savedAt} error={saveError} />
        <View style={styles.footerRow}>
          <Button
            label={t('time_poll.action.clear_all')}
            icon={XCircle}
            variant="ghost"
            style={styles.actionBtn}
            disabled={selected.length === 0 || saveStatus === 'saving'}
            onPress={() => {
              setSelected([]);
              setSaveStatus('idle');
            }}
            testID="time-poll-clear"
          />
          <Button
            label={saveStatus === 'error' ? t('common.retry') : t('time_poll.action.save')}
            icon={Save}
            style={styles.actionBtn}
            loading={saveStatus === 'saving'}
            disabled={!dirty && saveStatus !== 'error'}
            onPress={handleSave}
            testID="time-poll-save"
          />
        </View>
        {isOrganizer && meetup.placeSelectionMode !== 'DIRECT' && (
          <Button
            label={t('time_poll.action.close_early_start')}
            icon={CalendarCheck}
            variant="secondary"
            fullWidth
            disabled={allPast || saveStatus === 'saving'}
            onPress={() => {
              setFinalChoice(null);
              setEarlyPickMode(true);
            }}
            testID="time-poll-close-early-start"
          />
        )}
      </View>
    ) : active && isOrganizer && phase === 'awaiting_host' ? (
      <Button
        label={t('time_poll.action.finalize')}
        icon={CalendarCheck}
        fullWidth
        disabled={!finalChoice || allPast}
        onPress={() => setConfirmVisible(true)}
        testID="time-poll-finalize"
      />
    ) : active && isOrganizer && phase === 'finalized' ? (
      meetup.placeSelectionMode === 'DIRECT' ? (
        <Button
          label={t('meetup.edit_locked.back_to_detail')}
          icon={CalendarCheck}
          fullWidth
          onPress={() => router.replace(routes.meetupDetail(meetup.id))}
        />
      ) : (
        <Button
          label={t('scheduling.actions.find_places')}
          icon={Search}
          fullWidth
          onPress={() => router.push(routes.meetupRecommendations(meetup.id))}
        />
      )
    ) : undefined;

  return (
    <Screen scroll footer={footer}>
      <Card style={styles.headerCard}>
        <View style={styles.headerTop}>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header" numberOfLines={2}>
            {meetup.title}
          </Text>
          <TimePollPhaseBadge phase={phase} />
        </View>
        <View style={styles.metaRow}>
          <Clock size={iconSize.sm} color={phase === 'voting' ? colors.subtext : colors.warning} />
          <Text style={[styles.meta, { color: phase === 'voting' ? colors.subtext : colors.warning }]}>
            {t(phase === 'voting' ? 'time_poll.section.deadline_until' : 'time_poll.section.deadline_passed', {
              time: formatMeetupDateTime(poll.deadlineAt, locale),
              tz,
            })}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <Globe2 size={iconSize.sm} color={colors.subtext} />
          <Text style={[styles.meta, { color: colors.subtext }]}>{t('time_poll.timezone_note', { tz })}</Text>
        </View>
        {responders !== null && (phase !== 'voting' || isOrganizer) && (
          <Text style={[styles.meta, { color: colors.text }]}>{t('time_poll.responders', { count: responders })}</Text>
        )}
      </Card>

      {!active && (
        <InlineAlert tone="info" title={t('time_poll.inactive_title')} message={t(`status.meetup_${meetup.status}`)} />
      )}
      {active && !canParticipate && (
        <InlineAlert tone="info" title={t('time_poll.not_member_title')} message={t('time_poll.not_member_message')} />
      )}
      {expiredWithUnsaved && (
        <InlineAlert
          tone="warning"
          icon={AlertTriangle}
          title={t('time_poll.expired_unsaved_title')}
          message={t('time_poll.expired_unsaved_message', { time: formatMeetupDateTime(poll.deadlineAt, locale) })}
        />
      )}
      {earlyPickMode && active && isOrganizer && phase === 'voting' && (
        <InlineAlert
          tone={allPast ? 'danger' : 'info'}
          icon={CalendarCheck}
          title={allPast ? t('time_poll.all_past_title') : t('time_poll.early_pick_title')}
          message={allPast ? t('time_poll.all_past_message') : t('time_poll.early_pick_message')}
        />
      )}
      {active && phase === 'awaiting_host' && !isOrganizer && (
        <InlineAlert tone="info" icon={Clock} title={t('time_poll.phase.awaiting_host')} message={t('time_poll.waiting_host_message')} />
      )}
      {active && phase === 'awaiting_host' && isOrganizer && (
        <InlineAlert
          tone={allPast ? 'danger' : 'info'}
          title={allPast ? t('time_poll.all_past_title') : t('time_poll.host_pick_title')}
          message={allPast ? t('time_poll.all_past_message') : t('time_poll.host_pick_message')}
        />
      )}
      {phase === 'finalized' && (
        <InlineAlert
          tone="success"
          icon={CheckCircle2}
          title={t('time_poll.finalized_title')}
          message={
            rescheduledAfterPoll && finalizedOption
              ? t('time_poll.finalized_rescheduled_message', {
                  currentTime: formatMeetupDateTime(meetup.scheduledAt, locale),
                  pollTime: formatMeetupDateTime(finalizedOption.startsAt, locale),
                })
              : meetup.placeSelectionMode === 'DIRECT'
                ? t('time_poll.finalized_direct_message')
                : t('time_poll.finalized_message')
          }
        />
      )}

      <View style={styles.list}>
        {!withDate && sortedOptions[0] && (
          <Text style={[styles.dayHeader, { color: colors.subtext }]}>{formatMeetupDate(new Date(sortedOptions[0].startsAt), locale)}</Text>
        )}
        {sortedOptions.map((option) => {
          const past = isOptionInPast(option, now);
          const label = formatOptionLabel(option.startsAt, locale, withDate);
          if (canEditVotes) {
            return (
              <TimeOptionRow
                key={option.id}
                label={label}
                mode="checkbox"
                selected={selected.includes(option.id)}
                voteCount={showVoteCounts ? getVoteCount(poll, option.id) : undefined}
                past={past}
                onPress={() => toggle(option.id)}
                testID={`time-option-${option.id}`}
              />
            );
          }
          const hostPicking =
            active && isOrganizer && (phase === 'awaiting_host' || (phase === 'voting' && earlyPickMode));
          return (
            <TimeOptionRow
              key={option.id}
              label={label}
              mode={hostPicking ? 'radio' : 'readonly'}
              selected={finalChoice === option.id}
              voteCount={showVoteCounts ? getVoteCount(poll, option.id) : undefined}
              mine={savedIds.includes(option.id)}
              past={past}
              chosen={poll.finalizedOptionId === option.id}
              disabled={hostPicking && past}
              onPress={() => setFinalChoice(option.id)}
              testID={`time-option-${option.id}`}
            />
          );
        })}
      </View>

      {canParticipate && phase === 'voting' && (
        <Text style={[styles.note, { color: colors.placeholder }]}>{t('time_poll.join_anyway_note')}</Text>
      )}

      {__DEV__ && USE_MOCK_API && active && <TimePollTester meetupId={meetup.id} phase={phase} />}

      <ConfirmDialog
        visible={confirmVisible}
        title={t('time_poll.confirm.title')}
        message={
          finalOption
            ? t('time_poll.confirm.message', {
                time: formatMeetupDateTime(finalOption.startsAt, locale),
                count: getVoteCount(poll, finalOption.id),
              })
            : undefined
        }
        confirmLabel={t('time_poll.action.finalize')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setConfirmVisible(false)}
        onConfirm={handleFinalize}
      >
        {deadlineAdjustmentNotice ? (
          <InlineAlert
            tone="info"
            title={t('time_poll.deadline_adjust.title')}
            message={deadlineAdjustmentNotice}
          />
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        visible={earlyConfirmVisible}
        title={t('time_poll.confirm_early.title')}
        message={
          finalOption
            ? t('time_poll.confirm_early.message', {
                time: formatMeetupDateTime(finalOption.startsAt, locale),
              })
            : undefined
        }
        confirmLabel={t('time_poll.action.close_early_confirm')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setEarlyConfirmVisible(false)}
        onConfirm={handleCloseEarlyAndFinalize}
      >
        {deadlineAdjustmentNotice ? (
          <InlineAlert
            tone="info"
            title={t('time_poll.deadline_adjust.title')}
            message={deadlineAdjustmentNotice}
          />
        ) : null}
      </ConfirmDialog>
    </Screen>
  );
}

function SaveStatusLine({ status, dirty, savedAt, error }: { status: SaveStatus; dirty: boolean; savedAt: number | null; error: string | null }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  let text: string;
  let color = colors.subtext;
  if (status === 'saving') text = t('time_poll.save_status.saving');
  else if (status === 'error') {
    text = error ?? t('time_poll.errors.save_failed');
    color = colors.danger;
  } else if (dirty) {
    text = t('time_poll.save_status.unsaved');
    color = colors.warning;
  } else if (status === 'saved' && savedAt) {
    text = t('time_poll.save_status.saved_at', { time: formatMeetupDateTime(new Date(savedAt), i18n.language) });
    color = colors.success;
  } else text = t('time_poll.save_status.saved');
  return (
    <Text style={[styles.saveStatus, { color }]} accessibilityLiveRegion="polite" testID="time-poll-save-status">
      {text}
    </Text>
  );
}

/** Công cụ kiểm thử prototype — chỉ hiện ở bản dev */
function TimePollTester({ meetupId, phase }: { meetupId: string; phase: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  return (
    <Card style={[styles.tester, { borderColor: colors.border }]}>
      <View style={styles.metaRow}>
        <Wrench size={iconSize.sm} color={colors.subtext} />
        <Text style={[styles.meta, { color: colors.subtext }]}>{t('time_poll.tester.title')}</Text>
      </View>
      <View style={styles.testerRow}>
        <Button
          label={t('time_poll.tester.add_votes')}
          size="sm"
          variant="secondary"
          onPress={() => useTimePollStore.getState().devAddSampleVotes(meetupId)}
        />
        {phase === 'voting' && (
          <Button
            label={t('time_poll.tester.expire_now')}
            size="sm"
            variant="secondary"
            onPress={() => useTimePollStore.getState().devExpireNow(meetupId)}
          />
        )}
        {phase === 'voting' && (
          <Button
            label={t('time_poll.tester.fail_next_save')}
            size="sm"
            variant="secondary"
            onPress={() => {
              meetupTimePollService.dev.failNextSave();
              toast.show(t('time_poll.tester.fail_next_save_on'), { tone: 'info' });
            }}
          />
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  headerCard: { gap: spacing.sm },
  headerTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  title: { flex: 1, fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  meta: { fontSize: fontSize.sm, flexShrink: 1 },
  list: { gap: spacing.sm },
  dayHeader: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  note: { fontSize: fontSize.xs },
  footerColumn: { gap: spacing.sm },
  footerRow: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: { flex: 1, paddingHorizontal: spacing.sm },
  cancelBtn: { flexShrink: 0, paddingHorizontal: spacing.md },
  confirmBtn: { flex: 1, paddingHorizontal: spacing.md },
  saveStatus: { fontSize: fontSize.sm, textAlign: 'center' },
  tester: { gap: spacing.sm, borderWidth: 1, borderStyle: 'dashed' },
  testerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
