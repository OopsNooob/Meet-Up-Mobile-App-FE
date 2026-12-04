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
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import { formatMeetupDateTime } from '@/utils/meetup';

export interface RescheduleSheetProps {
  visible: boolean;
  currentScheduledAt: string | null;
  hasExistingOrRunningRun: boolean;
  isSaving: boolean;
  onClose: () => void;
  onConfirmSave: (params: {
    newScheduledAtIso: string;
    simulateSaveError: boolean;
    simulateVoteDeadlineConflict: boolean;
  }) => Promise<void>;
}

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

function RescheduleSheetBody({
  currentScheduledAt,
  hasExistingOrRunningRun,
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
  const [validationError, setValidationError] = useState<string | null>(null);
  const [simulateSaveError, setSimulateSaveError] = useState(false);
  const [simulateDeadlineConflict, setSimulateDeadlineConflict] = useState(false);

  const formattedCandidate = useMemo(
    () => formatMeetupDateTime(selectedDate, i18n.language),
    [selectedDate, i18n.language]
  );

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
    return null;
  };

  const executeSave = async () => {
    await onConfirmSave({
      newScheduledAtIso: selectedDate.toISOString(),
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

          {/* Simulation switches for testing error & deadline conflict flows */}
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
