import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CalendarClock, Clock, X } from 'lucide-react-native';
import { Button, InlineAlert } from '@/components/common';
import { MeetupDateTimeField } from '@/components/meetup/MeetupDateTimeField';
import { earliestScheduleTime } from '@/constants/meetup';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import type { ApiError } from '@/services/apiClient';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MeetupPlaceSelectionMode } from '@/types/meetup';
import { getApiErrorText } from '@/utils/apiError';
import { formatMeetupDateTime } from '@/utils/meetup';

export interface RescheduleSheetProps {
  visible: boolean;
  placeSelectionMode?: MeetupPlaceSelectionMode;
  currentScheduledAt: string | null;
  currentVoteDeadlineAt?: string | null;
  /** Hạn phản hồi lời mời hiện tại — giờ mới sớm hơn hạn này thì phải dời hạn mời theo (BUG-029) */
  currentInvitationDeadlineAt?: string | null;
  hasExistingOrRunningRun: boolean;
  showSimulationTools?: boolean;
  deadlineConflict?: boolean;
  serverError?: ApiError | null;
  isSaving: boolean;
  onClose: () => void;
  onConfirmSave: (params: {
    newScheduledAtIso: string;
    invitationDeadlineAt?: string;
    voteDeadlineAt?: string | null;
    simulateSaveError: boolean;
    simulateVoteDeadlineConflict: boolean;
  }) => Promise<void>;
}

type VoteDeadlineMode = 'keep' | 'clear' | 'adjust';

type SheetStep = 'pick' | 'confirm';

function buildInitialPickerDate(currentScheduledAt: string | null): Date {
  if (currentScheduledAt) {
    const parsed = new Date(currentScheduledAt);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now() + 15 * 60_000) {
      return new Date(parsed.getTime() + 60 * 60_000);
    }
  }
  const d = new Date(Date.now() + 3 * 60 * 60_000);
  d.setMinutes(0, 0, 0);
  return d;
}

type BodyProps = Omit<RescheduleSheetProps, 'visible'>;

function buildInitialVoteDeadline(
  baseMs: number,
  scheduledDate: Date,
  currentVoteDeadlineAt?: string | null
): Date {
  if (currentVoteDeadlineAt) {
    const parsed = new Date(currentVoteDeadlineAt);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > baseMs + 10 * 60_000) {
      return parsed;
    }
  }
  const scheduledMs = scheduledDate.getTime();
  const safeMs = Math.max(
    baseMs + 15 * 60_000,
    Math.min(scheduledMs - 60 * 60_000, scheduledMs - 10 * 60_000)
  );
  return new Date(safeMs);
}

