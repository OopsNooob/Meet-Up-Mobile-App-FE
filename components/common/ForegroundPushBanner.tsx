import { useCallback, useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Bell, X } from 'lucide-react-native';
import { useForegroundPushBanner } from '@/hooks/useFCM';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';

const AUTO_DISMISS_MS = 5_000;

/**
 * Banner thông báo đẩy hiển thị ngay trong app khi app đang mở (foreground).
 * Dữ liệu được đẩy từ `hooks/useFCM.ts` theo ngôn ngữ VI/EN hiện tại của app.
 */
export function ForegroundPushBanner() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { banner, dismiss, open } = useForegroundPushBanner();
  // useState thay vì useRef để tương thích React Compiler
  const [translateY] = useState(() => new Animated.Value(-140));

  const dismissWithAnim = useCallback(
    (bannerId?: string) => {
      Animated.timing(translateY, {
        toValue: -140,
        duration: 180,
        useNativeDriver: true,
      }).start(() => dismiss(bannerId));
    },
    [translateY, dismiss],
  );

  useEffect(() => {
    if (!banner) return;
    translateY.setValue(-140);
    Animated.spring(translateY, {
      toValue: 0,
      useNativeDriver: true,
      friction: 8,
      tension: 50,
    }).start();

    const timer = setTimeout(() => dismissWithAnim(banner.id), AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [banner, translateY, dismissWithAnim]);

  const handleOpen = useSinglePress(() => open(), 400);
  const handleDismiss = useSinglePress(() => dismissWithAnim(banner?.id), 300);

  if (!banner) return null;

  return (
    <Animated.View
      style={[
        styles.container,
        {
          top: insets.top + spacing.xs,
          backgroundColor: colors.surface,
          borderColor: colors.border,
          transform: [{ translateY }],
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={handleOpen}
        accessibilityRole="button"
        accessibilityLabel={`${banner.title}. ${banner.body}`}
        style={styles.touchArea}
        testID="foreground-push-banner"
      >
        <View style={[styles.iconWrap, { backgroundColor: colors.primaryLight }]}>
          <Bell size={iconSize.md} color={colors.primary} />
        </View>
        <View style={styles.textWrap}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {banner.title}
          </Text>
          <Text style={[styles.body, { color: colors.subtext }]} numberOfLines={2}>
            {banner.body}
          </Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={handleDismiss}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t('fe2.push.dismiss_a11y')}
        style={styles.closeBtn}
        testID="foreground-push-banner-dismiss"
      >
        <X size={iconSize.sm} color={colors.subtext} />
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    zIndex: 9999,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.sm,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    gap: spacing.xs,
  },
  touchArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
  },
  title: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.bold,
  },
  body: {
    fontSize: fontSize.xs,
    marginTop: 2,
  },
  closeBtn: {
    padding: spacing.xs,
    alignSelf: 'flex-start',
  },
});

