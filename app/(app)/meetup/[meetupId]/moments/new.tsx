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
import { useAuthStore } from '@/store/useAuthStore';
import { useMomentsMediaStore } from '@/store/useMomentsMediaStore';
import { fontSize, iconSize, radius, spacing } from '@/theme';

const CAPTION_MAX_LENGTH = 500;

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

  const draftMedia = useMomentsMediaStore((s) => s.draftMedia);
  const draftCaption = useMomentsMediaStore((s) => s.draftCaption);
  const draftVisibility = useMomentsMediaStore((s) => s.draftVisibility);
  const draftValidationErrorKey = useMomentsMediaStore((s) => s.draftValidationErrorKey);
  const isPublishing = useMomentsMediaStore((s) => s.isPublishing);
  const simulatePartialFailure = useMomentsMediaStore((s) => s.simulationFlags.simulatePartialFailure);
  const store = useMomentsMediaStore.getState;

  const failedCount = draftMedia.filter((m) => m.uploadStatus === 'failed').length;
  const canPublish = (draftMedia.length > 0 || draftCaption.trim().length > 0) && !isPublishing;

  const handlePublish = useSinglePress(async () => {
    if (!meetupId || !user) return;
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
        onAddAssets={store().addDraftAssets}
        onAddSampleMixed={store().addSampleMixedDraft}
        onRemoveAsset={store().removeDraftAsset}
        onClearValidationError={store().clearDraftValidationError}
      />

      <MomentVisibilityPicker value={draftVisibility} onChange={store().setDraftVisibility} disabled={isPublishing} />

      {failedCount > 0 && (
        <InlineAlert tone="warning" title={t('moments.compose.partial_title', { count: failedCount })} message={t('moments.compose.partial_message')} />
      )}

      <MediaUploadProgressList items={draftMedia} onRetryItem={(id) => void store().retryDraftMedia(id)} />

      {!canPublish && !isPublishing && (
        <Text style={[styles.counter, { color: colors.subtext }]}>{t('moments.compose.empty_hint')}</Text>
      )}

      {__DEV__ && (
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
