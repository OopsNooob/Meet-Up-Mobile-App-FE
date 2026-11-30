import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { QrCode, RefreshCw, ScanLine, ShieldCheck, Timer, XCircle } from 'lucide-react-native';
import { Button, Card, ConfirmDialog, InlineAlert, LoadingState, Screen, useToast } from '@/components/common';
import { QrCodeView } from '@/components/friend/QrCodeView';
import { OptionChips } from '@/components/meetup/OptionChips';
import { deepLinks, routes } from '@/constants/routes';
import { useTheme } from '@/hooks/useTheme';
import { friendQrService, getQrErrorText } from '@/services/friendQrService';
import { fontSize, fontWeight, spacing } from '@/theme';
import { extractQrSessionToken } from '@/utils/qrPayload';

type Mode = 'temporary' | 'handle';
type ErrorText = { title: string; description: string };

type TempSession = { sessionId: string; value: string; expiresAt: number };
type TempState = { status: 'loading' } | { status: 'error'; error: ErrorText } | { status: 'ready'; session: TempSession };
type HandleState = { status: 'loading' } | { status: 'error'; error: ErrorText } | { status: 'ready'; handle: string | null };

async function fetchTempSession(t: TFunction): Promise<TempState> {
  try {
    const created = await friendQrService.createSession();
    const token = extractQrSessionToken(created.qrUrl);
    return {
      status: 'ready',
      session: {
        sessionId: created.sessionId,
        // Ưu tiên deep link của app; không tách được token thì dùng nguyên qrUrl backend trả về
        value: token ? deepLinks.friendAdd({ token }) : created.qrUrl,
        expiresAt: new Date(created.expiresAt).getTime(),
      },
    };
  } catch (err) {
    return { status: 'error', error: getQrErrorText(t, err) };
  }
}

function formatCountdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * FE-29 — QR kết bạn của tôi.
 * - "Mã tạm thời" (mặc định, an toàn hơn): hết hạn sau vài phút, có đếm ngược, thu hồi được.
 * - "Mã cố định": public handle ổn định (in/đăng lên mạng xã hội), đổi mã hoặc tắt bất cứ lúc nào.
 * Người quét chỉ GỬI LỜI MỜI — không tự kết bạn; mình vẫn phải chấp nhận ở màn Lời mời kết bạn.
 */
