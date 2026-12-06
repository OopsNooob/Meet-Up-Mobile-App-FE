import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FileX2, Lock, RotateCcw, Send, X } from 'lucide-react-native';
import { Avatar, EmptyState, LoadingState, Screen } from '@/components/common';
import { MomentDeleteDialog, shareMomentPost } from '@/components/moments/MomentDeleteDialog';
import { MomentPostCard } from '@/components/moments/MomentPostCard';
import { routes, type MomentPostRouteParams } from '@/constants/routes';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupStore } from '@/store/useMeetupStore';
import {
  findMomentPost,
  getMomentPostAccess,
  isForeignMeetup,
  useMomentsMediaStore,
} from '@/store/useMomentsMediaStore';
import { fontSize, fontWeight, iconSize, radius, spacing } from '@/theme';
import type { MomentComment, MomentMediaItem, MomentPost } from '@/types/moments';
import { formatMeetupDateTime } from '@/utils/meetup';

const COMMENT_MAX_LENGTH = 300;
const EMPTY_COMMENTS: MomentComment[] = [];

/**
 * FE-34/35 — chi tiết bài: ảnh lớn, thích, bình luận, chia sẻ. Cũng là đích của link chia sẻ bài
 * (`mobile://moment/<id>`) → kiểm tra quyền xem theo người nhận: bài đã xóa / thiếu quyền / được xem.
 */
export default function MomentPostScreen() {
  const { t } = useTranslation();
  const { postId } = useLocalSearchParams<MomentPostRouteParams>();
  const postsByMeetupId = useMomentsMediaStore((s) => s.postsByMeetupId);
  const feedStatus = useMomentsMediaStore((s) => s.feedStatus);
  const post = useMemo(() => (postId ? findMomentPost(postsByMeetupId, postId) : undefined), [postsByMeetupId, postId]);

  // Mở từ link khi app vừa khởi động: nạp dữ liệu (mock) trước khi kết luận bài không còn
  useEffect(() => {
    const store = useMomentsMediaStore.getState();
    store.ensureSharedPostsLoaded();
    if (store.feedStatus === 'idle') void store.loadFeed(useMeetupStore.getState().meetups.map((m) => m.id));
  }, []);

  if (!post && (feedStatus === 'idle' || feedStatus === 'loading')) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }

  const access = getMomentPostAccess(post);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(routes.tabFeed));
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
  return <PostDetail post={post} />;
}

