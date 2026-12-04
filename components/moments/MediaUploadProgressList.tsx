import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Clock, Film, Image as ImageIcon, Loader, RefreshCw, AlertTriangle } from 'lucide-react-native';
import { Badge, Button } from '@/components/common';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MomentMediaItem } from '@/types/moments';

export interface MediaUploadProgressListProps {
  items: MomentMediaItem[];
  onRetryItem: (mediaId: string) => void;
}

export function MediaUploadProgressList({
  items,
  onRetryItem,
}: MediaUploadProgressListProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const handleRetry = useSinglePress(onRetryItem, 400);

  if (items.length === 0) return null;

  const hasProgressToShow = items.some((i) => i.uploadStatus !== 'queued');
  if (!hasProgressToShow) return null;

  return (
    <View style={styles.list}>
      {items.map((item) => {
        const barColor =
          item.uploadStatus === 'failed'
            ? colors.danger
            : item.uploadStatus === 'ready'
              ? colors.success
              : item.uploadStatus === 'processing'
                ? colors.warning
                : colors.primary;

        const statusBadge =
          item.uploadStatus === 'failed'
            ? { label: t('moments.upload.status_failed'), tone: 'danger' as const, icon: AlertTriangle }
            : item.uploadStatus === 'processing'
              ? { label: t('moments.upload.status_processing'), tone: 'warning' as const, icon: Loader }
              : item.uploadStatus === 'ready'
                ? { label: t('moments.upload.status_ready'), tone: 'success' as const, icon: CheckCircle2 }
                : item.uploadStatus === 'uploading'
                  ? { label: `${item.uploadProgress}%`, tone: 'primary' as const, icon: Clock }
                  : { label: t('moments.upload.status_queued'), tone: 'neutral' as const, icon: Clock };

        return (
          <View
            key={item.id}
            style={[
              styles.rowCard,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            ]}
          >
            <View style={styles.topRow}>
              <View style={styles.fileRow}>
                {item.kind === 'video' ? (
                  <Film size={15} color={colors.purple} />
                ) : (
                  <ImageIcon size={15} color={colors.primary} />
                )}
                <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={1}>
                  {item.fileName}
                </Text>
              </View>
              <Badge
                label={statusBadge.label}
                tone={statusBadge.tone}
                icon={statusBadge.icon}
              />
            </View>

            <View style={[styles.track, { backgroundColor: colors.border }]}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${Math.min(100, Math.max(6, item.uploadProgress))}%`,
                    backgroundColor: barColor,
                  },
                ]}
              />
            </View>

            {item.uploadStatus === 'processing' && (
              <Text style={[styles.helperText, { color: colors.warning }]}>
                {t('moments.upload.processing_hint')}
              </Text>
            )}

            {item.uploadStatus === 'failed' && (
              <View style={styles.errorRow}>
                <Text style={[styles.helperText, { color: colors.danger, flex: 1 }]}>
                  {t('moments.upload.partial_failed_hint')}
                </Text>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={RefreshCw}
                  label={t('fe2.common.retry')}
                  onPress={() => handleRetry(item.id)}
                />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.xs },
  rowCard: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  fileName: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
    flex: 1,
  },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 3,
  },
  helperText: {
    fontSize: fontSize.xs,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
});