export default function FriendQrScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('temporary');
  const [temp, setTemp] = useState<TempState>({ status: 'loading' });
  const [handle, setHandle] = useState<HandleState>({ status: 'loading' });
  const [now, setNow] = useState(() => Date.now());
  const [confirm, setConfirm] = useState<'rotate' | 'disable' | 'revoke' | null>(null);
  const handleLoaded = useRef(false);

  const createSession = useCallback(async () => {
    const next = await fetchTempSession(t);
    setTemp(next);
    setNow(Date.now());
  }, [t]);

  const loadHandle = useCallback(async () => {
    try {
      setHandle({ status: 'ready', handle: await friendQrService.getMyHandle() });
    } catch (err) {
      setHandle({ status: 'error', error: getQrErrorText(t, err) });
    }
  }, [t]);

  // Mở màn → tạo ngay một mã tạm (setState trong callback của promise, không đồng bộ trong effect)
  useEffect(() => {
    let active = true;
    void fetchTempSession(t).then((next) => {
      if (!active) return;
      setTemp(next);
      setNow(Date.now());
    });
    return () => {
      active = false;
    };
    // Chỉ tạo một lần khi mở màn; đổi ngôn ngữ không tạo mã mới
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mã cố định: chỉ tải khi người dùng chuyển sang tab này lần đầu
  useEffect(() => {
    if (mode !== 'handle' || handleLoaded.current) return;
    handleLoaded.current = true;
    void loadHandle();
  }, [mode, loadHandle]);

  // Đếm ngược mã tạm
  const expiresAt = temp.status === 'ready' ? temp.session.expiresAt : null;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= expiresAt) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const regenerate = () => {
    setTemp({ status: 'loading' });
    void createSession();
  };

  const runConfirm = async () => {
    try {
      if (confirm === 'revoke' && temp.status === 'ready') {
        await friendQrService.revokeSession(temp.session.sessionId);
        setTemp({ status: 'error', error: { title: t('friend_qr.revoked_title'), description: t('friend_qr.revoked_message') } });
        toast.show(t('friend_qr.toast_revoked'), { tone: 'success' });
      } else if (confirm === 'rotate') {
        const next = await friendQrService.rotateMyHandle();
        setHandle({ status: 'ready', handle: next });
        toast.show(t('friend_qr.toast_rotated'), { tone: 'success' });
      } else if (confirm === 'disable') {
        await friendQrService.disableMyHandle();
        setHandle({ status: 'ready', handle: null });
        toast.show(t('friend_qr.toast_disabled'), { tone: 'success' });
      }
    } catch (err) {
      throw { code: 'unknown', message: getQrErrorText(t, err).description };
    }
    setConfirm(null);
  };

  const enableHandle = async () => {
    try {
      setHandle({ status: 'ready', handle: await friendQrService.rotateMyHandle() });
    } catch (err) {
      toast.show(getQrErrorText(t, err).description, { tone: 'danger' });
    }
  };

  const tempExpired = temp.status === 'ready' && now >= temp.session.expiresAt;

  return (
    <Screen
      scroll
      footer={<Button label={t('friend_qr.scan')} icon={ScanLine} fullWidth onPress={() => router.push(routes.friendScan)} />}
    >
      <OptionChips<Mode>
        options={['temporary', 'handle']}
        value={mode}
        onChange={setMode}
        getLabel={(m) => t(`friend_qr.mode_${m}`)}
        label={t('screens.friend_qr')}
      />

      <InlineAlert tone="info" icon={ShieldCheck} title={t('friend_qr.no_auto_title')} message={t('friend_qr.no_auto_message')} />

      {mode === 'temporary' ? (
        <Card style={styles.card}>
          {temp.status === 'loading' && <LoadingState message={t('friend_qr.creating')} />}
          {temp.status === 'error' && (
            <>
              <InlineAlert tone="warning" title={temp.error.title} message={temp.error.description} />
              <Button label={t('friend_qr.new_code')} icon={RefreshCw} onPress={regenerate} />
            </>
          )}
          {temp.status === 'ready' && (
            <>
              <QrCodeView value={temp.session.value} dimmed={tempExpired} testID="friend-qr-temporary" />
              <View style={styles.countdown}>
                <Timer size={fontSize.md} color={tempExpired ? colors.danger : colors.primary} />
                <Text style={[styles.countdownText, { color: tempExpired ? colors.danger : colors.text }]}>
                  {tempExpired
                    ? t('friend_qr.expired')
                    : t('friend_qr.expires_in', { time: formatCountdown(temp.session.expiresAt - now) })}
                </Text>
              </View>
              {tempExpired ? (
                <Button label={t('friend_qr.new_code')} icon={RefreshCw} onPress={regenerate} />
              ) : (
                <Button label={t('friend_qr.revoke')} icon={XCircle} variant="ghost" onPress={() => setConfirm('revoke')} />
              )}
            </>
          )}
        </Card>
      ) : (
        <Card style={styles.card}>
          {handle.status === 'loading' && <LoadingState />}
          {handle.status === 'error' && (
            <>
              <InlineAlert tone="danger" title={handle.error.title} message={handle.error.description} />
              <Button
                label={t('common.retry')}
                variant="secondary"
                onPress={() => {
                  setHandle({ status: 'loading' });
                  void loadHandle();
                }}
              />
            </>
          )}
          {handle.status === 'ready' && handle.handle === null && (
            <>
              <Text style={[styles.text, { color: colors.subtext }]}>{t('friend_qr.handle_off')}</Text>
              <Button label={t('friend_qr.handle_enable')} icon={QrCode} onPress={enableHandle} />
            </>
          )}
          {handle.status === 'ready' && handle.handle !== null && (
            <>
              <QrCodeView value={deepLinks.friendAdd({ handle: handle.handle })} testID="friend-qr-handle" />
              <Text style={[styles.handle, { color: colors.text }]} selectable>
                @{handle.handle}
              </Text>
              <Text style={[styles.text, { color: colors.subtext }]}>{t('friend_qr.handle_hint')}</Text>
              <View style={styles.actions}>
                <Button
                  label={t('friend_qr.handle_rotate')}
                  icon={RefreshCw}
                  variant="secondary"
                  style={styles.flex}
                  onPress={() => setConfirm('rotate')}
                />
                <Button
                  label={t('friend_qr.handle_disable')}
                  icon={XCircle}
                  variant="danger"
                  style={styles.flex}
                  onPress={() => setConfirm('disable')}
                />
              </View>
            </>
          )}
        </Card>
      )}

      <ConfirmDialog
        visible={confirm !== null}
        title={confirm ? t(`friend_qr.confirm_${confirm}_title`) : ''}
        message={confirm ? t(`friend_qr.confirm_${confirm}_message`) : undefined}
        tone={confirm === 'rotate' ? 'primary' : 'danger'}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md, alignItems: 'stretch' },
  countdown: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  countdownText: { fontSize: fontSize.md, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  handle: { fontSize: fontSize.lg, fontWeight: fontWeight.bold, textAlign: 'center' },
  text: { fontSize: fontSize.sm, textAlign: 'center', lineHeight: fontSize.sm * 1.4 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
