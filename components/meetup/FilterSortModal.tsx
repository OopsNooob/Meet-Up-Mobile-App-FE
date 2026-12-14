import { useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal, X, Check } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useSinglePress } from '@/hooks/useSinglePress';
import { Button } from '@/components/common/Button';
import { InlineAlert } from '@/components/common/InlineAlert';
import { radius, spacing } from '@/theme';
import type {
  OpeningFilterMode,
  RecommendationCategoryMode,
  WeatherPolicy,
} from '@/types/recommendation';
import type { LegacyRecommendationCategory } from '@/types/api';
import type { SortOption } from '@/store/useRecommendationStore';

export type { SortOption };

const LEGACY_CATEGORIES: { id: LegacyRecommendationCategory; labelKey: string }[] = [
  { id: 'restaurant', labelKey: 'fe2.recommendation.category_restaurant' },
  { id: 'cafe', labelKey: 'fe2.recommendation.category_cafe' },
  { id: 'movie_theater', labelKey: 'fe2.recommendation.category_movie_theater' },
  { id: 'park', labelKey: 'fe2.recommendation.category_park' },
  { id: 'bar', labelKey: 'fe2.recommendation.category_bar' },
];

interface FilterSortModalProps {
  visible: boolean;
  onClose: () => void;
  sortBy: SortOption;
  onSelectSortBy: (sort: SortOption) => void;
  openingFilter: OpeningFilterMode;
  onSelectOpeningFilter: (mode: OpeningFilterMode) => void;
  weatherPolicy: WeatherPolicy;
  onSelectWeatherPolicy: (policy: WeatherPolicy) => void;
  canEditWeatherPolicy?: boolean;
  weatherPolicyRequested?: WeatherPolicy;
  weatherPolicyEffective?: WeatherPolicy;
  showPendingWeatherHint?: boolean;
  showCategoryMode?: boolean;
  categoryMode?: RecommendationCategoryMode;
  onSelectCategoryMode?: (mode: RecommendationCategoryMode) => void;
  selectedLegacyCategories?: LegacyRecommendationCategory[];
  onToggleLegacyCategory?: (category: LegacyRecommendationCategory) => void;
  onReset: () => void;
}

