import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { History } from 'lucide-react-native';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  useToast,
} from '@/components/common';
import { HistoryCard } from '@/components/meetup/HistoryCard';
import { routes } from '@/constants/routes';
import { usePagedList } from '@/hooks/usePagedList';
import { useTheme } from '@/hooks/useTheme';
import { meetupService } from '@/services/meetupService';
import { useFavoriteStore } from '@/store/useFavoriteStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { fontSize, spacing } from '@/theme';
import type { AppError } from '@/types/async';

/**
 * FE-14 — lịch sử meetup đã kết thúc (GET /meetups/history).
 * Chỉ hiển thị tiêu đề, thời gian và địa điểm đã chốt — không hiển thị/lưu lịch sử GPS.
 */
export default function HistoryScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<AppError | null>(null);
  const meetups = useMeetupStore((s) => s.meetups);
  const selectedMeetupCount = useMemo(
    () => meetups.filter((m) => m.status === 'selected').length,
    [meetups],
  );
  const { state, total, hasMore, loadingMore, loadMore, reload, refresh } = usePagedList(
    (offset) => meetupService.listHistory(offset),
    [],
  );

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  // Trạng thái ♥ trên từng thẻ cần danh sách yêu thích hiện tại
  useEffect(() => {
    void useFavoriteStore.getState().load();
  }, []);

  const hasFocusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      const meetupStore = useMeetupStore.getState();
      if (meetupStore.meta.status === 'idle') void meetupStore.loadMine();
      if (!hasFocusedOnce.current) {
        hasFocusedOnce.current = true;
        return;
      }
      void refreshRef.current();
      void useFavoriteStore.getState().load();
    }, []),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    setLoadMoreError(null);
    const [error] = await Promise.all([refresh(), useFavoriteStore.getState().load()]);
    setRefreshing(false);
    if (error) toast.show(t(`errors.${error.code}.description`), { tone: 'danger' });
  };

  const onLoadMore = async () => {
    setLoadMoreError(null);
    const error = await loadMore();
    if (error) {
      setLoadMoreError(error);
      toast.show(t(`errors.${error.code}.description`), { tone: 'danger' });
    }
  };

  const handleRetry = () => {
    setLoadMoreError(null);
    return reload();
  };

  const privacyHint = (
    <Text style={[styles.hint, { color: colors.subtext }]}>{t('history.privacy_hint')}</Text>
  );

  if (state.status === 'loading') {
    return (
      <Screen>
        {privacyHint}
        <LoadingState />
      </Screen>
    );
  }

  if (state.status === 'error') {
    return (
      <Screen>
        {privacyHint}
        <ErrorState error={state.error} onRetry={handleRetry} />
      </Screen>
    );
  }

  const historyItems = state.status === 'success' ? state.data : [];

  return (
    <Screen padded={false}>
      <FlatList
        data={historyItems}
        keyExtractor={(item) => item.meetupId}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListHeaderComponent={privacyHint}
        ListEmptyComponent={
          <EmptyState
            icon={History}
            title={t('history.empty_title')}
            description={
              selectedMeetupCount > 0
                ? t('history.empty_selected_description', { count: selectedMeetupCount })
                : t('history.empty_description')
            }
            actionLabel={t('history.go_meetups')}
            onAction={() => router.navigate(routes.tabMeetups)}
          />
        }
        renderItem={({ item }) => (
          <HistoryCard item={item} onPress={() => router.push(routes.meetupDetail(item.meetupId))} />
        )}
        ListFooterComponent={
          historyItems.length > 0 ? (
            <PaginationFooter
              hasMore={hasMore}
              isLoadingMore={loadingMore}
              errorMessage={
                loadMoreError ? t(`errors.${loadMoreError.code}.description`) : null
              }
              onLoadMore={onLoadMore}
              itemCount={historyItems.length}
              totalCount={total}
            />
          ) : null
        }
        onEndReached={hasMore && !loadingMore && !loadMoreError ? () => void onLoadMore() : undefined}
        onEndReachedThreshold={0.4}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: fontSize.xs },
  listContent: { padding: spacing.lg, gap: spacing.md, flexGrow: 1 },
});
