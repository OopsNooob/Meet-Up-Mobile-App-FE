import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Film, Images, Save, Trash2, X } from 'lucide-react-native';
import { Button, ConfirmDialog, InlineAlert, useToast } from '@/components/common';
import { mapPickedAssetsToMomentItems } from '@/components/moments/MixedMediaPicker';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import {
  useMomentsMediaStore,
  validateMomentAssetAdditions,
} from '@/store/useMomentsMediaStore';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MomentMediaItem, MomentPost } from '@/types/moments';
import { getApiErrorText } from '@/utils/apiError';

export interface MomentEditModalProps {
  visible: boolean;
  post: MomentPost | null;
  onClose: () => void;
}

export function MomentEditModal({ visible, post, onClose }: MomentEditModalProps) {
  if (!visible || !post) return null;
  return <MomentEditModalContent key={post.id} post={post} onClose={onClose} />;
}

function MomentEditModalContent({
  post,
  onClose,
}: {
  post: MomentPost;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const livePost = useMomentsMediaStore(
    (s) =>
      s.serverPostById[post.id] ??
      s.serverFeedPosts.find((p) => p.id === post.id) ??
      (post.meetupId
        ? s.serverPostsByMeetupId[post.meetupId]?.find((p) => p.id === post.id)
        : undefined) ??
      post,
  );
  const capabilities = useMomentsMediaStore((s) => s.capabilities);
  const loadCapabilities = useMomentsMediaStore((s) => s.loadCapabilities);
  const updateServerPostContent = useMomentsMediaStore((s) => s.updateServerPostContent);
  const addServerPostAttachments = useMomentsMediaStore((s) => s.addServerPostAttachments);
  const deleteServerPostAttachment = useMomentsMediaStore((s) => s.deleteServerPostAttachment);
  const resolveAttachmentUrl = useMomentsMediaStore((s) => s.resolveAttachmentUrl);

  const [caption, setCaption] = useState(livePost.caption);
  const [savingCaption, setSavingCaption] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [pendingRemoveMedia, setPendingRemoveMedia] = useState<MomentMediaItem | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void loadCapabilities();
  }, [loadCapabilities]);

  useEffect(() => {
    for (const item of livePost.media) {
      if (!item.uri && item.attachmentId) {
        void resolveAttachmentUrl(item.attachmentId);
      }
    }
  }, [livePost.media, resolveAttachmentUrl]);

  const videoEnabled = capabilities.videoEnabled;
  const maxFiles = capabilities.maxAttachments;
  const maxVideoSec = capabilities.maxVideoDurationSeconds;
  const remainingSlots = Math.max(0, maxFiles - livePost.media.length);

  const errorTranslationParams = {
    max: maxFiles,
    maxSec: maxVideoSec,
    maxPhotoMb: Math.round(capabilities.maxPhotoBytes / (1024 * 1024)),
    maxVideoMb: Math.round(capabilities.maxVideoBytes / (1024 * 1024)),
    maxTotalMb: Math.round(capabilities.maxTotalBytes / (1024 * 1024)),
  };

  const handleSaveCaption = useSinglePress(async () => {
    if (savingCaption || uploadingMedia) return;
    const trimmed = caption.trim();
    if (!trimmed && livePost.media.length === 0) {
      setErrorMessage(t('moments.edit_modal.keep_one_content_error'));
      return;
    }
    setErrorMessage(null);
    setSavingCaption(true);
    const res = await updateServerPostContent(livePost.id, trimmed);
    setSavingCaption(false);
    if (res.ok) {
      toast.show(t('moments.post.updated_toast'), { tone: 'success' });
      onClose();
    } else if (res.error) {
      setErrorMessage(getApiErrorText(t, res.error).description);
    }
  }, 450);

  const handleAddMedia = useSinglePress(async () => {
    if (uploadingMedia || savingCaption || remainingSlots <= 0) return;
    setErrorMessage(null);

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
    const { valid, rejectedKey } = validateMomentAssetAdditions(
      mapped,
      livePost.media,
      capabilities,
    );
    if (rejectedKey) {
      toast.show(t(rejectedKey, errorTranslationParams), { tone: 'warning' });
    }
    if (valid.length === 0) return;

    setUploadingMedia(true);
    const res = await addServerPostAttachments(livePost.id, valid);
    setUploadingMedia(false);
    if (res.ok) {
      toast.show(t('moments.edit_modal.attachment_added_toast'), { tone: 'success' });
    } else if (res.uncertainUpload) {
      toast.show(t('moments.edit_modal.upload_uncertain_notice'), { tone: 'warning', duration: 5000 });
    } else if (res.error) {
      setErrorMessage(getApiErrorText(t, res.error).description);
    }
  }, 500);

  const requestRemoveAttachment = (item: MomentMediaItem) => {
    if (removingId || uploadingMedia) return;
    const remainingCount = livePost.media.length - 1;
    if (remainingCount === 0 && !caption.trim() && !livePost.caption.trim()) {
      setErrorMessage(t('moments.edit_modal.keep_one_content_error'));
      return;
    }
    setErrorMessage(null);
    setPendingRemoveMedia(item);
  };

  const confirmRemoveAttachment = async () => {
    if (!pendingRemoveMedia) return;
    const targetId = pendingRemoveMedia.attachmentId ?? pendingRemoveMedia.id;
    setRemovingId(targetId);
    const res = await deleteServerPostAttachment(livePost.id, targetId);
    setRemovingId(null);
    if (res.ok) {
      setPendingRemoveMedia(null);
      toast.show(t('moments.edit_modal.attachment_removed_toast'), { tone: 'success' });
    } else if (res.error) {
      setPendingRemoveMedia(null);
      setErrorMessage(getApiErrorText(t, res.error).description);
    }
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => {
        if (!savingCaption && !uploadingMedia) onClose();
      }}
    >
      <View
        style={[
          styles.container,
          {
            paddingTop: Math.max(insets.top, spacing.md),
            paddingBottom: Math.max(insets.bottom, spacing.md),
          },
        ]}
      >
        <View style={[styles.header, { borderBottomColor: colors.divider }]}>
          <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
            {t('moments.edit_modal.title')}
          </Text>
          <TouchableOpacity
            onPress={() => {
              if (!savingCaption && !uploadingMedia) onClose();
            }}
            style={styles.closeBtn}
            accessibilityLabel={t('common.close')}
          >
            <X size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {errorMessage && <InlineAlert tone="danger" title={errorMessage} />}

          <View style={styles.section}>
            <Text style={[styles.label, { color: colors.subtext }]}>
              {t('moments.edit_modal.caption_label')}
            </Text>
            <TextInput
              value={caption}
              onChangeText={(v) => {
                setCaption(v);
                setErrorMessage(null);
              }}
              placeholder={t('moments.edit_modal.caption_placeholder')}
              placeholderTextColor={colors.placeholder}
              multiline
              maxLength={2000}
              editable={!savingCaption && !uploadingMedia}
              style={[
                styles.captionInput,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              testID="moment-edit-caption-input"
            />
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: colors.subtext }]}>
              {t('moments.edit_modal.attachments_label', { count: livePost.media.length })}
            </Text>
            {livePost.media.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mediaStrip}>
                {livePost.media.map((item) => {
                  const thumbUri = item.uri || item.thumbnailUri;
                  const attId = item.attachmentId ?? item.id;
                  const isRemovingThis = removingId === attId;
                  return (
                    <View
                      key={item.id}
                      style={[
                        styles.mediaCard,
                        { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
                      ]}
                    >
                      {thumbUri ? (
                        <Image source={{ uri: thumbUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                      ) : null}
                      {item.kind === 'video' && (
                        <View style={styles.videoPill}>
                          <Film size={12} color="#fff" />
                        </View>
                      )}
                      <TouchableOpacity
                        style={[styles.removeMediaBtn, { backgroundColor: colors.danger }]}
                        onPress={() => requestRemoveAttachment(item)}
                        disabled={isRemovingThis || uploadingMedia}
                        accessibilityRole="button"
                        accessibilityLabel={t('moments.picker.remove_file')}
                        testID={`moment-edit-remove-${attId}`}
                      >
                        {isRemovingThis ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <Trash2 size={13} color="#fff" />
                        )}
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </ScrollView>
            )}

            <Button
              size="sm"
              variant="secondary"
              icon={Images}
              label={
                uploadingMedia
                  ? t('moments.edit_modal.uploading_btn')
                  : t(videoEnabled ? 'moments.edit_modal.add_media_btn' : 'moments.edit_modal.add_photos_btn')
              }
              loading={uploadingMedia}
              disabled={uploadingMedia || savingCaption || remainingSlots <= 0}
              onPress={handleAddMedia}
              testID="moment-edit-add-media"
            />
          </View>
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.divider }]}>
          <Button
            fullWidth
            icon={Save}
            label={t('moments.edit_modal.save_btn')}
            loading={savingCaption}
            disabled={savingCaption || uploadingMedia}
            onPress={handleSaveCaption}
            testID="moment-edit-save-btn"
          />
        </View>

        <ConfirmDialog
          visible={pendingRemoveMedia !== null}
          title={t('moments.edit_modal.remove_attachment_confirm_title')}
          message={t('moments.edit_modal.remove_attachment_confirm_msg')}
          confirmLabel={t('common.delete')}
          cancelLabel={t('common.cancel')}
          tone="danger"
          onCancel={() => setPendingRemoveMedia(null)}
          onConfirm={confirmRemoveAttachment}
        />
      </View>
    </Modal>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    title: {
      fontSize: fontSize.lg,
      fontWeight: fontWeight.bold,
    },
    closeBtn: {
      padding: spacing.xs,
    },
    body: {
      padding: spacing.md,
      gap: spacing.lg,
    },
    section: {
      gap: spacing.sm,
    },
    label: {
      fontSize: fontSize.sm,
      fontWeight: fontWeight.semibold,
    },
    captionInput: {
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.md,
      minHeight: 110,
      textAlignVertical: 'top',
      fontSize: fontSize.md,
    },
    mediaStrip: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    mediaCard: {
      width: 96,
      height: 96,
      borderRadius: radius.md,
      borderWidth: 1,
      overflow: 'hidden',
      position: 'relative',
    },
    videoPill: {
      position: 'absolute',
      left: 6,
      bottom: 6,
      backgroundColor: 'rgba(0,0,0,0.6)',
      borderRadius: 6,
      paddingHorizontal: 5,
      paddingVertical: 3,
    },
    removeMediaBtn: {
      position: 'absolute',
      top: 6,
      right: 6,
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    footer: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
  });

