import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar, Card } from '@/components/common';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, spacing } from '@/theme';
import type { FriendUser } from '@/types/friend';

export interface FriendRowProps {
  user: FriendUser;
  subtitle?: string;
  /** Nút/nhãn bên phải (theo quan hệ) */
  actions?: ReactNode;
  /** Chạm vào dòng (avatar + tên) để mở thao tác mặc định */
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

/** Một dòng người dùng: avatar + tên (+ dòng phụ) + thao tác. Dùng cho danh sách bạn, lời mời, kết quả tìm kiếm. */
export function FriendRow({
  user,
  subtitle,
  actions,
  onPress,
  disabled = false,
  accessibilityLabel,
  testID,
}: FriendRowProps) {
  const { colors } = useTheme();
  const mainContent = (
    <>
      <Avatar name={user.name} uri={user.avatarUrl} />
      <View style={styles.info}>
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
          {user.name}
        </Text>
        {subtitle && (
          <Text style={[styles.subtitle, { color: colors.subtext }]} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
    </>
  );

  return (
    <Card style={styles.row} testID={testID}>
      {onPress ? (
        <Pressable
          style={({ pressed }) => [styles.main, pressed && !disabled && styles.pressed]}
          onPress={onPress}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? user.name}
          accessibilityState={{ disabled }}
        >
          {mainContent}
        </Pressable>
      ) : (
        <View style={styles.main}>{mainContent}</View>
      )}
      {actions && <View style={styles.actions}>{actions}</View>}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pressed: { opacity: 0.7 },
  info: { flex: 1, gap: spacing.xxs },
  name: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  subtitle: { fontSize: fontSize.sm },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