function PostDetail({ post }: { post: MomentPost }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const user = useAuthStore((s) => s.user);
  const comments = useMomentsMediaStore((s) => s.commentsByPostId[post.id] ?? EMPTY_COMMENTS);
  const commentsLoaded = useMomentsMediaStore((s) => !!s.commentsByPostId[post.id]);
  const meetupTitle = useMeetupStore((s) => s.meetups.find((m) => m.id === post.meetupId)?.title);
  const [text, setText] = useState('');
  const [viewer, setViewer] = useState<MomentMediaItem | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MomentPost | null>(null);
  const store = useMomentsMediaStore.getState;

  useEffect(() => {
    void store().loadComments(post.id);
  }, [post.id, store]);

  // Người xem ngoài meetup (bạn bè của tác giả) không thấy chi tiết riêng của meetup
  const foreign = isForeignMeetup(post.meetupId);
  const contextLabel = foreign
    ? t('moments.newsfeed.context_friend', { name: post.authorName })
    : meetupTitle
      ? t('moments.newsfeed.context_meetup', { title: meetupTitle })
      : undefined;

  const send = async (value: string) => {
    if (!user || !value.trim()) return;
    setText('');
    await store().addComment(post, { id: user.id, name: user.name, avatarUrl: user.avatarUrl }, value);
  };

  const retry = (comment: MomentComment) => {
    store().removeComment(post.id, comment.id);
    void send(comment.text);
  };

  return (
    <Screen
      scroll
      keyboardAvoiding
      footer={
        <View style={styles.composer}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t('moments.comments.placeholder')}
            placeholderTextColor={colors.placeholder}
            maxLength={COMMENT_MAX_LENGTH}
            accessibilityLabel={t('moments.comments.placeholder')}
            style={[styles.input, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text }]}
            testID="moment-comment-input"
          />
          <TouchableOpacity
            onPress={() => void send(text)}
            disabled={!text.trim()}
            accessibilityRole="button"
            accessibilityLabel={t('moments.comments.send')}
            style={[styles.sendBtn, { backgroundColor: text.trim() ? colors.primary : colors.border }]}
            testID="moment-comment-send"
          >
            <Send size={iconSize.md} color={colors.onPrimary} />
          </TouchableOpacity>
        </View>
      }
    >
      <MomentPostCard
        post={post}
        contextLabel={contextLabel}
        onToggleLike={(id) => store().toggleLike(post.meetupId, id)}
        onRetryMedia={(id, mediaId) => void store().retryPostMedia(post.meetupId, id, mediaId)}
        onOpenMedia={(_, media) => media.kind === 'image' && setViewer(media)}
        onShare={post.visibility === 'meetup_and_friends' ? (p) => shareMomentPost(t, p) : undefined}
        onDelete={post.authorId === user?.id ? setPendingDelete : undefined}
      />

      <Text style={[styles.sectionTitle, { color: colors.text }]} accessibilityRole="header">
        {t('moments.comments.title', { count: post.commentCount })}
      </Text>
      {!commentsLoaded ? (
        <LoadingState />
      ) : comments.length === 0 ? (
        <Text style={[styles.empty, { color: colors.subtext }]}>{t('moments.comments.empty')}</Text>
      ) : (
        comments.map((c) => (
          <View key={c.id} style={styles.comment}>
            <Avatar name={c.authorName} uri={c.authorAvatarUrl} size="sm" />
            <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: c.status === 'failed' ? colors.danger : colors.border }]}>
              <Text style={[styles.author, { color: colors.text }]}>{c.authorName}</Text>
              <Text style={{ color: colors.text, fontSize: fontSize.md }}>
                {c.text.startsWith('moments.sample.') ? t(c.text) : c.text}
              </Text>
              <Text style={[styles.time, { color: c.status === 'failed' ? colors.danger : colors.placeholder }]}>
                {c.status === 'sending'
                  ? t('moments.comments.sending')
                  : c.status === 'failed'
                    ? t('moments.comments.failed')
                    : formatMeetupDateTime(c.createdAt, i18n.language)}
              </Text>
              {c.status === 'failed' && (
                <TouchableOpacity onPress={() => retry(c)} style={styles.retry} accessibilityRole="button" hitSlop={8}>
                  <RotateCcw size={iconSize.sm} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: fontSize.sm, fontWeight: fontWeight.semibold }}>{t('common.retry')}</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ))
      )}

      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <Pressable style={[styles.viewer, { backgroundColor: colors.overlay }]} onPress={() => setViewer(null)}>
          {viewer && <Image source={{ uri: viewer.uri }} style={styles.viewerImage} contentFit="contain" accessibilityLabel={viewer.fileName} />}
          <TouchableOpacity
            onPress={() => setViewer(null)}
            style={[styles.viewerClose, { backgroundColor: colors.surface }]}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
          >
            <X size={iconSize.md} color={colors.text} />
          </TouchableOpacity>
        </Pressable>
      </Modal>

      <MomentDeleteDialog post={pendingDelete} onClose={() => setPendingDelete(null)} onDeleted={() => router.back()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  empty: { fontSize: fontSize.sm },
  comment: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  bubble: { flex: 1, borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.xxs },
  author: { fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  time: { fontSize: fontSize.xs },
  retry: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  composer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.lg, fontSize: fontSize.md },
  sendBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, justifyContent: 'center' },
  viewerImage: { width: '100%', height: '80%' },
  viewerClose: { position: 'absolute', top: spacing.xxxl, right: spacing.lg, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
