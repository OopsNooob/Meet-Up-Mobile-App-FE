import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { EyeOff, Link2, Newspaper, Trash2, Wrench } from 'lucide-react-native';
import { Button, Card, EmptyState, ErrorState, LoadingState, PaginationFooter, Screen } from '@/components/common';
import { SkeletonBox } from '@/components/common/Skeleton';
import { MomentDeleteDialog, shareMomentPost } from '@/components/moments/MomentDeleteDialog';
import { MomentPostCard } from '@/components/moments/MomentPostCard';
import { routes } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { isForeignMeetup, useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import { fontSize, iconSize, spacing } from '@/theme';
import type { MomentPost } from '@/types/moments';

/**
 * FE-35 — Bảng tin Khoảnh khắc (dữ liệu mẫu). Gồm bài trong các meetup của mình và bài bạn bè chọn
 * "Thành viên và bạn bè của tôi". Với bài của meetup mình không tham gia: không hiện chi tiết riêng của meetup.
 * Dùng chung MomentPostCard với Album.
 */
export default function FeedTab() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const meetups = useMeetupStore((s) => s.meetups);
  const postsByMeetupId = useMomentsMediaStore((s) => s.postsByMeetupId);
  const feedStatus = useMomentsMediaStore((s) => s.feedStatus);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null);
  const store = useMomentsMediaStore.getState;

  const titleById = useMemo(() => new Map(meetups.map((m) => [m.id, m.title])), [meetups]);

  const posts = useMemo(
    () =>
      Object.entries(postsByMeetupId)
        .flatMap(([meetupId, list]) =>
          // Bài của meetup mình không tham gia chỉ hiện khi tác giả mở cho bạn bè
          isForeignMeetup(meetupId) ? list.filter((p) => p.visibility === 'meetup_and_friends') : list,
        )
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [postsByMeetupId],
  );

  const { visibleItems, hasMore, isLoadingMore, loadMore, reset } = useClientPagination(posts, {
    initialCount: 6,
    pageSize: 6,
    delayMs: 250,
  });

  const load = useCallback(async () => {
    const meetupStore = useMeetupStore.getState();
    if (meetupStore.meta.status === 'idle') await meetupStore.loadMine();
    await useMomentsMediaStore.getState().loadFeed(useMeetupStore.getState().meetups.map((m) => m.id));
  }, []);

  useEffect(() => {
    if (useMomentsMediaStore.getState().feedStatus === 'idle') void load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    reset();
    setRefreshing(false);
  };

  const contextLabel = (post: MomentPost) => {
    if (isForeignMeetup(post.meetupId)) return t('moments.newsfeed.context_friend', { name: post.authorName });
    const title = titleById.get(post.meetupId);
    return title ? t('moments.newsfeed.context_meetup', { title }) : undefined;
  };

  if (feedStatus === 'error') {
    return (
      <Screen edges={['left', 'right']}>
        <ErrorState title={t('moments.newsfeed.load_failed_title')} message={t('moments.newsfeed.load_failed_message')} onRetry={load} />
        <FeedTester />
      </Screen>
    );
  }

  if ((feedStatus === 'idle' || feedStatus === 'loading') && posts.length === 0) {
    return (
      <Screen edges={['left', 'right']}>
        <LoadingState
          skeleton={
            <View style={styles.skeleton}>
              <SkeletonBox height={320} />
              <SkeletonBox height={320} />
            </View>
          }
        />
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right']} padded={false}>
      <FlatList
        data={visibleItems}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.hint, { color: colors.subtext }]}>{t('moments.newsfeed.privacy_hint')}</Text>
            <FeedTester />
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon={Newspaper}
            title={t('moments.newsfeed.empty_title')}
            description={t('moments.newsfeed.empty_description')}
            actionLabel={t('history.go_meetups')}
            onAction={() => router.navigate(routes.tabMeetups)}
          />
        }
        renderItem={({ item }) => (
          <MomentPostCard
            post={item}
            contextLabel={contextLabel(item)}
            onToggleLike={(postId) => store().toggleLike(item.meetupId, postId)}
            onRetryMedia={(postId, mediaId) => void store().retryPostMedia(item.meetupId, postId, mediaId)}
            onOpenMedia={(post) => router.push(routes.momentPost(post.id))}
            onPressComments={(post) => router.push(routes.momentPost(post.id))}
            onShare={item.visibility === 'meetup_and_friends' ? (p) => shareMomentPost(t, p) : undefined}
            onDelete={item.authorId === myId ? setPendingDelete : undefined}
          />
        )}
        ListFooterComponent={
          posts.length > 0 ? (
            <PaginationFooter hasMore={hasMore} isLoadingMore={isLoadingMore} onLoadMore={loadMore} itemCount={visibleItems.length} totalCount={posts.length} />
          ) : null
        }
        onEndReached={hasMore ? loadMore : undefined}
        onEndReachedThreshold={0.4}
      />
      <MomentDeleteDialog post={pendingDelete} onClose={() => setPendingDelete(null)} />
    </Screen>
  );
}

/**
 * Công cụ kiểm thử (bản dev): mô phỏng phía tác giả bạn bè đổi đối tượng xem / xóa bài,
 * rồi mở link đã chia sẻ để xem trạng thái người nhận thiếu quyền hoặc bài đã xóa.
 */
function FeedTester() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const simulateLoadError = useMomentsMediaStore((s) => s.simulateLoadError);
  if (!__DEV__) return null;
  const store = useMomentsMediaStore.getState;
  return (
    <Card style={[styles.tester, { borderColor: colors.border }]}>
      <View style={styles.testerRow}>
        <Wrench size={iconSize.sm} color={colors.subtext} />
        <Text style={[styles.hint, { color: colors.subtext, flex: 1 }]}>{t('moments.tester.sim_load_error')}</Text>
        <Switch value={simulateLoadError} onValueChange={store().setSimulateLoadError} />
      </View>
      <View style={styles.testerButtons}>
        <Button
          label={t('moments.tester.friend_hide_post')}
          icon={EyeOff}
          size="sm"
          variant="secondary"
          onPress={() => store().setPostVisibility('friend_meetup_a', 'friend_post_1', 'meetup_only')}
        />
        <Button
          label={t('moments.tester.friend_delete_post')}
          icon={Trash2}
          size="sm"
          variant="secondary"
          onPress={() => void store().deletePost('friend_meetup_b', 'friend_post_3', 'friend_u8').catch(() => {})}
        />
        <Button
          label={t('moments.tester.open_shared_link')}
          icon={Link2}
          size="sm"
          variant="secondary"
          onPress={() => router.push(routes.momentPost('friend_post_1'))}
        />
        <Button
          label={t('moments.tester.open_deleted_link')}
          icon={Link2}
          size="sm"
          variant="secondary"
          onPress={() => router.push(routes.momentPost('friend_post_3'))}
        />
      </View>
    </Card>
  );
}

/** Màn rộng (web/tablet): giữ cột bài vừa mắt như mạng xã hội */
const FEED_MAX_WIDTH = 600;

const styles = StyleSheet.create({
  list: { padding: spacing.lg, gap: spacing.md, flexGrow: 1, width: '100%', maxWidth: FEED_MAX_WIDTH, alignSelf: 'center' },
  header: { gap: spacing.sm },
  hint: { fontSize: fontSize.xs },
  skeleton: { gap: spacing.md, alignSelf: 'stretch' },
  tester: { gap: spacing.sm, borderWidth: 1, borderStyle: 'dashed' },
  testerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  testerButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
