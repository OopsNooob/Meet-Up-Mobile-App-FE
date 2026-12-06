import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Globe2, Lock, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';
import type { MomentVisibility } from '@/types/moments';

const OPTIONS: { key: MomentVisibility; icon: LucideIcon }[] = [
  { key: 'meetup_only', icon: Lock },
  { key: 'meetup_and_friends', icon: Globe2 },
];

/** FE-35 — đối tượng xem bài: mặc định Chỉ thành viên meetup, tùy chọn Thành viên và bạn bè của tôi */
export function MomentVisibilityPicker({
  value,
  onChange,
  disabled,
}: {
  value: MomentVisibility;
  onChange: (v: MomentVisibility) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={styles.container} accessibilityRole="radiogroup" accessibilityLabel={t('moments.visibility.label')}>
      <Text style={[styles.label, { color: colors.subtext }]}>{t('moments.visibility.label')}</Text>
      {OPTIONS.map(({ key, icon: Icon }) => {
        const selected = value === key;
        return (
          <TouchableOpacity
            key={key}
            disabled={disabled}
            onPress={() => onChange(key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled }}
            style={[
              styles.option,
              {
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.primaryLight : colors.surface,
              },
            ]}
            testID={`moment-visibility-${key}`}
          >
            <Icon size={iconSize.md} color={selected ? colors.primary : colors.subtext} />
            <View style={styles.texts}>
              <Text style={[styles.title, { color: selected ? colors.primary : colors.text }]}>
                {t(`moments.visibility.${key}`)}
              </Text>
              <Text style={[styles.desc, { color: colors.subtext }]}>{t(`moments.visibility.${key}_desc`)}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  label: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 56,
    padding: spacing.md,
    borderWidth: 1.5,
    borderRadius: radius.md,
  },
  texts: { flex: 1, gap: spacing.xxs },
  title: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  desc: { fontSize: fontSize.xs },
});
