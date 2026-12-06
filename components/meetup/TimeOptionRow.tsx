import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, CircleDot, Users } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';

export type TimeOptionRowMode = 'checkbox' | 'radio' | 'readonly';

export interface TimeOptionRowProps {
  label: string;
  mode: TimeOptionRowMode;
  selected: boolean;
  /** Ẩn khi undefined (thành viên không thấy số phiếu lúc đang bình chọn) */
  voteCount?: number;
  /** Mình đã đánh dấu khung này (hiện ở chế độ chỉ đọc) */
  mine?: boolean;
  /** Khung giờ đã qua → không chọn được để chốt */
  past?: boolean;
  /** Khung giờ đã được chốt */
  chosen?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** FE-30 — một khung giờ: vùng chạm ≥ 56px, trạng thái có cả chữ lẫn biểu tượng */
export function TimeOptionRow({ label, mode, selected, voteCount, mine, past, chosen, disabled, onPress, testID }: TimeOptionRowProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const interactive = mode !== 'readonly' && !disabled;
  const active = selected || chosen;
  const borderColor = chosen ? colors.success : active ? colors.primary : colors.border;
  const backgroundColor = chosen ? colors.successLight : active ? colors.primaryLight : colors.surface;

  return (
    <Pressable
      onPress={interactive ? onPress : undefined}
      disabled={!interactive}
      accessibilityRole={mode === 'radio' ? 'radio' : mode === 'checkbox' ? 'checkbox' : 'text'}
      accessibilityState={{ checked: mode === 'readonly' ? undefined : selected, disabled: !interactive }}
      style={({ pressed }) => [
        styles.row,
        { borderColor, backgroundColor, opacity: past && !chosen ? 0.6 : pressed ? 0.85 : 1 },
      ]}
      testID={testID}
    >
      {mode !== 'readonly' && (
        <View
          style={[
            mode === 'radio' ? styles.radio : styles.checkbox,
            { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected && mode === 'checkbox' ? colors.primary : 'transparent' },
          ]}
        >
          {selected && mode === 'checkbox' && <Check size={iconSize.sm} color={colors.onPrimary} />}
          {selected && mode === 'radio' && <CircleDot size={iconSize.sm} color={colors.primary} />}
        </View>
      )}

      <View style={styles.texts}>
        <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
        <View style={styles.tags}>
          {chosen && <Text style={[styles.tag, { color: colors.success }]}>{t('time_poll.option.chosen')}</Text>}
          {past && !chosen && <Text style={[styles.tag, { color: colors.danger }]}>{t('time_poll.option.past')}</Text>}
          {mine && mode === 'readonly' && (
            <Text style={[styles.tag, { color: colors.primary }]}>{t('time_poll.option.mine')}</Text>
          )}
        </View>
      </View>

      {voteCount !== undefined && (
        <View style={[styles.count, { backgroundColor: colors.surfaceAlt }]} accessibilityLabel={t('time_poll.option.votes', { count: voteCount })}>
          <Users size={iconSize.sm - 2} color={colors.subtext} />
          <Text style={[styles.countText, { color: colors.text }]}>{voteCount}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1.5,
    borderRadius: radius.md,
  },
  checkbox: { width: 26, height: 26, borderRadius: radius.sm, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radio: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, gap: spacing.xxs },
  label: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tag: { fontSize: fontSize.xs, fontWeight: fontWeight.semibold },
  count: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.pill },
  countText: { fontSize: fontSize.sm, fontWeight: fontWeight.bold },
});
