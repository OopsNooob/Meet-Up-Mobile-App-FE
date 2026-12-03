import { useContext, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  View,
  type RefreshControlProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '@/hooks/useTheme';
import { spacing } from '@/theme';

export interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  edges?: Edge[];
  keyboardAvoiding?: boolean;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  footer?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Screen({
  children,
  scroll = false,
  padded = true,
  edges = ['left', 'right', 'bottom'],
  keyboardAvoiding = false,
  refreshControl,
  footer,
  contentStyle,
  testID,
}: ScreenProps) {
  const { colors } = useTheme();
  const padding = padded ? styles.padded : undefined;
  // Màn nằm dưới header của Stack → bù chiều cao header (gồm status bar) để phần đẩy lên vừa khít bàn phím
  const headerHeight = useContext(HeaderHeightContext) ?? 0;

  const body = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.scrollContent, padding, contentStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, padding, contentStyle]}>{children}</View>
  );

  return (
    <SafeAreaView testID={testID} edges={edges} style={[styles.flex, { backgroundColor: colors.background }]}>
      {/* Android edge-to-edge (SDK 57) không tự co cửa sổ khi mở bàn phím → cần behavior trên cả 2 nền tảng */}
      {keyboardAvoiding ? (
        <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={headerHeight}>
          {body}
          {footer && <View style={[styles.footer, { borderTopColor: colors.divider }]}>{footer}</View>}
        </KeyboardAvoidingView>
      ) : (
        <>
          {body}
          {footer && <View style={[styles.footer, { borderTopColor: colors.divider }]}>{footer}</View>}
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  padded: { padding: spacing.lg },
  scrollContent: { flexGrow: 1, gap: spacing.md },
  footer: { padding: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth },
});
