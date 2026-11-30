import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Network, WifiOff } from 'lucide-react-native';
import { useConnectivity } from '@/hooks/useConnectivity';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, spacing, toneColors } from '@/theme';

/**
 * FE-19 — dải thông báo kết nối dưới đáy app. Không giả vờ realtime:
 * mất mạng / mất realtime thì người dùng luôn thấy lý do dữ liệu có thể đã cũ.
 * Đặt một lần ở app/(app)/_layout.tsx; màn hình KHÔNG cần tự hiện thêm.
 */
export function ConnectivityBanner() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const state = useConnectivity();

  if (state === 'online') return null;

  const offline = state === 'offline';
  const { fg, bg } = toneColors(colors, offline ? 'danger' : 'warning');
  const Icon = offline ? WifiOff : Network;

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID="connectivity-banner"
      style={[styles.container, { backgroundColor: bg, borderTopColor: fg, paddingBottom: spacing.sm + insets.bottom }]}
    >
      <Icon size={iconSize.sm} color={fg} />
      <View style={styles.texts}>
        <Text style={[styles.title, { color: colors.text }]}>
          {t(offline ? 'connectivity.offline_title' : 'connectivity.realtime_title')}
        </Text>
        <Text style={[styles.message, { color: colors.subtext }]}>
          {t(offline ? 'connectivity.offline_message' : 'connectivity.realtime_message')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  texts: { flex: 1 },
  title: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  message: { fontSize: fontSize.xs },
});
