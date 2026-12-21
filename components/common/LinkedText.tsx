import { useMemo } from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { openChatLink, splitChatTextWithLinks } from '@/utils/chatLinks';
import { useToast } from './Toast';

export interface LinkedTextProps {
  text: string;
  style?: StyleProp<TextStyle>;
  linkStyle?: StyleProp<TextStyle>;
  onLongPress?: () => void;
  numberOfLines?: number;
}

/**
 * Hiển thị văn bản có tự động làm nổi bật và cho bấm liên kết an toàn (`http(s)://`, `mobile://`).
 * Gắn cùng `onLongPress` cho đoạn link lồng bên trong để Android không nuốt thao tác nhấn giữ.
 */
export function LinkedText({ text, style, linkStyle, onLongPress, numberOfLines }: LinkedTextProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const segments = useMemo(() => splitChatTextWithLinks(text), [text]);

  const handlePressLink = useSinglePress(async (url: string) => {
    const ok = await openChatLink(url);
    if (!ok) {
      toast.show(t('common.text_actions.link_open_error'), { tone: 'danger' });
    }
  }, 500);

  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {segments.map((seg, idx) =>
        seg.type === 'link' ? (
          <Text
            key={`${idx}-${seg.url}`}
            style={[styles.link, { color: colors.primary }, linkStyle]}
            onPress={() => handlePressLink(seg.url)}
            onLongPress={onLongPress}
            accessibilityRole="link"
          >
            {seg.text}
          </Text>
        ) : (
          seg.text
        )
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  link: {
    textDecorationLine: 'underline',
    fontWeight: '600',
  },
});

