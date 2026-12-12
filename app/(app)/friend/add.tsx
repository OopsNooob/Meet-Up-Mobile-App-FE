import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Clock, QrCode, ScanLine, ShieldBan, UserPlus } from 'lucide-react-native';
import { Avatar, Button, Card, InlineAlert, LoadingState, Screen, useToast } from '@/components/common';
import { routes, type FriendAddParams } from '@/constants/routes';
import { useTheme } from '@/hooks/useTheme';
import { friendQrService, getQrErrorKind, getQrErrorText, type QrErrorKind, type QrPreview } from '@/services/friendQrService';
import { useFriendStore } from '@/store/useFriendStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';

type ErrorInfo = { kind: QrErrorKind; title: string; description: string };
type PreviewState = { status: 'loading' } | { status: 'error'; error: ErrorInfo } | { status: 'success'; data: QrPreview };

/**
 * FE-29 — xem trước người trong mã QR rồi GỬI LỜI MỜI qua luồng kết bạn hiện có.
 * Không tự kết bạn: người kia vẫn phải chấp nhận. Xử lý: QR hết hạn/thu hồi, tự kết bạn,
 * đã là bạn / đã gửi, bị chặn, gửi quá nhanh. Gửi đúng 1 lần (khóa nút + cờ in-flight).
 */
export default function FriendAddScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { handle, token } = useLocalSearchParams<FriendAddParams>();
  const target = handle ? { handle } : token ? { token } : null;
  const targetKey = handle ? `h:${handle}` : token ? `t:${token}` : '';
  const [preview, setPreview] = useState<PreviewState>({ status: 'loading' });
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState<ErrorInfo | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    if (!targetKey) return;
    let active = true;
    const request: { handle: string } | { token: string } = targetKey.startsWith('h:') ? { handle: targetKey.slice(2) } : { token: targetKey.slice(2) };
    // Mã cố định: so với handle của chính mình để báo "tự kết bạn" ngay, không đợi tới lúc gửi
    const myHandle = 'handle' in request ? friendQrService.getMyHandle().catch(() => null) : Promise.resolve(null);
    Promise.all([friendQrService.preview(request), myHandle])
      .then(([data, mine]) => {
        if (!active) return;
        if ('handle' in request && mine && mine.toLowerCase() === request.handle.toLowerCase()) {
          setPreview({
            status: 'error',
            error: { kind: 'self', title: t('friend_qr.errors.self_title'), description: t('friend_qr.errors.self_message') },
          });
          return;
        }
        setPreview({ status: 'success', data });
      })
      .catch((err: unknown) => {
        if (active) setPreview({ status: 'error', error: { kind: getQrErrorKind(err), ...getQrErrorText(t, err) } });
      });
    return () => {
      active = false;
    };
  }, [targetKey, t]);

  const send = async () => {
    if (!target || sending.current || sent) return;
    sending.current = true;
    setSendError(null);
    try {
      await friendQrService.sendRequest(target);
      setSent(true);
      toast.show(t('friend_qr.toast_sent'), { tone: 'success' });
      void useFriendStore.getState().refreshAll();
    } catch (err) {
      const kind = getQrErrorKind(err);
      setSendError({ kind, ...getQrErrorText(t, err) });
      // Đã có lời mời/đã là bạn → tải lại quan hệ để hiện đúng "Đã là bạn" hay "Đang chờ"
      if (kind === 'duplicate') {
        try {
          const data = await friendQrService.preview(target);
          setPreview({ status: 'success', data });
          if (data.friendship === 'pending') setSent(true);
        } catch {
          setSent(true);
        }
      }
    } finally {
      sending.current = false;
    }
  };

  const scanAgain = () => (router.canGoBack() ? router.back() : router.replace(routes.friendScan));

  if (!target) {
    return (
      <Screen>
        <InlineAlert tone="warning" title={t('friend_qr.errors.qr_invalid_title')} message={t('friend_qr.errors.qr_invalid_message')} />
        <Button label={t('friend_qr.scan_again')} icon={ScanLine} onPress={() => router.replace(routes.friendScan)} />
      </Screen>
    );
  }

  if (preview.status === 'loading') {
    return (
      <Screen>
        <LoadingState message={t('friend_qr.loading_preview')} />
      </Screen>
    );
  }

  if (preview.status === 'error') {
    return (
      <Screen>
        <InlineAlert tone="warning" title={preview.error.title} message={preview.error.description} />
        <Button label={t('friend_qr.scan_again')} icon={ScanLine} onPress={scanAgain} />
        <Button label={t('friend_qr.my_code')} icon={QrCode} variant="ghost" onPress={() => router.push(routes.friendQr)} />
      </Screen>
    );
  }

  const { data } = preview;
  const relation = data.friendship;
  // `rejected`: preview không cho biết ai từ chối ai → vẫn cho gửi; BE trả FRIENDSHIP_RETRY_NOT_ALLOWED nếu mình là người bị từ chối.
  // `unfriended`: hai bên gửi lại được.
  const blocked =
    relation === 'blocked' ||
    sendError?.kind === 'blocked' ||
    sendError?.kind === 'retry_not_allowed' ||
    sendError?.kind === 'self' ||
    sendError?.kind === 'qr_invalid';
  const alreadyFriend = relation === 'accepted';
  const pending = relation === 'pending' || sent;
  const canSend = !blocked && !alreadyFriend && !pending;

  return (
    <Screen
      scroll
      footer={
        canSend ? (
          <Button label={t('friend_qr.send_request')} icon={UserPlus} fullWidth onPress={send} testID="friend-qr-send" />
        ) : (
          <Button label={t('friend_qr.done')} variant="secondary" fullWidth onPress={() => router.navigate(routes.tabFriends)} />
        )
      }
    >
      <Card style={styles.card}>
        <Avatar name={data.displayName} uri={data.avatarUrl} size="lg" />
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
          {data.displayName}
        </Text>
        <View style={styles.status}>
          {alreadyFriend ? (
            <StatusLine icon={CheckCircle2} color={colors.success} text={t('friend_qr.status_friend')} />
          ) : blocked && !sendError ? (
            <StatusLine icon={ShieldBan} color={colors.danger} text={t('friend_qr.status_blocked')} />
          ) : pending ? (
            <StatusLine icon={Clock} color={colors.warning} text={t('friend_qr.status_pending')} />
          ) : null}
        </View>
      </Card>

      <Text style={[styles.hint, { color: colors.subtext }]}>{t('friend_qr.preview_hint')}</Text>

      {sendError && (
        <InlineAlert tone={sendError.kind === 'duplicate' ? 'info' : 'danger'} title={sendError.title} message={sendError.description} />
      )}
    </Screen>
  );
}

function StatusLine({ icon: Icon, color, text }: { icon: typeof CheckCircle2; color: string; text: string }) {
  return (
    <View style={styles.statusLine}>
      <Icon size={iconSize.sm} color={color} />
      <Text style={{ color, fontSize: fontSize.sm, fontWeight: fontWeight.semibold }}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', gap: spacing.sm },
  name: { fontSize: fontSize.xl, fontWeight: fontWeight.bold, textAlign: 'center' },
  status: { minHeight: iconSize.md },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  hint: { fontSize: fontSize.sm, textAlign: 'center', lineHeight: fontSize.sm * 1.4 },
});
