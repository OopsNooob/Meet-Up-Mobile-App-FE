import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Inbox, MessageCircle, QrCode, ScanLine, Search, UserMinus, Users } from 'lucide-react-native';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  useToast,
} from '@/components/common';
import { FriendRow } from '@/components/friend/FriendRow';
import { routes } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useFriends, useIncomingRequestCount } from '@/hooks/useFriends';
import { useTheme } from '@/hooks/useTheme';
import { useFriendStore } from '@/store/useFriendStore';
import { controlHeight, iconSize, radius, spacing } from '@/theme';
import type { Friend } from '@/types/friend';
import { getFriendErrorMessage } from '@/utils/friendErrors';

// FE-03: danh sách bạn bè. Dùng chung state với tìm kiếm/lời mời qua useFriendStore.
export default function FriendsTab() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { state, friends, refresh, unfriend, pendingUserIds } = useFriends();
  const incomingCount = useIncomingRequestCount();
  const [refreshing, setRefreshing] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<Friend | null>(null);

  const { visibleItems, hasMore, isLoadingMore, loadMore, reset } = useClientPagination(friends, {
    initialCount: 15,
    pageSize: 15,
  });

  // Chưa có realtime (TODO(BE-03)): tải lại mỗi lần quay lại tab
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

  const confirmUnfriend = async () => {
    if (!confirmTarget) return;
    try {
      await unfriend(confirmTarget.user.id);
    } catch (err) {
      // ConfirmDialog tự hiện message này và giữ dialog mở
      throw { code: 'unknown', message: getFriendErrorMessage(t, err) };
    }
    setConfirmTarget(null);
  };

  const openDirectChat = useCallback((friend: Friend) => {
    router.push(routes.directChat(friend.user.id, friend.user.name));
  }, []);

  const headerActions = (
    <View style={styles.headerBlock}>
      <View style={styles.actions}>
        <Button
          label={t('friend.find_friends')}
          icon={Search}
          variant="secondary"
          style={styles.action}
          onPress={() => router.push(routes.friendSearch)}
        />
        <Button
          label={incomingCount > 0 ? t('friend.requests_with_count', { count: incomingCount }) : t('friend.requests')}
          icon={Inbox}
          variant={incomingCount > 0 ? 'primary' : 'secondary'}
          style={styles.action}
          onPress={() => router.push(routes.friendRequests)}
        />
      </View>
      {/* FE-29: kết bạn bằng QR */}
      <View style={styles.actions}>
        <Button
          label={t('friend_qr.my_code')}
          icon={QrCode}
          variant="secondary"
          style={styles.action}
          onPress={() => router.push(routes.friendQr)}
          testID="friend-qr-button"
        />
        <Button
          label={t('friend_qr.scan')}
          icon={ScanLine}
          variant="secondary"
          style={styles.action}
          onPress={() => router.push(routes.friendScan)}
          testID="friend-scan-button"
        />
      </View>
    </View>
  );

  if (state.status === 'error') {
    return (
      <Screen edges={['left', 'right']}>
        {headerActions}
        <ErrorState error={state.error} onRetry={refresh} />
      </Screen>
    );
  }

  if (state.status === 'loading') {
    return (
      <Screen edges={['left', 'right']}>
        {headerActions}
        <LoadingState />
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right']} padded={false}>
      <FlatList
        data={visibleItems}
        keyExtractor={(friend) => friend.user.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListHeaderComponent={headerActions}
        ListEmptyComponent={
          <EmptyState
            icon={Users}
            title={t('friend.list_empty_title')}
            description={t('friend.list_empty_description')}
            actionLabel={t('friend.find_friends')}
            onAction={() => router.push(routes.friendSearch)}
          />
        }
        renderItem={({ item: friend }) => {
          const isPending = pendingUserIds[friend.user.id] === true;
          return (
            <FriendRow
              user={friend.user}
              onPress={() => openDirectChat(friend)}
              disabled={isPending}
              accessibilityLabel={`${t('friend.chat')} ${friend.user.name}`}
              actions={
                <>
                  <Button
                    label={t('friend.chat')}
                    icon={MessageCircle}
                    variant="secondary"
                    size="sm"
                    disabled={isPending}
                    onPress={() => openDirectChat(friend)}
                    testID={`friend-chat-${friend.user.id}`}
                  />
                  <Pressable
                    onPress={() => setConfirmTarget(friend)}
                    disabled={isPending}
                    accessibilityRole="button"
                    accessibilityLabel={t('friend.unfriend')}
                    accessibilityState={{ disabled: isPending }}
                    testID={`friend-unfriend-${friend.user.id}`}
                    style={({ pressed }) => [
                      styles.unfriendIconBtn,
                      {
                        backgroundColor: colors.surfaceAlt,
                        borderColor: colors.border,
                        opacity: isPending ? 0.5 : pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <UserMinus size={iconSize.sm} color={colors.danger} />
                  </Pressable>
                </>
              }
            />
          );
        }}
        ListFooterComponent={
          friends.length > 0 ? (
            <PaginationFooter
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              onLoadMore={loadMore}
              itemCount={visibleItems.length}
              totalCount={friends.length}
            />
          ) : null
        }
        onEndReached={hasMore ? loadMore : undefined}
        onEndReachedThreshold={0.4}
      />

      <ConfirmDialog
        visible={confirmTarget !== null}
        title={t('friend.unfriend_confirm_title', { name: confirmTarget?.user.name ?? '' })}
        message={t('friend.unfriend_confirm_message')}
        confirmLabel={t('friend.unfriend')}
        tone="danger"
        onCancel={() => setConfirmTarget(null)}
        onConfirm={confirmUnfriend}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerBlock: { gap: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  listContent: { padding: spacing.lg, gap: spacing.sm, flexGrow: 1 },
  unfriendIconBtn: {
    width: controlHeight.sm,
    height: controlHeight.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
