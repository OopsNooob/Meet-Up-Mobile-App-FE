import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Film,
  Globe2,
  Heart,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react-native';
import { Avatar, Badge, Card, LinkedText, type TextActionTarget } from '@/components/common';
import { MomentVideoPlayer } from '@/components/moments/MomentVideoPlayer';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MomentMediaItem, MomentPost } from '@/types/moments';
import { formatMeetupTime } from '@/utils/meetup';

export interface MomentPostCardProps {
  post: MomentPost;
  onToggleLike: (postId: string) => void;
  onRetryMedia: (postId: string, mediaId: string) => void;
  onMarkReadyMedia?: (postId: string, mediaId: string) => void;
  onTogglePlaybackError?: (postId: string, mediaId: string) => void;
  onOpenMedia: (post: MomentPost, media: MomentMediaItem) => void;
  /** FE-34/35: dòng ngữ cảnh (tên meetup với thành viên; "từ buổi gặp của bạn bè" với người ngoài meetup) */
  contextLabel?: string;
  /** FE-35: mở chi tiết bình luận */
  onPressComments?: (post: MomentPost) => void;
  /** FE-35: chia sẻ link bài */
  onShare?: (post: MomentPost) => void;
  /** FE-34: chỉ truyền khi người xem là tác giả → hiện menu Xóa bài */
  onDelete?: (post: MomentPost) => void;
  /** PR #23: chỉ truyền khi người xem là tác giả (server mode) → sửa nội dung / media */
  onEdit?: (post: MomentPost) => void;
  /** PR #23: chỉ truyền khi người xem là tác giả (server mode) → ẩn / hiện lại bài */
  onToggleStatus?: (post: MomentPost) => void;
  /** FE-35: chỉ truyền khi người xem là tác giả → đổi quyền xem (Thành viên / Bạn bè) */
  onToggleAudience?: (post: MomentPost) => void;
  /** Phase 9.7–9.9: resolve signed 5-minute Cloudinary media URL for server attachments */
  onResolveMediaUrl?: (attachmentId: string, forceRefresh?: boolean) => Promise<string | null>;
  /** Nhấn giữ nội dung bài viết (caption) để mở menu sao chép / mở liên kết */
  onLongPressCaption?: (target: TextActionTarget) => void;
}

