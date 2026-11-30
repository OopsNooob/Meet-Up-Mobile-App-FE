import { useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Eye, Flag, XCircle, type LucideIcon } from 'lucide-react-native';
import { AsyncView, Badge, Button, Card, ConfirmDialog, Screen, useToast } from '@/components/common';
import { OptionChips } from '@/components/meetup/OptionChips';
import { usePagedList } from '@/hooks/usePagedList';
import { useTheme } from '@/hooks/useTheme';
import { ADMIN_PAGE_SIZE, adminService } from '@/services/adminService';
import { fontSize, fontWeight, spacing, type Tone } from '@/theme';
import type { AdminReportResponse, AdminReportStatus, UpdateAdminReportRequest } from '@/types/api';
import { getApiErrorText } from '@/utils/apiError';
import { formatMeetupDateTime } from '@/utils/meetup';

type Filter = 'all' | AdminReportStatus;
type NextStatus = UpdateAdminReportRequest['status'];

const FILTERS: Filter[] = ['open', 'reviewing', 'resolved', 'dismissed', 'all'];
const STATUS_TONE: Record<AdminReportStatus, Tone> = { open: 'warning', reviewing: 'info', resolved: 'success', dismissed: 'neutral' };
const NEXT: Record<AdminReportStatus, NextStatus[]> = {
  open: ['reviewing', 'resolved', 'dismissed'],
  reviewing: ['resolved', 'dismissed'],
  resolved: [],
  dismissed: [],
};
const ACTION_ICON: Record<NextStatus, LucideIcon> = { reviewing: Eye, resolved: CheckCircle2, dismissed: XCircle };

/** FE-18 — báo cáo vi phạm: lọc theo trạng thái, chuyển open → reviewing → resolved/dismissed (có xác nhận). */
export default function AdminReportsScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('open');
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState<{ report: AdminReportResponse; next: NextStatus } | null>(null);

  const { state, hasMore, loadingMore, loadMore, reload, refresh, updateItem } = usePagedList(
    (offset) =>
      adminService.listReports({ status: filter === 'all' ? undefined : filter, offset, limit: ADMIN_PAGE_SIZE }),
    [filter],
  );

  const onRefresh = async () => {
    setRefreshing(true);
    const error = await refresh();
    setRefreshing(false);
    if (error) toast.show(t(`errors.${error.code}.description`), { tone: 'danger' });
  };

  const confirm = async () => {
    if (!pending) return;
    let updated: AdminReportResponse;
    try {
      updated = await adminService.updateReport(pending.report.id, pending.next);
    } catch (err) {
      throw { code: 'unknown', message: getApiErrorText(t, err).description };
    }
    updateItem((r) => r.id === updated.id, () => updated);
    setPending(null);
    toast.show(t('admin.reports.toast_updated', { status: t(`admin.reports.status_${updated.status}`) }), { tone: 'success' });
  };

  return (
    <Screen
      scroll
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <OptionChips<Filter>
        options={FILTERS}
        value={filter}
        onChange={setFilter}
        getLabel={(f) => t(`admin.reports.filter_${f}`)}
        label={t('admin.reports.filter_label')}
      />

      <AsyncView state={state} onRetry={reload} empty={{ icon: Flag, title: t('admin.reports.empty') }}>
        {(reports) => (
          <View style={styles.list}>
            {reports.map((report) => (
              <Card key={report.id} style={styles.card} testID={`admin-report-${report.id}`}>
                <View style={styles.header}>
                  <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
                    {t('admin.reports.reported_user', { name: report.reportedUser?.displayName ?? t('admin.reports.unknown_user') })}
                  </Text>
                  <Badge label={t(`admin.reports.status_${report.status}`)} tone={STATUS_TONE[report.status]} />
                </View>
                <Text style={[styles.reason, { color: colors.text }]}>{report.reason}</Text>
                <Text style={[styles.meta, { color: colors.subtext }]}>
                  {t('admin.reports.meta', {
                    reporter: report.reporter?.displayName ?? t('admin.reports.unknown_user'),
                    time: formatMeetupDateTime(report.createdAt, i18n.language),
                  })}
                </Text>
                {report.reportedUser?.isLocked && (
                  <Text style={[styles.meta, { color: colors.danger }]}>{t('admin.reports.user_locked')}</Text>
                )}
                {NEXT[report.status].length > 0 && (
                  <View style={styles.actions}>
                    {NEXT[report.status].map((next) => (
                      <Button
                        key={next}
                        label={t(`admin.reports.action_${next}`)}
                        icon={ACTION_ICON[next]}
                        size="sm"
                        variant={next === 'resolved' ? 'primary' : next === 'dismissed' ? 'ghost' : 'secondary'}
                        onPress={() => setPending({ report, next })}
                      />
                    ))}
                  </View>
                )}
              </Card>
            ))}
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
        title={pending ? t(`admin.reports.confirm_${pending.next}_title`) : ''}
        message={pending ? t('admin.reports.confirm_message', { name: pending.report.reportedUser?.displayName ?? t('admin.reports.unknown_user') }) : undefined}
        confirmLabel={pending ? t(`admin.reports.action_${pending.next}`) : undefined}
        tone={pending?.next === 'dismissed' ? 'danger' : 'primary'}
        onCancel={() => setPending(null)}
        onConfirm={confirm}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  card: { gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  title: { flex: 1, fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  reason: { fontSize: fontSize.sm, lineHeight: fontSize.sm * 1.4 },
  meta: { fontSize: fontSize.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
});
