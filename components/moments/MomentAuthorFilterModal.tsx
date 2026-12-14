import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Check, Search, Users, X } from 'lucide-react-native';
import { Avatar, Button } from '@/components/common';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { MomentPost } from '@/types/moments';

export interface MomentFilterAuthor {
  id: string;
  name: string;
  avatarUrl?: string;
}

export function buildMomentFilterAuthors(
  posts: readonly MomentPost[],
  extras: readonly MomentFilterAuthor[] = []
): MomentFilterAuthor[] {
  const byLowerId = new Map<string, MomentFilterAuthor>();
  const addCandidate = (candidate: MomentFilterAuthor) => {
    const id = candidate.id?.trim();
    if (!id) return;
    const key = id.toLowerCase();
    const existing = byLowerId.get(key);
    if (!existing) {
      byLowerId.set(key, {
        id,
        name: candidate.name.trim() || id,
        avatarUrl: candidate.avatarUrl,
      });
      return;
    }
    byLowerId.set(key, {
      id: existing.id,
      name: existing.name || candidate.name.trim(),
      avatarUrl: existing.avatarUrl ?? candidate.avatarUrl,
    });
  };
  for (const extra of extras) addCandidate(extra);
  for (const post of posts) {
    addCandidate({
      id: post.authorId,
      name: post.authorName,
      avatarUrl: post.authorAvatarUrl,
    });
  }
  return [...byLowerId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function filterPostsByAuthorIds(
  posts: MomentPost[],
  selectedIds: readonly string[]
): MomentPost[] {
  if (selectedIds.length === 0) return posts;
  const allowed = new Set(selectedIds.map((id) => id.toLowerCase()));
  return posts.filter((p) => p.authorId && allowed.has(p.authorId.toLowerCase()));
}

export function MomentAuthorFilterBar({
  authors,
  selectedIds,
  buttonLabel,
  onOpenModal,
  onRemoveAuthor,
  onClear,
}: {
  authors: readonly MomentFilterAuthor[];
  selectedIds: readonly string[];
  buttonLabel: string;
  onOpenModal: () => void;
  onRemoveAuthor: (authorId: string) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const handleOpen = useSinglePress(onOpenModal, 400);

  const selectedAuthors = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const byLower = new Map(authors.map((a) => [a.id.toLowerCase(), a]));
    return selectedIds.map(
      (id) => byLower.get(id.toLowerCase()) ?? { id, name: id }
    );
  }, [authors, selectedIds]);

  const active = selectedIds.length > 0;

  return (
    <View style={styles.filterBarWrap}>
      <View style={styles.filterChipsRow}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={handleOpen}
          accessibilityRole="button"
          style={[
            styles.filterTriggerChip,
            {
              backgroundColor: active ? colors.primaryLight : colors.surface,
              borderColor: active ? colors.primary : colors.border,
            },
          ]}
          testID="moment-filter-open"
        >
          <Users size={14} color={active ? colors.primary : colors.subtext} />
          <Text
            style={[
              styles.filterTriggerText,
              { color: active ? colors.primary : colors.text },
            ]}
          >
            {active ? t('moments.filter.btn_active', { count: selectedIds.length }) : buttonLabel}
          </Text>
        </TouchableOpacity>

        {selectedAuthors.map((author) => (
          <TouchableOpacity
            key={author.id}
            activeOpacity={0.75}
            onPress={() => onRemoveAuthor(author.id)}
            accessibilityRole="button"
            style={[
              styles.selectedChip,
              { backgroundColor: colors.primaryLight, borderColor: colors.primary },
            ]}
          >
            <Text style={[styles.selectedChipText, { color: colors.primary }]} numberOfLines={1}>
              {author.name}
            </Text>
            <X size={12} color={colors.primary} />
          </TouchableOpacity>
        ))}

        {active && (
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={onClear}
            accessibilityRole="button"
            style={[
              styles.clearChip,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            ]}
            testID="moment-filter-clear-inline"
          >
            <Text style={[styles.clearChipText, { color: colors.subtext }]}>
              {t('moments.filter.clear_btn')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

export interface MomentAuthorFilterModalProps {
  visible: boolean;
  title: string;
  authors: MomentFilterAuthor[];
  selectedIds: string[];
  onApply: (nextIds: string[]) => void;
  onClose: () => void;
}

export function MomentAuthorFilterModal({
  visible,
  title,
  authors,
  selectedIds,
  onApply,
  onClose,
}: MomentAuthorFilterModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {visible && (
        <FilterModalBody
          title={title}
          authors={authors}
          selectedIds={selectedIds}
          onApply={onApply}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function FilterModalBody({
  title,
  authors,
  selectedIds,
  onApply,
  onClose,
}: Omit<MomentAuthorFilterModalProps, 'visible'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const [draftSelectedIds, setDraftSelectedIds] = useState<string[]>(selectedIds);
  const [searchQuery, setSearchQuery] = useState('');

  const selectedLowerSet = useMemo(
    () => new Set(draftSelectedIds.map((id) => id.toLowerCase())),
    [draftSelectedIds]
  );

  const filteredAuthors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return authors;
    return authors.filter((a) => a.name.toLowerCase().includes(q));
  }, [authors, searchQuery]);

  const toggleAuthor = (id: string) => {
    const lower = id.toLowerCase();
    setDraftSelectedIds((prev) =>
      prev.some((existing) => existing.toLowerCase() === lower)
        ? prev.filter((existing) => existing.toLowerCase() !== lower)
        : [...prev, id]
    );
  };

  const handleClose = useSinglePress(onClose, 300);
  const handleClearDraft = () => setDraftSelectedIds([]);
  const handleApplyPress = useSinglePress(() => onApply(draftSelectedIds), 300);

  return (
    <View style={[styles.overlay, { backgroundColor: colors.overlay }]}>
      <Pressable style={styles.backdropPress} onPress={handleClose} />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surface,
            paddingBottom: spacing.lg + insets.bottom,
          },
        ]}
      >
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <View style={styles.headerTitleWrap}>
            <Users size={20} color={colors.primary} />
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <TouchableOpacity
            onPress={handleClose}
            style={styles.closeBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
          >
            <X size={20} color={colors.subtext} />
          </TouchableOpacity>
        </View>

        <View style={styles.searchWrap}>
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            ]}
          >
            <Search size={16} color={colors.placeholder} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={t('moments.filter.search_placeholder')}
              placeholderTextColor={colors.placeholder}
              style={[styles.searchInput, { color: colors.text }]}
              autoCorrect={false}
              returnKeyType="search"
              testID="moment-filter-search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('moments.filter.clear_btn')}
              >
                <X size={16} color={colors.subtext} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <FlatList
          data={filteredAuthors}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          style={styles.list}
          renderItem={({ item }) => {
            const isSelected = selectedLowerSet.has(item.id.toLowerCase());
            return (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => toggleAuthor(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                style={[
                  styles.authorRow,
                  {
                    backgroundColor: isSelected ? colors.primaryLight : colors.surfaceAlt,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                ]}
                testID={`moment-filter-author-${item.id}`}
              >
                <Avatar name={item.name} uri={item.avatarUrl} size="sm" />
                <Text
                  style={[
                    styles.authorName,
                    {
                      color: isSelected ? colors.primary : colors.text,
                      fontWeight: isSelected ? fontWeight.bold : fontWeight.medium,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                <View
                  style={[
                    styles.checkbox,
                    {
                      borderColor: isSelected ? colors.primary : colors.border,
                      backgroundColor: isSelected ? colors.primary : 'transparent',
                    },
                  ]}
                >
                  {isSelected && <Check size={13} color={colors.onPrimary} strokeWidth={3} />}
                </View>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={[styles.emptyText, { color: colors.subtext }]}>
                {authors.length === 0
                  ? t('moments.filter.no_people')
                  : t('moments.filter.no_search_match')}
              </Text>
            </View>
          }
        />

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <View style={styles.footerCol}>
            <Button
              label={t('moments.filter.clear_btn')}
              variant="secondary"
              fullWidth
              disabled={draftSelectedIds.length === 0}
              onPress={handleClearDraft}
              testID="moment-filter-clear"
            />
          </View>
          <View style={styles.footerCol}>
            <Button
              label={
                draftSelectedIds.length > 0
                  ? t('moments.filter.apply_count_btn', { count: draftSelectedIds.length })
                  : t('moments.filter.apply_btn')
              }
              variant="primary"
              fullWidth
              onPress={handleApplyPress}
              testID="moment-filter-apply"
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdropPress: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
  },
  headerTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginRight: spacing.sm,
  },
  headerTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
    flexShrink: 1,
  },
  closeBtn: {
    padding: spacing.xxs,
  },
  searchWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    minHeight: 42,
  },
  searchInput: {
    flex: 1,
    fontSize: fontSize.sm,
    paddingVertical: spacing.xs,
  },
  list: {
    maxHeight: 360,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  authorName: {
    flex: 1,
    fontSize: fontSize.md,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyWrap: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: fontSize.sm,
    textAlign: 'center',
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  footerCol: {
    flex: 1,
  },
  filterBarWrap: {
    gap: spacing.xs,
  },
  filterChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  filterTriggerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  filterTriggerText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    maxWidth: 170,
  },
  selectedChipText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
    flexShrink: 1,
  },
  clearChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  clearChipText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
});
