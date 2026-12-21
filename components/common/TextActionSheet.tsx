import { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Copy, ExternalLink, Link2, X } from 'lucide-react-native';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { extractChatLinks, openChatLink } from '@/utils/chatLinks';
import { copyTextToClipboard } from '@/utils/clipboard';
import { useToast } from './Toast';

export type TextActionTarget = {
  authorName?: string;
  text: string;
  title?: string;
};

export interface TextActionSheetProps {
  target: TextActionTarget | null;
  onClose: () => void;
}

/**
 * Bottom sheet hành động dùng chung cho bình luận, trả lời bình luận và nội dung bài viết.
 * Không log nội dung hay URL vì có thể chứa token mời/QR dùng một lần.
 */
export function TextActionSheet({ target, onClose }: TextActionSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const trimmedText = target?.text.trim() ?? '';
  const hasText = trimmedText.length > 0;
  const links = useMemo(() => (hasText ? extractChatLinks(trimmedText) : []), [hasText, trimmedText]);
  const primaryLink = links[0] ?? null;
  const showSeparateCopyLink = Boolean(primaryLink && trimmedText !== primaryLink.url);

  const handleClose = useSinglePress(onClose, 300);

  const handleCopyText = useSinglePress(async () => {
    if (!trimmedText) return;
    onClose();
    const ok = await copyTextToClipboard(trimmedText);
    toast.show(
      t(ok ? 'common.text_actions.copied_toast' : 'common.text_actions.copy_failed_toast'),
      { tone: ok ? 'success' : 'danger' }
    );
  }, 450);

  const handleCopyLink = useSinglePress(async () => {
    if (!primaryLink) return;
    onClose();
    const ok = await copyTextToClipboard(primaryLink.url);
    toast.show(
      t(ok ? 'common.text_actions.copied_link_toast' : 'common.text_actions.copy_failed_toast'),
      { tone: ok ? 'success' : 'danger' }
    );
  }, 450);

  const handleOpenLink = useSinglePress(async () => {
    if (!primaryLink) return;
    onClose();
    const ok = await openChatLink(primaryLink.url);
    if (!ok) {
      toast.show(t('common.text_actions.link_open_error'), { tone: 'danger' });
    }
  }, 450);

  return (
    <Modal visible={Boolean(target)} transparent animationType="slide" onRequestClose={handleClose}>
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => {}}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>
              {target?.title ?? t('common.text_actions.sheet_title')}
            </Text>
            <TouchableOpacity onPress={handleClose} style={styles.closeBtn}>
              <X size={20} color={colors.subtext} />
            </TouchableOpacity>
          </View>

          {target && hasText ? (
            <View
              style={[
                styles.previewBox,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
              ]}
            >
              {target.authorName ? (
                <Text style={[styles.previewSender, { color: colors.subtext }]} numberOfLines={1}>
                  {target.authorName}
                </Text>
              ) : null}
              <Text style={[styles.previewText, { color: colors.text }]} numberOfLines={2}>
                {trimmedText}
              </Text>
            </View>
          ) : null}

          {hasText ? (
            <TouchableOpacity
              style={[
                styles.optionRow,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
              ]}
              onPress={handleCopyText}
              accessibilityRole="button"
              accessibilityLabel={t('common.text_actions.copy_text')}
            >
              <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
                <Copy size={18} color={colors.primary} />
              </View>
              <View style={styles.optionTextWrap}>
                <Text style={[styles.optionTitle, { color: colors.text }]}>
                  {t('common.text_actions.copy_text')}
                </Text>
                <Text style={[styles.optionSub, { color: colors.subtext }]} numberOfLines={1}>
                  {t('common.text_actions.copy_text_sub')}
                </Text>
              </View>
            </TouchableOpacity>
          ) : null}

          {primaryLink && showSeparateCopyLink ? (
            <TouchableOpacity
              style={[
                styles.optionRow,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
              ]}
              onPress={handleCopyLink}
              accessibilityRole="button"
              accessibilityLabel={t('common.text_actions.copy_link')}
            >
              <View style={[styles.iconBox, { backgroundColor: colors.successLight }]}>
                <Link2 size={18} color={colors.success} />
              </View>
              <View style={styles.optionTextWrap}>
                <Text style={[styles.optionTitle, { color: colors.text }]}>
                  {t('common.text_actions.copy_link')}
                </Text>
                <Text
                  style={[styles.optionSub, { color: colors.subtext }]}
                  numberOfLines={1}
                  ellipsizeMode="middle"
                >
                  {primaryLink.url}
                </Text>
              </View>
            </TouchableOpacity>
          ) : null}

          {primaryLink ? (
            <TouchableOpacity
              style={[
                styles.optionRow,
                { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
              ]}
              onPress={handleOpenLink}
              accessibilityRole="button"
              accessibilityLabel={t(
                primaryLink.kind === 'in_app'
                  ? 'common.text_actions.open_in_app_link'
                  : 'common.text_actions.open_link'
              )}
            >
              <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
                <ExternalLink size={18} color={colors.primary} />
              </View>
              <View style={styles.optionTextWrap}>
                <Text style={[styles.optionTitle, { color: colors.text }]}>
                  {t(
                    primaryLink.kind === 'in_app'
                      ? 'common.text_actions.open_in_app_link'
                      : 'common.text_actions.open_link'
                  )}
                </Text>
                <Text
                  style={[styles.optionSub, { color: colors.subtext }]}
                  numberOfLines={1}
                  ellipsizeMode="middle"
                >
                  {primaryLink.url}
                </Text>
              </View>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={[styles.cancelBtn, { borderColor: colors.border }]}
            onPress={handleClose}
          >
            <Text style={[styles.cancelText, { color: colors.subtext }]}>{t('common.cancel')}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
      justifyContent: 'flex-end',
    },
    sheet: {
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      borderTopWidth: 1,
      padding: 18,
      paddingBottom: 28,
      gap: 10,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 2,
    },
    title: {
      fontSize: 16,
      fontWeight: '700',
    },
    closeBtn: {
      padding: 4,
    },
    previewBox: {
      borderRadius: 12,
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 8,
      gap: 2,
    },
    previewSender: {
      fontSize: 11,
      fontWeight: '600',
    },
    previewText: {
      fontSize: 13,
      lineHeight: 18,
    },
    optionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 12,
      borderRadius: 14,
      borderWidth: 1,
    },
    iconBox: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionTextWrap: {
      flex: 1,
      gap: 2,
    },
    optionTitle: {
      fontSize: 14,
      fontWeight: '700',
    },
    optionSub: {
      fontSize: 12,
      lineHeight: 16,
    },
    cancelBtn: {
      marginTop: 4,
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: 1,
      alignItems: 'center',
    },
    cancelText: {
      fontSize: 14,
      fontWeight: '600',
    },
  });

