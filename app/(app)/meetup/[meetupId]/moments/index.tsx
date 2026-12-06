import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Camera, ImageOff, Lock, Plus, Wrench } from 'lucide-react-native';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationFooter,
  Screen,
} from '@/components/common';
import { SkeletonBox } from '@/components/common/Skeleton';
import { MeetupErrorState } from '@/components/meetup/MeetupErrorState';
import { MomentDeleteDialog, shareMomentPost } from '@/components/moments/MomentDeleteDialog';
import { MomentPostCard } from '@/components/moments/MomentPostCard';
import { getMyMember, isMeetupOrganizer } from '@/constants/meetup';
import { routes, type MeetupRouteParams } from '@/constants/routes';
import { useClientPagination } from '@/hooks/useClientPagination';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { useTheme } from '@/hooks/useTheme';
import { isMeetupGoneError } from '@/services/meetupService';
import { useAuthStore } from '@/store/useAuthStore';
import { useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { MeetupDetail } from '@/types/meetup';
import type { MomentPost } from '@/types/moments';

const EMPTY_POSTS: MomentPost[] = [];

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
  return <Album meetup={meetup} />;
}

function NoAccess() {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon={Lock}
      title={t('moments.album.no_access_title')}
      description={t('moments.album.no_access_description')}
      actionLabel={t('common.back')}
      onAction={() => (router.canGoBack() ? router.back() : router.replace(routes.tabMeetups))}
    />
  );
}

function Album({ meetup }: { meetup: MeetupDetail }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const myId = useAuthStore((s) => s.user?.id ?? null);
  const posts = useMomentsMediaStore((s) => s.postsByMeetupId[meetup.id] ?? EMPTY_POSTS);
  const status = useMomentsMediaStore((s) => s.albumStatusByMeetupId[meetup.id] ?? 'loading');
  const loadAlbum = useMomentsMediaStore((s) => s.loadAlbum);
  const toggleLike = useMomentsMediaStore((s) => s.toggleLike);
  const retryPostMedia = useMomentsMediaStore((s) => s.retryPostMedia);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null);

  const { visibleItems, hasMore, isLoadingMore, loadMore } = useClientPagination(posts, {
    initialCount: 5,
    pageSize: 5,
    delayMs: 250,
    resetKey: meetup.id,
  });

  useEffect(() => {
    void loadAlbum(meetup.id);
  }, [meetup.id, loadAlbum]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadAlbum(meetup.id);
    setRefreshing(false);
  }, [loadAlbum, meetup.id]);

  const openCompose = () => router.push(routes.meetupMomentCreate(meetup.id));
  const openPost = (post: MomentPost) => router.push(routes.momentPost(post.id));

  const composeButton = (
    <Button label={t('moments.album.compose')} icon={Plus} fullWidth onPress={openCompose} testID="moments-compose" />
  );

  if (status === 'loading' && posts.length === 0) {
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

  if (status === 'error') {
    return (
      <Screen footer={<AlbumTester meetupId={meetup.id} />}>
        <ErrorState title={t('moments.album.load_failed_title')} message={t('moments.album.load_failed_message')} onRetry={() => loadAlbum(meetup.id)} />
      </Screen>
    );
  }

  return (
    <Screen padded={false} footer={composeButton}>
      <FlatList
        data={visibleItems}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={2} accessibilityRole="header">
              {meetup.title}
            </Text>
            <Text style={[styles.hint, { color: colors.subtext }]}>{t('moments.album.privacy_hint')}</Text>
            <AlbumTester meetupId={meetup.id} />
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon={Camera}
            title={t('moments.album.empty_title')}
            description={t('moments.album.empty_description')}
            actionLabel={t('moments.album.compose')}
            onAction={openCompose}
          />
        }
        renderItem={({ item }) => (
          <MomentPostCard
            post={item}
            onToggleLike={(postId) => toggleLike(meetup.id, postId)}
            onRetryMedia={(postId, mediaId) => void retryPostMedia(meetup.id, postId, mediaId)}
            onOpenMedia={(post) => openPost(post)}
            onPressComments={openPost}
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

/** Công cụ kiểm thử prototype (chỉ bản dev): giả lập lỗi tải, làm rỗng album */
function AlbumTester({ meetupId }: { meetupId: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const simulateLoadError = useMomentsMediaStore((s) => s.simulateLoadError);
  const setSimulateLoadError = useMomentsMediaStore((s) => s.setSimulateLoadError);
  const devClearAlbum = useMomentsMediaStore((s) => s.devClearAlbum);
  if (!__DEV__) return null;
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
