import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Inbox, Send } from 'lucide-react-native';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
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

// FE-03: lời mời đã nhận (chấp nhận/từ chối) và đã gửi (chỉ xem — BE-03 chưa có API hủy). Xử lý xong thì tự rời danh sách.
export default function FriendRequestsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { incoming, outgoing, incomingState, outgoingState, refresh } = useFriendRequests();
  const [tab, setTab] = useState<FriendRequestDirection>('incoming');
  const [refreshing, setRefreshing] = useState(false);

  const isIncoming = tab === 'incoming';
  const activeRequests = isIncoming ? incoming : outgoing;
  const activeState = isIncoming ? incomingState : outgoingState;

  const { visibleItems, hasMore, isLoadingMore, loadMore, reset } = useClientPagination(
    activeRequests,
    { initialCount: 15, pageSize: 15, resetKey: tab },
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

  const tabsBar = (
    <View style={styles.tabsWrap}>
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
    </View>
  );

  if (activeState.status === 'loading') {
    return (
      <Screen padded={false}>
        {tabsBar}
        <LoadingState />
      </Screen>
    );
  }

  if (activeState.status === 'error') {
    return (
      <Screen padded={false}>
        {tabsBar}
        <ErrorState error={activeState.error} onRetry={refresh} />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      {tabsBar}
      <FlatList
        data={visibleItems}
        keyExtractor={(request) => request.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListEmptyComponent={
          isIncoming ? (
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
          activeRequests.length > 0 ? (
            <PaginationFooter
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              onLoadMore={loadMore}
              itemCount={visibleItems.length}
              totalCount={activeRequests.length}
            />
          ) : null
        }
        onEndReached={hasMore ? loadMore : undefined}
        onEndReachedThreshold={0.4}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabsWrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: { flex: 1 },
  listContent: { padding: spacing.lg, gap: spacing.sm, flexGrow: 1 },
});
