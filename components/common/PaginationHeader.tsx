import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Check, ChevronUp, RefreshCw } from 'lucide-react-native';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';

export interface PaginationHeaderProps {
  /** Whether older messages/history can still be fetched. */
  hasMore: boolean;
  /** Whether an older page fetch is currently in flight. */
  isLoadingMore: boolean;
  /** Current number of rendered items; when `0` (and idle), header hides automatically. */
  itemCount: number;
  /** Triggers fetching older history or retrying after error. */
  onLoadMore: () => void | Promise<unknown>;
  /** Inline error message shown when fetching older history fails. */
  errorMessage?: string | null;
  loadOlderLabel?: string;
  loadingLabel?: string;
  allLoadedLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Shared top-of-list pagination banner for reverse-chronological feeds such as
 * meetup group chat, direct chat, and chronological comment threads.
 */
export function PaginationHeader({
  hasMore,
  isLoadingMore,
  itemCount,
  onLoadMore,
  errorMessage,
  loadOlderLabel,
  loadingLabel,
  allLoadedLabel,
  style,
}: PaginationHeaderProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const handlePress = useSinglePress(() => onLoadMore(), 400);

  if (itemCount === 0 && !isLoadingMore && !errorMessage) {
    return null;
  }

  if (errorMessage) {
    return (
      <View
        style={[
          styles.errorBox,
          {
            backgroundColor: colors.dangerLight,
            borderColor: colors.danger,
          },
          style,
        ]}
      >
        <View style={styles.errorRow}>
          <AlertCircle size={14} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]}>{errorMessage}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={handlePress}
          style={({ pressed }) => [
            styles.retryBtn,
            {
              borderColor: colors.danger,
              backgroundColor: colors.surface,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <RefreshCw size={12} color={colors.danger} />
          <Text style={[styles.retryText, { color: colors.danger }]}>
            {t('pagination.retry')}
          </Text>
        </Pressable>
      </View>
    );
  }

  if (isLoadingMore) {
    return (
      <View style={[styles.wrapper, style]}>
        <View
          style={[
            styles.pill,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.border,
            },
          ]}
        >
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.pillText, { color: colors.primary }]}>
            {loadingLabel ?? t('pagination.loading_older')}
          </Text>
        </View>
      </View>
    );
  }

  if (hasMore) {
    return (
      <View style={[styles.wrapper, style]}>
        <Pressable
          accessibilityRole="button"
          onPress={handlePress}
          style={({ pressed }) => [
            styles.pill,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.border,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <ChevronUp size={14} color={colors.primary} />
          <Text style={[styles.pillText, { color: colors.primary }]}>
            {loadOlderLabel ?? t('pagination.load_older')}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.wrapper, style]}>
      <View style={styles.doneRow}>
        <Check size={12} color={colors.placeholder} />
        <Text style={[styles.doneText, { color: colors.placeholder }]}>
          {allLoadedLabel ?? t('pagination.all_older_loaded')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
    gap: spacing.xs,
  },
  pillText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  doneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: spacing.xs,
  },
  doneText: {
    fontSize: fontSize.xs,
    textAlign: 'center',
  },
  errorBox: {
    marginBottom: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing.xs,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  errorText: {
    flex: 1,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: 30,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    gap: spacing.xs,
  },
  retryText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
  },
});

export default PaginationHeader;

