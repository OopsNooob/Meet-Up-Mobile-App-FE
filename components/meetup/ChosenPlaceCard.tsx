import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, MapPin, Navigation, RefreshCw, Star } from 'lucide-react-native';
import { Badge, Button, Card, SkeletonBox, useToast } from '@/components/common';
import { useChosenPlace } from '@/hooks/useChosenPlace';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { useFavoriteStore } from '@/store/useFavoriteStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { Meetup } from '@/types/meetup';
import { openDirections } from '@/utils/maps';
import { localizeWeekdayDescriptions } from '@/utils/openingHours';
import { FavoriteToggleButton } from './FavoriteToggleButton';

export interface ChosenPlaceCardProps {
  meetup: Meetup;
  onChangePlace?: () => void;
  onFinalizeDirect?: () => void;
  isFinalizingDirect?: boolean;
  canFinalizeDirect?: boolean;
}

/**
 * FE-14 / PR #23 — Chosen place card on meetup detail.
 * Supports finalized RECOMMENDATION places (including finished meetups via BUG-025 fallback)
 * and organizer-selected DIRECT places (starting at `inviting`, with optional Change/Finalize CTAs).
 */
export function ChosenPlaceCard({
  meetup,
  onChangePlace,
  onFinalizeDirect,
  isFinalizingDirect = false,
  canFinalizeDirect = false,
}: ChosenPlaceCardProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { state, reload } = useChosenPlace(meetup);
  const favoriteItems = useFavoriteStore((s) => s.items);
  const handleChangePlace = useSinglePress(() => onChangePlace?.(), 450);
  const handleFinalizeDirect = useSinglePress(() => onFinalizeDirect?.(), 500);

  useFocusEffect(
    useCallback(() => {
      void useFavoriteStore.getState().load();
    }, []),
  );

  if (state.status === 'empty') return null;

  const isDirect = meetup.placeSelectionMode === 'DIRECT';

  return (
    <Card style={styles.card} testID="chosen-place-card">
      <View style={styles.headingRow}>
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          {isDirect && meetup.status !== 'selected' && meetup.status !== 'finished'
            ? t('meetup.form.selected_place_label')
            : t('history.chosen_place_title')}
        </Text>
        {isDirect && <Badge label={t('meetup.detail.place_mode_direct_badge')} tone="info" />}
      </View>
      {state.status === 'loading' && <SkeletonBox height={fontSize.lg * 2} />}
      {state.status === 'error' && (
        <View style={styles.row}>
          <Text style={[styles.sub, { color: colors.subtext }]}>{t(`errors.${state.error.code}.description`)}</Text>
          <Button label={t('common.retry')} size="sm" variant="ghost" onPress={reload} />
        </View>
      )}
      {state.status === 'success' && (() => {
        const place = state.data;
        const matchedFavorite = favoriteItems.find(
          (item) =>
            (place.canonicalCandidateKey &&
              item.canonicalCandidateKey === place.canonicalCandidateKey) ||
            (place.providerPlaceId && item.providerPlaceId === place.providerPlaceId),
        );
        const favoriteKey =
          place.canonicalCandidateKey ??
          matchedFavorite?.canonicalCandidateKey ??
          (meetup.placeSelectionMode === 'RECOMMENDATION' ? place.providerPlaceId ?? null : null);
        const attributionNames = (place.attributions ?? [])
          .map((a) => a.provider)
          .filter(Boolean)
          .join(', ');
        const localizedHours = localizeWeekdayDescriptions(place.weekdayDescriptions, t);

        return (
          <>
            <View style={styles.row}>
              <MapPin size={iconSize.md} color={colors.success} />
              <View style={styles.flex}>
                <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
                  {place.name}
                </Text>
                {place.address ? (
                  <Text style={[styles.sub, { color: colors.subtext }]} numberOfLines={2}>
                    {place.address}
                  </Text>
                ) : null}
                {typeof place.rating === 'number' && (
                  <View style={styles.ratingRow}>
                    <Star size={13} color={colors.warning} fill={colors.warning} />
                    <Text style={[styles.ratingText, { color: colors.text }]}>
                      {place.rating.toFixed(1)}
                    </Text>
                    {typeof place.userRatingCount === 'number' && (
                      <Text style={[styles.sub, { color: colors.subtext }]}>
                        {t('meetup.direct_picker.reviews_count', {
                          count: place.userRatingCount.toLocaleString(),
                        })}
                      </Text>
                    )}
                  </View>
                )}
              </View>
            </View>

            {localizedHours.length > 0 && (
              <View style={styles.hoursList}>
                <Text style={[styles.hoursLabel, { color: colors.subtext }]}>
                  {t('meetup.direct_picker.hours_label')}
                </Text>
                {localizedHours.slice(0, 7).map((line, idx) => (
                  <Text key={idx} style={[styles.hoursLine, { color: colors.subtext }]}>
                    • {line}
                  </Text>
                ))}
              </View>
            )}

            {attributionNames ? (
              <Text style={[styles.attributionText, { color: colors.placeholder }]}>
                {t('fe2.place_detail.attributions_label', { providers: attributionNames })}
              </Text>
            ) : null}

            <View style={styles.actions}>
              <Button
                label={t('history.directions')}
                icon={Navigation}
                size="sm"
                style={styles.flex}
                onPress={async () => {
                  if (!(await openDirections(place))) toast.show(t('history.maps_open_failed'), { tone: 'danger' });
                }}
                testID="chosen-place-directions"
              />
              {favoriteKey && (
                <FavoriteToggleButton
                  style={styles.flex}
                  place={{
                    canonicalCandidateKey: favoriteKey,
                    placeName: place.name,
                    provider: place.provider ?? undefined,
                    providerPlaceId: place.providerPlaceId ?? undefined,
                  }}
                />
              )}
            </View>

            {(onChangePlace || onFinalizeDirect) && (
              <>
                <View style={styles.directActions}>
                  {onChangePlace && (
                    <Button
                      label={t('meetup.detail.change_direct_place_btn')}
                      icon={RefreshCw}
                      size="sm"
                      variant="secondary"
                      style={styles.flex}
                      onPress={handleChangePlace}
                      disabled={isFinalizingDirect}
                      testID="chosen-place-change-direct"
                    />
                  )}
                  {onFinalizeDirect && (
                    <Button
                      label={t('meetup.detail.finalize_direct_btn')}
                      icon={CheckCircle2}
                      size="sm"
                      variant="primary"
                      style={styles.flex}
                      onPress={handleFinalizeDirect}
                      loading={isFinalizingDirect}
                      disabled={!canFinalizeDirect || isFinalizingDirect}
                      testID="chosen-place-finalize-direct"
                    />
                  )}
                </View>
                {onFinalizeDirect && !canFinalizeDirect && (
                  <Text style={[styles.sub, { color: colors.warning }]}>
                    {t('meetup.detail.finalize_direct_need_time')}
                  </Text>
                )}
              </>
            )}
          </>
        );
      })()}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.bold, flex: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  flex: { flex: 1 },
  name: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  sub: { fontSize: fontSize.sm, flexShrink: 1 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  ratingText: { fontSize: fontSize.xs, fontWeight: fontWeight.semibold },
  hoursList: { gap: 2 },
  hoursLabel: { fontSize: fontSize.xs, fontWeight: fontWeight.semibold },
  hoursLine: { fontSize: fontSize.xs, lineHeight: 16 },
  attributionText: { fontSize: fontSize.xs },
  actions: { flexDirection: 'row', gap: spacing.sm },
  directActions: { flexDirection: 'row', gap: spacing.sm },
});
