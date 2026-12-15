import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SearchX, Users } from 'lucide-react-native';
import {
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
import { useTheme } from '@/hooks/useTheme';
import { useUserSearch } from '@/hooks/useUserSearch';
import { useFriendStore } from '@/store/useFriendStore';
import { fontSize, fontWeight, spacing } from '@/theme';
import { getFriendErrorMessage } from '@/utils/friendErrors';

// FE-03: gợi ý người dùng phân trang khi ô tìm kiếm trống + tìm người dùng theo tên/email để gửi lời mời.
export default function FriendSearchScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const { mode, state, total, hasMore, loadingMore, loadMoreError, loadMore, retry, refresh } =
    useUserSearch(query);

  // Quan hệ trên từng kết quả suy ra từ danh sách bạn/lời mời → cần danh sách mới nhất
  useFocusEffect(
    useCallback(() => {
      void useFriendStore.getState().refreshAll();
    }, []),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    const [listErr, storeErr] = await Promise.all([
      refresh(),
      useFriendStore.getState().refreshAll(),
    ]);
    setRefreshing(false);
    const err = listErr ?? storeErr;
    if (err) toast.show(getFriendErrorMessage(t, err), { tone: 'danger' });
  };

  return (
    <Screen padded={false} keyboardAvoiding>
      <View style={styles.searchBar}>
        <SearchInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('friend.search_placeholder')}
          testID="friend-search-input"
        />
      </View>

      {state.status === 'loading' ? (
        <LoadingState />
      ) : state.status === 'error' ? (
        <ErrorState error={state.error} onRetry={() => void retry()} />
      ) : (
        (() => {
          const items = state.status === 'success' ? state.data : [];
          return (
            <FlatList
              data={items}
              keyExtractor={(result) => result.user.id}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.listContent}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={colors.primary}
                />
              }
              ListHeaderComponent={
                mode === 'discover' && items.length > 0 ? (
                  <Text
                    style={[styles.sectionTitle, { color: colors.subtext }]}
                    accessibilityRole="header"
                  >
                    {t('friend.discover_section_title')}
                  </Text>
                ) : null
              }
              ListEmptyComponent={
                mode === 'discover' ? (
                  <EmptyState
                    icon={Users}
                    title={t('friend.discover_empty_title')}
                    description={t('friend.discover_empty_description')}
                  />
                ) : (
                  <EmptyState
                    icon={SearchX}
                    title={t('friend.search_empty_title')}
                    description={t('friend.search_empty_description')}
                  />
                )
              }
              renderItem={({ item: result }) => (
                <FriendRow
                  user={result.user}
                  actions={<RelationshipActions user={result.user} fallback={result.relationship} />}
                />
              )}
              ListFooterComponent={
                items.length > 0 ? (
                  <PaginationFooter
                    hasMore={hasMore}
                    isLoadingMore={loadingMore}
                    errorMessage={loadMoreError ? getFriendErrorMessage(t, loadMoreError) : null}
                    onLoadMore={() => void loadMore()}
                    itemCount={items.length}
                    totalCount={total}
                  />
                ) : null
              }
              onEndReached={
                hasMore && !loadingMore && !loadMoreError ? () => void loadMore() : undefined
              }
              onEndReachedThreshold={0.4}
            />
          );
        })()
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchBar: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  sectionTitle: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  listContent: { padding: spacing.lg, gap: spacing.sm, flexGrow: 1 },
});
