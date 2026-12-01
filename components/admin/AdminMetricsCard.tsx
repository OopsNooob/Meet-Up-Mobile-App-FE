import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Activity } from 'lucide-react-native';
import { Badge, Button, Card, SkeletonBox } from '@/components/common';
import { useTheme } from '@/hooks/useTheme';
import { ADMIN_DIRECTORY_API_ENABLED, adminService } from '@/services/adminService';
import { systemService } from '@/services/systemService';
import { fontSize, fontWeight, spacing } from '@/theme';
import type { AdminMetricsResponse, NotReadyResponse, ReadyResponse } from '@/types/api';
import { getApiErrorText } from '@/utils/apiError';

/** BE chưa có GET /admin/metrics → khi dùng BE thật chỉ kiểm tra trạng thái dịch vụ (/health/ready). */
const SHOW_METRICS = ADMIN_DIRECTORY_API_ENABLED;

const fetchAll = () =>
  Promise.allSettled([
    SHOW_METRICS ? adminService.getMetrics() : Promise.reject<AdminMetricsResponse>(new Error('metrics_unavailable')),
    systemService.getReadiness(),
  ]);

type Loaded<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'success'; data: T };

/**
 * FE-18 — số liệu cơ bản + trạng thái dịch vụ cho admin. Lỗi từng phần hiển thị riêng, không chặn danh sách.
 * BE thật chưa có số liệu → chỉ hiện trạng thái dịch vụ.
 */
export function AdminMetricsCard({ refreshKey }: { refreshKey: number }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [metrics, setMetrics] = useState<Loaded<AdminMetricsResponse>>({ status: 'loading' });
  const [health, setHealth] = useState<Loaded<ReadyResponse | NotReadyResponse>>({ status: 'loading' });

  const apply = useCallback(
    ([m, h]: Awaited<ReturnType<typeof fetchAll>>) => {
      setMetrics(
        m.status === 'fulfilled'
          ? { status: 'success', data: m.value }
          : { status: 'error', message: getApiErrorText(t, m.reason).description },
      );
      setHealth(
        h.status === 'fulfilled'
          ? { status: 'success', data: h.value }
          : { status: 'error', message: getApiErrorText(t, h.reason).description },
      );
    },
    [t],
  );

  const load = async () => {
    setMetrics({ status: 'loading' });
    apply(await fetchAll());
  };

  useEffect(() => {
    let active = true;
    void fetchAll().then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
  }, [apply, refreshKey]);

  const stats: { key: keyof AdminMetricsResponse; label: string }[] = [
    { key: 'totalUsers', label: t('admin.metrics.total_users') },
    { key: 'lockedUsers', label: t('admin.metrics.locked_users') },
    { key: 'activeMeetups', label: t('admin.metrics.active_meetups') },
    { key: 'finishedMeetups', label: t('admin.metrics.finished_meetups') },
    { key: 'openReports', label: t('admin.metrics.open_reports') },
  ];

  return (
    <Card style={styles.card} testID="admin-metrics">
      <View style={styles.header}>
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          {t(SHOW_METRICS ? 'admin.metrics.title' : 'admin.health.title')}
        </Text>
        {health.status === 'success' ? (
          <Badge
            icon={Activity}
            tone={health.data.status === 'ready' ? 'success' : 'warning'}
            label={t(health.data.status === 'ready' ? 'admin.health.ready' : 'admin.health.not_ready')}
          />
        ) : health.status === 'error' ? (
          <Badge icon={Activity} tone="danger" label={t('admin.health.unreachable')} />
        ) : null}
      </View>

      {SHOW_METRICS && metrics.status === 'loading' && <SkeletonBox height={fontSize.xxl * 2} />}
      {SHOW_METRICS && metrics.status === 'error' && (
        <View style={styles.errorRow}>
          <Text style={[styles.error, { color: colors.subtext }]}>{metrics.message}</Text>
          <Button label={t('common.retry')} size="sm" variant="ghost" onPress={load} />
        </View>
      )}
      {SHOW_METRICS && metrics.status === 'success' && (
        <View style={styles.grid}>
          {stats.map((s) => (
            <View key={s.key} style={[styles.stat, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.value, { color: colors.text }]}>{String(metrics.data[s.key])}</Text>
              <Text style={[styles.label, { color: colors.subtext }]} numberOfLines={2}>
                {s.label}
              </Text>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: { flexBasis: '30%', flexGrow: 1, padding: spacing.md, borderRadius: spacing.sm, gap: spacing.xxs },
  value: { fontSize: fontSize.xl, fontWeight: fontWeight.bold },
  label: { fontSize: fontSize.xs },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  error: { flex: 1, fontSize: fontSize.sm },
});
