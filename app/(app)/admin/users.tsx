import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Flag, Lock, LockOpen, Shield, Users } from 'lucide-react-native';
import { AdminMetricsCard } from '@/components/admin/AdminMetricsCard';
import { AsyncView, Avatar, Badge, Button, Card, ConfirmDialog, Screen, TextField, useToast } from '@/components/common';
import { routes } from '@/constants/routes';
import { usePagedList } from '@/hooks/usePagedList';
import { useTheme } from '@/hooks/useTheme';
import { ADMIN_PAGE_SIZE, adminService, LOCK_REASON_MAX } from '@/services/adminService';
import { useAuthStore } from '@/store/useAuthStore';
import { fontSize, fontWeight, spacing } from '@/theme';
import type { AdminAccountResponse } from '@/types/api';
import { getApiErrorText } from '@/utils/apiError';

const SEARCH_DEBOUNCE_MS = 400;
const LOCK_REASON_MIN = 5;

type Pending = { kind: 'lock' | 'unlock'; account: AdminAccountResponse } | null;

/**
 * FE-18 — quản lý tài khoản: số liệu cơ bản, tìm kiếm, khóa (bắt buộc lý do) / mở khóa.
 * Mọi thao tác qua ConfirmDialog; lỗi hiện ngay trong dialog (ADMIN_SELF_LOCK, mất mạng...).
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
  const [refreshing, setRefreshing] = useState(false);
  const [metricsKey, setMetricsKey] = useState(0);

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

  const openDialog = (kind: 'lock' | 'unlock', account: AdminAccountResponse) => {
    setReason('');
    setPending({ kind, account });
  };

  const confirm = async () => {
    if (!pending) return;
    const { kind, account } = pending;
    try {
      if (kind === 'lock') await adminService.lock(account.id, reason);
      else await adminService.unlock(account.id);
    } catch (err) {
      throw { code: 'unknown', message: getApiErrorText(t, err).description };
    }
    updateItem(
      (a) => a.id === account.id,
      (a) => ({ ...a, isLocked: kind === 'lock', lockedReason: kind === 'lock' ? reason.trim() : null }),
    );
    setMetricsKey((k) => k + 1);
    setPending(null);
    toast.show(t(kind === 'lock' ? 'admin.users.toast_locked' : 'admin.users.toast_unlocked', { name: account.displayName }), {
      tone: 'success',
    });
  };

  const reasonTooShort = reason.trim().length < LOCK_REASON_MIN;

  return (
    <Screen
      scroll
      keyboardAvoiding
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <AdminMetricsCard refreshKey={metricsKey} />
      <Button label={t('screens.admin_reports')} icon={Flag} variant="secondary" fullWidth onPress={() => router.push(routes.adminReports)} />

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
        empty={{ icon: Users, title: t(debounced ? 'admin.users.no_match' : 'admin.users.empty') }}
      >
        {(accounts) => (
          <View style={styles.list}>
            {accounts.map((account) => {
              const isMe = account.id === myId;
              return (
                <Card key={account.id} style={styles.row} testID={`admin-account-${account.id}`}>
                  <Avatar name={account.displayName} uri={account.avatarUrl} />
                  <View style={styles.info}>
                    <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                      {account.displayName}
                    </Text>
                    <Text style={[styles.sub, { color: colors.subtext }]} numberOfLines={1}>
                      {account.email}
                    </Text>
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
            })}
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
        confirmDisabled={pending?.kind === 'lock' && reasonTooShort}
        onCancel={() => setPending(null)}
        onConfirm={confirm}
      >
        {pending?.kind === 'lock' && (
          <TextField
            label={t('admin.users.reason_label')}
            placeholder={t('admin.users.reason_placeholder')}
            value={reason}
            onChangeText={setReason}
            maxLength={LOCK_REASON_MAX}
            multiline
            hint={t('admin.users.reason_hint', { min: LOCK_REASON_MIN, count: reason.trim().length, max: LOCK_REASON_MAX })}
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
});
