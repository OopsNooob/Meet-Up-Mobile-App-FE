import type { ReactNode } from 'react';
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
import { AlertCircle, ChevronDown, RefreshCw } from 'lucide-react-native';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';

export interface PaginationFooterProps {
  /** Whether additional items/pages are available to load. */
  hasMore: boolean;
  /** Whether the next page is currently loading. */
  isLoadingMore: boolean;
  /** Callback triggered to load the next page or retry after a load-more failure. */
  onLoadMore?: () => void | Promise<unknown>;
  /** Inline error message shown when loading the next page fails. */
  errorMessage?: string | null;
  /** `'infinite'` emphasizes loading indicator/skeleton; `'button'` emphasizes explicit tap-to-load. */
  mode?: 'infinite' | 'button';
  /** Number of currently rendered items. When `0` (and idle), footer renders nothing. */
  itemCount: number;
  /** Optional total count (used for remaining count & end summary). */
  totalCount?: number;
  /** Optional skeleton component rendered below loading spinner. */
  loadingSkeleton?: ReactNode;
  loadMoreLabel?: string;
  loadingLabel?: string;
  endLabel?: string;
  showEndLabel?: boolean;
  minItemsForEndLabel?: number;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Shared list pagination footer compatible with FE1 `usePagedList` (offset pagination),
 * FE1/FE2 `useCursorList` (cursor pagination), and `useClientPagination`.
 */
export function PaginationFooter({
  hasMore,
  isLoadingMore,
  onLoadMore,
  errorMessage,
  mode = 'infinite',
  itemCount,
  totalCount,
  loadingSkeleton,
  loadMoreLabel,
  loadingLabel,
  endLabel,
  showEndLabel = true,
  minItemsForEndLabel = 1,
  compact = false,
  style,
}: PaginationFooterProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const handlePress = useSinglePress(() => onLoadMore?.(), 500);

  if (itemCount === 0 && !isLoadingMore && !errorMessage) {
    return null;
  }

  if (errorMessage) {
    return (
      <View
        style={[
          styles.errorBox,
          compact && styles.compactErrorBox,
          {
            backgroundColor: colors.dangerLight,
            borderColor: colors.danger,
          },
          style,
        ]}
      >
        <View style={styles.errorRow}>
          <AlertCircle size={15} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]}>{errorMessage}</Text>
        </View>
        {onLoadMore && (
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
            <RefreshCw size={13} color={colors.danger} />
            <Text style={[styles.retryText, { color: colors.danger }]}>
              {t('pagination.retry')}
            </Text>
          </Pressable>
        )}
      </View>
    );
  }

  if (isLoadingMore) {
    return (
      <View style={[styles.container, compact && styles.compactContainer, style]}>
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.primary }]}>
            {loadingLabel ?? t('pagination.loading_more')}
          </Text>
        </View>
        {loadingSkeleton}
      </View>
    );
  }

  if (hasMore) {
    if (!onLoadMore) {
      return null;
    }

    const resolvedLabel =
      loadMoreLabel ??
      (totalCount !== undefined && totalCount > itemCount
        ? t('pagination.load_more_remaining', { count: totalCount - itemCount })
        : t('pagination.load_more'));

    return (
      <View style={[styles.container, compact && styles.compactContainer, style]}>
        <Pressable
          accessibilityRole="button"
          onPress={handlePress}
          style={({ pressed }) => [
            styles.loadMoreBtn,
            compact && styles.compactBtn,
            mode === 'button' && styles.explicitBtn,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.border,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
        >
          <ChevronDown size={compact ? 14 : 16} color={colors.primary} />
          <Text
            style={[
              styles.loadMoreText,
              compact && styles.compactText,
              { color: colors.primary },
            ]}
          >
            {resolvedLabel}
          </Text>
        </Pressable>
      </View>
    );
  }

  if (!showEndLabel || itemCount < minItemsForEndLabel) {
    return null;
  }

  const resolvedEndLabel =
    endLabel ?? t('pagination.all_loaded', { count: totalCount ?? itemCount });

  return (
    <View style={[styles.container, compact && styles.compactContainer, style]}>
      <Text style={[styles.endText, { color: colors.placeholder }]}>{resolvedEndLabel}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  compactContainer: {
    paddingVertical: spacing.xs,
    gap: spacing.xs,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  loadingText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  loadMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    minHeight: 42,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
    gap: spacing.xs,
  },
  explicitBtn: {
    alignSelf: 'stretch',
    borderRadius: radius.md,
  },
  compactBtn: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
  },
  loadMoreText: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  compactText: {
    fontSize: fontSize.xs,
  },
  endText: {
    fontSize: fontSize.xs,
    textAlign: 'center',
    fontStyle: 'italic',
    paddingVertical: spacing.xs,
  },
  errorBox: {
    marginVertical: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing.xs,
  },
  compactErrorBox: {
    marginVertical: spacing.xs,
    padding: spacing.xs,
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
    justifyContent: 'center',
    alignSelf: 'flex-start',
    minHeight: 34,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    gap: spacing.xs,
  },
  retryText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.bold,
  },
});

export default PaginationFooter;

