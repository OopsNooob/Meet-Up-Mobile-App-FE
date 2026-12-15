import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Check, Download, RefreshCw, Settings, X } from 'lucide-react-native';
import { Button } from '@/components/common';
import { MomentVideoPlayer } from '@/components/moments/MomentVideoPlayer';
import { useSinglePress } from '@/hooks/useSinglePress';
import { downloadMomentMedia } from '@/services/momentDownloadService';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MomentMediaItem } from '@/types/moments';

export interface MomentMediaViewerModalProps {
  media: MomentMediaItem | null;
  isServerMode: boolean;
  onClose: () => void;
  onResolveUrl?: (attachmentId: string, forceRefresh?: boolean) => Promise<string | null>;
  onRetryMedia?: (media: MomentMediaItem) => void;
}

type DownloadFeedback =
  | { tone: 'info' | 'success' | 'danger'; text: string; showSettings?: false }
  | { tone: 'warning'; text: string; showSettings: true };

const FEEDBACK_STYLE_BY_TONE: Record<
  DownloadFeedback['tone'],
  { borderColor: string; textColor: string }
> = {
  info: { borderColor: 'rgba(148, 163, 184, 0.5)', textColor: '#f8fafc' },
  success: { borderColor: '#22c55e', textColor: '#86efac' },
  warning: { borderColor: '#f59e0b', textColor: '#fde68a' },
  danger: { borderColor: '#ef4444', textColor: '#fca5a5' },
};

