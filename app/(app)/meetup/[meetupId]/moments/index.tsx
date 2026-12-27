import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Camera, ImageOff, Lock, Plus, Users, Wrench } from 'lucide-react-native';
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
import { MeetupErrorState } from '@/components/meetup/MeetupErrorState';
import {
  MomentAuthorFilterBar,
  MomentAuthorFilterModal,
  buildMomentFilterAuthors,
  filterPostsByAuthorIds,
  type MomentFilterAuthor,
} from '@/components/moments/MomentAuthorFilterModal';
import { MomentDeleteDialog, shareMomentPost } from '@/components/moments/MomentDeleteDialog';
import { MomentEditModal } from '@/components/moments/MomentEditModal';
import { MomentMediaViewerModal } from '@/components/moments/MomentMediaViewerModal';
import { MomentPostCard } from '@/components/moments/MomentPostCard';
import { getMyMember, isMeetupOrganizer } from '@/constants/meetup';
import { routes, type MeetupRouteParams } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useFriends } from '@/hooks/useFriends';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { isMeetupGoneError } from '@/services/meetupService';
import { useAuthStore } from '@/store/useAuthStore';
import { useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { MeetupDetail } from '@/types/meetup';
import type { MomentMediaItem, MomentPost, MomentVisibility } from '@/types/moments';
import { getApiErrorText } from '@/utils/apiError';

const EMPTY_POSTS: MomentPost[] = [];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * FE-34 — Album Khoảnh khắc riêng của meetup (dữ liệu mẫu, chưa gắn API).
 * Trạng thái: đang tải · tải lỗi · rỗng · mất quyền xem · danh sách. Mở lại được từ Lịch sử meetup.
 */
export default function MeetupMomentsScreen() {
  const { meetupId } = useLocalSearchParams<MeetupRouteParams>();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const { state, reload } = useMeetupDetail(meetupId);

  if (state.status === 'loading') {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (state.status !== 'success') {
    const error = state.status === 'error' ? state.error : undefined;
    // BE không cho xem meetup nữa (đã rời / bị xóa / meetup không còn) → mất quyền xem album
    if (error && (isMeetupGoneError(error) || error.code === 'forbidden')) {
      return (
        <Screen>
          <NoAccess />
        </Screen>
      );
    }
    return (
      <Screen>
        <MeetupErrorState error={error} onRetry={reload} />
      </Screen>
    );
  }

  const meetup = state.data;
  const isMember = isMeetupOrganizer(meetup, myId) || getMyMember(meetup, myId)?.status === 'accepted';
  if (!isMember) {
    return (
      <Screen>
        <NoAccess />
      </Screen>
    );
  }
  const isServerMeetup = !USE_MOCK_API && UUID_REGEX.test(meetup.id);
  if (isServerMeetup && meetup.status !== 'selected' && meetup.status !== 'finished') {
    return (
      <Screen>
        <AlbumUnavailable />
      </Screen>
    );
  }
  return <Album meetup={meetup} />;
}

function AlbumUnavailable() {
  const { t } = useTranslation();
  const handleBack = useSinglePress(
    () => (router.canGoBack() ? router.back() : router.replace(routes.tabMeetups)),
    400
  );
  return (
    <EmptyState
      icon={Lock}
      title={t('moments.album.unavailable_state_title')}
      description={t('moments.album.unavailable_state_desc')}
      actionLabel={t('common.back')}
      onAction={handleBack}
    />
  );
}

function NoAccess() {
  const { t } = useTranslation();
  const handleBack = useSinglePress(
    () => (router.canGoBack() ? router.back() : router.replace(routes.tabMeetups)),
    400
  );
  return (
    <EmptyState
      icon={Lock}
      title={t('moments.album.no_access_title')}
      description={t('moments.album.no_access_description')}
      actionLabel={t('common.back')}
      onAction={handleBack}
    />
  );
}

function Album({ meetup }: { meetup: MeetupDetail }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const myId = user?.id ?? null;
  const { friends } = useFriends();
  const isServerMode = !USE_MOCK_API && UUID_REGEX.test(meetup.id);

  const mockPosts = useMomentsMediaStore((s) => s.postsByMeetupId[meetup.id] ?? EMPTY_POSTS);
  const mockStatus = useMomentsMediaStore((s) => s.albumStatusByMeetupId[meetup.id] ?? 'loading');
  const serverPosts = useMomentsMediaStore((s) => s.serverPostsByMeetupId[meetup.id] ?? EMPTY_POSTS);
  const serverAlbumStatus = useMomentsMediaStore(
    (s) => s.serverAlbumStatusByMeetupId[meetup.id] ?? 'idle'
  );
  const serverAlbumError = useMomentsMediaStore(
    (s) => s.serverAlbumErrorByMeetupId[meetup.id] ?? null
  );
  const serverHasMore = useMomentsMediaStore(
    (s) => s.serverHasMoreByMeetupId[meetup.id] ?? false
  );
  const serverLoadingMore = useMomentsMediaStore(
    (s) => s.serverLoadingMoreByMeetupId[meetup.id] ?? false
  );
  const serverLoadMoreError = useMomentsMediaStore(
    (s) => s.serverLoadMoreErrorByMeetupId[meetup.id] ?? null
  );

  const loadAlbum = useMomentsMediaStore((s) => s.loadAlbum);
  const loadServerAlbum = useMomentsMediaStore((s) => s.loadServerAlbum);
  const loadMoreServerAlbum = useMomentsMediaStore((s) => s.loadMoreServerAlbum);
  const toggleLike = useMomentsMediaStore((s) => s.toggleLike);
  const toggleServerLike = useMomentsMediaStore((s) => s.toggleServerLike);
  const setPostVisibility = useMomentsMediaStore((s) => s.setPostVisibility);
  const changeServerAudience = useMomentsMediaStore((s) => s.changeServerAudience);
  const changeServerPostStatus = useMomentsMediaStore((s) => s.changeServerPostStatus);
  const retryPostMedia = useMomentsMediaStore((s) => s.retryPostMedia);
  const resolveAttachmentUrl = useMomentsMediaStore((s) => s.resolveAttachmentUrl);

  const [refreshing, setRefreshing] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null);
  const [textActionTarget, setTextActionTarget] = useState<TextActionTarget | null>(null);
  const [editingPost, setEditingPost] = useState<MomentPost | null>(null);
  const [viewerTarget, setViewerTarget] = useState<{ postId: string; media: MomentMediaItem } | null>(null);
  const [selectedAuthorIds, setSelectedAuthorIds] = useState<string[]>([]);
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  const posts = isServerMode ? serverPosts : mockPosts;

  const {
    visibleItems: mockVisibleItems,
    hasMore: mockHasMore,
    isLoadingMore: mockIsLoadingMore,
    loadMore: mockLoadMore,
  } = useClientPagination(mockPosts, {
    initialCount: 5,
    pageSize: 5,
    delayMs: 250,
    resetKey: meetup.id,
  });

  const visibleItems = isServerMode ? serverPosts : mockVisibleItems;
  const hasMore = isServerMode ? serverHasMore : mockHasMore;
  const isLoadingMore = isServerMode ? serverLoadingMore : mockIsLoadingMore;

  const filterAuthors = useMemo(() => {
    const memberIds = new Set(
      meetup.members
        .filter((m) => m.status === 'accepted')
        .map((m) => m.userId.toLowerCase())
    );
    const extras: MomentFilterAuthor[] = [];
    if (user?.id && (memberIds.size === 0 || memberIds.has(user.id.toLowerCase()))) {
      extras.push({ id: user.id, name: user.name, avatarUrl: user.avatarUrl });
    }
    for (const friend of friends) {
      if (memberIds.has(friend.user.id.toLowerCase())) {
        extras.push({
          id: friend.user.id,
          name: friend.user.name,
          avatarUrl: friend.user.avatarUrl,
        });
      }
    }
    return buildMomentFilterAuthors(posts, extras);
  }, [posts, meetup.members, user, friends]);

  const filteredItems = useMemo(
    () => filterPostsByAuthorIds(visibleItems, selectedAuthorIds),
    [visibleItems, selectedAuthorIds]
  );

  useEffect(() => {
    if (isServerMode) {
      void loadServerAlbum(meetup.id);
    } else {
      void loadAlbum(meetup.id);
    }
  }, [isServerMode, meetup.id, loadServerAlbum, loadAlbum]);

  const onRefresh = useSinglePress(async () => {
    setRefreshing(true);
    if (isServerMode) {
      await loadServerAlbum(meetup.id);
    } else {
      await loadAlbum(meetup.id);
    }
    setRefreshing(false);
  }, 600);

  const handleLoadMore = useCallback(() => {
    if (isServerMode) {
      void loadMoreServerAlbum(meetup.id);
    } else {
      mockLoadMore();
    }
  }, [isServerMode, meetup.id, loadMoreServerAlbum, mockLoadMore]);

  const openCompose = useSinglePress(() => router.push(routes.meetupMomentCreate(meetup.id)), 500);
  const openPost = useSinglePress((post: MomentPost) => router.push(routes.momentPost(post.id)), 500);
  const handleOpenMedia = useSinglePress((post: MomentPost, media: MomentMediaItem) => {
    setViewerTarget({ postId: post.id, media });
  }, 350);

  const handleToggleLike = useSinglePress(
    (postId: string) => {
      if (isServerMode) {
        void toggleServerLike(meetup.id, postId);
        return;
      }
      toggleLike(meetup.id, postId);
    },
    250
  );

  const handleToggleAudience = useSinglePress(async (post: MomentPost) => {
    const nextVisibility: MomentVisibility =
      post.visibility === 'meetup_and_friends' ? 'meetup_only' : 'meetup_and_friends';
    if (!isServerMode) {
      setPostVisibility(meetup.id, post.id, nextVisibility);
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

  const handleRetryPostMedia = useCallback(
    (postId: string, mediaId: string) => {
      if (isServerMode) {
        void resolveAttachmentUrl(mediaId, true);
        return;
      }
      void retryPostMedia(meetup.id, postId, mediaId);
    },
    [isServerMode, meetup.id, resolveAttachmentUrl, retryPostMedia]
  );

  const serverAlbumErrorText = useMemo(
    () => (serverAlbumError ? getApiErrorText(t, serverAlbumError) : null),
    [serverAlbumError, t]
  );
  const serverLoadMoreErrorText = useMemo(
    () => (serverLoadMoreError ? getApiErrorText(t, serverLoadMoreError) : null),
    [serverLoadMoreError, t]
  );

  const viewerLiveMedia = viewerTarget
    ? (() => {
        const found = posts
          .find((p) => p.id === viewerTarget.postId)
          ?.media.find((m) => m.id === viewerTarget.media.id);
        if (!found) return viewerTarget.media;
        return { ...found, uri: found.uri || viewerTarget.media.uri };
      })()
    : null;

  const composeButton = (
    <Button label={t('moments.album.compose')} icon={Plus} fullWidth onPress={openCompose} testID="moments-compose" />
  );

  const isInitialLoading = isServerMode
    ? (serverAlbumStatus === 'idle' || serverAlbumStatus === 'loading') && serverPosts.length === 0
    : mockStatus === 'loading' && mockPosts.length === 0;

  if (isInitialLoading) {
    return (
      <Screen footer={composeButton}>
        <LoadingState
          message={t('moments.album.loading')}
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

  const isErrorState = isServerMode
    ? serverAlbumStatus === 'error' && serverPosts.length === 0
    : mockStatus === 'error';

  if (isErrorState) {
    if (isServerMode && serverAlbumError?.status === 403) {
      return (
        <Screen>
          <NoAccess />
        </Screen>
      );
    }
    return (
      <Screen footer={!isServerMode ? <AlbumTester meetupId={meetup.id} /> : undefined}>
        <ErrorState
          error={isServerMode ? serverAlbumError ?? undefined : undefined}
          title={
            isServerMode
              ? serverAlbumErrorText?.title
              : t('moments.album.load_failed_title')
          }
          message={
            isServerMode
              ? serverAlbumErrorText?.description
              : t('moments.album.load_failed_message')
          }
          onRetry={onRefresh}
        />
      </Screen>
    );
  }

  return (
    <Screen padded={false} footer={composeButton}>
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
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={2} accessibilityRole="header">
              {meetup.title}
            </Text>
            <Text style={[styles.hint, { color: colors.subtext }]}>{t('moments.album.privacy_hint')}</Text>
            <MomentAuthorFilterBar
              authors={filterAuthors}
              selectedIds={selectedAuthorIds}
              buttonLabel={t('moments.filter.btn_members')}
              onOpenModal={() => setFilterModalOpen(true)}
              onRemoveAuthor={(id) =>
                setSelectedAuthorIds((prev) =>
                  prev.filter((x) => x.toLowerCase() !== id.toLowerCase())
                )
              }
              onClear={() => setSelectedAuthorIds([])}
            />
            <AlbumTester meetupId={meetup.id} />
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
              icon={Camera}
              title={t('moments.album.empty_title')}
              description={t('moments.album.empty_description')}
              actionLabel={t('moments.album.compose')}
              onAction={openCompose}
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
              onToggleLike={handleToggleLike}
              onRetryMedia={handleRetryPostMedia}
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
        onRetryMedia={(media) =>
          viewerTarget ? handleRetryPostMedia(viewerTarget.postId, media.id) : undefined
        }
      />
      <MomentAuthorFilterModal
        visible={filterModalOpen}
        title={t('moments.filter.modal_title_members')}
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

/** Công cụ kiểm thử prototype (chỉ bản dev + mock): giả lập lỗi tải, làm rỗng album */
function AlbumTester({ meetupId }: { meetupId: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const simulateLoadError = useMomentsMediaStore((s) => s.simulateLoadError);
  const setSimulateLoadError = useMomentsMediaStore((s) => s.setSimulateLoadError);
  const devClearAlbum = useMomentsMediaStore((s) => s.devClearAlbum);
  if (!__DEV__ || !USE_MOCK_API) return null;
  return (
    <Card style={[styles.tester, { borderColor: colors.border }]}>
      <View style={styles.testerRow}>
        <Wrench size={iconSize.sm} color={colors.subtext} />
        <Text style={[styles.hint, { color: colors.subtext, flex: 1 }]}>{t('moments.tester.sim_load_error')}</Text>
        <Switch value={simulateLoadError} onValueChange={setSimulateLoadError} />
      </View>
      <Button label={t('moments.tester.clear_album')} icon={ImageOff} size="sm" variant="ghost" onPress={() => devClearAlbum(meetupId)} />
    </Card>
  );
}

/** Màn rộng (web/tablet): giữ cột bài vừa mắt như mạng xã hội */
const FEED_MAX_WIDTH = 600;

const styles = StyleSheet.create({
  list: { padding: spacing.lg, gap: spacing.md, flexGrow: 1, width: '100%', maxWidth: FEED_MAX_WIDTH, alignSelf: 'center' },
  header: { gap: spacing.sm },
  title: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  hint: { fontSize: fontSize.xs },
  skeleton: { gap: spacing.md, alignSelf: 'stretch' },
  tester: { gap: spacing.xs, borderWidth: 1, borderStyle: 'dashed' },
  testerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
