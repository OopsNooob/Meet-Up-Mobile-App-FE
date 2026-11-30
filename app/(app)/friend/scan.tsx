import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useTranslation } from 'react-i18next';
import { QrCode } from 'lucide-react-native';
import { Button, LoadingState, PermissionState, Screen, useToast } from '@/components/common';
import { routes } from '@/constants/routes';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, qrSize, radius, spacing } from '@/theme';
import { parseScannedPayload } from '@/utils/qrPayload';

/** Sau khi báo "mã không hợp lệ", chờ một chút rồi mới nhận mã tiếp theo (tránh toast dồn dập) */
const INVALID_COOLDOWN_MS = 2_000;

/**
 * FE-29 — quét mã QR kết bạn (cũng nhận link mời meetup FE-28).
 * - Giải thích lý do cần camera TRƯỚC khi hỏi quyền; bị chặn hẳn → hướng dẫn mở Cài đặt.
 * - Quét xong chỉ chuyển sang màn xem trước — không tự gửi lời mời, không tự kết bạn.
 * - Camera chỉ chạy khi màn đang hiển thị (CameraView chỉ một preview tại một thời điểm).
 */
export default function FriendScanScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [permission, requestPermission] = useCameraPermissions();
  const [focused, setFocused] = useState(true);
  const locked = useRef(false);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      locked.current = false;
      return () => setFocused(false);
    }, []),
  );

  const onScanned = ({ data }: BarcodeScanningResult) => {
    if (locked.current) return;
    locked.current = true;
    const payload = parseScannedPayload(data);
    if (!payload) {
      toast.show(t('friend_qr.scan_invalid'), { tone: 'warning' });
      setTimeout(() => (locked.current = false), INVALID_COOLDOWN_MS);
      return;
    }
    if (payload.kind === 'meetup_invite') router.push(routes.meetupInvite(payload.token));
    else if (payload.kind === 'friend_handle') router.push(routes.friendAddByHandle(payload.handle));
    else router.push(routes.friendAddByToken(payload.token));
  };

  if (!permission) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }

  if (!permission.granted) {
    const phase = permission.status === 'undetermined' ? 'undetermined' : permission.canAskAgain ? 'denied' : 'blocked';
    return (
      <Screen>
        <PermissionState kind="camera" phase={phase} onRequest={requestPermission} />
        <Button label={t('friend_qr.my_code')} icon={QrCode} variant="ghost" onPress={() => router.push(routes.friendQr)} />
      </Screen>
    );
  }

  return (
    <Screen padded={false} edges={['left', 'right', 'bottom']}>
      <View style={styles.cameraWrap}>
        {focused && (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={onScanned}
          />
        )}
        <View pointerEvents="none" style={styles.overlay}>
          <View style={[styles.frame, { borderColor: colors.onPrimary }]} />
          <Text style={[styles.hint, { color: colors.onPrimary, backgroundColor: colors.overlay }]}>{t('friend_qr.scan_hint')}</Text>
        </View>
      </View>
      <View style={styles.bottom}>
        <Button label={t('friend_qr.my_code')} icon={QrCode} variant="secondary" fullWidth onPress={() => router.push(routes.friendQr)} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cameraWrap: { flex: 1, overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  frame: { width: qrSize.md + spacing.xxl, height: qrSize.md + spacing.xxl, borderWidth: 3, borderRadius: radius.xl },
  hint: { fontSize: fontSize.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.pill, overflow: 'hidden' },
  bottom: { padding: spacing.lg },
});
