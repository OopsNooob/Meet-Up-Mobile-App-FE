import { useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { History } from 'lucide-react-native';
import { AsyncView, Button, Screen, useToast } from '@/components/common';
import { HistoryCard } from '@/components/meetup/HistoryCard';
import { routes } from '@/constants/routes';
import { usePagedList } from '@/hooks/usePagedList';
import { useTheme } from '@/hooks/useTheme';
import { meetupService } from '@/services/meetupService';
import { useFavoriteStore } from '@/store/useFavoriteStore';
import { fontSize, spacing } from '@/theme';

/**
 * FE-14 — lịch sử meetup đã kết thúc (GET /meetups/history).
 * Chỉ hiển thị tiêu đề, thời gian và địa điểm đã chốt — không hiển thị/lưu lịch sử GPS.
 */
export default function HistoryScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const { state, hasMore, loadingMore, loadMore, reload, refresh } = usePagedList(
    (offset) => meetupService.listHistory(offset),
    [],
  );

  // Trạng thái ♥ trên từng thẻ cần danh sách yêu thích hiện tại
  useEffect(() => {
    void useFavoriteStore.getState().load();
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    const [error] = await Promise.all([refresh(), useFavoriteStore.getState().load()]);
    setRefreshing(false);
    if (error) toast.show(t(`errors.${error.code}.description`), { tone: 'danger' });
  };

  const onLoadMore = async () => {
    const error = await loadMore();
    if (error) toast.show(t(`errors.${error.code}.description`), { tone: 'danger' });
  };

  return (
    <Screen
      scroll
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <Text style={[styles.hint, { color: colors.subtext }]}>{t('history.privacy_hint')}</Text>
      <AsyncView
        state={state}
        onRetry={reload}
        empty={{
          icon: History,
          title: t('history.empty_title'),
          description: t('history.empty_description'),
          actionLabel: t('history.go_meetups'),
          onAction: () => router.navigate(routes.tabMeetups),
        }}
      >
        {(items) => (
          <View style={styles.list}>
            {items.map((item) => (
              <HistoryCard key={item.meetupId} item={item} onPress={() => router.push(routes.meetupDetail(item.meetupId))} />
            ))}
            {hasMore && (
              <Button label={t('common.load_more')} variant="ghost" loading={loadingMore} onPress={onLoadMore} />
            )}
          </View>
        )}
      </AsyncView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: fontSize.xs },
  list: { gap: spacing.md },
});