function RescheduleSheetBody({
  placeSelectionMode = 'RECOMMENDATION',
  currentScheduledAt,
  currentVoteDeadlineAt,
  currentInvitationDeadlineAt,
  hasExistingOrRunningRun,
  showSimulationTools = true,
  deadlineConflict = false,
  serverError,
  isSaving,
  onClose,
  onConfirmSave,
}: BodyProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();

  const [openedAt] = useState(() => Date.now());
  const [step, setStep] = useState<SheetStep>('pick');
  const [selectedDate, setSelectedDate] = useState<Date>(() =>
    buildInitialPickerDate(currentScheduledAt)
  );
  const [voteDeadlineMode, setVoteDeadlineMode] = useState<VoteDeadlineMode>('keep');
  const [voteDeadlineDate, setVoteDeadlineDate] = useState<Date>(() =>
    buildInitialVoteDeadline(openedAt, buildInitialPickerDate(currentScheduledAt), currentVoteDeadlineAt)
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [simulateSaveError, setSimulateSaveError] = useState(false);
  const [simulateDeadlineConflict, setSimulateDeadlineConflict] = useState(false);

  const serverErrorText = useMemo(() => {
    if (!serverError) return null;
    // BUG-032: lỗi mạng khi lưu giờ phải nói rõ là chưa lưu được (khác lỗi chung "Bạn đang offline" của màn gợi ý).
    // Nút Lưu giờ vẫn bấm được để thử lại khi có mạng.
    if (
      serverError.code === 'offline' ||
      serverError.code === 'network' ||
      serverError.code === 'timeout'
    ) {
      return {
        title: t('scheduling.errors.save_time_failed'),
        description: t('scheduling.errors.save_time_network'),
      };
    }
    return getApiErrorText(t, serverError);
  }, [serverError, t]);

  const formattedCandidate = useMemo(
    () => formatMeetupDateTime(selectedDate, i18n.language),
    [selectedDate, i18n.language]
  );

  // BUG-029: BE yêu cầu hạn mời ≤ giờ hẹn. Giờ mới sớm hơn hạn mời → dời hạn mời về đúng giờ hẹn mới
  // (luôn ở tương lai vì giờ hẹn mới ≥ earliestScheduleTime), báo rõ cho người dùng thay vì để BE từ chối.
  const invitationDeadlineMs = currentInvitationDeadlineAt
    ? new Date(currentInvitationDeadlineAt).getTime()
    : NaN;
  const invitationDeadlineConflict =
    Number.isFinite(invitationDeadlineMs) && invitationDeadlineMs > selectedDate.getTime();

  const presets = useMemo(() => {
    const evening21 = new Date(openedAt);
    evening21.setHours(21, 0, 0, 0);
    if (evening21.getTime() <= openedAt + 30 * 60_000) {
      evening21.setDate(evening21.getDate() + 1);
    }
    const tomorrow19 = new Date(openedAt);
    tomorrow19.setDate(tomorrow19.getDate() + 1);
    tomorrow19.setHours(19, 0, 0, 0);

    return [
      {
        key: '+2h',
        label: t('scheduling.reschedule.preset_plus_2h'),
        date: new Date(openedAt + 2 * 60 * 60_000),
      },
      {
        key: '21h',
        label: t('scheduling.reschedule.preset_2100'),
        date: evening21,
      },
      {
        key: 'tmr19',
        label: t('scheduling.reschedule.preset_tomorrow_19'),
        date: tomorrow19,
      },
    ];
  }, [openedAt, t]);

  const validateCandidate = (candidate: Date): string | null => {
    if (candidate.getTime() < earliestScheduleTime().getTime()) {
      return t('scheduling.reschedule.error_past');
    }
    if (currentScheduledAt) {
      const currentMs = new Date(currentScheduledAt).getTime();
      if (Math.abs(candidate.getTime() - currentMs) < 60_000) {
        return t('scheduling.reschedule.error_same');
      }
    }
    if (voteDeadlineMode === 'adjust') {
      const dlMs = voteDeadlineDate.getTime();
      if (!Number.isFinite(dlMs) || dlMs <= Date.now() + 60_000) {
        return t('scheduling.reschedule.vote_deadline_error_past');
      }
      if (dlMs > candidate.getTime()) {
        return t('scheduling.reschedule.vote_deadline_error_after_schedule');
      }
    }
    return null;
  };

  const executeSave = async () => {
    const resolvedVoteDeadlineAt =
      placeSelectionMode === 'DIRECT'
        ? undefined
        : voteDeadlineMode === 'clear'
          ? null
          : voteDeadlineMode === 'adjust'
            ? voteDeadlineDate.toISOString()
            : undefined;
    await onConfirmSave({
      newScheduledAtIso: selectedDate.toISOString(),
      ...(invitationDeadlineConflict ? { invitationDeadlineAt: selectedDate.toISOString() } : {}),
      ...(resolvedVoteDeadlineAt !== undefined ? { voteDeadlineAt: resolvedVoteDeadlineAt } : {}),
      simulateSaveError,
      simulateVoteDeadlineConflict: simulateDeadlineConflict,
    });
  };

  const handlePrimaryPick = useSinglePress(async () => {
    const err = validateCandidate(selectedDate);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    if (hasExistingOrRunningRun) {
      setStep('confirm');
      return;
    }
    await executeSave();
  }, 400);

  const handleConfirmSave = useSinglePress(executeSave, 500);

  return (
    <Pressable style={[styles.sheet, { backgroundColor: colors.surface }]} onPress={() => {}}>
      <View style={[styles.sheetHeader, { borderBottomColor: colors.divider }]}>
        <View style={styles.headerTitleRow}>
          <CalendarClock size={20} color={colors.primary} />
          <Text style={[styles.sheetTitle, { color: colors.text }]} accessibilityRole="header">
            {step === 'confirm'
              ? t('scheduling.reschedule.confirm_title')
              : t('scheduling.reschedule.title')}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            if (!isSaving) onClose();
          }}
          style={styles.closeBtn}
          accessibilityLabel={t('common.close')}
        >
          <X size={20} color={colors.subtext} />
        </TouchableOpacity>
      </View>

      {step === 'pick' ? (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {currentScheduledAt && (
            <View style={[styles.currentBox, { backgroundColor: colors.surfaceAlt }]}>
              <Clock size={14} color={colors.subtext} />
              <Text style={[styles.currentText, { color: colors.subtext }]}>
                {t('scheduling.reschedule.current_label', {
                  time: formatMeetupDateTime(currentScheduledAt, i18n.language),
                })}
              </Text>
            </View>
          )}

          <MeetupDateTimeField
            label={t('scheduling.reschedule.new_time_label')}
            value={selectedDate}
            onChange={(nextDate) => {
              setSelectedDate(nextDate);
              setValidationError(null);
            }}
            minimumDate={earliestScheduleTime()}
            error={validationError ?? undefined}
            disabled={isSaving}
          />

          <View style={styles.presetsSection}>
            <Text style={[styles.presetsLabel, { color: colors.subtext }]}>
              {t('scheduling.reschedule.presets_label')}
            </Text>
            <View style={styles.presetRow}>
              {presets.map((preset) => (
                <TouchableOpacity
                  key={preset.key}
                  style={[
                    styles.presetChip,
                    { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                  ]}
                  onPress={() => {
                    setSelectedDate(preset.date);
                    setValidationError(null);
                  }}
                >
                  <Text style={[styles.presetText, { color: colors.primary }]}>
                    {preset.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {serverErrorText && (
            <InlineAlert
              tone="danger"
              title={serverErrorText.title}
              message={serverErrorText.description}
            />
          )}

          {invitationDeadlineConflict && currentInvitationDeadlineAt && (
            <InlineAlert
              tone="warning"
              title={t('scheduling.reschedule.invitation_deadline_conflict_title')}
              message={t('scheduling.reschedule.invitation_deadline_conflict_message', {
                deadline: formatMeetupDateTime(currentInvitationDeadlineAt, i18n.language),
                time: formattedCandidate,
              })}
            />
          )}

          {placeSelectionMode !== 'DIRECT' && (deadlineConflict || currentVoteDeadlineAt) && (
            <View
              style={[
                styles.deadlineSection,
                {
                  backgroundColor: deadlineConflict ? colors.warningLight : colors.surfaceAlt,
                  borderColor: deadlineConflict ? colors.warning : colors.border,
                },
              ]}
            >
              {deadlineConflict && (
                <Text style={[styles.deadlineConflictText, { color: colors.text }]}>
                  {t('scheduling.reschedule.deadline_conflict_inline')}
                </Text>
              )}
              <View style={styles.presetRow}>
                {(
                  [
                    { key: 'keep', label: t('scheduling.reschedule.keep_existing_deadline') },
                    { key: 'clear', label: t('scheduling.reschedule.clear_vote_deadline') },
                    { key: 'adjust', label: t('scheduling.reschedule.adjust_vote_deadline') },
                  ] as const
                ).map((item) => {
                  const active = voteDeadlineMode === item.key;
                  return (
                    <TouchableOpacity
                      key={item.key}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: active ? colors.primaryLight : colors.surface,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                      onPress={() => {
                        setVoteDeadlineMode(item.key);
                        setValidationError(null);
                      }}
                    >
                      <Text
                        style={[
                          styles.presetText,
                          { color: active ? colors.primary : colors.text },
                        ]}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {voteDeadlineMode === 'adjust' && (
                <MeetupDateTimeField
                  label={t('scheduling.reschedule.vote_deadline_label')}
                  value={voteDeadlineDate}
                  onChange={(next) => {
                    setVoteDeadlineDate(next);
                    setValidationError(null);
                  }}
                  minimumDate={new Date(openedAt + 5 * 60_000)}
                  disabled={isSaving}
                />
              )}
            </View>
          )}

          {/* Simulation switches for testing error & deadline conflict flows (mock mode only) */}
          {showSimulationTools && (
            <View style={[styles.simBox, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.simTitle, { color: colors.subtext }]}>
                {t('scheduling.tester.toggle_label')}
              </Text>
              <View style={styles.switchRow}>
                <Text style={[styles.switchLabel, { color: colors.text }]}>
                  {t('scheduling.tester.sim_save_error')}
                </Text>
                <Switch
                  value={simulateSaveError}
                  onValueChange={setSimulateSaveError}
                  trackColor={{ false: colors.border, true: colors.danger }}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={[styles.switchLabel, { color: colors.text }]}>
                  {t('scheduling.tester.sim_deadline_conflict')}
                </Text>
                <Switch
                  value={simulateDeadlineConflict}
                  onValueChange={setSimulateDeadlineConflict}
                  trackColor={{ false: colors.border, true: colors.warning }}
                />
              </View>
            </View>
          )}

          <View style={styles.footer}>
            <Button
              label={t('common.cancel')}
              variant="ghost"
              onPress={onClose}
              disabled={isSaving}
              style={styles.flexBtn}
            />
            <Button
              label={
                hasExistingOrRunningRun
                  ? t('scheduling.reschedule.next_confirm_btn')
                  : t('scheduling.actions.save_time')
              }
              variant="primary"
              onPress={handlePrimaryPick}
              loading={isSaving}
              style={styles.flexBtn}
              testID="reschedule-continue-btn"
            />
          </View>
        </ScrollView>
      ) : (
        <View style={styles.body}>
          {serverErrorText && (
            <InlineAlert
              tone="danger"
              title={serverErrorText.title}
              message={serverErrorText.description}
            />
          )}

          <InlineAlert
            tone="warning"
            icon={AlertTriangle}
            title={t('scheduling.reschedule.confirm_banner_title')}
            message={t('scheduling.reschedule.confirm_message', {
              time: formattedCandidate,
            })}
          />

          <Text style={[styles.noAutoRunNote, { color: colors.subtext }]}>
            {t('scheduling.reschedule.no_auto_run_note')}
          </Text>

          <View style={styles.footer}>
            <Button
              label={t('common.back')}
              variant="secondary"
              onPress={() => setStep('pick')}
              disabled={isSaving}
              style={styles.flexBtn}
            />
            <Button
              label={t('scheduling.actions.save_time')}
              variant="primary"
              onPress={handleConfirmSave}
              loading={isSaving}
              style={styles.flexBtn}
              testID="reschedule-save-time-btn"
            />
          </View>
        </View>
      )}
    </Pressable>
  );
}

export function RescheduleSheet({ visible, ...rest }: RescheduleSheetProps) {
  const { colors } = useTheme();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!rest.isSaving) rest.onClose();
      }}
      statusBarTranslucent
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
        onPress={() => {
          if (!rest.isSaving) rest.onClose();
        }}
      >
        {visible ? <RescheduleSheetBody {...rest} /> : null}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '86%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  sheetTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
  },
  closeBtn: {
    padding: spacing.xs,
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  currentBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  currentText: {
    fontSize: fontSize.sm,
    flex: 1,
  },
  presetsSection: {
    gap: spacing.xs,
  },
  presetsLabel: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  presetChip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  presetText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
  },
  deadlineSection: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm,
    gap: spacing.sm,
  },
  deadlineConflictText: {
    fontSize: fontSize.xs,
    lineHeight: fontSize.xs * 1.4,
    fontWeight: fontWeight.medium,
  },
  simBox: {
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  simTitle: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 36,
  },
  switchLabel: {
    fontSize: fontSize.sm,
    flex: 1,
    paddingRight: spacing.sm,
  },
  noAutoRunNote: {
    fontSize: fontSize.sm,
    lineHeight: fontSize.sm * 1.4,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  flexBtn: {
    flex: 1,
    minHeight: 46,
  },
});
