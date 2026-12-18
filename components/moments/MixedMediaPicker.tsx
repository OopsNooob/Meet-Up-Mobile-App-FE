import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Film, Images, Info, Plus, Sparkles, X } from 'lucide-react-native';
import { Button, InlineAlert, useToast } from '@/components/common';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import {
  DEFAULT_MOMENT_CAPABILITIES,
  type MomentCapabilities,
  type MomentMediaItem,
} from '@/types/moments';
import {
  durationMsToSeconds,
  formatMomentDuration,
  getDefaultExtensionForMime,
  inferMomentKind,
  inferMomentMimeType,
  resolveLocalFileSizeBytes,
} from '@/utils/momentMedia';
import { normalizePickedImage } from '@/utils/uploadImageNormalizer';

export interface MixedMediaPickerProps {
  items: MomentMediaItem[];
  validationErrorKey: string | null;
  disabled?: boolean;
  capabilities?: MomentCapabilities;
  showSampleButton?: boolean;
  onAddAssets: (items: MomentMediaItem[]) => { addedCount: number; rejectedKey: string | null };
  onAddSampleMixed?: () => { addedCount: number; rejectedKey: string | null };
  onRemoveAsset: (mediaId: string) => void;
  onClearValidationError: () => void;
}

export async function mapPickedAssetsToMomentItems(
  assets: ImagePicker.ImagePickerAsset[]
): Promise<MomentMediaItem[]> {
  const stamp = Date.now();
  return Promise.all(
    assets.map(async (asset, idx) => {
      const inferredMime = inferMomentMimeType(
        asset.mimeType,
        asset.fileName,
        asset.uri,
        asset.type === 'video' ? 'video' : 'image'
      );
      const kind = inferMomentKind(asset.type, inferredMime);
      const durationSec = kind === 'video' ? durationMsToSeconds(asset.duration) : undefined;
      const sizeBytes = await resolveLocalFileSizeBytes(asset.uri, asset.fileSize, kind);
      let mimeType = inferredMime;
      let fileName =
        asset.fileName?.trim() ||
        `${kind === 'video' ? 'video' : 'photo'}_${stamp}_${idx}${getDefaultExtensionForMime(mimeType, kind)}`;
      if (kind === 'image') {
        const normalized = await normalizePickedImage({
          uri: asset.uri,
          fileName,
          mimeType: inferredMime,
          fallbackPrefix: `photo_${stamp}_${idx}`,
        });
        mimeType = normalized.mimeType;
        fileName = normalized.fileName;
      }

      return {
        id: `picked_${stamp}_${idx}`,
        kind,
        uri: asset.uri,
        thumbnailUri: asset.uri,
        fileName,
        mimeType,
        sizeBytes,
        durationSec,
        uploadStatus: 'queued',
        uploadProgress: 0,
      };
    })
  );
}