export function FilterSortModal({
  visible,
  onClose,
  sortBy,
  onSelectSortBy,
  openingFilter,
  onSelectOpeningFilter,
  weatherPolicy,
  onSelectWeatherPolicy,
  canEditWeatherPolicy = true,
  weatherPolicyRequested,
  weatherPolicyEffective,
  showPendingWeatherHint = false,
  showCategoryMode = false,
  categoryMode = 'group_preferences',
  onSelectCategoryMode,
  selectedLegacyCategories = ['cafe'],
  onToggleLegacyCategory,
  onReset,
}: FilterSortModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const OPENING_OPTIONS: { id: OpeningFilterMode; titleKey: string; subKey: string }[] = [
    {
      id: 'OPEN_AT_SCHEDULED_TIME',
      titleKey: 'fe2.recommendation.opening_filter_scheduled',
      subKey: 'fe2.recommendation.opening_filter_scheduled_sub',
    },
    {
      id: 'OPEN_AT_REQUEST_TIME',
      titleKey: 'fe2.recommendation.opening_filter_request',
      subKey: 'fe2.recommendation.opening_filter_request_sub',
    },
    {
      id: 'ANY',
      titleKey: 'fe2.recommendation.opening_filter_any',
      subKey: 'fe2.recommendation.opening_filter_any_sub',
    },
  ];

  const WEATHER_OPTIONS: { id: WeatherPolicy; titleKey: string; subKey: string }[] = [
    {
      id: 'WARN_ONLY',
      titleKey: 'fe2.recommendation.weather_policy_warn',
      subKey: 'fe2.recommendation.weather_policy_warn_sub',
    },
    {
      id: 'FILTER_OUTDOOR',
      titleKey: 'fe2.recommendation.weather_policy_filter',
      subKey: 'fe2.recommendation.weather_policy_filter_sub',
    },
    {
      id: 'OFF',
      titleKey: 'fe2.recommendation.weather_policy_off',
      subKey: 'fe2.recommendation.weather_policy_off_sub',
    },
  ];

  const SORT_OPTIONS: { id: SortOption; labelKey: string }[] = [
    { id: 'rank', labelKey: 'fe2.recommendation.sort_rank' },
    { id: 'avgEta', labelKey: 'fe2.recommendation.sort_avg_eta' },
    { id: 'maxEta', labelKey: 'fe2.recommendation.sort_max_eta' },
    { id: 'rating', labelKey: 'fe2.recommendation.sort_rating' },
  ];

  const handleApply = useSinglePress(() => {
    onClose();
  }, 300);

  const handleReset = useSinglePress(() => {
    onReset();
    onClose();
  }, 300);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        overlay: {
          flex: 1,
          backgroundColor: colors.overlay,
          justifyContent: 'flex-end',
        },
        container: {
          backgroundColor: colors.surface,
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          maxHeight: '85%',
          paddingBottom: spacing.lg,
        },
        header: {
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.lg,
          paddingBottom: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        },
        headerTitle: {
          fontSize: 18,
          fontWeight: '700',
          color: colors.text,
        },
        closeBtn: {
          padding: 4,
        },
        body: {
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          gap: spacing.lg,
        },
        sectionTitle: {
          fontSize: 13,
          fontWeight: '700',
          color: colors.subtext,
          marginBottom: spacing.xs,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        },
        group: {
          gap: 8,
        },
        optionItem: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: 11,
          paddingHorizontal: 14,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surfaceAlt,
          gap: 10,
        },
        optionItemSelected: {
          borderColor: colors.primary,
          backgroundColor: colors.primaryLight,
        },
        optionTextWrap: {
          flex: 1,
          gap: 2,
        },
        optionTitle: {
          fontSize: 14,
          fontWeight: '600',
          color: colors.text,
        },
        optionTitleSelected: {
          fontWeight: '700',
          color: colors.primary,
        },
        optionSub: {
          fontSize: 12,
          color: colors.subtext,
          lineHeight: 17,
        },
        readOnlyCard: {
          padding: 12,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surfaceAlt,
          gap: 6,
        },
        readOnlyHint: {
          fontSize: 12,
          color: colors.subtext,
          lineHeight: 17,
        },
        weatherHintWrap: {
          marginTop: 8,
        },
        radio: {
          width: 20,
          height: 20,
          borderRadius: 10,
          borderWidth: 2,
          borderColor: colors.border,
          alignItems: 'center',
          justifyContent: 'center',
        },
        radioSelected: {
          borderColor: colors.primary,
          backgroundColor: colors.primary,
        },
        legacyWrap: {
          marginTop: 8,
          gap: 6,
        },
        legacyHint: {
          fontSize: 12,
          color: colors.subtext,
        },
        legacyChipsRow: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 8,
        },
        legacyChip: {
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surfaceAlt,
        },
        legacyChipActive: {
          borderColor: colors.primary,
          backgroundColor: colors.primaryLight,
        },
        legacyChipText: {
          fontSize: 12,
          fontWeight: '600',
          color: colors.subtext,
        },
        legacyChipTextActive: {
          color: colors.primary,
          fontWeight: '700',
        },
        footer: {
          flexDirection: 'row',
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.sm,
          gap: spacing.md,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        },
        btnCol: {
          flex: 1,
        },
      }),
    [colors]
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <SlidersHorizontal size={20} color={colors.primary} />
              <Text style={styles.headerTitle}>{t('fe2.recommendation.filter_sort_btn')}</Text>
            </View>
            <TouchableOpacity onPress={handleApply} style={styles.closeBtn}>
              <X size={20} color={colors.subtext} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Category Source Mode (Organizer: Group Preferences vs Legacy 1-3 Categories) */}
            {showCategoryMode && onSelectCategoryMode && (
              <View>
                <Text style={styles.sectionTitle}>
                  {t('fe2.recommendation.category_mode_title')}
                </Text>
                <View style={styles.group}>
                  {(
                    [
                      {
                        id: 'group_preferences' as RecommendationCategoryMode,
                        titleKey: 'fe2.recommendation.category_mode_group',
                        subKey: 'fe2.recommendation.category_mode_group_sub',
                      },
                      {
                        id: 'legacy' as RecommendationCategoryMode,
                        titleKey: 'fe2.recommendation.category_mode_legacy',
                        subKey: 'fe2.recommendation.category_mode_legacy_sub',
                      },
                    ] as const
                  ).map((opt) => {
                    const isSelected = categoryMode === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[styles.optionItem, isSelected && styles.optionItemSelected]}
                        onPress={() => onSelectCategoryMode(opt.id)}
                      >
                        <View style={styles.optionTextWrap}>
                          <Text
                            style={[
                              styles.optionTitle,
                              isSelected && styles.optionTitleSelected,
                            ]}
                          >
                            {t(opt.titleKey)}
                          </Text>
                          <Text style={styles.optionSub}>{t(opt.subKey)}</Text>
                        </View>
                        <View style={[styles.radio, isSelected && styles.radioSelected]}>
                          {isSelected && <Check size={12} color="#fff" strokeWidth={3} />}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {categoryMode === 'legacy' && onToggleLegacyCategory && (
                  <View style={styles.legacyWrap}>
                    <Text style={styles.legacyHint}>
                      {t('fe2.recommendation.category_legacy_limit_hint')}
                    </Text>
                    <View style={styles.legacyChipsRow}>
                      {LEGACY_CATEGORIES.map((cat) => {
                        const active = selectedLegacyCategories.includes(cat.id);
                        return (
                          <TouchableOpacity
                            key={cat.id}
                            style={[styles.legacyChip, active && styles.legacyChipActive]}
                            onPress={() => onToggleLegacyCategory(cat.id)}
                          >
                            <Text
                              style={[
                                styles.legacyChipText,
                                active && styles.legacyChipTextActive,
                              ]}
                            >
                              {t(cat.labelKey)}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}

            {/* FE-23: Opening Filter Mode */}
            <View>
              <Text style={styles.sectionTitle}>
                {t('fe2.recommendation.opening_filter_title')}
              </Text>
              <View style={styles.group}>
                {OPENING_OPTIONS.map((opt) => {
                  const isSelected = openingFilter === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.optionItem, isSelected && styles.optionItemSelected]}
                      onPress={() => onSelectOpeningFilter(opt.id)}
                    >
                      <View style={styles.optionTextWrap}>
                        <Text
                          style={[
                            styles.optionTitle,
                            isSelected && styles.optionTitleSelected,
                          ]}
                        >
                          {t(opt.titleKey as any)}
                        </Text>
                        <Text style={styles.optionSub}>{t(opt.subKey as any)}</Text>
                      </View>
                      <View style={[styles.radio, isSelected && styles.radioSelected]}>
                        {isSelected && <Check size={12} color="#fff" strokeWidth={3} />}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* FE-25: Weather Policy */}
            <View>
              <Text style={styles.sectionTitle}>
                {t('fe2.recommendation.weather_policy_title')}
              </Text>
              {canEditWeatherPolicy ? (
                <>
                  <View style={styles.group}>
                    {WEATHER_OPTIONS.map((opt) => {
                      const isSelected = weatherPolicy === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          style={[styles.optionItem, isSelected && styles.optionItemSelected]}
                          onPress={() => onSelectWeatherPolicy(opt.id)}
                        >
                          <View style={styles.optionTextWrap}>
                            <Text
                              style={[
                                styles.optionTitle,
                                isSelected && styles.optionTitleSelected,
                              ]}
                            >
                              {t(opt.titleKey as any)}
                            </Text>
                            <Text style={styles.optionSub}>{t(opt.subKey as any)}</Text>
                          </View>
                          <View style={[styles.radio, isSelected && styles.radioSelected]}>
                            {isSelected && <Check size={12} color="#fff" strokeWidth={3} />}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {showPendingWeatherHint && (
                    <View style={styles.weatherHintWrap}>
                      <InlineAlert
                        tone="info"
                        title={t('fe2.recommendation.weather_pending_modal_hint')}
                      />
                    </View>
                  )}
                </>
              ) : (
                (() => {
                  const displayPolicy = weatherPolicyEffective ?? weatherPolicy;
                  const matchedOpt =
                    WEATHER_OPTIONS.find((opt) => opt.id === displayPolicy) ?? WEATHER_OPTIONS[0];
                  const wasRelaxed =
                    weatherPolicyRequested === 'FILTER_OUTDOOR' &&
                    weatherPolicyEffective === 'WARN_ONLY';
                  return (
                    <View style={styles.readOnlyCard}>
                      <Text style={styles.readOnlyHint}>
                        {t('fe2.recommendation.weather_applied_label')}
                      </Text>
                      <Text style={styles.optionTitle}>{t(matchedOpt.titleKey as any)}</Text>
                      <Text style={styles.optionSub}>{t(matchedOpt.subKey as any)}</Text>
                      {wasRelaxed && (
                        <Text style={[styles.readOnlyHint, { color: colors.info }]}>
                          {t('fe2.recommendation.weather_pill_relaxed')}
                        </Text>
                      )}
                      <Text style={styles.readOnlyHint}>
                        {t('fe2.recommendation.weather_readonly_note')}
                      </Text>
                    </View>
                  );
                })()
              )}
            </View>

            {/* Sort Section */}
            <View>
              <Text style={styles.sectionTitle}>{t('fe2.recommendation.sort_by')}</Text>
              <View style={styles.group}>
                {SORT_OPTIONS.map((opt) => {
                  const isSelected = sortBy === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.optionItem, isSelected && styles.optionItemSelected]}
                      onPress={() => onSelectSortBy(opt.id)}
                    >
                      <View style={styles.optionTextWrap}>
                        <Text
                          style={[
                            styles.optionTitle,
                            isSelected && styles.optionTitleSelected,
                          ]}
                        >
                          {t(opt.labelKey as any)}
                        </Text>
                      </View>
                      <View style={[styles.radio, isSelected && styles.radioSelected]}>
                        {isSelected && <Check size={12} color="#fff" strokeWidth={3} />}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </ScrollView>

          {/* Action Buttons */}
          <View style={styles.footer}>
            <View style={styles.btnCol}>
              <Button
                label={t('fe2.recommendation.reset_filter')}
                variant="secondary"
                fullWidth
                onPress={handleReset}
              />
            </View>
            <View style={styles.btnCol}>
              <Button
                label={t('fe2.recommendation.apply_filter')}
                variant="primary"
                fullWidth
                onPress={handleApply}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
