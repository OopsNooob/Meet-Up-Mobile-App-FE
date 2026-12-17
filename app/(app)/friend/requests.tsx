import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Inbox, SearchX, Send } from 'lucide-react-native';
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
import { FriendRow } from '@/components/friend/FriendRow';
import { RelationshipActions } from '@/components/friend/RelationshipActions';
import { routes } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useFriendRequests } from '@/hooks/useFriends';
import { useTheme } from '@/hooks/useTheme';
import { useFriendStore } from '@/store/useFriendStore';
import { spacing } from '@/theme';
import type { FriendRequestDirection } from '@/types/friend';
import { getFriendErrorMessage } from '@/utils/friendErrors';
import { matchesSearchQuery, normalizeSearchText } from '@/utils/search';

// FE-03: lời mời đã nhận (chấp nhận/từ chối) và đã gửi (chỉ xem — BE-03 chưa có API hủy), hỗ trợ tìm theo tên.
export default function FriendRequestsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { incoming, outgoing, incomingState, outgoingState, refresh } = useFriendRequests();
  const [tab, setTab] = useState<FriendRequestDirection>('incoming');
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const isIncoming = tab === 'incoming';
  const activeRequests = isIncoming ? incoming : outgoing;
  const activeState = isIncoming ? incomingState : outgoingState;

  const normalizedQuery = normalizeSearchText(searchQuery);
  const filteredRequests = useMemo(
    () =>
      normalizedQuery
        ? activeRequests.filter((req) => matchesSearchQuery(req.user.name, normalizedQuery))
        : activeRequests,
    [activeRequests, normalizedQuery],
  );

  const { visibleItems, hasMore, isLoadingMore, loadMore, reset } = useClientPagination(
    filteredRequests,
    { initialCount: 15, pageSize: 15, resetKey: `${tab}:${normalizedQuery}` },
  );

  useFocusEffect(
    useCallback(() => {
      void useFriendStore.getState().refreshAll();
    }, []),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    const error = await useFriendStore.getState().refreshAll();
    reset();
    setRefreshing(false);
    if (error) toast.show(getFriendErrorMessage(t, error), { tone: 'danger' });
  };

  return (
    <Screen padded={false} keyboardAvoiding>
      <View style={styles.controls}>
        <View style={styles.tabs} accessibilityRole="tablist">
          <Button
            label={t('friend.incoming_tab', { count: incoming.length })}
            variant={isIncoming ? 'primary' : 'secondary'}
            size="sm"
            style={styles.tab}
            onPress={() => setTab('incoming')}
          />
          <Button
            label={t('friend.outgoing_tab', { count: outgoing.length })}
            variant={isIncoming ? 'secondary' : 'primary'}
            size="sm"
            style={styles.tab}
            onPress={() => setTab('outgoing')}
          />
        </View>
        <SearchInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('friend.requests_search_placeholder')}
          testID="friend-requests-search"
        />
      </View>

      {activeState.status === 'loading' ? (
        <LoadingState />
      ) : activeState.status === 'error' ? (
        <ErrorState error={activeState.error} onRetry={refresh} />
      ) : (
        <FlatList
          data={visibleItems}
          keyExtractor={(request) => request.id}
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
            normalizedQuery.length > 0 && activeRequests.length > 0 ? (
              <EmptyState
                icon={SearchX}
                title={t('friend.requests_search_empty_title')}
                description={t('friend.requests_search_empty_description')}
                actionLabel={t('common.clear_search')}
                onAction={() => setSearchQuery('')}
              />
            ) : isIncoming ? (
              <EmptyState icon={Inbox} title={t('friend.incoming_empty_title')} />
            ) : (
              <EmptyState
                icon={Send}
                title={t('friend.outgoing_empty_title')}
                actionLabel={t('friend.find_friends')}
                onAction={() => router.push(routes.friendSearch)}
              />
            )
          }
          renderItem={({ item: request }) => (
            <FriendRow user={request.user} actions={<RelationshipActions user={request.user} />} />
          )}
          ListFooterComponent={
            filteredRequests.length > 0 ? (
              <PaginationFooter
                hasMore={hasMore}
                isLoadingMore={isLoadingMore}
                onLoadMore={loadMore}
                itemCount={visibleItems.length}
                totalCount={filteredRequests.length}
              />
            ) : null
          }
          onEndReached={hasMore ? loadMore : undefined}
          onEndReachedThreshold={0.4}
        />
      )}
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
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: { flex: 1 },
  listContent: { padding: spacing.lg, gap: spacing.sm, flexGrow: 1 },
});
