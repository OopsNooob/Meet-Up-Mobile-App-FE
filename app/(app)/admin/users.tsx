import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Flag, KeyRound, Lock, LockOpen, Search, Shield, Users } from 'lucide-react-native';
import { AdminMetricsCard } from '@/components/admin/AdminMetricsCard';
import { AsyncView, Avatar, Badge, Button, Card, ConfirmDialog, InlineAlert, Screen, TextField, useToast } from '@/components/common';
import { routes } from '@/constants/routes';
import { usePagedList } from '@/hooks/usePagedList';
import { useTheme } from '@/hooks/useTheme';
import {
  ADMIN_DIRECTORY_API_ENABLED,
  ADMIN_PAGE_SIZE,
  adminService,
  isAccountId,
  LOCK_NOTE_MAX,
  LOCK_REASON_MAX,
  type AdminAccountItem,
} from '@/services/adminService';
import { selectLockedBy, useAdminLockStore } from '@/store/useAdminLockStore';
import { useAuthStore } from '@/store/useAuthStore';
import { fontSize, fontWeight, spacing } from '@/theme';
import { getApiErrorText } from '@/utils/apiError';

const SEARCH_DEBOUNCE_MS = 400;

/** BE thật chưa có GET /admin/accounts → tìm qua /friends/search + nhớ tài khoản đã khóa trên máy + mở khóa bằng ID */
const SEARCH_ONLY = !ADMIN_DIRECTORY_API_ENABLED;

type Pending = { kind: 'lock' | 'unlock'; account: AdminAccountItem } | null;

/**
 * FE-18 — quản lý tài khoản: số liệu cơ bản, tìm kiếm, khóa (lý do công khai + ghi chú nội bộ) / mở khóa.
 * Mọi thao tác qua ConfirmDialog; lỗi hiện ngay trong dialog (ADMIN_SELF_LOCK, ACCOUNT_NOT_FOUND, mất mạng...).
 *
 * BE thật (SEARCH_ONLY): chỉ có POST/DELETE /admin/accounts/:id/lock. Danh sách = kết quả tìm theo tên/email
 * (chỉ tài khoản đang hoạt động), cộng mục "Đã khóa trên máy này" và ô "Mở khóa bằng ID".
 */
