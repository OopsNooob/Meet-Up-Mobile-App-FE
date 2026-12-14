import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { FileX2, Lock, RefreshCw, RotateCcw, Send, Trash2, X } from 'lucide-react-native';
import {
  Avatar,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Screen,
  useToast,
} from '@/components/common';
import { SkeletonBox } from '@/components/common/Skeleton';
import { MomentDeleteDialog, shareMomentPost } from '@/components/moments/MomentDeleteDialog';
import { MomentPostCard } from '@/components/moments/MomentPostCard';
import { MomentVideoPlayer } from '@/components/moments/MomentVideoPlayer';
import { routes, type MomentPostRouteParams } from '@/constants/routes';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import {
  findMomentPost,
  getMomentPostAccess,
  isForeignMeetup,
  useMomentsMediaStore,
} from '@/store/useMomentsMediaStore';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';
import type { MomentComment, MomentMediaItem, MomentPost, MomentVisibility } from '@/types/moments';
import { getApiErrorText } from '@/utils/apiError';
import { formatMeetupDateTime } from '@/utils/meetup';

const COMMENT_MAX_LENGTH = 1000;
const EMPTY_COMMENTS: MomentComment[] = [];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * FE-34/35 — chi tiết bài: ảnh/video lớn, thích, bình luận, đổi quyền xem, chia sẻ.
 * Cũng là đích của link chia sẻ bài (`mobile://moment/<id>`).
 */
export default function MomentPostScreen() {
  const { t } = useTranslation();
  const { postId } = useLocalSearchParams<MomentPostRouteParams>();
  const isServerMode = !USE_MOCK_API && Boolean(postId && UUID_REGEX.test(postId));

  const mockPostsByMeetupId = useMomentsMediaStore((s) => s.postsByMeetupId);
  const mockFeedStatus = useMomentsMediaStore((s) => s.feedStatus);
  const serverPost = useMomentsMediaStore((s) =>
    postId ? s.serverPostById[postId] : undefined
  );
  const serverPostStatus = useMomentsMediaStore((s) =>
    postId ? s.serverPostStatusById[postId] ?? 'idle' : 'idle'
  );
  const serverPostError = useMomentsMediaStore((s) =>
    postId ? s.serverPostErrorById[postId] ?? null : null
  );
  const loadServerPost = useMomentsMediaStore((s) => s.loadServerPost);

  const mockPost = useMemo(
    () => (postId ? findMomentPost(mockPostsByMeetupId, postId) : undefined),
    [mockPostsByMeetupId, postId]
  );
  const post = isServerMode ? serverPost : mockPost;

  useEffect(() => {
    if (isServerMode && postId) {
      void loadServerPost(postId);
      return;
    }
    const store = useMomentsMediaStore.getState();
    store.ensureSharedPostsLoaded();
    if (store.feedStatus === 'idle') {
      void store.loadFeed(useMeetupStore.getState().meetups.map((m) => m.id));
    }
  }, [isServerMode, postId, loadServerPost]);

  const goBack = useSinglePress(
    () => (router.canGoBack() ? router.back() : router.replace(routes.tabFeed)),
    450
  );

  const handleRetryPost = useSinglePress(() => {
    if (isServerMode && postId) {
      void loadServerPost(postId);
    }
  }, 500);

  const serverPostErrorText = useMemo(
    () => (serverPostError ? getApiErrorText(t, serverPostError) : null),
    [serverPostError, t]
  );

  if (isServerMode) {
    if (!post && (serverPostStatus === 'idle' || serverPostStatus === 'loading')) {
      return (
        <Screen>
          <LoadingState
            skeleton={
              <View style={styles.skeletonWrap}>
                <SkeletonBox height={360} borderRadius={18} />
                <SkeletonBox height={72} borderRadius={12} />
                <SkeletonBox height={72} borderRadius={12} />
              </View>
            }
          />
        </Screen>
      );
    }

    if (!post && serverPostStatus === 'error') {
      if (serverPostError?.status === 404) {
        return (
          <Screen>
            <EmptyState
              icon={FileX2}
              title={t('moments.post.deleted_title')}
              description={t('moments.post.deleted_description')}
              actionLabel={t('moments.newsfeed.go_feed')}
              onAction={goBack}
            />
          </Screen>
        );
      }
      if (serverPostError?.status === 403) {
        return (
          <Screen>
            <EmptyState
              icon={Lock}
              title={t('moments.post.no_permission_title')}
              description={t('moments.post.no_permission_description')}
              actionLabel={t('moments.newsfeed.go_feed')}
              onAction={goBack}
            />
          </Screen>
        );
      }
      return (
        <Screen>
          <ErrorState
            error={serverPostError ?? undefined}
            title={serverPostErrorText?.title}
            message={serverPostErrorText?.description}
            onRetry={handleRetryPost}
          />
        </Screen>
      );
    }

    if (!post) {
      return (
        <Screen>
          <EmptyState
            icon={FileX2}
            title={t('moments.post.deleted_title')}
            description={t('moments.post.deleted_description')}
            actionLabel={t('moments.newsfeed.go_feed')}
            onAction={goBack}
          />
        </Screen>
      );
    }

    return <PostDetail post={post} isServerMode />;
  }

  if (!post && (mockFeedStatus === 'idle' || mockFeedStatus === 'loading')) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }

  const access = getMomentPostAccess(post);
  if (access === 'deleted' || !post) {
    return (
      <Screen>
        <EmptyState
          icon={FileX2}
          title={t('moments.post.deleted_title')}
          description={t('moments.post.deleted_description')}
          actionLabel={t('moments.newsfeed.go_feed')}
          onAction={goBack}
        />
      </Screen>
    );
  }
  if (access === 'no_permission') {
    return (
      <Screen>
        <EmptyState
          icon={Lock}
          title={t('moments.post.no_permission_title')}
          description={t('moments.post.no_permission_description')}
          actionLabel={t('moments.newsfeed.go_feed')}
          onAction={goBack}
        />
      </Screen>
    );
  }
  return <PostDetail post={post} isServerMode={false} />;
}

