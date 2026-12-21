import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FileX2, Heart, Lock, Pencil, Reply, RotateCcw, Send, Trash2, X } from 'lucide-react-native';
import {
  Avatar,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  LinkedText,
  LoadingState,
  Screen,
  TextActionSheet,
  useToast,
  type TextActionTarget,
} from '@/components/common';
import { SkeletonBox } from '@/components/common/Skeleton';
import { MomentDeleteDialog, shareMomentPost } from '@/components/moments/MomentDeleteDialog';
import { MomentEditModal } from '@/components/moments/MomentEditModal';
import { MomentMediaViewerModal } from '@/components/moments/MomentMediaViewerModal';
import { MomentPostCard } from '@/components/moments/MomentPostCard';
import { routes, type MomentPostRouteParams } from '@/constants/routes';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useSocket } from '@/hooks/useSocket';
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
import type { MomentCommentCreatedV1 } from '@/types/api';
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
  const { postId, commentId } = useLocalSearchParams<MomentPostRouteParams>();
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

    return <PostDetail post={post} isServerMode highlightCommentId={commentId} />;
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
  return <PostDetail post={post} isServerMode={false} highlightCommentId={commentId} />;
}

function PostDetail({
  post,
  isServerMode,
  highlightCommentId,
}: {
  post: MomentPost;
  isServerMode: boolean;
  highlightCommentId?: string;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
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
  const replyToServerComment = useMomentsMediaStore((s) => s.replyToServerComment);
  const editServerComment = useMomentsMediaStore((s) => s.editServerComment);
  const toggleServerCommentLike = useMomentsMediaStore((s) => s.toggleServerCommentLike);
  const deleteServerComment = useMomentsMediaStore((s) => s.deleteServerComment);
  const toggleServerLike = useMomentsMediaStore((s) => s.toggleServerLike);
  const changeServerAudience = useMomentsMediaStore((s) => s.changeServerAudience);
  const changeServerPostStatus = useMomentsMediaStore((s) => s.changeServerPostStatus);
  const resolveAttachmentUrl = useMomentsMediaStore((s) => s.resolveAttachmentUrl);
  const setPostVisibility = useMomentsMediaStore((s) => s.setPostVisibility);

  const meetupTitle = useMeetupStore((s) => s.meetups.find((m) => m.id === post.meetupId)?.title);
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [viewerTarget, setViewerTarget] = useState<MomentMediaItem | null>(null);
  const [editingPost, setEditingPost] = useState<MomentPost | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null);
  const [pendingDeleteComment, setPendingDeleteComment] = useState<MomentComment | null>(null);
  const [textActionTarget, setTextActionTarget] = useState<TextActionTarget | null>(null);
  const [replyTarget, setReplyTarget] = useState<MomentComment | null>(null);
  const [editingComment, setEditingComment] = useState<MomentComment | null>(null);
  const store = useMomentsMediaStore.getState;
  const { status: socketStatus, on, off } = useSocket();
  const isHidden = isServerMode && post.status === 'hidden';

  useEffect(() => {
    if (!isServerMode || socketStatus !== 'connected') return;
    const handleCommentCreated = (payload: MomentCommentCreatedV1) => {
      if (!payload || payload.postId !== post.id) return;
      void loadServerComments(post.id);
      void loadServerPost(post.id);
    };
    on<MomentCommentCreatedV1>('moment:comment-created', handleCommentCreated);
    on<MomentCommentCreatedV1>('MomentCommentCreated.v1', handleCommentCreated);
    return () => {
      off('moment:comment-created');
      off('MomentCommentCreated.v1');
    };
  }, [isServerMode, socketStatus, post.id, on, off, loadServerComments, loadServerPost]);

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
    ? (() => {
        const found = post.media.find((m) => m.id === viewerTarget.id);
        if (!found) return viewerTarget;
        return { ...found, uri: found.uri || viewerTarget.uri };
      })()
    : null;

  const contextLabel = useMemo(() => {
    if (isServerMode && !post.meetupId) {
      return t('moments.newsfeed.context_friend', { name: post.authorName });
    }
    if (isForeignMeetup(post.meetupId)) {
      return t('moments.newsfeed.context_friend', { name: post.authorName });
    }
    return meetupTitle ? t('moments.newsfeed.context_meetup', { title: meetupTitle }) : undefined;
  }, [isServerMode, post.meetupId, post.authorName, meetupTitle, t]);

  const startReplyComment = (comment: MomentComment) => {
    if (editingComment) {
      setEditingComment(null);
      setText('');
    }
    setReplyTarget(comment);
  };

  const startEditComment = (comment: MomentComment) => {
    setReplyTarget(null);
    setEditingComment(comment);
    setText(comment.text);
  };

  const cancelComposerMode = () => {
    if (editingComment) {
      setEditingComment(null);
      setText('');
      return;
    }
    if (replyTarget) {
      setReplyTarget(null);
    }
  };

  const send = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      if (!trimmed || isSending || isHidden) return;
      if (isServerMode) {
        setIsSending(true);
        if (editingComment) {
          const res = await editServerComment(post.id, editingComment.id, trimmed);
          setIsSending(false);
          if (res.ok) {
            setEditingComment(null);
            setText('');
            toast.show(t('moments.comments.updated_toast'), { tone: 'success' });
          } else if (res.error) {
            toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
          }
          return;
        }
        if (replyTarget) {
          const parentId = replyTarget.parentCommentId ?? replyTarget.id;
          const res = await replyToServerComment(post.id, parentId, trimmed);
          setIsSending(false);
          if (res.ok) {
            setReplyTarget(null);
            setText('');
          } else if (res.error) {
            toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
          }
          return;
        }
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
    [
      isSending,
      isHidden,
      isServerMode,
      editingComment,
      replyTarget,
      editServerComment,
      replyToServerComment,
      addServerComment,
      post,
      toast,
      t,
      user,
      store,
    ]
  );

  const handleToggleCommentLike = useSinglePress(
    async (comment: MomentComment) => {
      if (!isServerMode || comment.isDeleted || Boolean(comment.status) || isHidden) return;
      const res = await toggleServerCommentLike(post.id, comment.id);
      if (!res.ok && res.error) {
        toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
      }
    },
    250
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

  const handleToggleStatus = useSinglePress(async (target: MomentPost) => {
    if (!isServerMode) return;
    const nextStatus = target.status === 'hidden' ? 'published' : 'hidden';
    const res = await changeServerPostStatus(target.id, nextStatus);
    if (res.ok) {
      if (nextStatus === 'hidden') {
        setReplyTarget(null);
        setEditingComment(null);
      }
      toast.show(
        t(nextStatus === 'hidden' ? 'moments.post.hidden_toast' : 'moments.post.published_toast'),
        { tone: 'success' }
      );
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

  const handleOpenMedia = useSinglePress((_: MomentPost, media: MomentMediaItem) => {
    setViewerTarget(media);
  }, 350);

  const isMyPost = Boolean(
    myId && post.authorId && post.authorId.toLowerCase() === myId.toLowerCase()
  );
  const postId = post.id;
  const comments = isServerMode ? serverComments : mockComments;
  const commentTree = useMemo(() => {
    const byId = new Map<string, MomentComment>();
    for (const c of comments) {
      byId.set(c.id, c);
    }
    const roots: MomentComment[] = [];
    const repliesByParentId = new Map<string, MomentComment[]>();
    const syntheticRoots = new Set<string>();

    for (const c of comments) {
      if (!c.parentCommentId) {
        roots.push(c);
        continue;
      }
      const list = repliesByParentId.get(c.parentCommentId) ?? [];
      list.push(c);
      repliesByParentId.set(c.parentCommentId, list);
      if (!byId.has(c.parentCommentId) && !syntheticRoots.has(c.parentCommentId)) {
        syntheticRoots.add(c.parentCommentId);
        roots.push({
          id: c.parentCommentId,
          postId,
          authorId: '',
          authorName: '',
          text: '',
          createdAt: c.createdAt,
          isDeleted: true,
        });
      }
    }
    return { roots, repliesByParentId };
  }, [comments, postId]);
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
        isHidden ? (
          <View
            style={[
              styles.hiddenFooter,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.hiddenFooterText, { color: colors.subtext }]}>
              {t('moments.comments.hidden_composer_note')}
            </Text>
          </View>
        ) : (
          <View style={styles.footerWrap}>
            {(editingComment || replyTarget) && (
              <View
                style={[
                  styles.modeBanner,
                  { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.modeBannerText, { color: colors.text }]} numberOfLines={1}>
                  {editingComment
                    ? t('moments.comments.editing_hint')
                    : t('moments.comments.replying_to', { name: replyTarget?.authorName ?? '' })}
                </Text>
                <TouchableOpacity
                  onPress={cancelComposerMode}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t(
                    editingComment ? 'moments.comments.cancel_edit' : 'moments.comments.cancel_reply'
                  )}
                >
                  <X size={16} color={colors.subtext} />
                </TouchableOpacity>
              </View>
            )}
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
                accessibilityLabel={t(editingComment ? 'moments.comments.save_edit' : 'moments.comments.send')}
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
          </View>
        )
      }
    >
      {isHidden && (
        <View style={styles.hiddenBannerWrap}>
          <InlineAlert
            tone="warning"
            title={t('moments.post.hidden_banner_title')}
            message={t('moments.post.hidden_banner_desc')}
          />
          {isMyPost && (
            <Button
              size="sm"
              variant="secondary"
              label={t('moments.post.unhide')}
              onPress={() => void handleToggleStatus(post)}
            />
          )}
        </View>
      )}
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
        onEdit={isMyPost && isServerMode ? setEditingPost : undefined}
        onToggleAudience={isMyPost ? handleToggleAudience : undefined}
        onToggleStatus={isMyPost && isServerMode ? handleToggleStatus : undefined}
        onResolveMediaUrl={isServerMode ? resolveAttachmentUrl : undefined}
        onLongPressCaption={setTextActionTarget}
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
          {commentTree.roots.map((root) => {
            const renderComment = (c: MomentComment, isReply: boolean) => {
              const isHighlighted = Boolean(highlightCommentId && c.id === highlightCommentId);
              if (c.isDeleted) {
                return (
                  <View
                    key={c.id}
                    style={[styles.comment, isReply ? styles.replyIndent : null]}
                  >
                    <View
                      style={[
                        styles.bubble,
                        {
                          backgroundColor: colors.surfaceAlt,
                          borderColor: isHighlighted ? colors.primary : colors.border,
                          borderWidth: isHighlighted ? 2 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.deletedCommentText, { color: colors.subtext }]}>
                        {t('moments.comments.deleted_placeholder')}
                      </Text>
                    </View>
                  </View>
                );
              }
              const isMyComment = Boolean(
                myId && c.authorId && c.authorId.toLowerCase() === myId.toLowerCase()
              );
              const canDeleteComment = isServerMode && Boolean(myId && (isMyPost || isMyComment));
              const canEditComment = isServerMode && !c.status && !isHidden && isMyComment;
              const canInteract = isServerMode && !c.status && !isHidden;
              const isEdited = Boolean(c.updatedAt && c.updatedAt !== c.createdAt);
              const likeCount = c.likeCount ?? 0;
              const displayText = c.text.startsWith('moments.sample.') ? t(c.text) : c.text;
              const canCopyComment = displayText.trim().length > 0;
              const openCommentActions = () => {
                if (!canCopyComment) return;
                setTextActionTarget({
                  authorName: c.authorName,
                  text: displayText,
                  title: t('common.text_actions.comment_sheet_title'),
                });
              };

              return (
                <View key={c.id} style={[styles.comment, isReply ? styles.replyIndent : null]}>
                  <Avatar name={c.authorName} uri={c.authorAvatarUrl} size="sm" />
                  <Pressable
                    delayLongPress={300}
                    onLongPress={canCopyComment ? openCommentActions : undefined}
                    style={({ pressed }) => [
                      styles.bubble,
                      {
                        backgroundColor: colors.surface,
                        borderColor:
                          c.status === 'failed'
                            ? colors.danger
                            : isHighlighted
                              ? colors.primary
                              : colors.border,
                        borderWidth: isHighlighted ? 2 : 1,
                      },
                      pressed && canCopyComment && styles.bubblePressed,
                    ]}
                  >
                    <View style={styles.commentHeaderRow}>
                      <Text style={[styles.author, { color: colors.text, flex: 1 }]}>
                        {c.authorName}
                      </Text>
                      {canEditComment && (
                        <TouchableOpacity
                          onPress={() => startEditComment(c)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={t('moments.comments.edit')}
                          testID={`comment-edit-${c.id}`}
                        >
                          <Pencil size={14} color={colors.subtext} />
                        </TouchableOpacity>
                      )}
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
                    <LinkedText
                      text={displayText}
                      style={{ color: colors.text, fontSize: fontSize.md, lineHeight: fontSize.md * 1.4 }}
                      onLongPress={canCopyComment ? openCommentActions : undefined}
                    />
                    <View style={styles.commentMetaRow}>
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
                            : `${formatMeetupDateTime(c.createdAt, i18n.language)}${
                                isEdited ? ` · ${t('moments.comments.edited_badge')}` : ''
                              }`}
                      </Text>
                      {canInteract && (
                        <View style={styles.commentActionsRow}>
                          <TouchableOpacity
                            onPress={() => void handleToggleCommentLike(c)}
                            hitSlop={8}
                            style={styles.commentActionBtn}
                            accessibilityRole="button"
                            accessibilityLabel={t(
                              c.likedByMe ? 'moments.comments.liked' : 'moments.comments.like'
                            )}
                            testID={`comment-like-${c.id}`}
                          >
                            <Heart
                              size={13}
                              color={c.likedByMe ? colors.danger : colors.subtext}
                              fill={c.likedByMe ? colors.danger : 'none'}
                            />
                            <Text
                              style={[
                                styles.commentActionText,
                                { color: c.likedByMe ? colors.danger : colors.subtext },
                              ]}
                            >
                              {t(c.likedByMe ? 'moments.comments.liked' : 'moments.comments.like')}
                              {likeCount > 0 ? ` (${likeCount})` : ''}
                            </Text>
                          </TouchableOpacity>
                          {!isReply && (
                            <TouchableOpacity
                              onPress={() => startReplyComment(c)}
                              hitSlop={8}
                              style={styles.commentActionBtn}
                              accessibilityRole="button"
                              accessibilityLabel={t('moments.comments.reply')}
                              testID={`comment-reply-${c.id}`}
                            >
                              <Reply size={13} color={colors.subtext} />
                              <Text style={[styles.commentActionText, { color: colors.subtext }]}>
                                {t('moments.comments.reply')}
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}
                    </View>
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
                  </Pressable>
                </View>
              );
            };

            const replies = commentTree.repliesByParentId.get(root.id) ?? [];
            return (
              <View key={root.id} style={styles.threadWrap}>
                {renderComment(root, false)}
                {replies.map((reply) => renderComment(reply, true))}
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

      <MomentMediaViewerModal
        media={viewerLiveMedia}
        isServerMode={isServerMode}
        onClose={() => setViewerTarget(null)}
        onResolveUrl={isServerMode ? resolveAttachmentUrl : undefined}
        onRetryMedia={(media) =>
          isServerMode
            ? media.attachmentId
              ? void resolveAttachmentUrl(media.attachmentId, true)
              : undefined
            : void store().retryPostMedia(post.meetupId, post.id, media.id)
        }
      />

      <MomentDeleteDialog
        post={pendingDelete}
        onClose={() => setPendingDelete(null)}
        onDeleted={() => (router.canGoBack() ? router.back() : router.replace(routes.tabFeed))}
      />

      <MomentEditModal
        visible={editingPost !== null}
        post={editingPost}
        onClose={() => setEditingPost(null)}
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

      <TextActionSheet
        target={textActionTarget}
        onClose={() => setTextActionTarget(null)}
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
  bubblePressed: { opacity: 0.88 },
  commentHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  author: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  time: { fontSize: fontSize.xs },
  retry: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  loadMoreWrap: { alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  loadMoreErr: { fontSize: fontSize.xs, textAlign: 'center' },
  threadWrap: { gap: spacing.xs },
  replyIndent: { marginLeft: spacing.xl },
  deletedCommentText: { fontSize: fontSize.sm, fontStyle: 'italic' },
  commentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 2,
  },
  commentActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  commentActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  commentActionText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
  hiddenBannerWrap: { gap: spacing.sm, marginBottom: spacing.xs },
  hiddenFooter: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  hiddenFooterText: { fontSize: fontSize.sm, textAlign: 'center' },
  footerWrap: { gap: spacing.xs },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  modeBannerText: { flex: 1, fontSize: fontSize.xs, fontWeight: fontWeight.medium },
  composer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.lg, fontSize: fontSize.md },
  sendBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
