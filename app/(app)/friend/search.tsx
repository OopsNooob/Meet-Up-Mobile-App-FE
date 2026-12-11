import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { SearchX } from 'lucide-react-native';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  TextField,
} from '@/components/common';
import { FriendRow } from '@/components/friend/FriendRow';
import { RelationshipActions } from '@/components/friend/RelationshipActions';
import { useUserSearch, SEARCH_MIN_LENGTH } from '@/hooks/useUserSearch';
import { useTheme } from '@/hooks/useTheme';
import { useFriendStore } from '@/store/useFriendStore';
import { fontSize, spacing } from '@/theme';
import { getFriendErrorMessage } from '@/utils/friendErrors';

// FE-03: tìm người dùng theo tên/email và gửi lời mời. Không có nút kết bạn với chính mình.
export default function FriendSearchScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const { state, total, hasMore, loadingMore, loadMoreError, loadMore, retry } =
    useUserSearch(query);

  // Quan hệ trên từng kết quả suy ra từ danh sách bạn/lời mời → cần danh sách mới nhất
  useFocusEffect(
    useCallback(() => {
      void useFriendStore.getState().refreshAll();
    }, []),
  );

  return (
    <Screen padded={false} keyboardAvoiding>
      <View style={styles.searchBar}>
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder={t('friend.search_placeholder')}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          returnKeyType="search"
          accessibilityLabel={t('friend.search_placeholder')}
        />
      </View>

      {state === null ? (
        <View style={styles.padded}>
          <Text style={[styles.hint, { color: colors.subtext }]}>
            {t('friend.search_hint', { count: SEARCH_MIN_LENGTH })}
          </Text>
        </View>
      ) : state.status === 'loading' ? (
        <LoadingState />
      ) : state.status === 'error' ? (
        <ErrorState error={state.error} onRetry={retry} />
      ) : (
        <FlatList
          data={state.status === 'success' ? state.data : []}
          keyExtractor={(result) => result.user.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <EmptyState
              icon={SearchX}
              title={t('friend.search_empty_title')}
              description={t('friend.search_empty_description')}
            />
          }
          renderItem={({ item: result }) => (
            <FriendRow
              user={result.user}
              actions={<RelationshipActions user={result.user} fallback={result.relationship} />}
            />
          )}
          ListFooterComponent={
            state.status === 'success' && state.data.length > 0 ? (
              <PaginationFooter
                hasMore={hasMore}
                isLoadingMore={loadingMore}
                errorMessage={loadMoreError ? getFriendErrorMessage(t, loadMoreError) : null}
                onLoadMore={() => void loadMore()}
                itemCount={state.data.length}
                totalCount={total}
              />
            ) : null
          }
          onEndReached={
            hasMore && !loadingMore && !loadMoreError ? () => void loadMore() : undefined
          }
          onEndReachedThreshold={0.4}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchBar: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  padded: { padding: spacing.lg },
  hint: { fontSize: fontSize.sm, textAlign: 'center', marginTop: spacing.xl },
  listContent: { padding: spacing.lg, gap: spacing.sm, flexGrow: 1 },
});
