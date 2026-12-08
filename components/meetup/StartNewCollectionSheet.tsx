import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { CalendarPlus, Plus, Trash2, X } from 'lucide-react-native';
import { Button, InlineAlert } from '@/components/common';
import { MeetupDateTimeField } from '@/components/meetup/MeetupDateTimeField';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import type { ApiError } from '@/services/apiClient';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import { getApiErrorText } from '@/utils/apiError';
import { formatMeetupDateTime } from '@/utils/meetup';

export interface StartNewCollectionSheetProps {
  visible: boolean;
  isSubmitting: boolean;
  serverError?: ApiError | null;
  onClose: () => void;
  onSubmit: (params: { options: string[]; preferenceDeadlineAt: string }) => Promise<boolean>;
}

type BodyProps = Omit<StartNewCollectionSheetProps, 'visible'>;

function buildDefaultOption(baseMs: number, addHours: number): Date {
  const d = new Date(baseMs + addHours * 60 * 60_000);
  d.setMinutes(0, 0, 0);
  return d;
}

function StartNewCollectionBody({
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: BodyProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [openedAt] = useState(() => Date.now());
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [options, setOptions] = useState<Date[]>(() => [
    buildDefaultOption(openedAt, 4),
    buildDefaultOption(openedAt, 6),
  ]);
  const [deadline, setDeadline] = useState<Date>(() => buildDefaultOption(openedAt, 2));
  const [validationError, setValidationError] = useState<string | null>(null);

  const serverErrorText = useMemo(
    () => (serverError ? getApiErrorText(t, serverError) : null),
    [serverError, t]
  );

  const minOptionDate = useMemo(() => new Date(openedAt + 10 * 60_000), [openedAt]);
  const minDeadlineDate = useMemo(() => new Date(openedAt + 5 * 60_000), [openedAt]);

  const handleAddOption = () => {
    if (options.length >= 10) {
      setValidationError(t('scheduling.start_new.error_max_options'));
      return;
    }
    const lastMs = options[options.length - 1]?.getTime() ?? openedAt + 4 * 60 * 60_000;
    const nextDate = new Date(lastMs + 2 * 60 * 60_000);
    setOptions((prev) => [...prev, nextDate]);
    setValidationError(null);
  };

  const handleRemoveOption = (index: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== index));
    setValidationError(null);
  };

  const handleOptionChange = (index: number, nextDate: Date) => {
    setOptions((prev) => prev.map((d, i) => (i === index ? nextDate : d)));
    setValidationError(null);
  };

  const validate = (): string | null => {
    const nowMs = Date.now();
    if (options.length < 2) return t('scheduling.start_new.error_min_options');
    if (options.length > 10) return t('scheduling.start_new.error_max_options');

    const minuteBuckets = new Set<number>();
    let earliestMs = Infinity;
    for (const opt of options) {
      const ms = opt.getTime();
      if (!Number.isFinite(ms) || ms <= nowMs + 60_000) {
        return t('scheduling.start_new.error_option_past');
      }
      const minuteBucket = Math.floor(ms / 60_000);
      if (minuteBuckets.has(minuteBucket)) {
        return t('scheduling.start_new.error_option_duplicate');
      }
      minuteBuckets.add(minuteBucket);
      if (ms < earliestMs) earliestMs = ms;
    }

    const deadlineMs = deadline.getTime();
    if (!Number.isFinite(deadlineMs) || deadlineMs <= nowMs + 60_000) {
      return t('scheduling.start_new.error_deadline_past');
    }
    if (deadlineMs >= earliestMs) {
      return t('scheduling.start_new.error_deadline_after_earliest');
    }
    return null;
  };

  const handleContinue = useSinglePress(() => {
    const err = validate();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setStep('confirm');
  }, 350);

  const handleConfirm = useSinglePress(async () => {
    await onSubmit({
      options: options.map((d) => d.toISOString()),
      preferenceDeadlineAt: deadline.toISOString(),
    });
  }, 600);

  return (
    <Pressable style={[styles.sheet, { backgroundColor: colors.surface }]} onPress={() => {}}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <View style={styles.titleRow}>
          <CalendarPlus size={20} color={colors.primary} />
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {step === 'confirm'
              ? t('scheduling.start_new.confirm_title')
              : t('scheduling.start_new.title')}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            if (!isSubmitting) onClose();
          }}
          style={styles.closeBtn}
          accessibilityLabel={t('common.close')}
        >
          <X size={20} color={colors.subtext} />
        </TouchableOpacity>
      </View>

      {step === 'form' ? (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <Text style={[styles.desc, { color: colors.subtext }]}>
            {t('scheduling.start_new.desc')}
          </Text>

          {serverErrorText && (
            <InlineAlert
              tone="danger"
              title={serverErrorText.title}
              message={serverErrorText.description}
            />
          )}

          {validationError && <InlineAlert tone="danger" title={validationError} />}

          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionLabel, { color: colors.text }]}>
              {t('scheduling.start_new.options_label', { count: options.length })}
            </Text>
            {options.length < 10 && (
              <TouchableOpacity
                onPress={handleAddOption}
                disabled={isSubmitting}
                style={[
                  styles.addChip,
                  { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                ]}
              >
                <Plus size={13} color={colors.primary} />
                <Text style={[styles.addChipText, { color: colors.primary }]}>
                  {t('scheduling.start_new.add_option')}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.optionList}>
            {options.map((opt, idx) => (
              <View
                key={`opt-${idx}`}
                style={[
                  styles.optionBox,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                ]}
              >
                <View style={styles.optionTopRow}>
                  <Text style={[styles.optionTitle, { color: colors.text }]}>
                    {t('scheduling.start_new.option_item', { index: idx + 1 })}
                  </Text>
                  {options.length > 2 && (
                    <TouchableOpacity
                      onPress={() => handleRemoveOption(idx)}
                      disabled={isSubmitting}
                      style={styles.removeBtn}
                      accessibilityLabel={t('scheduling.start_new.remove_option')}
                    >
                      <Trash2 size={14} color={colors.danger} />
                      <Text style={[styles.removeText, { color: colors.danger }]}>
                        {t('scheduling.start_new.remove_option')}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
                <MeetupDateTimeField
                  label=""
                  value={opt}
                  onChange={(nextDate) => handleOptionChange(idx, nextDate)}
                  minimumDate={minOptionDate}
                  disabled={isSubmitting}
                />
              </View>
            ))}
          </View>

          <MeetupDateTimeField
            label={t('scheduling.start_new.deadline_label')}
            value={deadline}
            onChange={(next) => {
              setDeadline(next);
              setValidationError(null);
            }}
            minimumDate={minDeadlineDate}
            disabled={isSubmitting}
          />

          <View style={styles.footer}>
            <Button
              label={t('common.cancel')}
              variant="ghost"
              onPress={onClose}
              disabled={isSubmitting}
              style={styles.flexBtn}
            />
            <Button
              label={t('scheduling.start_new.next_confirm')}
              variant="primary"
              onPress={handleContinue}
              disabled={isSubmitting}
              style={styles.flexBtn}
            />
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {serverErrorText && (
            <InlineAlert
              tone="danger"
              title={serverErrorText.title}
              message={serverErrorText.description}
            />
          )}

          <InlineAlert
            tone="warning"
            title={t('scheduling.start_new.confirm_title')}
            message={t('scheduling.start_new.confirm_message')}
          />

          <View style={[styles.summaryBox, { backgroundColor: colors.surfaceAlt }]}>
            {options.map((opt, idx) => (
              <Text key={`sum-${idx}`} style={[styles.summaryItem, { color: colors.text }]}>
                • {formatMeetupDateTime(opt, i18n.language)}
              </Text>
            ))}
            <Text style={[styles.summaryDeadline, { color: colors.subtext }]}>
              {t('scheduling.pref_status.deadline_at', {
                time: formatMeetupDateTime(deadline, i18n.language),
              })}
            </Text>
          </View>

          <View style={styles.footer}>
            <Button
              label={t('common.back')}
              variant="secondary"
              onPress={() => setStep('form')}
              disabled={isSubmitting}
              style={styles.flexBtn}
            />
            <Button
              label={t('scheduling.start_new.confirm_btn')}
              variant="primary"
              onPress={handleConfirm}
              loading={isSubmitting}
              style={styles.flexBtn}
            />
          </View>
        </ScrollView>
      )}
    </Pressable>
  );
}

export function StartNewCollectionSheet({
  visible,
  ...rest
}: StartNewCollectionSheetProps) {
  const { colors } = useTheme();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!rest.isSubmitting) rest.onClose();
      }}
      statusBarTranslucent
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
        onPress={() => {
          if (!rest.isSubmitting) rest.onClose();
        }}
      >
        {visible ? <StartNewCollectionBody {...rest} /> : null}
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
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  title: {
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
  desc: {
    fontSize: fontSize.sm,
    lineHeight: fontSize.sm * 1.4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionLabel: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.bold,
  },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    minHeight: 36,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  addChipText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
  },
  optionList: {
    gap: spacing.sm,
  },
  optionBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  optionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  optionTitle: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
  },
  removeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    minHeight: 28,
  },
  removeText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  summaryBox: {
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  summaryItem: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.medium,
  },
  summaryDeadline: {
    fontSize: fontSize.xs,
    marginTop: spacing.xs,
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
