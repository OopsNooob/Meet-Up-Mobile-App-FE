import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CalendarPlus, Inbox, SearchX } from 'lucide-react-native';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  SearchInput,
  useToast,
} from '@/components/common';
import { MeetupCard } from '@/components/meetup/MeetupCard';
import {
  buildMeetupPlaceTypeOptions,
  MeetupPlaceTypeFilterBar,
  MeetupPlaceTypeFilterModal,
} from '@/components/meetup/MeetupPlaceTypeFilterModal';
import { getMyMember } from '@/constants/meetup';
import { routes } from '@/constants/routes';
import { useMeetupInvitationCount } from '@/hooks/useMeetupInvitations';
import { usePagedList } from '@/hooks/usePagedList';
import { useTheme } from '@/hooks/useTheme';
import { MEETUP_LIST_PAGE_SIZE, meetupService } from '@/services/meetupService';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { spacing } from '@/theme';
import type { AppError } from '@/types/async';
import type { Meetup } from '@/types/meetup';
import { getMeetupErrorMessage } from '@/utils/meetup';

const MEETUP_SEARCH_DEBOUNCE_MS = 350;

export default function MeetupsTab() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const meetups = useMeetupStore((s) => s.meetups);
  const details = useMeetupStore((s) => s.details);
  const meta = useMeetupStore((s) => s.meta);
  const total = useMeetupStore((s) => s.total);
  const hasMore = useMeetupStore((s) => s.hasMore);
  const loadingMore = useMeetupStore((s) => s.loadingMore);
  const loadMoreError = useMeetupStore((s) => s.loadMoreError);
  const invitationCount = useMeetupInvitationCount();

  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedPlaceTypes, setSelectedPlaceTypes] = useState<string[]>([]);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [filteredLoadMoreError, setFilteredLoadMoreError] = useState<AppError | null>(null);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
      setFilteredLoadMoreError(null);
    }, MEETUP_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    if (!text.trim()) {
      setDebouncedQuery('');
      setFilteredLoadMoreError(null);
    }
  };

  const applyPlaceTypes = (nextTypes: string[]) => {
    setSelectedPlaceTypes(nextTypes);
    setFilterModalOpen(false);
    setFilteredLoadMoreError(null);
  };

  const removePlaceType = (placeType: string) => {
    setSelectedPlaceTypes((prev) =>
      prev.filter((item) => item.toLowerCase() !== placeType.toLowerCase()),
    );
    setFilteredLoadMoreError(null);
  };

  const clearPlaceTypes = () => {
    setSelectedPlaceTypes([]);
    setFilteredLoadMoreError(null);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setDebouncedQuery('');
    setSelectedPlaceTypes([]);
    setFilteredLoadMoreError(null);
  };

  const placeTypesKey = selectedPlaceTypes.join(',');
  const hasActiveFilters = Boolean(debouncedQuery || selectedPlaceTypes.length > 0);

  // Giữ useMeetupStore.meetups làm nguồn chuẩn chưa lọc cho các màn khác; khi lọc dùng phân trang cục bộ.
  const filteredList = usePagedList<Meetup>(
    (offset) =>
      hasActiveFilters
        ? meetupService.listPage(offset, MEETUP_LIST_PAGE_SIZE, {
            q: debouncedQuery || undefined,
            placeTypes: selectedPlaceTypes.length > 0 ? selectedPlaceTypes : undefined,
          })
        : Promise.resolve({ items: [], total: 0, offset: 0, limit: MEETUP_LIST_PAGE_SIZE }),
    [hasActiveFilters, debouncedQuery, placeTypesKey],
  );

  const hasActiveFiltersRef = useRef(hasActiveFilters);
  const filteredRefreshRef = useRef(filteredList.refresh);
  useEffect(() => {
    hasActiveFiltersRef.current = hasActiveFilters;
    filteredRefreshRef.current = filteredList.refresh;
  });

  const hasFocusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      void useMeetupStore.getState().loadMine();
      if (!hasFocusedOnce.current) {
        hasFocusedOnce.current = true;
        return;
      }
      if (hasActiveFiltersRef.current) {
        void filteredRefreshRef.current();
      }
    }, []),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    setFilteredLoadMoreError(null);
    const store = useMeetupStore.getState();
    const [mineError, , filteredError] = await Promise.all([
      store.loadMine({ reset: true }),
      store.loadInvitations(),
      hasActiveFilters ? filteredList.refresh() : Promise.resolve(null),
    ]);
    setRefreshing(false);
    const err = hasActiveFilters ? (filteredError ?? mineError) : mineError;
    if (err) toast.show(getMeetupErrorMessage(t, err), { tone: 'danger' });
  };

  const handleLoadMore = async () => {
    if (hasActiveFilters) {
      setFilteredLoadMoreError(null);
      const error = await filteredList.loadMore();
      if (error) {
        setFilteredLoadMoreError(error);
        toast.show(getMeetupErrorMessage(t, error), { tone: 'danger' });
      }
      return;
    }
    const error = await useMeetupStore.getState().loadMoreMine();
    if (error) toast.show(getMeetupErrorMessage(t, error), { tone: 'danger' });
  };

  const handleRetry = () => {
    if (hasActiveFilters) {
      setFilteredLoadMoreError(null);
      return void filteredList.reload();
    }
    return void useMeetupStore.getState().loadMine();
  };

  const activeItems = useMemo(
    () =>
      hasActiveFilters
        ? filteredList.state.status === 'success'
          ? filteredList.state.data
          : []
        : meetups,
    [hasActiveFilters, filteredList.state, meetups],
  );
  const isError = hasActiveFilters
    ? filteredList.state.status === 'error'
    : meta.status === 'error' && Boolean(meta.error);
  const activeError = hasActiveFilters
    ? filteredList.state.status === 'error'
      ? filteredList.state.error
      : undefined
    : meta.error;
  const isLoading = hasActiveFilters
    ? filteredList.state.status === 'loading'
    : meta.status !== 'success';
  const activeHasMore = hasActiveFilters ? filteredList.hasMore : hasMore;
  const activeLoadingMore = hasActiveFilters ? filteredList.loadingMore : loadingMore;
  const activeLoadMoreError = hasActiveFilters ? filteredLoadMoreError : loadMoreError;
  const activeTotal = hasActiveFilters
    ? filteredList.total
    : Math.max(total, meetups.length);

  const placeTypeOptions = useMemo(
    () =>
      buildMeetupPlaceTypeOptions([
        ...meetups.map((item) => item.placeType),
        ...activeItems.map((item) => item.placeType),
        ...selectedPlaceTypes,
      ]),
    [meetups, activeItems, selectedPlaceTypes],
  );

  return (
    <Screen edges={['left', 'right']} padded={false} keyboardAvoiding>
      <View style={styles.controls}>
        <View style={styles.actions}>
          <Button
            label={t('meetup.create')}
            icon={CalendarPlus}
            style={styles.action}
            onPress={() => router.push(routes.meetupCreate)}
            testID="meetup-create-button"
          />
          <Button
            label={
              invitationCount > 0
                ? t('meetup.invitation.button_with_count', { count: invitationCount })
                : t('screens.meetup_invitations')
            }
            icon={Inbox}
            variant={invitationCount > 0 ? 'primary' : 'secondary'}
            style={styles.action}
            onPress={() => router.push(routes.meetupInvitations)}
            testID="meetup-invitations-button"
          />
        </View>
        <SearchInput
          value={searchQuery}
          onChangeText={handleSearchChange}
          placeholder={t('meetup.search_placeholder')}
          testID="meetups-search"
        />
        <MeetupPlaceTypeFilterBar
          selectedTypes={selectedPlaceTypes}
          onOpenModal={() => setFilterModalOpen(true)}
          onRemoveType={removePlaceType}
          onClear={clearPlaceTypes}
          testIDPrefix="meetups-type-filter"
        />
      </View>

      {isError && activeError ? (
        <ErrorState error={activeError} onRetry={handleRetry} />
      ) : isLoading ? (
        <LoadingState />
      ) : (
        <FlatList
          data={activeItems}
          keyExtractor={(m) => m.id}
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
                title={t('meetup.search_empty_title')}
                description={t('meetup.search_empty_description')}
                actionLabel={t('common.clear_filters')}
                onAction={clearFilters}
              />
            ) : (
              <EmptyState
                icon={CalendarPlus}
                title={t('meetup.list_empty')}
                description={t('meetup.list.empty_description')}
                actionLabel={t('meetup.create')}
                onAction={() => router.push(routes.meetupCreate)}
              />
            )
          }
          renderItem={({ item: meetup }) => (
            <MeetupCard
              meetup={meetup}
              isOrganizer={meetup.organizerId === myId}
              myStatus={
                details[meetup.id] ? getMyMember(details[meetup.id], myId)?.status : undefined
              }
              onPress={() => router.push(routes.meetupDetail(meetup.id))}
            />
          )}
          ListFooterComponent={
            activeItems.length > 0 ? (
              <PaginationFooter
                hasMore={activeHasMore}
                isLoadingMore={activeLoadingMore}
                errorMessage={
                  activeLoadMoreError ? getMeetupErrorMessage(t, activeLoadMoreError) : null
                }
                onLoadMore={() => void handleLoadMore()}
                itemCount={activeItems.length}
                totalCount={activeTotal}
              />
            ) : null
          }
          onEndReached={
            activeHasMore && !activeLoadingMore && !activeLoadMoreError
              ? () => void handleLoadMore()
              : undefined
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
        testIDPrefix="meetups-type-filter"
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
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  listContent: { padding: spacing.lg, gap: spacing.md, flexGrow: 1 },
});
