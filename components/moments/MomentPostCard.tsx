import { useState } from 'react';
import {
  FlatList,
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
  Film,
  Globe2,
  Heart,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  Sparkles,
} from 'lucide-react-native';
import { Avatar, Badge, Card } from '@/components/common';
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
}

export function MomentPostCard({
  post,
  onToggleLike,
  onRetryMedia,
  onMarkReadyMedia,
  onTogglePlaybackError,
  onOpenMedia,
}: MomentPostCardProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);

  // Inner Locket card width: screen horizontal padding (16 * 2) + card internal padding (12 * 2)
  const frameWidth = Math.max(220, screenWidth - spacing.lg * 2 - spacing.md * 2);

  const handleLike = useSinglePress(() => onToggleLike(post.id), 250);
  const createdTimeLabel = formatMeetupTime(new Date(post.createdAt), i18n.language);

  const activeMedia = post.media[activeSlideIndex] ?? post.media[0];
  const hasVideo = post.media.some((m) => m.kind === 'video');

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

        <Badge
          tone={post.visibility === 'meetup_and_friends' ? 'info' : 'neutral'}
          icon={post.visibility === 'meetup_and_friends' ? Globe2 : Lock}
          label={
            post.visibility === 'meetup_and_friends'
              ? t('moments.visibility.friends_short')
              : t('moments.visibility.meetup_only_short')
          }
        />
      </View>

      {/* Square Locket Carousel Frame (Mixed Photos + Videos) */}
      {post.media.length > 0 && (
        <View style={styles.mediaWrapper}>
          <FlatList
            data={post.media}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(m) => m.id}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / frameWidth);
              setActiveSlideIndex(Math.max(0, Math.min(post.media.length - 1, idx)));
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

          {post.media.length > 1 && (
            <View style={styles.carouselFooter}>
              <View style={styles.dotsRow}>
                {post.media.map((m, idx) => (
                  <View
                    key={m.id}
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
        <View style={[styles.captionPill, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.captionText, { color: colors.text }]}>
            {post.caption.startsWith('moments.sample.') ? t(post.caption) : post.caption}
          </Text>
        </View>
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

        <View
          style={[
            styles.reactionBtn,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
          ]}
        >
          <MessageCircle size={15} color={colors.subtext} />
          <Text style={[styles.reactionText, { color: colors.text }]}>
            {post.commentCount}
          </Text>
        </View>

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
  captionPill: {
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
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
