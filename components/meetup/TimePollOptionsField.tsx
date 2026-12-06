import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Globe2, Plus, Trash2 } from 'lucide-react-native';
import { Button } from '@/components/common';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';
import { formatTimezoneLabel } from '@/utils/timePoll';
import type { TimePollFieldErrors } from '@/utils/validation';
import { MeetupDateTimeField } from './MeetupDateTimeField';

export const TIME_POLL_MIN_OPTIONS = 2;
export const TIME_POLL_MAX_OPTIONS = 6;

const HOUR_MS = 60 * 60_000;

export interface TimePollOptionsFieldProps {
  options: Date[];
  deadline: Date;
  onChangeOptions: (options: Date[]) => void;
  onChangeDeadline: (deadline: Date) => void;
  errors?: TimePollFieldErrors;
  disabled?: boolean;
}

/**
 * FE-30 — phần "Bình chọn giờ rảnh" trong form tạo meetup:
 * danh sách khung giờ (thêm/xóa, ≥ 2) + hạn bình chọn giờ. Lỗi hiện ngay tại trường.
 */
export function TimePollOptionsField({
  options,
  deadline,
  onChangeOptions,
  onChangeDeadline,
  errors,
  disabled,
}: TimePollOptionsFieldProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const now = new Date();

  const updateAt = (idx: number, value: Date) => onChangeOptions(options.map((d, i) => (i === idx ? value : d)));
  const removeAt = (idx: number) => onChangeOptions(options.filter((_, i) => i !== idx));
  const add = () => {
    const last = options[options.length - 1] ?? new Date(now.getTime() + 2 * HOUR_MS);
    // Gợi ý khung giờ mới = cùng giờ ngày hôm sau để tránh trùng
    onChangeOptions([...options, new Date(last.getTime() + 24 * HOUR_MS)]);
  };

  const errorText = (key?: string) =>
    key ? t(key, { min: TIME_POLL_MIN_OPTIONS }) : undefined;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.label, { color: colors.subtext }]}>{t('time_poll.form.options_label')}</Text>
        <View style={styles.tz}>
          <Globe2 size={iconSize.sm - 2} color={colors.subtext} />
          <Text style={[styles.tzText, { color: colors.subtext }]}>
            {t('time_poll.timezone_note', { tz: formatTimezoneLabel() })}
          </Text>
        </View>
      </View>

      {options.map((value, idx) => (
        <View key={idx} style={[styles.optionCard, { borderColor: errors?.options[idx] ? colors.danger : colors.border }]}>
          <View style={styles.optionTop}>
            <View style={styles.flex}>
              <MeetupDateTimeField
                label={t('time_poll.form.option_n', { n: idx + 1 })}
                value={value}
                onChange={(d) => updateAt(idx, d)}
                minimumDate={now}
                error={errorText(errors?.options[idx])}
                disabled={disabled}
              />
            </View>
            {options.length > TIME_POLL_MIN_OPTIONS && (
              <TouchableOpacity
                onPress={() => removeAt(idx)}
                disabled={disabled}
                style={[styles.removeBtn, { backgroundColor: colors.dangerLight }]}
                accessibilityRole="button"
                accessibilityLabel={t('time_poll.form.remove_option', { n: idx + 1 })}
                hitSlop={8}
                testID={`time-option-remove-${idx}`}
              >
                <Trash2 size={iconSize.md} color={colors.danger} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      ))}

      {errors?.list && (
        <Text style={[styles.error, { color: colors.danger }]} accessibilityLiveRegion="polite">
          {errorText(errors.list)}
        </Text>
      )}

      <Button
        label={t('time_poll.form.add_option', { count: options.length, max: TIME_POLL_MAX_OPTIONS })}
        icon={Plus}
        variant="secondary"
        size="sm"
        disabled={disabled || options.length >= TIME_POLL_MAX_OPTIONS}
        onPress={add}
        testID="time-option-add"
      />

      <MeetupDateTimeField
        label={t('time_poll.form.deadline_label')}
        value={deadline}
        onChange={onChangeDeadline}
        minimumDate={now}
        error={errorText(errors?.deadline)}
        hint={t('time_poll.form.deadline_hint')}
        disabled={disabled}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.md, alignSelf: 'stretch' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  label: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  tz: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  tzText: { fontSize: fontSize.xs },
  optionCard: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm },
  optionTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  flex: { flex: 1 },
  removeBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.lg,
  },
  error: { fontSize: fontSize.xs },
});
