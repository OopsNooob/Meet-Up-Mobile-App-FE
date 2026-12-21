import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { EyeOff, Link2, Newspaper, Trash2, Users, Wrench } from 'lucide-react-native';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
  TextActionSheet,
  useToast,
  type TextActionTarget,
} from '@/components/common';
import { SkeletonBox } from '@/components/common/Skeleton';
import {
  MomentAuthorFilterBar,
  MomentAuthorFilterModal,
  buildMomentFilterAuthors,
  filterPostsByAuthorIds,
} from '@/components/moments/MomentAuthorFilterModal';
import { MomentDeleteDialog, shareMomentPost } from '@/components/moments/MomentDeleteDialog';
import { MomentEditModal } from '@/components/moments/MomentEditModal';
import { MomentMediaViewerModal } from '@/components/moments/MomentMediaViewerModal';
import { MomentPostCard } from '@/components/moments/MomentPostCard';
import { routes } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useFriends } from '@/hooks/useFriends';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import { isForeignMeetup, useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import { fontSize, iconSize, spacing } from '@/theme';
import type { MomentMediaItem, MomentPost, MomentVisibility } from '@/types/moments';
import { getApiErrorText } from '@/utils/apiError';

/**
 * FE-35 — Bảng tin Khoảnh khắc. Khi !USE_MOCK_API gọi GET /moments/feed (chỉ bài bạn bè ở chế độ
 * "Thành viên và bạn bè của tôi"); không hiện chi tiết riêng tư của meetup.
 */
export default function FeedTab() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const isServerMode = !USE_MOCK_API;

  const myId = useAuthStore((s) => s.user?.id ?? null);
  const { friends } = useFriends();
  const meetups = useMeetupStore((s) => s.meetups);
  const mockPostsByMeetupId = useMomentsMediaStore((s) => s.postsByMeetupId);
  const mockFeedStatus = useMomentsMediaStore((s) => s.feedStatus);
  const serverFeedPosts = useMomentsMediaStore((s) => s.serverFeedPosts);
  const serverFeedStatus = useMomentsMediaStore((s) => s.serverFeedStatus);
  const serverFeedError = useMomentsMediaStore((s) => s.serverFeedError);
  const serverFeedHasMore = useMomentsMediaStore((s) => s.serverFeedHasMore);
  const serverFeedLoadingMore = useMomentsMediaStore((s) => s.serverFeedLoadingMore);
  const serverFeedLoadMoreError = useMomentsMediaStore((s) => s.serverFeedLoadMoreError);

  const loadServerFeed = useMomentsMediaStore((s) => s.loadServerFeed);
  const loadMoreServerFeed = useMomentsMediaStore((s) => s.loadMoreServerFeed);
  const toggleServerLike = useMomentsMediaStore((s) => s.toggleServerLike);
  const changeServerAudience = useMomentsMediaStore((s) => s.changeServerAudience);
  const changeServerPostStatus = useMomentsMediaStore((s) => s.changeServerPostStatus);
  const resolveAttachmentUrl = useMomentsMediaStore((s) => s.resolveAttachmentUrl);
  const setPostVisibility = useMomentsMediaStore((s) => s.setPostVisibility);

  const [refreshing, setRefreshing] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null);
  const [editingPost, setEditingPost] = useState<MomentPost | null>(null);
  const [textActionTarget, setTextActionTarget] = useState<TextActionTarget | null>(null);
  const [viewerTarget, setViewerTarget] = useState<{ postId: string; media: MomentMediaItem } | null>(null);
  const [selectedAuthorIds, setSelectedAuthorIds] = useState<string[]>([]);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const store = useMomentsMediaStore.getState;

  const titleById = useMemo(() => new Map(meetups.map((m) => [m.id, m.title])), [meetups]);

  const mockPosts = useMemo(
    () =>
      Object.entries(mockPostsByMeetupId)
        .flatMap(([meetupId, list]) =>
          isForeignMeetup(meetupId) ? list.filter((p) => p.visibility === 'meetup_and_friends') : list,
        )
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [mockPostsByMeetupId],
  );

  const {
    visibleItems: mockVisibleItems,
    hasMore: mockHasMore,
    isLoadingMore: mockIsLoadingMore,
    loadMore: mockLoadMore,
    reset: resetMockPagination,
  } = useClientPagination(mockPosts, {
    initialCount: 6,
    pageSize: 6,
    delayMs: 250,
  });

  const posts = isServerMode ? serverFeedPosts : mockPosts;
  const visibleItems = isServerMode ? serverFeedPosts : mockVisibleItems;
  const hasMore = isServerMode ? serverFeedHasMore : mockHasMore;
  const isLoadingMore = isServerMode ? serverFeedLoadingMore : mockIsLoadingMore;

  const filterAuthors = useMemo(
    () =>
      buildMomentFilterAuthors(
        posts,
        friends.map((f) => ({
          id: f.user.id,
          name: f.user.name,
          avatarUrl: f.user.avatarUrl,
        }))
      ),
    [posts, friends]
  );

  const filteredItems = useMemo(
    () => filterPostsByAuthorIds(visibleItems, selectedAuthorIds),
    [visibleItems, selectedAuthorIds]
  );

  const load = useCallback(async () => {
    if (isServerMode) {
      await loadServerFeed();
      return;
    }
    const meetupStore = useMeetupStore.getState();
    if (meetupStore.meta.status === 'idle') await meetupStore.loadMine();
    await useMomentsMediaStore.getState().loadFeed(useMeetupStore.getState().meetups.map((m) => m.id));
  }, [isServerMode, loadServerFeed]);

  useEffect(() => {
    if (isServerMode) {
      if (useMomentsMediaStore.getState().serverFeedStatus === 'idle') {
        void loadServerFeed();
      }
      return;
    }
    if (useMomentsMediaStore.getState().feedStatus === 'idle') void load();
  }, [isServerMode, loadServerFeed, load]);

  const onRefresh = useSinglePress(async () => {
    setRefreshing(true);
    await load();
    if (!isServerMode) resetMockPagination();
    setRefreshing(false);
  }, 600);

  const handleLoadMore = useCallback(() => {
    if (isServerMode) {
      void loadMoreServerFeed();
    } else {
      mockLoadMore();
    }
  }, [isServerMode, loadMoreServerFeed, mockLoadMore]);

  const openPost = useSinglePress((post: MomentPost) => router.push(routes.momentPost(post.id)), 500);
  const handleOpenMedia = useSinglePress((post: MomentPost, media: MomentMediaItem) => {
    setViewerTarget({ postId: post.id, media });
  }, 350);
  const goMeetups = useSinglePress(() => router.navigate(routes.tabMeetups), 500);

  const handleToggleLike = useSinglePress(
    (postId: string, meetupId: string) => {
      if (isServerMode) {
        void toggleServerLike('', postId);
        return;
      }
      store().toggleLike(meetupId, postId);
    },
    250
  );

  const handleToggleAudience = useSinglePress(async (post: MomentPost) => {
    const nextVisibility: MomentVisibility =
      post.visibility === 'meetup_and_friends' ? 'meetup_only' : 'meetup_and_friends';
    if (!isServerMode) {
      setPostVisibility(post.meetupId, post.id, nextVisibility);
      toast.show(t('moments.post.audience_updated_toast'), { tone: 'success' });
      return;
    }
    const res = await changeServerAudience(post.id, nextVisibility);
    if (res.ok) {
      toast.show(t('moments.post.audience_updated_toast'), { tone: 'success' });
    } else if (res.error) {
      toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
    }
  }, 450);

  const handleToggleStatus = useSinglePress(async (post: MomentPost) => {
    if (!isServerMode) return;
    const nextStatus = post.status === 'hidden' ? 'published' : 'hidden';
    const res = await changeServerPostStatus(post.id, nextStatus);
    if (res.ok) {
      toast.show(
        t(nextStatus === 'hidden' ? 'moments.post.hidden_toast' : 'moments.post.published_toast'),
        { tone: 'success' },
      );
    } else if (res.error) {
      toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
    }
  }, 450);

  const handleRetryMedia = useCallback(
    (postId: string, meetupId: string, mediaId: string) => {
      if (isServerMode) {
        void resolveAttachmentUrl(mediaId, true);
        return;
      }
      void store().retryPostMedia(meetupId, postId, mediaId);
    },
    [isServerMode, resolveAttachmentUrl, store]
  );

  const serverFeedErrorText = useMemo(
    () => (serverFeedError ? getApiErrorText(t, serverFeedError) : null),
    [serverFeedError, t]
  );
  const serverLoadMoreErrorText = useMemo(
    () => (serverFeedLoadMoreError ? getApiErrorText(t, serverFeedLoadMoreError) : null),
    [serverFeedLoadMoreError, t]
  );

  const contextLabel = (post: MomentPost) => {
    if (isServerMode || isForeignMeetup(post.meetupId)) {
      return t('moments.newsfeed.context_friend', { name: post.authorName });
    }
    const title = titleById.get(post.meetupId);
    return title ? t('moments.newsfeed.context_meetup', { title }) : undefined;
  };

  const viewerLiveMedia = viewerTarget
    ? (() => {
        const found = posts
          .find((p) => p.id === viewerTarget.postId)
          ?.media.find((m) => m.id === viewerTarget.media.id);
        if (!found) return viewerTarget.media;
        return { ...found, uri: found.uri || viewerTarget.media.uri };
      })()
    : null;

  const isErrorState = isServerMode
    ? serverFeedStatus === 'error' && serverFeedPosts.length === 0
    : mockFeedStatus === 'error';

  if (isErrorState) {
    return (
      <Screen edges={['left', 'right']}>
        <ErrorState
          error={isServerMode ? serverFeedError ?? undefined : undefined}
          title={
            isServerMode
              ? serverFeedErrorText?.title
              : t('moments.newsfeed.load_failed_title')
          }
          message={
            isServerMode
              ? serverFeedErrorText?.description
              : t('moments.newsfeed.load_failed_message')
          }
          onRetry={onRefresh}
        />
        <FeedTester />
      </Screen>
    );
  }

  const isInitialLoading = isServerMode
    ? (serverFeedStatus === 'idle' || serverFeedStatus === 'loading') && serverFeedPosts.length === 0
    : (mockFeedStatus === 'idle' || mockFeedStatus === 'loading') && mockPosts.length === 0;

  if (isInitialLoading) {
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
        data={filteredItems}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
            progressBackgroundColor={colors.surface}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.hint, { color: colors.subtext }]}>{t('moments.newsfeed.privacy_hint')}</Text>
            <MomentAuthorFilterBar
              authors={filterAuthors}
              selectedIds={selectedAuthorIds}
              buttonLabel={t('moments.filter.btn_friends')}
              onOpenModal={() => setFilterModalOpen(true)}
              onRemoveAuthor={(id) =>
                setSelectedAuthorIds((prev) =>
                  prev.filter((x) => x.toLowerCase() !== id.toLowerCase())
                )
              }
              onClear={() => setSelectedAuthorIds([])}
            />
            <FeedTester />
          </View>
        }
        ListEmptyComponent={
          selectedAuthorIds.length > 0 ? (
            <EmptyState
              icon={Users}
              title={t('moments.filter.empty_title')}
              description={t('moments.filter.empty_desc')}
              actionLabel={t('moments.filter.clear_btn')}
              onAction={() => setSelectedAuthorIds([])}
            />
          ) : (
            <EmptyState
              icon={Newspaper}
              title={t('moments.newsfeed.empty_title')}
              description={t('moments.newsfeed.empty_description')}
              actionLabel={t('history.go_meetups')}
              onAction={goMeetups}
            />
          )
        }
        renderItem={({ item }) => {
          const isMine = Boolean(
            myId && item.authorId && item.authorId.toLowerCase() === myId.toLowerCase()
          );
          return (
            <MomentPostCard
              post={item}
              contextLabel={contextLabel(item)}
              onToggleLike={(postId) => handleToggleLike(postId, item.meetupId)}
              onRetryMedia={(postId, mediaId) => handleRetryMedia(postId, item.meetupId, mediaId)}
              onOpenMedia={handleOpenMedia}
              onPressComments={openPost}
              onShare={item.visibility === 'meetup_and_friends' ? (p) => shareMomentPost(t, p) : undefined}
              onDelete={isMine ? setPendingDelete : undefined}
              onEdit={isMine && isServerMode ? setEditingPost : undefined}
              onToggleAudience={isMine ? handleToggleAudience : undefined}
              onToggleStatus={isMine && isServerMode ? handleToggleStatus : undefined}
              onResolveMediaUrl={isServerMode ? resolveAttachmentUrl : undefined}
              onLongPressCaption={setTextActionTarget}
            />
          );
        }}
        ListFooterComponent={
          posts.length > 0 ? (
            <PaginationFooter
              mode="infinite"
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              onLoadMore={handleLoadMore}
              itemCount={filteredItems.length}
              totalCount={isServerMode || selectedAuthorIds.length > 0 ? undefined : posts.length}
              errorMessage={isServerMode ? serverLoadMoreErrorText?.description ?? null : null}
            />
          ) : null
        }
        onEndReached={hasMore ? handleLoadMore : undefined}
        onEndReachedThreshold={0.4}
      />
      <MomentDeleteDialog post={pendingDelete} onClose={() => setPendingDelete(null)} />
      <MomentEditModal
        visible={editingPost !== null}
        post={editingPost}
        onClose={() => setEditingPost(null)}
      />
      <MomentMediaViewerModal
        media={viewerLiveMedia}
        isServerMode={isServerMode}
        onClose={() => setViewerTarget(null)}
        onResolveUrl={isServerMode ? resolveAttachmentUrl : undefined}
        onRetryMedia={(media) => {
          if (!viewerTarget) return;
          const post = posts.find((p) => p.id === viewerTarget.postId);
          handleRetryMedia(viewerTarget.postId, post?.meetupId ?? '', media.id);
        }}
      />
      <MomentAuthorFilterModal
        visible={filterModalOpen}
        title={t('moments.filter.modal_title_friends')}
        authors={filterAuthors}
        selectedIds={selectedAuthorIds}
        onApply={(nextIds) => {
          setSelectedAuthorIds(nextIds);
          setFilterModalOpen(false);
        }}
        onClose={() => setFilterModalOpen(false)}
      />
      <TextActionSheet
        target={textActionTarget}
        onClose={() => setTextActionTarget(null)}
      />
    </Screen>
  );
}

/**
 * Công cụ kiểm thử (chỉ bản dev + mock): mô phỏng phía tác giả bạn bè đổi đối tượng xem / xóa bài,
 * rồi mở link đã chia sẻ để xem trạng thái người nhận thiếu quyền hoặc bài đã xóa.
 */
function FeedTester() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const simulateLoadError = useMomentsMediaStore((s) => s.simulateLoadError);
  if (!__DEV__ || !USE_MOCK_API) return null;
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
