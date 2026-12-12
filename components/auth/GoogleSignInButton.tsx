import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { controlHeight, fontSize, fontWeight, radius, spacing } from '@/theme';

/**
 * Nút "Tiếp tục với Google" theo hướng dẫn thương hiệu của Google
 * (https://developers.google.com/identity/branding-guidelines): logo "G" 4 màu giữ nguyên,
 * nền trắng + viền xám (light) / nền #131314 + viền xám (dark), chữ màu tối/sáng — KHÔNG dùng màu chủ đạo của app.
 * Màu cố định theo Google nên không lấy từ theme tokens.
 */
const GOOGLE_PALETTE = {
  light: { bg: '#FFFFFF', border: '#747775', fg: '#1F1F1F' },
  dark: { bg: '#131314', border: '#8E918F', fg: '#E3E3E3' },
} as const;

const LOGO_SIZE = 20;

interface GoogleSignInButtonProps {
  label: string;
  onPress: () => void | Promise<unknown>;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
}

export function GoogleSignInButton({ label, onPress, loading = false, disabled = false, testID }: GoogleSignInButtonProps) {
  const { isDark } = useTheme();
  const palette = GOOGLE_PALETTE[isDark ? 'dark' : 'light'];
  const isDisabled = disabled || loading;
  const handlePress = useSinglePress(() => onPress());

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity: isDisabled ? 0.6 : pressed ? 0.85 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.fg} />
      ) : (
        <View style={styles.content}>
          <GoogleLogo />
          <Text style={[styles.label, { color: palette.fg }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

function GoogleLogo() {
  return (
    // Không gắn prop trợ năng lên Svg: trên web nó đẩy thẳng xuống thẻ <svg> → React báo lỗi.
    // Nút cha đã có accessibilityLabel nên trình đọc màn hình chỉ đọc nhãn, không đọc logo.
    <Svg width={LOGO_SIZE} height={LOGO_SIZE} viewBox="0 0 48 48">
      <Path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <Path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <Path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <Path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  base: {
    height: controlHeight.md,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  label: { fontSize: fontSize.md, fontWeight: fontWeight.medium },
});