export default function AdminUsersScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [pending, setPending] = useState<Pending>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [metricsKey, setMetricsKey] = useState(0);
  const [unlockId, setUnlockId] = useState('');
  const lockedHere = useAdminLockStore(selectLockedBy(myId));
  const rememberLock = useAdminLockStore((s) => s.remember);
  const forgetLock = useAdminLockStore((s) => s.forget);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // Quay lại từ màn Báo cáo → làm mới số liệu (vd. số báo cáo đang mở). Bỏ qua lần focus đầu vì card tự tải khi mount.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) setMetricsKey((k) => k + 1);
      focusedOnce.current = true;
    }, []),
  );

  const { state, hasMore, loadingMore, loadMore, reload, refresh, updateItem } = usePagedList(
    (offset) => adminService.listAccounts({ q: debounced || undefined, offset, limit: ADMIN_PAGE_SIZE }),
    [debounced],
  );

  const onRefresh = async () => {
    setRefreshing(true);
    setMetricsKey((k) => k + 1);
    const error = await refresh();
    setRefreshing(false);
    if (error) toast.show(t(`errors.${error.code}.description`), { tone: 'danger' });
  };

  const openDialog = (kind: 'lock' | 'unlock', account: AdminAccountItem) => {
    setReason('');
    setNote('');
    setPending({ kind, account });
  };

  const confirm = async () => {
    if (!pending) return;
    const { kind, account } = pending;
    // Không nhập lý do → dùng câu mặc định để khóa nhanh
    const lockReason = reason.trim() || t('admin.users.reason_default');
    try {
      if (kind === 'lock') await adminService.lock(account.id, lockReason, note);
      else await adminService.unlock(account.id);
    } catch (err) {
      throw { code: 'unknown', message: getApiErrorText(t, err).description };
    }
    updateItem(
      (a) => a.id === account.id,
      (a) => ({ ...a, isLocked: kind === 'lock', lockedReason: kind === 'lock' ? lockReason : null }),
    );
    if (SEARCH_ONLY && myId) {
      if (kind === 'lock') {
        rememberLock(myId, {
          id: account.id,
          displayName: account.displayName,
          avatarUrl: account.avatarUrl,
          lockedReason: lockReason,
          lockedAt: new Date().toISOString(),
        });
      } else {
        forgetLock(myId, account.id);
      }
    }
    // Tài khoản đã khóa không có trong kết quả tìm trước đó → mở khóa xong tải lại (giữ danh sách cũ trong lúc tải)
    if (SEARCH_ONLY && kind === 'unlock') void refresh();
    if (kind === 'unlock' && account.id === unlockId.trim()) setUnlockId('');
    setMetricsKey((k) => k + 1);
    setPending(null);
    toast.show(t(kind === 'lock' ? 'admin.users.toast_locked' : 'admin.users.toast_unlocked', { name: account.displayName }), {
      tone: 'success',
    });
  };

  const unlockIdValid = isAccountId(unlockId);
  // Vừa khóa xong thì tài khoản đã nằm ở mục "Đã khóa trên máy này" → không lặp lại trong danh sách tìm kiếm
  const lockedIds = new Set(lockedHere.map((e) => e.id.toLowerCase()));

  const openUnlockById = () => {
    const id = unlockId.trim();
    const known = lockedHere.find((e) => e.id.toLowerCase() === id.toLowerCase());
    openDialog('unlock', {
      id,
      displayName: known?.displayName ?? id,
      avatarUrl: known?.avatarUrl ?? null,
      email: null,
      role: null,
      isLocked: true,
      lockedReason: known?.lockedReason ?? null,
    });
  };

  const renderAccount = (account: AdminAccountItem) => {
    const isMe = account.id === myId;
    return (
      <Card key={account.id} style={styles.row} testID={`admin-account-${account.id}`}>
        <Avatar name={account.displayName} uri={account.avatarUrl} />
        <View style={styles.info}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
            {account.displayName}
          </Text>
          {account.email && (
            <Text style={[styles.sub, { color: colors.subtext }]} numberOfLines={1}>
              {account.email}
            </Text>
          )}
          <View style={styles.badges}>
            {account.role === 'admin' && <Badge label={t('admin.users.role_admin')} tone="purple" icon={Shield} />}
            {account.isLocked && <Badge label={t('admin.users.locked')} tone="danger" icon={Lock} />}
          </View>
          {account.isLocked && account.lockedReason && (
            <Text style={[styles.sub, { color: colors.subtext }]} numberOfLines={2}>
              {t('admin.users.reason', { reason: account.lockedReason })}
            </Text>
          )}
        </View>
        {!isMe &&
          (account.isLocked ? (
            <Button label={t('admin.users.unlock')} icon={LockOpen} size="sm" variant="secondary" onPress={() => openDialog('unlock', account)} />
          ) : (
            <Button label={t('admin.users.lock')} icon={Lock} size="sm" variant="danger" onPress={() => openDialog('lock', account)} />
          ))}
      </Card>
    );
  };

  return (
    <Screen
      scroll
      keyboardAvoiding
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <AdminMetricsCard refreshKey={metricsKey} />
      {SEARCH_ONLY ? (
        <InlineAlert title={t('admin.users.search_only_title')} message={t('admin.users.search_only_message')} />
      ) : (
        <Button label={t('screens.admin_reports')} icon={Flag} variant="secondary" fullWidth onPress={() => router.push(routes.adminReports)} />
      )}

      <TextField
        label={t('admin.users.search_label')}
        placeholder={t('admin.users.search_placeholder')}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />

      <AsyncView
        state={state}
        onRetry={reload}
        empty={{ icon: debounced ? Search : Users, title: t(debounced ? 'admin.users.no_match' : 'admin.users.empty') }}
      >
        {(accounts) => (
          <View style={styles.list}>
            {(SEARCH_ONLY ? accounts.filter((a) => !lockedIds.has(a.id.toLowerCase())) : accounts).map(renderAccount)}
            {hasMore && (
              <Button
                label={t('common.load_more')}
                variant="ghost"
                loading={loadingMore}
                onPress={async () => {
                  const error = await loadMore();
                  if (error) toast.show(t(`errors.${error.code}.description`), { tone: 'danger' });
                }}
              />
            )}
          </View>
        )}
      </AsyncView>

      {SEARCH_ONLY && (
        <>
          <Text style={[styles.section, { color: colors.subtext }]} accessibilityRole="header">
            {t('admin.users.locked_here_title', { count: lockedHere.length })}
          </Text>
          {lockedHere.length === 0 ? (
            <Text style={[styles.sub, { color: colors.subtext }]}>{t('admin.users.locked_here_empty')}</Text>
          ) : (
            <View style={styles.list}>
              {lockedHere.map((entry) => renderAccount({ ...entry, email: null, role: null, isLocked: true }))}
            </View>
          )}

          <Text style={[styles.section, { color: colors.subtext }]} accessibilityRole="header">
            {t('admin.users.unlock_by_id_title')}
          </Text>
          <TextField
            label={t('admin.users.unlock_by_id_label')}
            placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            value={unlockId}
            onChangeText={setUnlockId}
            autoCapitalize="none"
            autoCorrect={false}
            error={unlockId.trim() && !unlockIdValid ? t('admin.users.unlock_by_id_invalid') : undefined}
            hint={t('admin.users.unlock_by_id_hint')}
          />
          <Button label={t('admin.users.unlock')} icon={KeyRound} variant="secondary" disabled={!unlockIdValid} onPress={openUnlockById} />
        </>
      )}

      <ConfirmDialog
        visible={pending !== null}
        title={
          pending
            ? t(pending.kind === 'lock' ? 'admin.users.lock_title' : 'admin.users.unlock_title', { name: pending.account.displayName })
            : ''
        }
        message={pending ? t(pending.kind === 'lock' ? 'admin.users.lock_message' : 'admin.users.unlock_message') : undefined}
        confirmLabel={pending?.kind === 'lock' ? t('admin.users.lock') : t('admin.users.unlock')}
        tone={pending?.kind === 'lock' ? 'danger' : 'primary'}
        onCancel={() => setPending(null)}
        onConfirm={confirm}
      >
        {pending?.kind === 'lock' && (
          <TextField
            label={t('admin.users.reason_label')}
            placeholder={t('admin.users.reason_default')}
            value={reason}
            onChangeText={setReason}
            maxLength={LOCK_REASON_MAX}
            multiline
            hint={t('admin.users.reason_hint', { count: reason.trim().length, max: LOCK_REASON_MAX })}
          />
        )}
        {pending?.kind === 'lock' && (
          <TextField
            label={t('admin.users.note_label')}
            placeholder={t('admin.users.note_placeholder')}
            value={note}
            onChangeText={setNote}
            maxLength={LOCK_NOTE_MAX}
            multiline
            hint={t('admin.users.note_hint', { count: note.trim().length, max: LOCK_NOTE_MAX })}
          />
        )}
      </ConfirmDialog>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  info: { flex: 1, gap: spacing.xxs },
  name: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  sub: { fontSize: fontSize.xs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  section: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold, marginTop: spacing.md },
});
