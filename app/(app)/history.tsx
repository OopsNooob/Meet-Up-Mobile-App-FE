import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { History, SearchX } from 'lucide-react-native';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  SearchInput,
  useToast,
} from '@/components/common';
import { HistoryCard } from '@/components/meetup/HistoryCard';
import {
  buildMeetupPlaceTypeOptions,
  MeetupPlaceTypeFilterBar,
  MeetupPlaceTypeFilterModal,
} from '@/components/meetup/MeetupPlaceTypeFilterModal';
import { routes } from '@/constants/routes';
import { usePagedList } from '@/hooks/usePagedList';
import { useTheme } from '@/hooks/useTheme';
import { meetupService } from '@/services/meetupService';
import { useFavoriteStore } from '@/store/useFavoriteStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { fontSize, spacing } from '@/theme';
import type { AppError } from '@/types/async';

const HISTORY_SEARCH_DEBOUNCE_MS = 350;

/**
 * FE-14 — lịch sử meetup đã kết thúc (GET /meetups/history).
 * Hỗ trợ tìm theo tên (`q`) và lọc nhiều loại địa điểm (`placeTypes`), không hiển thị/lưu GPS.
 */
export default function HistoryScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<AppError | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedPlaceTypes, setSelectedPlaceTypes] = useState<string[]>([]);
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  const meetups = useMeetupStore((s) => s.meetups);
  const selectedMeetupCount = useMemo(
    () => meetups.filter((m) => m.status === 'selected').length,
    [meetups],
  );

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
      setLoadMoreError(null);
    }, HISTORY_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    if (!text.trim()) {
      setDebouncedQuery('');
      setLoadMoreError(null);
    }
  };

  const applyPlaceTypes = (nextTypes: string[]) => {
    setSelectedPlaceTypes(nextTypes);
    setFilterModalOpen(false);
    setLoadMoreError(null);
  };

  const removePlaceType = (placeType: string) => {
    setSelectedPlaceTypes((prev) =>
      prev.filter((item) => item.toLowerCase() !== placeType.toLowerCase()),
    );
    setLoadMoreError(null);
  };

  const clearPlaceTypes = () => {
    setSelectedPlaceTypes([]);
    setLoadMoreError(null);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setDebouncedQuery('');
    setSelectedPlaceTypes([]);
    setLoadMoreError(null);
  };

  const placeTypesKey = selectedPlaceTypes.join(',');
  const { state, total, hasMore, loadingMore, loadMore, reload, refresh } = usePagedList(
    (offset) =>
      meetupService.listHistory(offset, undefined, {
        q: debouncedQuery || undefined,
        placeTypes: selectedPlaceTypes.length > 0 ? selectedPlaceTypes : undefined,
      }),
    [debouncedQuery, placeTypesKey],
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

  const historyItems = useMemo(
    () => (state.status === 'success' ? state.data : []),
    [state],
  );
  const hasActiveFilters = Boolean(debouncedQuery || selectedPlaceTypes.length > 0);
  const placeTypeOptions = useMemo(
    () =>
      buildMeetupPlaceTypeOptions([
        ...historyItems.map((item) => item.placeType),
        ...selectedPlaceTypes,
      ]),
    [historyItems, selectedPlaceTypes],
  );

  return (
    <Screen padded={false} keyboardAvoiding>
      <View style={styles.controls}>
        <Text style={[styles.hint, { color: colors.subtext }]}>{t('history.privacy_hint')}</Text>
        <SearchInput
          value={searchQuery}
          onChangeText={handleSearchChange}
          placeholder={t('history.search_placeholder')}
          testID="history-search"
        />
        <MeetupPlaceTypeFilterBar
          selectedTypes={selectedPlaceTypes}
          onOpenModal={() => setFilterModalOpen(true)}
          onRemoveType={removePlaceType}
          onClear={clearPlaceTypes}
          testIDPrefix="history-type-filter"
        />
      </View>

      {state.status === 'loading' ? (
        <LoadingState />
      ) : state.status === 'error' ? (
        <ErrorState error={state.error} onRetry={handleRetry} />
      ) : (
        <FlatList
          data={historyItems}
          keyExtractor={(item) => item.meetupId}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            hasActiveFilters ? (
              <EmptyState
                icon={SearchX}
                title={t('history.search_empty_title')}
                description={t('history.search_empty_description')}
                actionLabel={t('common.clear_filters')}
                onAction={clearFilters}
              />
            ) : (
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
            )
          }
          renderItem={({ item }) => (
            <HistoryCard
              item={item}
              onPress={() => router.push(routes.meetupDetail(item.meetupId))}
            />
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
          onEndReached={
            hasMore && !loadingMore && !loadMoreError ? () => void onLoadMore() : undefined
          }
          onEndReachedThreshold={0.4}
        />
      )}

      <MeetupPlaceTypeFilterModal
        visible={filterModalOpen}
        options={placeTypeOptions}
        selectedTypes={selectedPlaceTypes}
        onApply={applyPlaceTypes}
        onClose={() => setFilterModalOpen(false)}
        testIDPrefix="history-type-filter"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  controls: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xs,
    gap: spacing.sm,
  },
  hint: { fontSize: fontSize.xs },
  listContent: { padding: spacing.lg, gap: spacing.md, flexGrow: 1 },
});