export function MixedMediaPicker({
  items,
  validationErrorKey,
  disabled = false,
  capabilities,
  showSampleButton = USE_MOCK_API,
  onAddAssets,
  onAddSampleMixed,
  onRemoveAsset,
  onClearValidationError,
}: MixedMediaPickerProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  const caps = capabilities ?? DEFAULT_MOMENT_CAPABILITIES;
  const videoEnabled = capabilities ? capabilities.videoEnabled : USE_MOCK_API;
  const maxFiles = caps.maxAttachments;
  const maxVideoSec = caps.maxVideoDurationSeconds;
  const maxPhotoMb = Math.round(caps.maxPhotoBytes / (1024 * 1024));
  const maxVideoMb = Math.round(caps.maxVideoBytes / (1024 * 1024));
  const maxTotalMb = Math.round(caps.maxTotalBytes / (1024 * 1024));
  const remainingSlots = Math.max(0, maxFiles - items.length);

  const errorTranslationParams = {
    max: maxFiles,
    maxSec: maxVideoSec,
    maxPhotoMb,
    maxVideoMb,
    maxTotalMb,
  };

  const handlePickLibrary = useSinglePress(async () => {
    onClearValidationError();
    if (remainingSlots <= 0) {
      toast.show(t('moments.errors.max_files', errorTranslationParams), { tone: 'warning' });
      return;
    }

    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      toast.show(t('moments.picker.permission_denied'), { tone: 'warning' });
      return;
    }

    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: videoEnabled ? ['images', 'videos'] : ['images'],
        allowsMultipleSelection: true,
        selectionLimit: remainingSlots,
        quality: 1,
        ...(Platform.OS === 'android' ? { legacy: true } : {}),
        ...(videoEnabled ? { videoMaxDuration: maxVideoSec } : {}),
      });
    } catch {
      toast.show(t('moments.picker.pick_error'), { tone: 'warning' });
      return;
    }

    if (result.canceled || !result.assets?.length) return;

    const mapped = await mapPickedAssetsToMomentItems(result.assets);

    const outcome = onAddAssets(mapped);
    if (outcome.rejectedKey) {
      toast.show(t(outcome.rejectedKey, errorTranslationParams), { tone: 'warning' });
    }
  }, 500);

  const handleAddSample = useSinglePress(() => {
    if (!onAddSampleMixed) return;
    onClearValidationError();
    const outcome = onAddSampleMixed();
    if (outcome.rejectedKey) {
      toast.show(t(outcome.rejectedKey, errorTranslationParams), { tone: 'warning' });
    }
  }, 400);

  return (
    <View style={styles.container}>
      {capabilities && !capabilities.videoEnabled && (
        <InlineAlert
          tone="info"
          title={t('moments.picker.video_disabled_notice')}
        />
      )}

      <View style={styles.actionsRow}>
        <Button
          size="sm"
          variant="secondary"
          icon={Images}
          label={t(
            videoEnabled ? 'moments.picker.pick_mixed_btn' : 'moments.picker.pick_photos_btn',
            {
              count: items.length,
              max: maxFiles,
            }
          )}
          disabled={disabled || remainingSlots === 0}
          onPress={handlePickLibrary}
          style={styles.flexBtn}
          testID="moments-pick-mixed-btn"
        />
        {showSampleButton && onAddSampleMixed && (
          <Button
            size="sm"
            variant="secondary"
            icon={Sparkles}
            label={t('moments.picker.add_sample_btn')}
            disabled={disabled || remainingSlots === 0}
            onPress={handleAddSample}
            style={styles.sampleBtn}
            testID="moments-add-sample-btn"
          />
        )}
      </View>

      {validationErrorKey && (
        <InlineAlert
          tone="warning"
          title={t(validationErrorKey, errorTranslationParams)}
        />
      )}

      {items.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.previewStrip}
        >
          {items.map((item) => (
            <View
              key={item.id}
              style={[
                styles.thumbBox,
                { borderColor: colors.border, backgroundColor: colors.surfaceAlt },
              ]}
            >
              {item.kind === 'video' && (
                <View style={[StyleSheet.absoluteFill, styles.videoThumbFallback]}>
                  <Film size={22} color={colors.subtext} />
                </View>
              )}

              {!failedThumbIds[item.id] && (
                <Image
                  source={{ uri: item.thumbnailUri ?? item.uri }}
                  style={styles.thumbImg}
                  contentFit="cover"
                  onError={
                    item.kind === 'video'
                      ? () =>
                          setFailedThumbIds((prev) =>
                            prev[item.id] ? prev : { ...prev, [item.id]: true }
                          )
                      : undefined
                  }
                />
              )}

              {item.kind === 'video' && (
                <View style={styles.videoBadge}>
                  <Film size={11} color="#ffffff" />
                  <Text style={styles.videoBadgeText}>
                    {formatMomentDuration(item.durationSec) ?? t('moments.picker.video_badge_short')}
                  </Text>
                </View>
              )}

              {!disabled && (
                <TouchableOpacity
                  style={styles.removeBtn}
                  onPress={() => onRemoveAsset(item.id)}
                  accessibilityLabel={t('moments.picker.remove_file')}
                >
                  <X size={13} color="#ffffff" />
                </TouchableOpacity>
              )}
            </View>
          ))}

          {remainingSlots > 0 && !disabled && (
            <TouchableOpacity
              style={[
                styles.addMoreSlot,
                { borderColor: colors.border, backgroundColor: colors.surfaceAlt },
              ]}
              onPress={handlePickLibrary}
              accessibilityLabel={t('moments.picker.add_more')}
            >
              <Plus size={20} color={colors.primary} />
            </TouchableOpacity>
          )}
        </ScrollView>
      )}

      <View style={styles.limitsRow}>
        <Info size={12} color={colors.placeholder} />
        <Text style={[styles.limitsText, { color: colors.placeholder }]}>
          {capabilities
            ? t(
                videoEnabled
                  ? 'moments.picker.server_limits_note'
                  : 'moments.picker.server_limits_photos_only_note',
                {
                  maxFiles,
                  maxPhotoMb,
                  maxVideoMb,
                  maxTotalMb,
                  maxVideoSec,
                }
              )
            : t('moments.picker.prototype_limits_note', {
                maxFiles,
                maxVideoSec,
              })}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  actionsRow: { flexDirection: 'row', gap: spacing.sm },
  flexBtn: { flex: 1, minHeight: 42 },
  sampleBtn: { minHeight: 42 },
  previewStrip: {
    gap: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  thumbBox: {
    width: 84,
    height: 84,
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  videoThumbFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: radius.sm,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  videoBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: fontWeight.bold,
  },
  removeBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMoreSlot: {
    width: 84,
    height: 84,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  limitsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  limitsText: {
    flex: 1,
    fontSize: fontSize.xs,
    lineHeight: fontSize.xs * 1.35,
  },
});

