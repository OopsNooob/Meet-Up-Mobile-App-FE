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
import { Check, Search, Tag, X } from 'lucide-react-native';
import { Button } from '@/components/common';
import { DEFAULT_MEETUP_PLACE_TYPES } from '@/constants/meetup';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import { matchesSearchQuery } from '@/utils/search';

export function buildMeetupPlaceTypeOptions(
  extraTypes: readonly (string | null | undefined)[] = [],
): string[] {
  const seen = new Set<string>(DEFAULT_MEETUP_PLACE_TYPES);
  const options: string[] = [...DEFAULT_MEETUP_PLACE_TYPES];
  for (const raw of extraTypes) {
    const trimmed = raw?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    options.push(trimmed);
  }
  return options;
}

export function matchesMeetupPlaceTypes(
  placeType: string | null | undefined,
  selectedTypes: readonly string[],
): boolean {
  if (selectedTypes.length === 0) return true;
  if (!placeType) return false;
  const lower = placeType.trim().toLowerCase();
  return selectedTypes.some((t) => t.trim().toLowerCase() === lower);
}

export interface MeetupPlaceTypeFilterBarProps {
  selectedTypes: readonly string[];
  onOpenModal: () => void;
  onRemoveType: (placeType: string) => void;
  onClear: () => void;
  testIDPrefix?: string;
}

/** Thanh nút mở modal lọc đa loại meetup + chip các loại đang chọn (giống lọc bạn bè ở Bảng tin). */
export function MeetupPlaceTypeFilterBar({
  selectedTypes,
  onOpenModal,
  onRemoveType,
  onClear,
  testIDPrefix = 'meetup-type-filter',
}: MeetupPlaceTypeFilterBarProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const handleOpen = useSinglePress(onOpenModal, 400);
  const active = selectedTypes.length > 0;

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
          testID={`${testIDPrefix}-open`}
        >
          <Tag size={14} color={active ? colors.primary : colors.subtext} />
          <Text
            style={[
              styles.filterTriggerText,
              { color: active ? colors.primary : colors.text },
            ]}
          >
            {active
              ? t('meetup.place_type_filter.btn_active', { count: selectedTypes.length })
              : t('meetup.place_type_filter.btn_label')}
          </Text>
        </TouchableOpacity>

        {selectedTypes.map((type) => (
          <TouchableOpacity
            key={type}
            activeOpacity={0.75}
            onPress={() => onRemoveType(type)}
            accessibilityRole="button"
            style={[
              styles.selectedChip,
              { backgroundColor: colors.primaryLight, borderColor: colors.primary },
            ]}
            testID={`${testIDPrefix}-chip-${type}`}
          >
            <Text style={[styles.selectedChipText, { color: colors.primary }]} numberOfLines={1}>
              {t(`meetup.place_types.${type}`, { defaultValue: type })}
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
            testID={`${testIDPrefix}-clear-inline`}
          >
            <Text style={[styles.clearChipText, { color: colors.subtext }]}>
              {t('meetup.place_type_filter.clear_btn')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

export interface MeetupPlaceTypeFilterModalProps {
  visible: boolean;
  options: readonly string[];
  selectedTypes: readonly string[];
  onApply: (nextTypes: string[]) => void;
  onClose: () => void;
  testIDPrefix?: string;
}

/** Modal bottom-sheet chọn nhiều loại meetup, đồng nhất với MomentAuthorFilterModal. */
export function MeetupPlaceTypeFilterModal({
  visible,
  options,
  selectedTypes,
  onApply,
  onClose,
  testIDPrefix = 'meetup-type-filter',
}: MeetupPlaceTypeFilterModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {visible && (
        <PlaceTypeFilterModalBody
          options={options}
          selectedTypes={selectedTypes}
          onApply={onApply}
          onClose={onClose}
          testIDPrefix={testIDPrefix}
        />
      )}
    </Modal>
  );
}

function PlaceTypeFilterModalBody({
  options,
  selectedTypes,
  onApply,
  onClose,
  testIDPrefix,
}: Omit<MeetupPlaceTypeFilterModalProps, 'visible'> & { testIDPrefix: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const [draftSelected, setDraftSelected] = useState<string[]>(() => [...selectedTypes]);
  const [searchQuery, setSearchQuery] = useState('');

  const selectedLowerSet = useMemo(
    () => new Set(draftSelected.map((item) => item.toLowerCase())),
    [draftSelected],
  );

  const labeledOptions = useMemo(
    () =>
      options.map((code) => ({
        code,
        label: t(`meetup.place_types.${code}`, { defaultValue: code }),
      })),
    [options, t],
  );

  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) return labeledOptions;
    return labeledOptions.filter(
      (item) =>
        matchesSearchQuery(item.label, searchQuery) || matchesSearchQuery(item.code, searchQuery),
    );
  }, [labeledOptions, searchQuery]);

  const toggleType = (code: string) => {
    const lower = code.toLowerCase();
    setDraftSelected((prev) =>
      prev.some((existing) => existing.toLowerCase() === lower)
        ? prev.filter((existing) => existing.toLowerCase() !== lower)
        : [...prev, code],
    );
  };

  const handleClose = useSinglePress(onClose, 300);
  const handleClearDraft = () => setDraftSelected([]);
  const handleApplyPress = useSinglePress(() => onApply(draftSelected), 300);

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
            <Tag size={20} color={colors.primary} />
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
              {t('meetup.place_type_filter.modal_title')}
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
              placeholder={t('meetup.place_type_filter.search_placeholder')}
              placeholderTextColor={colors.placeholder}
              style={[styles.searchInput, { color: colors.text }]}
              autoCorrect={false}
              returnKeyType="search"
              testID={`${testIDPrefix}-search`}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('meetup.place_type_filter.clear_btn')}
              >
                <X size={16} color={colors.subtext} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <FlatList
          data={filteredOptions}
          keyExtractor={(item) => item.code}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          style={styles.list}
          renderItem={({ item }) => {
            const isSelected = selectedLowerSet.has(item.code.toLowerCase());
            return (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => toggleType(item.code)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                style={[
                  styles.optionRow,
                  {
                    backgroundColor: isSelected ? colors.primaryLight : colors.surfaceAlt,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                ]}
                testID={`${testIDPrefix}-option-${item.code}`}
              >
                <Text
                  style={[
                    styles.optionLabel,
                    {
                      color: isSelected ? colors.primary : colors.text,
                      fontWeight: isSelected ? fontWeight.bold : fontWeight.medium,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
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
                {t('meetup.place_type_filter.no_search_match')}
              </Text>
            </View>
          }
        />

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <View style={styles.footerCol}>
            <Button
              label={t('meetup.place_type_filter.clear_btn')}
              variant="secondary"
              fullWidth
              disabled={draftSelected.length === 0}
              onPress={handleClearDraft}
              testID={`${testIDPrefix}-clear`}
            />
          </View>
          <View style={styles.footerCol}>
            <Button
              label={
                draftSelected.length > 0
                  ? t('meetup.place_type_filter.apply_count_btn', { count: draftSelected.length })
                  : t('meetup.place_type_filter.apply_btn')
              }
              variant="primary"
              fullWidth
              onPress={handleApplyPress}
              testID={`${testIDPrefix}-apply`}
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
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  optionLabel: {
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

