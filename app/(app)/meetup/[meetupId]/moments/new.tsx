import { useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Send, Wrench } from 'lucide-react-native';
import { Button, Card, InlineAlert, Screen, useToast } from '@/components/common';
import { MediaUploadProgressList } from '@/components/moments/MediaUploadProgressList';
import { MixedMediaPicker } from '@/components/moments/MixedMediaPicker';
import { MomentVisibilityPicker } from '@/components/moments/MomentVisibilityPicker';
import type { MeetupRouteParams } from '@/constants/routes';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { USE_MOCK_API } from '@/services/apiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import { fontSize, iconSize, radius, spacing } from '@/theme';
import type { MomentMediaItem } from '@/types/moments';
import { getApiErrorText } from '@/utils/apiError';

const CAPTION_MAX_LENGTH = 2000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * FE-34 — tạo bài Khoảnh khắc: chữ và/hoặc nhiều ảnh, caption tùy chọn, xem trước & bỏ từng tệp,
 * tiến độ từng tệp, lỗi một phần → thử lại từng tệp mà KHÔNG mất nội dung đã nhập.
 * FE-35 — chọn đối tượng xem (mặc định chỉ thành viên meetup).
 */
export default function MomentCreateScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { meetupId } = useLocalSearchParams<MeetupRouteParams>();
  const user = useAuthStore((s) => s.user);
  const isServerMode = !USE_MOCK_API && Boolean(meetupId && UUID_REGEX.test(meetupId));

  const capabilities = useMomentsMediaStore((s) => s.capabilities);
  const serverPublishError = useMomentsMediaStore((s) => s.serverPublishError);
  const draftMedia = useMomentsMediaStore((s) => s.draftMedia);
  const draftCaption = useMomentsMediaStore((s) => s.draftCaption);
  const draftVisibility = useMomentsMediaStore((s) => s.draftVisibility);
  const draftValidationErrorKey = useMomentsMediaStore((s) => s.draftValidationErrorKey);
  const isPublishing = useMomentsMediaStore((s) => s.isPublishing);
  const simulatePartialFailure = useMomentsMediaStore((s) => s.simulationFlags.simulatePartialFailure);
  const loadCapabilities = useMomentsMediaStore((s) => s.loadCapabilities);
  const addDraftAssets = useMomentsMediaStore((s) => s.addDraftAssets);
  const store = useMomentsMediaStore.getState;

  useEffect(() => {
    if (isServerMode) {
      void loadCapabilities(true);
    }
  }, [isServerMode, loadCapabilities]);

  const handleAddAssets = useCallback(
    (items: MomentMediaItem[]) =>
      addDraftAssets(items, { respectCapabilities: isServerMode }),
    [addDraftAssets, isServerMode]
  );

  const serverPublishErrorText = useMemo(
    () => (serverPublishError ? getApiErrorText(t, serverPublishError) : null),
    [serverPublishError, t]
  );

  const failedCount = draftMedia.filter((m) => m.uploadStatus === 'failed').length;
  const canPublish = (draftMedia.length > 0 || draftCaption.trim().length > 0) && !isPublishing;

  const handlePublish = useSinglePress(async () => {
    if (!meetupId) return;
    if (isServerMode) {
      const res = await store().publishServerDraft(meetupId);
      if (res.ok) {
        toast.show(t('moments.toast.published'), { tone: 'success' });
        if (router.canGoBack()) router.back();
      } else if (res.error) {
        toast.show(getApiErrorText(t, res.error).description, { tone: 'danger' });
      }
      return;
    }
    if (!user) return;
    const res = await store().publishDraft(meetupId, { id: user.id, name: user.name, avatarUrl: user.avatarUrl });
    if (res.partialFailed) {
      toast.show(t('moments.toast.partial_failed'), { tone: 'warning' });
      return;
    }
    if (res.ok) {
      toast.show(t('moments.toast.published'), { tone: 'success' });
      if (router.canGoBack()) router.back();
    }
  }, 500);

  return (
    <Screen
      scroll
      keyboardAvoiding
      footer={
        <Button
          label={isPublishing ? t('moments.composer.publishing_btn') : failedCount > 0 ? t('moments.compose.publish_again') : t('moments.composer.publish_btn')}
          icon={Send}
          fullWidth
          loading={isPublishing}
          disabled={!canPublish}
          onPress={handlePublish}
          testID="moment-publish"
        />
      }
    >
      <TextInput
        value={draftCaption}
        onChangeText={store().setDraftCaption}
        placeholder={t('moments.compose.caption_placeholder')}
        placeholderTextColor={colors.placeholder}
        editable={!isPublishing}
        multiline
        maxLength={CAPTION_MAX_LENGTH}
        accessibilityLabel={t('moments.compose.caption_label')}
        style={[styles.caption, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
        testID="moment-caption"
      />
      <Text style={[styles.counter, { color: colors.placeholder }]}>
        {draftCaption.length}/{CAPTION_MAX_LENGTH}
      </Text>

      <MixedMediaPicker
        items={draftMedia}
        validationErrorKey={draftValidationErrorKey}
        disabled={isPublishing}
        capabilities={isServerMode ? capabilities : undefined}
        showSampleButton={!isServerMode}
        onAddAssets={handleAddAssets}
        onAddSampleMixed={!isServerMode ? store().addSampleMixedDraft : undefined}
        onRemoveAsset={store().removeDraftAsset}
        onClearValidationError={store().clearDraftValidationError}
      />

      <MomentVisibilityPicker value={draftVisibility} onChange={store().setDraftVisibility} disabled={isPublishing} />

      {isServerMode && serverPublishError && serverPublishErrorText && (
        <InlineAlert
          tone="danger"
          title={serverPublishErrorText.title}
          message={serverPublishErrorText.description}
        />
      )}

      {!isServerMode && failedCount > 0 && (
        <InlineAlert tone="warning" title={t('moments.compose.partial_title', { count: failedCount })} message={t('moments.compose.partial_message')} />
      )}

      <MediaUploadProgressList
        items={draftMedia}
        onRetryItem={(id) => (isServerMode ? void handlePublish() : void store().retryDraftMedia(id))}
      />

      {!canPublish && !isPublishing && (
        <Text style={[styles.counter, { color: colors.subtext }]}>{t('moments.compose.empty_hint')}</Text>
      )}

      {__DEV__ && USE_MOCK_API && (
        <Card style={[styles.tester, { borderColor: colors.border }]}>
          <View style={styles.testerRow}>
            <Wrench size={iconSize.sm} color={colors.subtext} />
            <Text style={[styles.testerText, { color: colors.subtext }]}>{t('moments.tester.sim_partial_failure')}</Text>
            <Switch value={simulatePartialFailure} onValueChange={(v) => store().setSimulationFlag('simulatePartialFailure', v)} />
          </View>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: {
    minHeight: 120,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    fontSize: fontSize.md,
    textAlignVertical: 'top',
  },
  counter: { fontSize: fontSize.xs, alignSelf: 'flex-end' },
  tester: { borderWidth: 1, borderStyle: 'dashed' },
  testerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  testerText: { flex: 1, fontSize: fontSize.xs },
});
