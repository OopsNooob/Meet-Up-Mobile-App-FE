import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { qrColors, qrSize, radius, spacing } from '@/theme';

export interface QrCodeViewProps {
  value: string;
  /** Làm mờ khi mã đã hết hạn/bị tắt — tránh người khác quét mã cũ */
  dimmed?: boolean;
  testID?: string;
}

/** FE-29 — mã QR đen/trắng cố định (đọc được ở cả dark mode). */
export function QrCodeView({ value, dimmed = false, testID }: QrCodeViewProps) {
  return (
    <View style={[styles.frame, dimmed && styles.dimmed]} testID={testID} accessibilityRole="image">
      <QRCode value={value} size={qrSize.md} color={qrColors.foreground} backgroundColor={qrColors.background} ecl="M" />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignSelf: 'center',
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: qrColors.background,
  },
  dimmed: { opacity: 0.15 },
});
