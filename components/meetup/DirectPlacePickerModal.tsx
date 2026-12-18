import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Search,
  Star,
  X,
} from 'lucide-react-native';
import { Button, Card, InlineAlert } from '@/components/common';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { type ApiError } from '@/services/apiClient';
import { getCachedPlaceDetails, placeSearchService } from '@/services/placeSearchService';
import { fontSize, fontWeight, radius, spacing } from '@/theme';
import type { PlaceDetailsResponse, PlaceSearchResult } from '@/types/api';
import type { MeetupSelectedPlaceFormValue } from '@/types/meetup';
import { getApiErrorText, normalizeApiError } from '@/utils/apiError';
import { buildDirectionsUrl } from '@/utils/maps';
import { localizeWeekdayDescriptions } from '@/utils/openingHours';

export interface DirectPlacePickerModalProps {
  visible: boolean;
  initialSelectedPlace?: MeetupSelectedPlaceFormValue | null;
  onClose: () => void;
  onSelect: (place: MeetupSelectedPlaceFormValue) => void;
}

export function DirectPlacePickerModal(props: DirectPlacePickerModalProps) {
  if (!props.visible) return null;
  return <DirectPlacePickerModalContent {...props} />;
}

function DirectPlacePickerModalContent({
  visible,
  initialSelectedPlace,
  onClose,
  onSelect,
}: DirectPlacePickerModalProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [query, setQuery] = useState(initialSelectedPlace?.name ?? '');
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<ApiError | null>(null);

  const [activePlace, setActivePlace] = useState<PlaceSearchResult | null>(() =>
    initialSelectedPlace
      ? {
          placeId: initialSelectedPlace.placeId,
          displayName: initialSelectedPlace.name || initialSelectedPlace.placeId,
          formattedAddress: initialSelectedPlace.formattedAddress ?? undefined,
          googleMapsUri: initialSelectedPlace.googleMapsUri ?? undefined,
        }
      : null,
  );
  const [activeDetails, setActiveDetails] = useState<PlaceDetailsResponse | null>(() =>
    initialSelectedPlace ? getCachedPlaceDetails(initialSelectedPlace.placeId) ?? null : null,
  );
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<ApiError | null>(null);

  const searchSeqRef = useRef(0);
  const detailsSeqRef = useRef(0);

  const loadDetailsFor = useCallback(async (placeId: string, forceRefresh = false) => {
    const seq = ++detailsSeqRef.current;
    setIsLoadingDetails(true);
    setDetailsError(null);
    try {
      const details = await placeSearchService.getPlaceDetails(placeId, { forceRefresh });
      if (detailsSeqRef.current !== seq) return;
      setActiveDetails(details);
    } catch (err) {
      if (detailsSeqRef.current !== seq) return;
      setDetailsError(normalizeApiError(err));
    } finally {
      if (detailsSeqRef.current === seq) {
        setIsLoadingDetails(false);
      }
    }
  }, []);

  useEffect(() => {
    const placeId = initialSelectedPlace?.placeId;
    if (!placeId || getCachedPlaceDetails(placeId)) return;
    let active = true;
    const seq = ++detailsSeqRef.current;
    placeSearchService
      .getPlaceDetails(placeId)
      .then((details) => {
        if (!active || detailsSeqRef.current !== seq) return;
        setActiveDetails(details);
      })
      .catch((err) => {
        if (!active || detailsSeqRef.current !== seq) return;
        setDetailsError(normalizeApiError(err));
      });
    return () => {
      active = false;
    };
  }, [initialSelectedPlace?.placeId]);

  const runSearch = useCallback(async (pageToken?: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const seq = ++searchSeqRef.current;
    if (pageToken) {
      setIsLoadingMore(true);
    } else {
      setIsSearching(true);
      setHasSearched(true);
    }
    setSearchError(null);
    try {
      const res = await placeSearchService.searchPlaces({
        query: trimmed,
        pageSize: 10,
        ...(pageToken ? { pageToken } : {}),
      });
      if (searchSeqRef.current !== seq) return;
      setNextPageToken(res.nextPageToken);
      setResults((prev) => {
        if (!pageToken) return res.places;
        const seen = new Set(prev.map((p) => p.placeId));
        return [...prev, ...res.places.filter((p) => !seen.has(p.placeId))];
      });
    } catch (err) {
      if (searchSeqRef.current !== seq) return;
      setSearchError(normalizeApiError(err));
    } finally {
      if (searchSeqRef.current === seq) {
        setIsSearching(false);
        setIsLoadingMore(false);
      }
    }
  }, [query]);

  const handleSearchPress = useSinglePress(() => {
    void runSearch();
  }, 350);

  const handleLoadMorePress = useSinglePress(() => {
    if (nextPageToken && !isLoadingMore) {
      void runSearch(nextPageToken);
    }
  }, 350);

  const handlePickResult = useCallback(
    (item: PlaceSearchResult) => {
      setActivePlace(item);
      setActiveDetails(getCachedPlaceDetails(item.placeId) ?? null);
      void loadDetailsFor(item.placeId);
    },
    [loadDetailsFor],
  );

  const handleConfirm = useSinglePress(() => {
    if (!activePlace) return;
    onSelect({
      provider: 'GOOGLE_PLACES',
      placeId: activeDetails?.placeId || activePlace.placeId,
      name: activeDetails?.displayName || activePlace.displayName,
      formattedAddress:
        activeDetails?.formattedAddress ?? activePlace.formattedAddress ?? null,
      googleMapsUri: activeDetails?.googleMapsUri ?? activePlace.googleMapsUri ?? null,
      rating: typeof activeDetails?.rating === 'number' ? activeDetails.rating : null,
      userRatingCount:
        typeof activeDetails?.userRatingCount === 'number'
          ? activeDetails.userRatingCount
          : null,
    });
    onClose();
  }, 400);

  const searchErrorText = useMemo(
    () => (searchError ? getApiErrorText(t, searchError) : null),
    [searchError, t],
  );

  const detailsErrorText = useMemo(
    () => (detailsError ? getApiErrorText(t, detailsError) : null),
    [detailsError, t],
  );

  const effectivePreview = activeDetails ?? activePlace;
  const localizedHours = useMemo(
    () =>
      localizeWeekdayDescriptions(
        activeDetails?.regularOpeningHours?.weekdayDescriptions,
        t,
      ),
    [activeDetails?.regularOpeningHours?.weekdayDescriptions, t],
  );
  const attributionNames = (effectivePreview?.attributions ?? [])
    .map((a) => a.provider)
    .filter(Boolean)
    .join(', ');

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.container,
          { paddingTop: Math.max(insets.top, spacing.md), paddingBottom: Math.max(insets.bottom, spacing.md) },
        ]}
      >
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {t('meetup.direct_picker.title')}
          </Text>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel={t('common.close')}
            testID="direct-picker-close"
          >
            <X size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        <View style={styles.searchBarRow}>
          <View style={styles.searchInputWrap}>
            <Search size={16} color={colors.placeholder} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('meetup.direct_picker.search_placeholder')}
              placeholderTextColor={colors.placeholder}
              value={query}
              onChangeText={setQuery}
              returnKeyType="search"
              onSubmitEditing={() => void runSearch()}
              autoCapitalize="words"
              testID="direct-picker-search-input"
            />
            {query.length > 0 && (
              <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel={t('common.close')}>
                <X size={16} color={colors.placeholder} />
              </TouchableOpacity>
            )}
          </View>
          <Button
            label={t('meetup.direct_picker.search_btn')}
            size="sm"
            loading={isSearching}
            disabled={!query.trim() || isSearching}
            onPress={handleSearchPress}
            testID="direct-picker-search-btn"
          />
        </View>

        {searchErrorText && (
          <View style={styles.padded}>
            <InlineAlert
              tone="danger"
              title={searchErrorText.title}
              message={searchErrorText.description}
            />
          </View>
        )}

        <FlatList
          data={results}
          keyExtractor={(item) => item.placeId}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const isSelected = activePlace?.placeId === item.placeId;
            return (
              <TouchableOpacity
                style={[
                  styles.resultRow,
                  {
                    backgroundColor: isSelected ? colors.primaryLight : colors.surface,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => handlePickResult(item)}
                testID={`direct-picker-item-${item.placeId}`}
              >
                <MapPin
                  size={18}
                  color={isSelected ? colors.primary : colors.subtext}
                  style={{ marginTop: 2 }}
                />
                <View style={styles.flex}>
                  <Text style={[styles.resultName, { color: colors.text }]} numberOfLines={2}>
                    {item.displayName}
                  </Text>
                  {item.formattedAddress ? (
                    <Text style={[styles.resultAddress, { color: colors.subtext }]} numberOfLines={2}>
                      {item.formattedAddress}
                    </Text>
                  ) : null}
                </View>
                {isSelected && <CheckCircle2 size={18} color={colors.primary} />}
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            isSearching ? (
              <View style={styles.centerBox}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : (
              <View style={styles.centerBox}>
                <Text style={[styles.emptyText, { color: colors.subtext }]}>
                  {hasSearched
                    ? t('meetup.direct_picker.empty_results')
                    : t('meetup.direct_picker.empty_prompt')}
                </Text>
              </View>
            )
          }
          ListFooterComponent={
            nextPageToken ? (
              <Button
                label={t('meetup.direct_picker.load_more')}
                variant="secondary"
                size="sm"
                loading={isLoadingMore}
                onPress={handleLoadMorePress}
                testID="direct-picker-load-more"
              />
            ) : null
          }
        />

        {effectivePreview && (
          <Card style={[styles.previewCard, { borderColor: colors.primary }]}>
            <View style={styles.previewTop}>
              <View style={styles.flex}>
                <Text style={[styles.previewName, { color: colors.text }]} numberOfLines={2}>
                  {effectivePreview.displayName}
                </Text>
                {effectivePreview.formattedAddress ? (
                  <Text style={[styles.resultAddress, { color: colors.subtext }]} numberOfLines={2}>
                    {effectivePreview.formattedAddress}
                  </Text>
                ) : null}
              </View>
              {effectivePreview.googleMapsUri || effectivePreview.location ? (
                <TouchableOpacity
                  style={styles.mapsLink}
                  onPress={() => {
                    const url =
                      effectivePreview.googleMapsUri ??
                      buildDirectionsUrl({
                        name: effectivePreview.displayName,
                        provider: 'GOOGLE_PLACES',
                        providerPlaceId: effectivePreview.placeId,
                        latitude: effectivePreview.location?.latitude ?? null,
                        longitude: effectivePreview.location?.longitude ?? null,
                      });
                    void Linking.openURL(url).catch(() => {});
                  }}
                >
                  <ExternalLink size={15} color={colors.primary} />
                  <Text style={[styles.mapsLinkText, { color: colors.primary }]}>
                    {t('meetup.direct_picker.open_maps')}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {isLoadingDetails ? (
              <View style={styles.detailLoadingRow}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.resultAddress, { color: colors.subtext }]}>
                  {t('meetup.direct_picker.loading_details')}
                </Text>
              </View>
            ) : detailsErrorText ? (
              <View style={styles.detailErrorRow}>
                <Text style={[styles.resultAddress, { color: colors.warning, flex: 1 }]}>
                  {detailsErrorText.description || t('meetup.direct_picker.details_error')}
                </Text>
                <Button
                  label={t('common.retry')}
                  size="sm"
                  variant="ghost"
                  onPress={() => void loadDetailsFor(effectivePreview.placeId, true)}
                />
              </View>
            ) : activeDetails ? (
              <View style={styles.detailsBody}>
                {typeof activeDetails.rating === 'number' && (
                  <View style={styles.ratingRow}>
                    <Star size={14} color={colors.warning} fill={colors.warning} />
                    <Text style={[styles.ratingValue, { color: colors.text }]}>
                      {activeDetails.rating.toFixed(1)}
                    </Text>
                    {typeof activeDetails.userRatingCount === 'number' && (
                      <Text style={[styles.resultAddress, { color: colors.subtext }]}>
                        {t('meetup.direct_picker.reviews_count', {
                          count: activeDetails.userRatingCount.toLocaleString(),
                        })}
                      </Text>
                    )}
                  </View>
                )}
                {localizedHours.length > 0 && (
                    <View style={styles.hoursPreview}>
                      <View style={styles.hoursTitleRow}>
                        <Clock size={12} color={colors.subtext} />
                        <Text style={[styles.hoursLabel, { color: colors.subtext }]}>
                          {t('meetup.direct_picker.hours_label')}
                        </Text>
                      </View>
                      <ScrollView
                        style={styles.hoursScroll}
                        nestedScrollEnabled
                        showsVerticalScrollIndicator
                      >
                        {localizedHours.map((line, idx) => (
                          <Text key={idx} style={[styles.hoursLine, { color: colors.subtext }]}>
                            • {line}
                          </Text>
                        ))}
                      </ScrollView>
                    </View>
                  )}
                {attributionNames ? (
                  <Text style={[styles.attributionText, { color: colors.placeholder }]}>
                    {t('fe2.place_detail.attributions_label', { providers: attributionNames })}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <Button
              label={t('meetup.direct_picker.confirm_select')}
              fullWidth
              icon={CheckCircle2}
              onPress={handleConfirm}
              testID="direct-picker-confirm"
            />
          </Card>
        )}
      </View>
    </Modal>
  );
}

const makeStyles = (c: ReturnType<typeof import('@/hooks/useTheme').useTheme>['colors']) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      gap: spacing.sm,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
    },
    title: {
      flex: 1,
      fontSize: fontSize.lg,
      fontWeight: fontWeight.bold,
    },
    closeBtn: {
      padding: spacing.xs,
    },
    searchBarRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
    },
    searchInputWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm,
      height: 42,
      borderRadius: radius.md,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    searchInput: {
      flex: 1,
      color: c.text,
      fontSize: fontSize.sm,
    },
    padded: {
      paddingHorizontal: spacing.md,
    },
    listContent: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md,
      gap: spacing.sm,
    },
    resultRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
    },
    flex: { flex: 1 },
    resultName: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.semibold,
    },
    resultAddress: {
      fontSize: fontSize.xs,
      marginTop: 2,
    },
    centerBox: {
      padding: spacing.xl,
      alignItems: 'center',
    },
    emptyText: {
      fontSize: fontSize.sm,
      textAlign: 'center',
    },
    previewCard: {
      marginHorizontal: spacing.md,
      borderWidth: 1.5,
      gap: spacing.sm,
    },
    previewTop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    previewName: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.bold,
    },
    mapsLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 2,
    },
    mapsLinkText: {
      fontSize: fontSize.xs,
      fontWeight: fontWeight.semibold,
    },
    detailLoadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    detailErrorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    detailsBody: {
      gap: 4,
    },
    ratingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    ratingValue: {
      fontSize: fontSize.xs,
      fontWeight: fontWeight.bold,
    },
    hoursPreview: {
      gap: 2,
    },
    hoursTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    hoursLabel: {
      fontSize: fontSize.xs,
      fontWeight: fontWeight.semibold,
    },
    hoursScroll: {
      maxHeight: 128,
    },
    hoursLine: {
      fontSize: fontSize.xs,
      lineHeight: 17,
    },
    attributionText: {
      fontSize: 11,
    },
  });