function MomentMediaViewerContent({
  media,
  isServerMode,
  onClose,
  onResolveUrl,
  onRetryMedia,
}: {
  media: MomentMediaItem;
  isServerMode: boolean;
  onClose: () => void;
  onResolveUrl?: (attachmentId: string, forceRefresh?: boolean) => Promise<string | null>;
  onRetryMedia?: (media: MomentMediaItem) => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const [resolvedPhotoUri, setResolvedPhotoUri] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadedRecently, setDownloadedRecently] = useState(false);
  const [feedback, setFeedback] = useState<DownloadFeedback | null>(null);

  const downloadingRef = useRef(false);
  const mountedRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const activeUri = resolvedPhotoUri || media.uri || '';

  useEffect(() => {
    if (
      !isServerMode ||
      media.kind !== 'image' ||
      activeUri ||
      !media.attachmentId ||
      !onResolveUrl
    ) {
      return;
    }
    let active = true;
    void onResolveUrl(media.attachmentId, false).then((url) => {
      if (!active) return;
      if (url) setResolvedPhotoUri(url);
      else setPhotoError(true);
    });
    return () => {
      active = false;
    };
  }, [isServerMode, media.kind, activeUri, media.attachmentId, onResolveUrl]);

  const scheduleFeedbackReset = (clearBadge: boolean) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      setFeedback(null);
      if (clearBadge) setDownloadedRecently(false);
    }, 3500);
  };

  const handleDownload = async () => {
    if (downloadingRef.current) return;
    downloadingRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    setDownloadedRecently(false);
    setIsDownloading(true);
    setFeedback({ tone: 'info', text: t('moments.viewer.downloading') });

    const mediaToDownload: MomentMediaItem = activeUri ? { ...media, uri: activeUri } : media;
    const result = await downloadMomentMedia(mediaToDownload, {
      onResolveUrl: isServerMode ? onResolveUrl : undefined,
    });

    downloadingRef.current = false;
    if (!mountedRef.current) return;
    setIsDownloading(false);

    if (result.ok) {
      setDownloadedRecently(true);
      const text =
        result.destination === 'folder'
          ? t('moments.viewer.download_saved_folder', { name: result.fileName })
          : t('moments.viewer.download_success', { name: result.fileName });
      setFeedback({ tone: 'success', text });
      scheduleFeedbackReset(true);
      return;
    }

    if (result.reason === 'cancelled') {
      setFeedback(null);
      return;
    }

    if (result.reason === 'permission_denied') {
      setFeedback({
        tone: 'warning',
        text: t('moments.viewer.permission_denied'),
        showSettings: true,
      });
      return;
    }

    setFeedback({ tone: 'danger', text: t('moments.viewer.download_error') });
  };

  const handleRetryPhoto = useSinglePress(async () => {
    if (isServerMode && media.attachmentId && onResolveUrl) {
      setPhotoError(false);
      const url = await onResolveUrl(media.attachmentId, true);
      if (!mountedRef.current) return;
      if (url) setResolvedPhotoUri(url);
      else setPhotoError(true);
      return;
    }
    setPhotoError(false);
    onRetryMedia?.(media);
  }, 450);

  const canDownload =
    !isDownloading &&
    media.uploadStatus !== 'processing' &&
    media.uploadStatus !== 'failed' &&
    Boolean(activeUri || (isServerMode && media.attachmentId && onResolveUrl));

  return (
    <View style={styles.backdrop}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={styles.title} numberOfLines={1}>
          {media.fileName}
        </Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => void handleDownload()}
            disabled={!canDownload}
            style={[styles.iconBtn, !canDownload && styles.iconBtnDisabled]}
            accessibilityRole="button"
            accessibilityLabel={t('moments.viewer.download')}
            testID="moment-viewer-download"
          >
            {isDownloading ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : downloadedRecently ? (
              <Check size={20} color="#4ade80" />
            ) : (
              <Download size={20} color="#ffffff" />
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onClose}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            testID="moment-viewer-close"
          >
            <X size={22} color="#ffffff" />
          </TouchableOpacity>
        </View>
      </View>

      {feedback && (
        <View
          style={[
            styles.feedbackPill,
            { borderColor: FEEDBACK_STYLE_BY_TONE[feedback.tone].borderColor },
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              { color: FEEDBACK_STYLE_BY_TONE[feedback.tone].textColor },
            ]}
          >
            {feedback.text}
          </Text>
          {feedback.showSettings && (
            <TouchableOpacity
              onPress={() => void Linking.openSettings()}
              style={styles.settingsBtn}
              accessibilityRole="button"
            >
              <Settings size={14} color="#ffffff" />
              <Text style={styles.settingsBtnText}>{t('moments.viewer.open_settings')}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <View style={[styles.body, { paddingBottom: insets.bottom + spacing.md }]}>
        {media.kind === 'video' ? (
          <MomentVideoPlayer
            media={media}
            autoPlay
            isActive
            aspectRatio={1}
            borderRadius={radius.xl}
            onResolveUrl={isServerMode ? onResolveUrl : undefined}
            onRetry={() => {
              if (isServerMode && media.attachmentId && onResolveUrl) {
                void onResolveUrl(media.attachmentId, true);
              } else {
                onRetryMedia?.(media);
              }
            }}
          />
        ) : activeUri && !photoError ? (
          <Image
            source={{ uri: activeUri }}
            style={styles.image}
            contentFit="contain"
            accessibilityLabel={media.fileName}
            onError={() => setPhotoError(true)}
          />
        ) : photoError ? (
          <View style={styles.fallback}>
            <Text style={styles.fallbackText}>{t('moments.card.photo_load_error')}</Text>
            {((isServerMode && media.attachmentId && onResolveUrl) || onRetryMedia) && (
              <Button
                size="sm"
                variant="primary"
                icon={RefreshCw}
                label={t('common.retry')}
                onPress={handleRetryPhoto}
              />
            )}
          </View>
        ) : (
          <View style={styles.fallback}>
            <ActivityIndicator size="large" color="#ffffff" />
          </View>
        )}
      </View>
    </View>
  );
}

/** Trình xem ảnh/video toàn màn hình dùng chung cho Bảng tin, Album meetup và Chi tiết bài, tích hợp nút Tải về máy. */
export function MomentMediaViewerModal({
  media,
  isServerMode,
  onClose,
  onResolveUrl,
  onRetryMedia,
}: MomentMediaViewerModalProps) {
  return (
    <Modal
      visible={media !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {media && (
        <MomentMediaViewerContent
          key={media.id}
          media={media}
          isServerMode={isServerMode}
          onClose={onClose}
          onResolveUrl={onResolveUrl}
          onRetryMedia={onRetryMedia}
        />
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  title: {
    flex: 1,
    color: '#ffffff',
    fontSize: fontSize.md,
    fontWeight: fontWeight.semibold,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDisabled: {
    opacity: 0.45,
  },
  feedbackPill: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  feedbackText: {
    flex: 1,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
  settingsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
  },
  settingsBtnText: {
    color: '#ffffff',
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  image: {
    width: '100%',
    height: '82%',
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  fallbackText: {
    color: '#ffffff',
    fontSize: fontSize.sm,
    textAlign: 'center',
  },
});