function PostDetail({ post, isServerMode }: { post: MomentPost; isServerMode: boolean }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const myId = user?.id ?? null;

  const mockComments = useMomentsMediaStore((s) => s.commentsByPostId[post.id] ?? EMPTY_COMMENTS);
  const mockCommentsLoaded = useMomentsMediaStore((s) => Boolean(s.commentsByPostId[post.id]));
  const serverComments = useMomentsMediaStore(
    (s) => s.serverCommentsByPostId[post.id] ?? EMPTY_COMMENTS
  );
  const serverCommentsStatus = useMomentsMediaStore(
    (s) => s.serverCommentsStatusByPostId[post.id] ?? 'idle'
  );
  const serverCommentsError = useMomentsMediaStore(
    (s) => s.serverCommentsErrorByPostId[post.id] ?? null
  );
  const serverCommentsHasMore = useMomentsMediaStore(
    (s) => s.serverCommentsHasMoreByPostId[post.id] ?? false
  );
  const serverCommentsLoadingMore = useMomentsMediaStore(
    (s) => s.serverCommentsLoadingMoreByPostId[post.id] ?? false
  );
  const serverCommentsLoadMoreError = useMomentsMediaStore(
    (s) => s.serverCommentsLoadMoreErrorByPostId[post.id] ?? null
  );

  const loadServerPost = useMomentsMediaStore((s) => s.loadServerPost);
  const loadServerComments = useMomentsMediaStore((s) => s.loadServerComments);
  const loadMoreServerComments = useMomentsMediaStore((s) => s.loadMoreServerComments);
  const addServerComment = useMomentsMediaStore((s) => s.addServerComment);
  const deleteServerComment = useMomentsMediaStore((s) => s.deleteServerComment);
  const toggleServerLike = useMomentsMediaStore((s) => s.toggleServerLike);
  const changeServerAudience = useMomentsMediaStore((s) => s.changeServerAudience);
  const resolveAttachmentUrl = useMomentsMediaStore((s) => s.resolveAttachmentUrl);
  const setPostVisibility = useMomentsMediaStore((s) => s.setPostVisibility);

  const meetupTitle = useMeetupStore((s) => s.meetups.find((m) => m.id === post.meetupId)?.title);
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [viewerTarget, setViewerTarget] = useState<MomentMediaItem | null>(null);
  const [viewerPhotoError, setViewerPhotoError] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null);
  const [pendingDeleteComment, setPendingDeleteComment] = useState<MomentComment | null>(null);
  const store = useMomentsMediaStore.getState;

  useEffect(() => {
    if (isServerMode) {
      void loadServerComments(post.id);
    } else {
      void store().loadComments(post.id);
    }
  }, [isServerMode, post.id, loadServerComments, store]);

  const handleRefresh = useSinglePress(async () => {
    setRefreshing(true);
    if (isServerMode) {
      await Promise.all([loadServerPost(post.id), loadServerComments(post.id)]);
    } else {
      await store().loadComments(post.id);
    }
    setRefreshing(false);
  }, 600);

  const viewerLiveMedia = viewerTarget
    ? post.media.find((m) => m.id === viewerTarget.id) ?? viewerTarget
    : null;

  useEffect(() => {
    if (
      !isServerMode ||
      !viewerLiveMedia ||
      viewerLiveMedia.kind !== 'image' ||
      viewerLiveMedia.uri ||
      !viewerLiveMedia.attachmentId
    ) {
      return;
    }
    let active = true;
    void resolveAttachmentUrl(viewerLiveMedia.attachmentId, false).then((url) => {
      if (active && !url) setViewerPhotoError(true);
    });
    return () => {
      active = false;
    };
  }, [isServerMode, viewerLiveMedia, resolveAttachmentUrl]);

  const contextLabel = useMemo(() => {
    if (isServerMode && !post.meetupId) {
      return t('moments.newsfeed.context_friend', { name: post.authorName });
    }
    if (isForeignMeetup(post.meetupId)) {
      return t('moments.newsfeed.context_friend', { name: post.authorName });
    }
    return meetupTitle ? t('moments.newsfeed.context_meetup', { title: meetupTitle }) : undefined;
  }, [isServerMode, post.meetupId, post.authorName, meetupTitle, t]);

  const send = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      if (!trimmed || isSending) return;
      if (isServerMode) {
        setIsSending(true);
        const res = await addServerComment(post.id, trimmed);
        setIsSending(false);
        if (res.ok) {
          setText('');
        } else if (res.error) {
          toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
        }
        return;
      }
      if (!user) return;
      setText('');
      await store().addComment(
        post,
        { id: user.id, name: user.name, avatarUrl: user.avatarUrl },
        trimmed
      );
    },
    [isSending, isServerMode, addServerComment, post, toast, t, user, store]
  );

  const retry = (comment: MomentComment) => {
    store().removeComment(post.id, comment.id);
    void send(comment.text);
  };

  const handleToggleLike = useSinglePress(
    (id: string) => {
      if (isServerMode) {
        void toggleServerLike(post.meetupId, id);
        return;
      }
      store().toggleLike(post.meetupId, id);
    },
    250
  );

  const handleToggleAudience = useSinglePress(async (target: MomentPost) => {
    const nextVisibility: MomentVisibility =
      target.visibility === 'meetup_and_friends' ? 'meetup_only' : 'meetup_and_friends';
    if (!isServerMode) {
      setPostVisibility(target.meetupId, target.id, nextVisibility);
      toast.show(t('moments.post.audience_updated_toast'), { tone: 'success' });
      return;
    }
    const res = await changeServerAudience(target.id, nextVisibility);
    if (res.ok) {
      toast.show(t('moments.post.audience_updated_toast'), { tone: 'success' });
    } else if (res.error) {
      toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
    }
  }, 450);

  const handleConfirmDeleteComment = async () => {
    if (!pendingDeleteComment) return;
    const res = await deleteServerComment(post.id, pendingDeleteComment.id);
    if (!res.ok) {
      const message = res.error
        ? getApiErrorText(t, res.error).description
        : t('errors.unknown.description');
      throw { code: 'unknown', message };
    }
    toast.show(t('moments.comments.deleted_toast'), { tone: 'success' });
    setPendingDeleteComment(null);
  };

  const handleOpenMedia = useSinglePress((_, media: MomentMediaItem) => {
    if (!isServerMode && media.kind !== 'image') return;
    setViewerPhotoError(false);
    setViewerTarget(media);
  }, 350);

  const isMyPost = Boolean(
    myId && post.authorId && post.authorId.toLowerCase() === myId.toLowerCase()
  );
  const comments = isServerMode ? serverComments : mockComments;
  const commentsLoading = isServerMode
    ? (serverCommentsStatus === 'idle' || serverCommentsStatus === 'loading') &&
      serverComments.length === 0
    : !mockCommentsLoaded;
  const commentsError = isServerMode && serverCommentsStatus === 'error' && serverComments.length === 0;
  const commentsErrorText = useMemo(
    () => (serverCommentsError ? getApiErrorText(t, serverCommentsError) : null),
    [serverCommentsError, t]
  );
  const commentsLoadMoreErrorText = useMemo(
    () => (serverCommentsLoadMoreError ? getApiErrorText(t, serverCommentsLoadMoreError) : null),
    [serverCommentsLoadMoreError, t]
  );

  return (
    <Screen
      scroll
      keyboardAvoiding
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={handleRefresh}
          colors={[colors.primary]}
          tintColor={colors.primary}
          progressBackgroundColor={colors.surface}
        />
      }
      footer={
        <View style={styles.composer}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t('moments.comments.placeholder')}
            placeholderTextColor={colors.placeholder}
            maxLength={COMMENT_MAX_LENGTH}
            editable={!isSending}
            accessibilityLabel={t('moments.comments.placeholder')}
            style={[
              styles.input,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text },
            ]}
            testID="moment-comment-input"
          />
          <TouchableOpacity
            onPress={() => void send(text)}
            disabled={!text.trim() || isSending}
            accessibilityRole="button"
            accessibilityLabel={t('moments.comments.send')}
            style={[
              styles.sendBtn,
              { backgroundColor: text.trim() && !isSending ? colors.primary : colors.border },
            ]}
            testID="moment-comment-send"
          >
            {isSending ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <Send size={iconSize.md} color={colors.onPrimary} />
            )}
          </TouchableOpacity>
        </View>
      }
    >
      <MomentPostCard
        post={post}
        contextLabel={contextLabel}
        onToggleLike={handleToggleLike}
        onRetryMedia={(id, mediaId) =>
          isServerMode
            ? void resolveAttachmentUrl(mediaId, true)
            : void store().retryPostMedia(post.meetupId, id, mediaId)
        }
        onOpenMedia={handleOpenMedia}
        onShare={post.visibility === 'meetup_and_friends' ? (p) => shareMomentPost(t, p) : undefined}
        onDelete={isMyPost ? setPendingDelete : undefined}
        onToggleAudience={isMyPost ? handleToggleAudience : undefined}
        onResolveMediaUrl={isServerMode ? resolveAttachmentUrl : undefined}
      />

      <Text style={[styles.sectionTitle, { color: colors.text }]} accessibilityRole="header">
        {t('moments.comments.title', { count: post.commentCount })}
      </Text>
      {commentsLoading ? (
        <View style={styles.commentsSkeleton}>
          <SkeletonBox height={58} borderRadius={12} />
          <SkeletonBox height={58} borderRadius={12} />
        </View>
      ) : commentsError ? (
        <ErrorState
          error={serverCommentsError ?? undefined}
          title={commentsErrorText?.title}
          message={commentsErrorText?.description}
          onRetry={() => void loadServerComments(post.id)}
        />
      ) : comments.length === 0 ? (
        <Text style={[styles.empty, { color: colors.subtext }]}>{t('moments.comments.empty')}</Text>
      ) : (
        <>
          {comments.map((c) => {
            const canDeleteComment =
              isServerMode &&
              Boolean(
                myId &&
                  (isMyPost || c.authorId.toLowerCase() === myId.toLowerCase())
              );
            return (
              <View key={c.id} style={styles.comment}>
                <Avatar name={c.authorName} uri={c.authorAvatarUrl} size="sm" />
                <View
                  style={[
                    styles.bubble,
                    {
                      backgroundColor: colors.surface,
                      borderColor: c.status === 'failed' ? colors.danger : colors.border,
                    },
                  ]}
                >
                  <View style={styles.commentHeaderRow}>
                    <Text style={[styles.author, { color: colors.text, flex: 1 }]}>
                      {c.authorName}
                    </Text>
                    {canDeleteComment && (
                      <TouchableOpacity
                        onPress={() => setPendingDeleteComment(c)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={t('moments.comments.delete')}
                        testID={`comment-delete-${c.id}`}
                      >
                        <Trash2 size={14} color={colors.subtext} />
                      </TouchableOpacity>
                    )}
                  </View>
                  <Text style={{ color: colors.text, fontSize: fontSize.md }}>
                    {c.text.startsWith('moments.sample.') ? t(c.text) : c.text}
                  </Text>
                  <Text
                    style={[
                      styles.time,
                      { color: c.status === 'failed' ? colors.danger : colors.placeholder },
                    ]}
                  >
                    {c.status === 'sending'
                      ? t('moments.comments.sending')
                      : c.status === 'failed'
                        ? t('moments.comments.failed')
                        : formatMeetupDateTime(c.createdAt, i18n.language)}
                  </Text>
                  {c.status === 'failed' && (
                    <TouchableOpacity
                      onPress={() => retry(c)}
                      style={styles.retry}
                      accessibilityRole="button"
                      hitSlop={8}
                    >
                      <RotateCcw size={iconSize.sm} color={colors.primary} />
                      <Text
                        style={{
                          color: colors.primary,
                          fontSize: fontSize.sm,
                          fontWeight: fontWeight.semibold,
                        }}
                      >
                        {t('common.retry')}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })}
          {isServerMode && serverCommentsHasMore && (
            <View style={styles.loadMoreWrap}>
              {commentsLoadMoreErrorText && (
                <Text style={[styles.loadMoreErr, { color: colors.danger }]}>
                  {commentsLoadMoreErrorText.description}
                </Text>
              )}
              <Button
                size="sm"
                variant="secondary"
                label={t('moments.comments.load_more')}
                loading={serverCommentsLoadingMore}
                disabled={serverCommentsLoadingMore}
                onPress={() => void loadMoreServerComments(post.id)}
              />
            </View>
          )}
        </>
      )}

      <Modal
        visible={viewerTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setViewerTarget(null)}
        statusBarTranslucent
      >
        <View style={styles.viewerBackdrop}>
          <View style={[styles.viewerHeader, { paddingTop: insets.top + spacing.sm }]}>
            <Text style={styles.viewerModalTitle} numberOfLines={1}>
              {viewerLiveMedia?.fileName ?? ''}
            </Text>
            <TouchableOpacity
              onPress={() => setViewerTarget(null)}
              style={styles.viewerCloseBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
            >
              <X size={22} color="#ffffff" />
            </TouchableOpacity>
          </View>
          <View style={styles.viewerBody}>
            {viewerLiveMedia ? (
              viewerLiveMedia.kind === 'video' ? (
                <MomentVideoPlayer
                  media={viewerLiveMedia}
                  autoPlay
                  isActive
                  aspectRatio={1}
                  borderRadius={radius.xl}
                  onResolveUrl={isServerMode ? resolveAttachmentUrl : undefined}
                  onRetry={() => {
                    if (viewerLiveMedia.attachmentId) {
                      void resolveAttachmentUrl(viewerLiveMedia.attachmentId, true);
                    }
                  }}
                />
              ) : viewerLiveMedia.uri && !viewerPhotoError ? (
                <Image
                  source={{ uri: viewerLiveMedia.uri }}
                  style={styles.viewerImage}
                  contentFit="contain"
                  accessibilityLabel={viewerLiveMedia.fileName}
                  onError={() => setViewerPhotoError(true)}
                />
              ) : viewerPhotoError ? (
                <View style={styles.viewerFallback}>
                  <Text style={styles.viewerFallbackText}>
                    {t('moments.card.photo_load_error')}
                  </Text>
                  {isServerMode && viewerLiveMedia.attachmentId && (
                    <Button
                      size="sm"
                      variant="primary"
                      icon={RefreshCw}
                      label={t('common.retry')}
                      onPress={async () => {
                        if (!viewerLiveMedia.attachmentId) return;
                        setViewerPhotoError(false);
                        const url = await resolveAttachmentUrl(
                          viewerLiveMedia.attachmentId,
                          true
                        );
                        if (!url) setViewerPhotoError(true);
                      }}
                    />
                  )}
                </View>
              ) : (
                <View style={styles.viewerFallback}>
                  <ActivityIndicator size="large" color="#ffffff" />
                </View>
              )
            ) : null}
          </View>
        </View>
      </Modal>

      <MomentDeleteDialog
        post={pendingDelete}
        onClose={() => setPendingDelete(null)}
        onDeleted={() => (router.canGoBack() ? router.back() : router.replace(routes.tabFeed))}
      />

      <ConfirmDialog
        visible={pendingDeleteComment !== null}
        title={t('moments.comments.delete_confirm_title')}
        message={t('moments.comments.delete_confirm_message')}
        confirmLabel={t('moments.comments.delete')}
        cancelLabel={t('common.cancel')}
        tone="danger"
        onCancel={() => setPendingDeleteComment(null)}
        onConfirm={handleConfirmDeleteComment}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  skeletonWrap: { gap: spacing.md },
  sectionTitle: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  empty: { fontSize: fontSize.sm },
  commentsSkeleton: { gap: spacing.sm },
  comment: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  bubble: { flex: 1, borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.xxs },
  commentHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  author: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  time: { fontSize: fontSize.xs },
  retry: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  loadMoreWrap: { alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  loadMoreErr: { fontSize: fontSize.xs, textAlign: 'center' },
  composer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.lg, fontSize: fontSize.md },
  sendBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  viewerBackdrop: { flex: 1, backgroundColor: '#000000' },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  viewerModalTitle: { flex: 1, color: '#ffffff', fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  viewerCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerBody: { flex: 1, justifyContent: 'center', padding: spacing.md },
  viewerImage: { width: '100%', height: '80%' },
  viewerFallback: { alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  viewerFallbackText: { color: '#ffffff', fontSize: fontSize.sm, textAlign: 'center' },
});
