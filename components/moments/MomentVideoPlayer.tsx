import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Film,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react-native';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MomentMediaItem } from '@/types/moments';

type ExpoVideoModule = typeof import('expo-video');

let cachedExpoVideo: ExpoVideoModule | null | undefined;
function getExpoVideoModule(): ExpoVideoModule | null {
  if (cachedExpoVideo !== undefined) return cachedExpoVideo;
  // Bản dev build cũ chưa có native ExpoVideo: kiểm tra trước, vì require lỗi vẫn bật LogBox đỏ dù đã catch
  // (Web không có module native — expo-video dùng thẻ <video> riêng)
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoVideo')) {
    cachedExpoVideo = null;
    return null;
  }
  try {
    // Guard against older dev-client binaries that have not yet linked native ExpoVideo
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedExpoVideo = require('expo-video') as ExpoVideoModule;
  } catch {
    cachedExpoVideo = null;
  }
  return cachedExpoVideo;
}

export interface MomentVideoPlayerProps {
  media: MomentMediaItem;
  autoPlay?: boolean;
  isActive?: boolean;
  aspectRatio?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  onRetry?: () => void;
  onExpand?: () => void;
  onResolveUrl?: (attachmentId: string, forceRefresh?: boolean) => Promise<string | null>;
}

function formatDuration(sec?: number): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '0:15';
  const total = Math.round(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

interface NativeVideoSurfaceProps {
  videoModule: ExpoVideoModule;
  uri: string;
  thumbnailSource?: { uri: string; headers?: Record<string, string> };
  autoPlay: boolean;
  isActive: boolean;
  durationSec?: number;
  onExpand?: () => void;
  onPlaybackFailed: () => void;
}

function NativeVideoSurface({
  videoModule,
  uri,
  thumbnailSource,
  autoPlay,
  isActive,
  durationSec,
  onExpand,
  onPlaybackFailed,
}: NativeVideoSurfaceProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [isPlaying, setIsPlaying] = useState(autoPlay && isActive);
  const [isMuted, setIsMuted] = useState(true);
  const [isBuffering, setIsBuffering] = useState(true);
  const [hasStarted, setHasStarted] = useState(false);

  const player = videoModule.useVideoPlayer(uri, (instance) => {
    instance.loop = true;
    instance.muted = true;
    if (autoPlay && isActive) {
      instance.play();
    }
  });

  useEffect(() => {
    const statusSub = player.addListener('statusChange', (payload) => {
      if (payload.status === 'readyToPlay') {
        setIsBuffering(false);
      } else if (payload.status === 'loading') {
        setIsBuffering(true);
      } else if (payload.status === 'error') {
        setIsBuffering(false);
        onPlaybackFailed();
      }
    });
    const playingSub = player.addListener('playingChange', (payload) => {
      setIsPlaying(payload.isPlaying);
      if (payload.isPlaying) setHasStarted(true);
    });
    return () => {
      statusSub.remove();
      playingSub.remove();
    };
  }, [player, onPlaybackFailed]);

  useEffect(() => {
    if (!isActive && player.playing) {
      player.pause();
    }
  }, [isActive, player]);

  const handleTogglePlay = useSinglePress(() => {
    if (player.playing) {
      player.pause();
    } else {
      player.play();
    }
  }, 200);

  const handleToggleMute = useSinglePress(() => {
    const nextMuted = !isMuted;
    // eslint-disable-next-line react-hooks/immutability
    player.muted = nextMuted;
    setIsMuted(nextMuted);
  }, 200);

  const VideoView = videoModule.VideoView;

  return (
    <View style={styles.fill}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        playsInline
      />
      {thumbnailSource && (isBuffering || !hasStarted) && (
        <Image
          source={thumbnailSource}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          pointerEvents="none"
        />
      )}

      {/* Tap to toggle playback */}
      <TouchableOpacity
        style={styles.centerTapArea}
        activeOpacity={0.85}
        onPress={handleTogglePlay}
        accessibilityLabel={
          isPlaying ? t('moments.video.pause_label') : t('moments.video.play_label')
        }
      >
        {isBuffering ? (
          <View style={styles.centerPill}>
            <ActivityIndicator size="small" color="#ffffff" />
          </View>
        ) : !isPlaying ? (
          <View style={styles.playCircle}>
            <Play size={24} color="#ffffff" fill="#ffffff" />
          </View>
        ) : null}
      </TouchableOpacity>

      {/* Bottom Controls Overlay */}
      <View style={styles.controlsOverlay}>
        <View style={styles.durationPill}>
          <Film size={12} color="#ffffff" />
          <Text style={styles.durationText}>{formatDuration(durationSec)}</Text>
        </View>

        <View style={styles.rightControls}>
          <TouchableOpacity
            style={styles.iconControlBtn}
            onPress={handleTogglePlay}
            accessibilityLabel={
              isPlaying ? t('moments.video.pause_label') : t('moments.video.play_label')
            }
          >
            {isPlaying ? (
              <Pause size={15} color="#ffffff" />
            ) : (
              <Play size={15} color="#ffffff" />
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.iconControlBtn}
            onPress={handleToggleMute}
            accessibilityLabel={
              isMuted ? t('moments.video.unmute_label') : t('moments.video.mute_label')
            }
          >
            {isMuted ? (
              <VolumeX size={15} color="#ffffff" />
            ) : (
              <Volume2 size={15} color="#ffffff" />
            )}
          </TouchableOpacity>

          {onExpand && (
            <TouchableOpacity
              style={[styles.iconControlBtn, { borderColor: colors.border }]}
              onPress={onExpand}
              accessibilityLabel={t('moments.video.fullscreen_label')}
            >
              <Maximize2 size={15} color="#ffffff" />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

export function MomentVideoPlayer({
  media,
  autoPlay = false,
  isActive = true,
  aspectRatio = 1,
  borderRadius = radius.xl,
  style,
  onRetry,
  onExpand,
  onResolveUrl,
}: MomentVideoPlayerProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [nativeError, setNativeError] = useState(false);
  const [attemptKey, setAttemptKey] = useState(0);
  const [resolvedUri, setResolvedUri] = useState<string | null>(media.uri || null);
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);
  const [resolveFailed, setResolveFailed] = useState(false);
  const [playAfterResolve, setPlayAfterResolve] = useState(false);

  const isServerVideo = Boolean(media.isServerBacked && media.attachmentId && onResolveUrl);
  const attachmentId = media.attachmentId;
  const effectiveUri = resolvedUri || media.uri || null;
  const thumbnailSource = media.thumbnailUri
    ? {
        uri: media.thumbnailUri,
        ...(media.thumbnailHeaders ? { headers: media.thumbnailHeaders } : {}),
      }
    : undefined;

  useEffect(() => {
    if (!isServerVideo || !attachmentId || !onResolveUrl || !autoPlay || effectiveUri) {
      return;
    }
    let active = true;
    void onResolveUrl(attachmentId, false).then((url) => {
      if (!active) return;
      if (url) {
        setResolvedUri(url);
        setPlayAfterResolve(true);
        setResolveFailed(false);
      } else {
        setResolveFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [isServerVideo, attachmentId, onResolveUrl, autoPlay, effectiveUri]);

  const handleLoadAndPlay = useSinglePress(async () => {
    if (!attachmentId || !onResolveUrl) return;
    setResolveFailed(false);
    setNativeError(false);
    setIsResolvingUrl(true);
    const url = await onResolveUrl(attachmentId, false);
    setIsResolvingUrl(false);
    if (url) {
      setResolvedUri(url);
      setPlayAfterResolve(true);
    } else {
      setResolveFailed(true);
    }
  }, 400);

  const videoModule = getExpoVideoModule();
  const hasPlaybackError = Boolean(media.playbackError || nativeError || resolveFailed);
  const shouldAutoPlay = autoPlay || playAfterResolve;

  const handleRetryPress = useSinglePress(async () => {
    setNativeError(false);
    setResolveFailed(false);
    if (isServerVideo && attachmentId && onResolveUrl) {
      setIsResolvingUrl(true);
      const url = await onResolveUrl(attachmentId, true);
      setIsResolvingUrl(false);
      if (url) {
        setResolvedUri(url);
        setPlayAfterResolve(true);
        setAttemptKey((k) => k + 1);
      } else {
        setResolveFailed(true);
      }
      return;
    }
    setAttemptKey((k) => k + 1);
    onRetry?.();
  }, 450);

  return (
    <View
      style={[
        styles.frame,
        {
          aspectRatio,
          borderRadius,
          backgroundColor: colors.surfaceAlt,
          borderColor: colors.border,
        },
        style,
      ]}
    >
      {media.uploadStatus === 'processing' ? (
        <View style={styles.stateOverlay}>
          {thumbnailSource && (
            <Image source={thumbnailSource} style={StyleSheet.absoluteFill} contentFit="cover" />
          )}
          <View style={[styles.scrim, { backgroundColor: 'rgba(15, 23, 42, 0.72)' }]}>
            <ActivityIndicator size="large" color="#ffffff" />
            <Text style={styles.overlayTitle}>{t('moments.video.processing_title')}</Text>
            <Text style={styles.overlayDesc}>{t('moments.video.processing_desc')}</Text>
          </View>
        </View>
      ) : media.uploadStatus === 'failed' || hasPlaybackError ? (
        <View style={styles.stateOverlay}>
          {thumbnailSource && (
            <Image source={thumbnailSource} style={StyleSheet.absoluteFill} contentFit="cover" />
          )}
          <View style={[styles.scrim, { backgroundColor: 'rgba(15, 23, 42, 0.8)' }]}>
            <AlertTriangle size={28} color={colors.danger} />
            <Text style={styles.overlayTitle}>
              {media.uploadStatus === 'failed'
                ? t('moments.video.upload_failed_title')
                : t('moments.video.playback_error_title')}
            </Text>
            <Text style={styles.overlayDesc}>
              {media.uploadStatus === 'failed'
                ? t('moments.video.upload_failed_desc')
                : t('moments.video.playback_error_desc')}
            </Text>
            {(onRetry || isServerVideo) && (
              <TouchableOpacity
                style={[styles.retryBtn, { backgroundColor: colors.primary }]}
                onPress={handleRetryPress}
                accessibilityRole="button"
              >
                <RefreshCw size={14} color="#ffffff" />
                <Text style={styles.retryBtnText}>{t('fe2.common.retry')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ) : !effectiveUri && isServerVideo ? (
        <View style={styles.stateOverlay}>
          {thumbnailSource && (
            <Image source={thumbnailSource} style={StyleSheet.absoluteFill} contentFit="cover" />
          )}
          <TouchableOpacity
            style={styles.centerTapArea}
            activeOpacity={0.85}
            disabled={isResolvingUrl || autoPlay}
            onPress={handleLoadAndPlay}
            accessibilityLabel={t('moments.video.play_label')}
          >
            {isResolvingUrl || autoPlay ? (
              <View style={styles.centerPill}>
                <ActivityIndicator size="small" color="#ffffff" />
              </View>
            ) : (
              <View style={styles.playCircle}>
                <Play size={24} color="#ffffff" fill="#ffffff" />
              </View>
            )}
          </TouchableOpacity>
          <View style={styles.controlsOverlay}>
            <View style={styles.durationPill}>
              <Film size={12} color="#ffffff" />
              <Text style={styles.durationText}>{formatDuration(media.durationSec)}</Text>
            </View>
            {onExpand && (
              <TouchableOpacity
                style={[styles.iconControlBtn, { borderColor: colors.border }]}
                onPress={onExpand}
                accessibilityLabel={t('moments.video.fullscreen_label')}
              >
                <Maximize2 size={15} color="#ffffff" />
              </TouchableOpacity>
            )}
          </View>
        </View>
      ) : videoModule && effectiveUri ? (
        <NativeVideoSurface
          key={`${media.id}_${attemptKey}_${effectiveUri}`}
          videoModule={videoModule}
          uri={effectiveUri}
          thumbnailSource={thumbnailSource}
          autoPlay={shouldAutoPlay}
          isActive={isActive}
          durationSec={media.durationSec}
          onExpand={onExpand}
          onPlaybackFailed={() => setNativeError(true)}
        />
      ) : (
        <View style={styles.stateOverlay}>
          {thumbnailSource && (
            <Image source={thumbnailSource} style={StyleSheet.absoluteFill} contentFit="cover" />
          )}
          <View style={[styles.scrim, { backgroundColor: 'rgba(15, 23, 42, 0.65)' }]}>
            <Film size={28} color="#ffffff" />
            <Text style={styles.overlayTitle}>{t('moments.video.native_rebuild_title')}</Text>
            <Text style={styles.overlayDesc}>{t('moments.video.native_rebuild_desc')}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  fill: {
    flex: 1,
    justifyContent: 'space-between',
  },
  centerTapArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPill: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    padding: spacing.md,
    borderRadius: radius.pill,
  },
  playCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  durationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs + 2,
    borderRadius: radius.pill,
  },
  durationText: {
    color: '#ffffff',
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  iconControlBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateOverlay: {
    flex: 1,
  },
  scrim: {
    flex: 1,
    padding: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  overlayTitle: {
    color: '#ffffff',
    fontSize: fontSize.md,
    fontWeight: fontWeight.bold,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  overlayDesc: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: fontSize.sm,
    textAlign: 'center',
    lineHeight: fontSize.sm * 1.35,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    marginTop: spacing.xs,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: fontSize.sm,
    fontWeight: fontWeight.bold,
  },
});