function ServerPhotoFrame({
  media,
  shouldLoad,
  onResolveMediaUrl,
  onPress,
}: {
  media: MomentMediaItem;
  shouldLoad: boolean;
  onResolveMediaUrl: (attachmentId: string, forceRefresh?: boolean) => Promise<string | null>;
  onPress: (resolvedMedia: MomentMediaItem) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [resolvedUri, setResolvedUri] = useState<string | null>(media.uri || null);
  const [failed, setFailed] = useState(false);

  const activeUri = resolvedUri || media.uri || null;
  const attachmentId = media.attachmentId;

  useEffect(() => {
    if (!shouldLoad || !attachmentId || activeUri || failed) return;
    let active = true;
    void onResolveMediaUrl(attachmentId, false).then((url) => {
      if (!active) return;
      if (url) {
        setResolvedUri(url);
        setFailed(false);
      } else {
        setFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [shouldLoad, attachmentId, activeUri, failed, onResolveMediaUrl]);

  const handleRetry = useSinglePress(async () => {
    if (!attachmentId) return;
    setFailed(false);
    const url = await onResolveMediaUrl(attachmentId, true);
    if (url) {
      setResolvedUri(url);
    } else {
      setFailed(true);
    }
  }, 450);

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      disabled={!activeUri || failed}
      style={[
        styles.imageFrame,
        {
          backgroundColor: colors.surfaceAlt,
          borderColor: colors.border,
        },
      ]}
      onPress={() => onPress(activeUri ? { ...media, uri: activeUri } : media)}
    >
      {activeUri && !failed ? (
        <Image
          source={{ uri: activeUri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          onError={() => setFailed(true)}
        />
      ) : failed ? (
        <View style={styles.photoFallback}>
          <AlertTriangle size={24} color={colors.warning} />
          <Text style={[styles.photoFallbackText, { color: colors.subtext }]}>
            {t('moments.card.photo_load_error')}
          </Text>
          <TouchableOpacity
            style={[styles.photoRetryBtn, { backgroundColor: colors.primary }]}
            onPress={handleRetry}
          >
            <RefreshCw size={13} color={colors.onPrimary} />
            <Text style={[styles.photoRetryText, { color: colors.onPrimary }]}>
              {t('common.retry')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.photoFallback}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      )}
      <View style={styles.photoKindPill}>
        <ImageIcon size={12} color="#ffffff" />
        <Text style={styles.photoKindText}>{t('moments.card.photo_tag')}</Text>
      </View>
    </TouchableOpacity>
  );
}

export function MomentPostCard({
  post,
  onToggleLike,
  onRetryMedia,
  onMarkReadyMedia,
  onTogglePlaybackError,
  onOpenMedia,
  contextLabel,
  onPressComments,
  onShare,
  onDelete,
  onEdit,
  onToggleStatus,
  onToggleAudience,
  onResolveMediaUrl,
  onLongPressCaption,
}: MomentPostCardProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const listRef = useRef<FlatList<MomentMediaItem>>(null);

  // Inner Locket card width: screen horizontal padding (16 * 2) + card internal padding (12 * 2)
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  // Bề rộng thật của khung media (đo bằng onLayout) — tránh lệch khi màn rộng (web/tablet)
  const frameWidth = measuredWidth ?? Math.max(220, screenWidth - spacing.lg * 2 - spacing.md * 2);

  const goToSlide = (idx: number) => {
    const next = Math.max(0, Math.min(post.media.length - 1, idx));
    listRef.current?.scrollToOffset({ offset: next * frameWidth, animated: true });
    setActiveSlideIndex(next);
  };

  const handleLike = useSinglePress(() => onToggleLike(post.id), 250);
  const handlePressComments = useSinglePress(() => onPressComments?.(post), 450);
  const handleShare = useSinglePress(() => onShare?.(post), 450);
  const createdTimeLabel = formatMeetupTime(new Date(post.createdAt), i18n.language);

  const activeMedia = post.media[activeSlideIndex] ?? post.media[0];
  const hasVideo = post.media.some((m) => m.kind === 'video');
  const captionDisplay = post.caption.startsWith('moments.sample.') ? t(post.caption) : post.caption;
  const canCopyCaption = Boolean(onLongPressCaption) && captionDisplay.trim().length > 0;
  const handleLongPressCaption = useSinglePress(() => {
    if (!canCopyCaption) return;
    onLongPressCaption?.({
      authorName: post.authorName,
      text: captionDisplay,
      title: t('common.text_actions.post_sheet_title'),
    });
  }, 350);

  return (
    <Card style={styles.card}>
      {/* Locket-style Author Header */}
      <View style={styles.header}>
        <View style={styles.authorLeft}>
          <Avatar name={post.authorName} uri={post.authorAvatarUrl} size="sm" />
          <View style={styles.authorMeta}>
            <Text style={[styles.authorName, { color: colors.text }]} numberOfLines={1}>
              {post.authorName}
            </Text>
            <Text style={[styles.timeText, { color: colors.placeholder }]}>
              {createdTimeLabel}
            </Text>
          </View>
        </View>

        {post.status === 'hidden' && (
          <Badge
            tone="warning"
            icon={EyeOff}
            label={t('moments.post.hidden_badge')}
          />
        )}
        <Badge
          tone={post.visibility === 'meetup_and_friends' ? 'info' : 'neutral'}
          icon={post.visibility === 'meetup_and_friends' ? Globe2 : Lock}
          label={
            post.visibility === 'meetup_and_friends'
              ? t('moments.visibility.friends_short')
              : t('moments.visibility.meetup_only_short')
          }
        />
        {(onDelete || onEdit || onToggleStatus || onToggleAudience) && (
          <TouchableOpacity
            onPress={() => setMenuOpen((v) => !v)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t('moments.post.menu_label')}
            accessibilityState={{ expanded: menuOpen }}
            style={styles.moreBtn}
            testID={`moment-menu-${post.id}`}
          >
            <MoreHorizontal size={20} color={colors.subtext} />
          </TouchableOpacity>
        )}
      </View>

      {menuOpen && (onDelete || onEdit || onToggleStatus || onToggleAudience) && (
        <View style={[styles.menu, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          {onEdit && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuOpen(false);
                onEdit(post);
              }}
              accessibilityRole="button"
              testID={`moment-edit-${post.id}`}
            >
              <Pencil size={16} color={colors.text} />
              <Text style={[styles.menuText, { color: colors.text }]}>
                {t('moments.post.edit')}
              </Text>
            </TouchableOpacity>
          )}
          {onToggleStatus && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuOpen(false);
                onToggleStatus(post);
              }}
              accessibilityRole="button"
              testID={`moment-toggle-status-${post.id}`}
            >
              {post.status === 'hidden' ? (
                <Eye size={16} color={colors.primary} />
              ) : (
                <EyeOff size={16} color={colors.warning} />
              )}
              <Text
                style={[
                  styles.menuText,
                  { color: post.status === 'hidden' ? colors.primary : colors.warning },
                ]}
              >
                {post.status === 'hidden' ? t('moments.post.unhide') : t('moments.post.hide')}
              </Text>
            </TouchableOpacity>
          )}
          {onToggleAudience && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuOpen(false);
                onToggleAudience(post);
              }}
              accessibilityRole="button"
              testID={`moment-toggle-audience-${post.id}`}
            >
              {post.visibility === 'meetup_and_friends' ? (
                <Lock size={16} color={colors.text} />
              ) : (
                <Globe2 size={16} color={colors.primary} />
              )}
              <Text
                style={[
                  styles.menuText,
                  {
                    color:
                      post.visibility === 'meetup_and_friends' ? colors.text : colors.primary,
                  },
                ]}
              >
                {post.visibility === 'meetup_and_friends'
                  ? t('moments.post.switch_to_members')
                  : t('moments.post.switch_to_friends')}
              </Text>
            </TouchableOpacity>
          )}
          {onDelete && (
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                setMenuOpen(false);
                onDelete(post);
              }}
              accessibilityRole="button"
              testID={`moment-delete-${post.id}`}
            >
              <Trash2 size={16} color={colors.danger} />
              <Text style={[styles.menuText, { color: colors.danger }]}>
                {t('moments.post.delete')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {contextLabel && (
        <View style={styles.contextRow}>
          <Users size={12} color={colors.subtext} />
          <Text style={[styles.contextText, { color: colors.subtext }]} numberOfLines={1}>
            {contextLabel}
          </Text>
        </View>
      )}

      {/* Square Locket Carousel Frame (Mixed Photos + Videos) */}
      {post.media.length > 0 && (
        <View
          style={styles.mediaWrapper}
          onLayout={(e) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 0 && w !== measuredWidth) setMeasuredWidth(w);
          }}
        >
          <View>
          <FlatList
            ref={listRef}
            data={post.media}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(m) => m.id}
            // onScroll thay cho onMomentumScrollEnd: web không phát sự kiện momentum
            scrollEventThrottle={64}
            onScroll={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / frameWidth);
              const clamped = Math.max(0, Math.min(post.media.length - 1, idx));
              if (clamped !== activeSlideIndex) setActiveSlideIndex(clamped);
            }}
            renderItem={({ item, index }) => (
              <View style={{ width: frameWidth }}>
                {item.kind === 'video' ? (
                  <MomentVideoPlayer
                    media={item}
                    isActive={index === activeSlideIndex}
                    aspectRatio={1}
                    borderRadius={radius.xl}
                    onRetry={() => onRetryMedia(post.id, item.id)}
                    onExpand={() => onOpenMedia(post, item)}
                    onResolveUrl={onResolveMediaUrl}
                  />
                ) : item.isServerBacked && item.attachmentId && onResolveMediaUrl ? (
                  <ServerPhotoFrame
                    media={item}
                    shouldLoad={Math.abs(index - activeSlideIndex) <= 1}
                    onResolveMediaUrl={onResolveMediaUrl}
                    onPress={(resolvedItem) => onOpenMedia(post, resolvedItem)}
                  />
                ) : (
                  <TouchableOpacity
                    activeOpacity={0.92}
                    style={[
                      styles.imageFrame,
                      {
                        backgroundColor: colors.surfaceAlt,
                        borderColor: colors.border,
                      },
                    ]}
                    onPress={() => onOpenMedia(post, item)}
                  >
                    <Image
                      source={{ uri: item.uri }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                    />
                    <View style={styles.photoKindPill}>
                      <ImageIcon size={12} color="#ffffff" />
                      <Text style={styles.photoKindText}>{t('moments.card.photo_tag')}</Text>
                    </View>
                  </TouchableOpacity>
                )}
              </View>
            )}
          />
          {/* Nút chuyển ảnh: web/chuột không vuốt ngang được */}
          {post.media.length > 1 && activeSlideIndex > 0 && (
            <TouchableOpacity
              style={[styles.navBtn, styles.navLeft]}
              onPress={() => goToSlide(activeSlideIndex - 1)}
              accessibilityRole="button"
              accessibilityLabel={t('moments.card.prev_media')}
              hitSlop={8}
            >
              <ChevronLeft size={20} color="#ffffff" />
            </TouchableOpacity>
          )}
          {post.media.length > 1 && activeSlideIndex < post.media.length - 1 && (
            <TouchableOpacity
              style={[styles.navBtn, styles.navRight]}
              onPress={() => goToSlide(activeSlideIndex + 1)}
              accessibilityRole="button"
              accessibilityLabel={t('moments.card.next_media')}
              hitSlop={8}
            >
              <ChevronRight size={20} color="#ffffff" />
            </TouchableOpacity>
          )}
          </View>

          {post.media.length > 1 && (
            <View style={styles.carouselFooter}>
              <View style={styles.dotsRow}>
                {post.media.map((m, idx) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => goToSlide(idx)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={t('moments.card.go_to_media', { n: idx + 1, total: post.media.length })}
                    accessibilityState={{ selected: idx === activeSlideIndex }}
                    style={[
                      styles.dot,
                      {
                        backgroundColor:
                          idx === activeSlideIndex ? colors.primary : colors.border,
                      },
                    ]}
                  />
                ))}
              </View>
              <Text style={[styles.counterText, { color: colors.subtext }]}>
                {activeSlideIndex + 1}/{post.media.length}
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Caption Overlay / Pill */}
      {post.caption.length > 0 && (
        <Pressable
          delayLongPress={300}
          onLongPress={canCopyCaption ? handleLongPressCaption : undefined}
          style={({ pressed }) => [styles.captionPill, pressed && canCopyCaption && styles.captionPressed]}
        >
          <LinkedText
            text={captionDisplay}
            style={[styles.captionText, { color: colors.text }]}
            onLongPress={canCopyCaption ? handleLongPressCaption : undefined}
          />
        </Pressable>
      )}

      {/* Footer Actions + Prototype Video State Controls */}
      <View style={styles.footerRow}>
        <TouchableOpacity
          style={[
            styles.reactionBtn,
            {
              backgroundColor: post.likedByMe ? colors.dangerLight : colors.surfaceAlt,
              borderColor: post.likedByMe ? colors.danger : colors.border,
            },
          ]}
          onPress={handleLike}
          accessibilityRole="button"
        >
          <Heart
            size={15}
            color={post.likedByMe ? colors.danger : colors.subtext}
            fill={post.likedByMe ? colors.danger : 'transparent'}
          />
          <Text
            style={[
              styles.reactionText,
              { color: post.likedByMe ? colors.danger : colors.text },
            ]}
          >
            {post.likeCount}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          disabled={!onPressComments}
          onPress={handlePressComments}
          accessibilityRole="button"
          accessibilityLabel={t('moments.post.comments_label', { count: post.commentCount })}
          style={[
            styles.reactionBtn,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
          ]}
        >
          <MessageCircle size={15} color={colors.subtext} />
          <Text style={[styles.reactionText, { color: colors.text }]}>
            {post.commentCount}
          </Text>
        </TouchableOpacity>

        {onShare && (
          <TouchableOpacity
            onPress={handleShare}
            accessibilityRole="button"
            accessibilityLabel={t('moments.post.share')}
            style={[
              styles.reactionBtn,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            ]}
            testID={`moment-share-${post.id}`}
          >
            <Share2 size={15} color={colors.subtext} />
          </TouchableOpacity>
        )}

        {hasVideo && (
          <View style={styles.videoMetaChip}>
            <Film size={12} color={colors.purple} />
            <Text style={[styles.videoMetaText, { color: colors.purple }]}>
              {t('moments.card.video_mixed_badge')}
            </Text>
          </View>
        )}
      </View>

      {/* Discreet prototype triggers on active video slide for QA */}
      {activeMedia?.kind === 'video' && (onMarkReadyMedia || onTogglePlaybackError) && (
        <View style={[styles.qaRow, { borderTopColor: colors.divider }]}>
          {activeMedia.uploadStatus === 'processing' && onMarkReadyMedia && (
            <TouchableOpacity
              style={[
                styles.qaBtn,
                { backgroundColor: colors.successLight, borderColor: colors.success },
              ]}
              onPress={() => onMarkReadyMedia(post.id, activeMedia.id)}
            >
              <Sparkles size={12} color={colors.success} />
              <Text style={[styles.qaBtnText, { color: colors.success }]}>
                {t('moments.tester.finish_processing_btn')}
              </Text>
            </TouchableOpacity>
          )}
          {activeMedia.uploadStatus === 'ready' && onTogglePlaybackError && (
            <TouchableOpacity
              style={[
                styles.qaBtn,
                {
                  backgroundColor: activeMedia.playbackError
                    ? colors.primaryLight
                    : colors.dangerLight,
                  borderColor: activeMedia.playbackError ? colors.primary : colors.danger,
                },
              ]}
              onPress={() => onTogglePlaybackError(post.id, activeMedia.id)}
            >
              <AlertTriangle
                size={12}
                color={activeMedia.playbackError ? colors.primary : colors.danger}
              />
              <Text
                style={[
                  styles.qaBtnText,
                  { color: activeMedia.playbackError ? colors.primary : colors.danger },
                ]}
              >
                {activeMedia.playbackError
                  ? t('moments.tester.clear_playback_error_btn')
                  : t('moments.tester.trigger_playback_error_btn')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  authorLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  authorMeta: {
    flex: 1,
  },
  moreBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menu: {
    alignSelf: 'flex-end',
    borderWidth: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  menuText: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  contextText: {
    flex: 1,
    fontSize: fontSize.xs,
  },
  authorName: {
    fontSize: fontSize.md,
    fontWeight: fontWeight.bold,
  },
  timeText: {
    fontSize: fontSize.xs,
  },
  mediaWrapper: {
    gap: spacing.xs,
  },
  imageFrame: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    padding: spacing.sm,
  },
  photoKindPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs + 2,
    borderRadius: radius.pill,
  },
  photoKindText: {
    color: '#ffffff',
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  photoFallback: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.xs,
  },
  photoFallbackText: {
    fontSize: fontSize.sm,
    textAlign: 'center',
  },
  photoRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    minHeight: 36,
    borderRadius: radius.pill,
    marginTop: spacing.xs,
  },
  photoRetryText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
  },
  navBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navLeft: { left: spacing.sm },
  navRight: { right: spacing.sm },
  carouselFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xxs,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  counterText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  // Caption là chữ thường của bài (không nền/khung) để không bị nhầm với ô nhập bình luận
  captionPill: {
    paddingHorizontal: spacing.xxs,
  },
  captionPressed: {
    opacity: 0.85,
  },
  captionText: {
    fontSize: fontSize.md,
    lineHeight: fontSize.md * 1.4,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  reactionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    minHeight: 36,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  reactionText: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  videoMetaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
  },
  videoMetaText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  qaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  qaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    minHeight: 32,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  qaBtnText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
});
