import { useState, type Ref } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { Search, X } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { controlHeight, fontSize, iconSize, radius, spacing } from '@/theme';

export interface SearchInputProps
  extends Omit<TextInputProps, 'style' | 'value' | 'onChangeText'> {
  value: string;
  onChangeText: (text: string) => void;
  containerStyle?: StyleProp<ViewStyle>;
  clearTestID?: string;
  ref?: Ref<TextInput>;
}

/** Ô tìm kiếm chuẩn toàn app: icon tìm kiếm bên trái, nút xóa nhanh bên phải, hỗ trợ Dark/Light mode. */
export function SearchInput({
  value,
  onChangeText,
  containerStyle,
  editable = true,
  clearTestID,
  onFocus,
  onBlur,
  ...inputProps
}: SearchInputProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: editable ? colors.surface : colors.surfaceAlt,
          borderColor: focused ? colors.primary : colors.border,
        },
        containerStyle,
      ]}
    >
      <Search size={iconSize.sm} color={focused ? colors.primary : colors.placeholder} />
      <TextInput
        {...inputProps}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        placeholderTextColor={colors.placeholder}
        accessibilityLabel={inputProps.accessibilityLabel ?? inputProps.placeholder}
        autoCapitalize={inputProps.autoCapitalize ?? 'none'}
        autoCorrect={inputProps.autoCorrect ?? false}
        returnKeyType={inputProps.returnKeyType ?? 'search'}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[styles.input, { color: colors.text }]}
      />
      {value.length > 0 && editable && (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('common.clear_search')}
          testID={clearTestID ?? (inputProps.testID ? `${inputProps.testID}-clear` : undefined)}
          style={({ pressed }) => [styles.clearBtn, pressed && { opacity: 0.6 }]}
        >
          <X size={iconSize.sm} color={colors.subtext} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: controlHeight.md,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  input: {
    flex: 1,
    fontSize: fontSize.md,
    paddingVertical: spacing.xs,
  },
  clearBtn: {
    padding: spacing.xxs,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

