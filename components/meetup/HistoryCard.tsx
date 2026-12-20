import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Camera, CalendarCheck, MapPin, Navigation, Tag } from 'lucide-react-native';
import { router } from 'expo-router';
import { routes } from '@/constants/routes';
import { Badge, Button, Card, StatusLabel, useToast } from '@/components/common';
import { useTheme } from '@/hooks/useTheme';
import { getCachedPlaceDetails, placeSearchService } from '@/services/placeSearchService';
import { useFavoriteStore } from '@/store/useFavoriteStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { DirectMeetupPlace, MeetupHistoryItemResponse, PlaceDetailsResponse, SelectedPlaceHistoryResponse } from '@/types/api';
import { openDirections } from '@/utils/maps';
import { formatMeetupDateTime } from '@/utils/meetup';
import { FavoriteToggleButton } from './FavoriteToggleButton';

export interface HistoryCardProps {
  item: MeetupHistoryItemResponse;
  onPress: () => void;
}

function isRecommendationHistoryPlace(
  place: SelectedPlaceHistoryResponse | DirectMeetupPlace,
): place is SelectedPlaceHistoryResponse {
  return 'canonicalCandidateKey' in place && typeof place.canonicalCandidateKey === 'string';
}

/**
 * FE-14 / PR #23 — Finished meetup history item supporting both RECOMMENDATION and DIRECT places.
 * Never displays or stores member GPS trajectories.
 */
export function HistoryCard({ item, onPress }: HistoryCardProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const favoriteItems = useFavoriteStore((s) => s.items);
  const place = item.selectedPlace;
  const isRecommendationPlace = isRecommendationHistoryPlace(place);
  const placeType = item.placeType?.trim();

  const directPlaceId = isRecommendationPlace ? place.providerPlaceId : place.placeId;
  const [directDetails, setDirectDetails] = useState<PlaceDetailsResponse | null>(() =>
    !isRecommendationPlace && directPlaceId ? getCachedPlaceDetails(directPlaceId) ?? null : null,
  );

  useEffect(() => {
    if (isRecommendationPlace || !directPlaceId) return;
    let active = true;
    placeSearchService
      .getPlaceDetails(directPlaceId)
      .then((res) => {
        if (active) setDirectDetails(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isRecommendationPlace, directPlaceId]);

  const placeName = isRecommendationPlace
    ? place.name
    : directDetails?.displayName || t('history.direct_place_fallback');
  const placeAddress = !isRecommendationPlace ? directDetails?.formattedAddress : undefined;
  const provider = place.provider;
  const providerPlaceId = isRecommendationPlace ? place.providerPlaceId : place.placeId;
  const matchedFavorite = favoriteItems.find(
    (fav) =>
      (isRecommendationPlace && fav.canonicalCandidateKey === place.canonicalCandidateKey) ||
      (providerPlaceId && fav.providerPlaceId === providerPlaceId),
  );
  const favoriteKey = isRecommendationPlace
    ? place.canonicalCandidateKey
    : matchedFavorite?.canonicalCandidateKey ?? null;

  return (
    <Card onPress={onPress} style={styles.card} testID={`history-card-${item.meetupId}`}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
          {item.title}
        </Text>
        <StatusLabel kind="meetup_finished" />
      </View>
      <View style={styles.badgesRow}>
        {placeType ? (
          <Badge
            icon={Tag}
            tone="neutral"
            label={t(`meetup.place_types.${placeType}`, { defaultValue: placeType })}
          />
        ) : (
          <Badge tone="info" label={t('meetup.detail.place_mode_direct_badge')} />
        )}
      </View>
      <View style={styles.row}>
        <CalendarCheck size={iconSize.sm} color={colors.subtext} />
        <Text style={[styles.meta, { color: colors.subtext }]}>
          {formatMeetupDateTime(item.scheduledAt, i18n.language)}
        </Text>
      </View>
      <View style={styles.row}>
        <MapPin size={iconSize.sm} color={colors.success} />
        <View style={styles.flex}>
          <Text style={[styles.place, { color: colors.text }]} numberOfLines={2}>
            {placeName}
          </Text>
          {placeAddress ? (
            <Text style={[styles.address, { color: colors.subtext }]} numberOfLines={1}>
              {placeAddress}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.actions}>
        <Button
          label={t('history.directions')}
          icon={Navigation}
          size="sm"
          variant="secondary"
          style={styles.flex}
          onPress={async () => {
            const ok = await openDirections({
              name: placeName,
              provider,
              providerPlaceId,
              latitude: directDetails?.location?.latitude ?? null,
              longitude: directDetails?.location?.longitude ?? null,
              googleMapsUri: directDetails?.googleMapsUri ?? null,
            });
            if (!ok) toast.show(t('history.maps_open_failed'), { tone: 'danger' });
          }}
        />
        {favoriteKey && (
          <FavoriteToggleButton
            style={styles.flex}
            place={{
              canonicalCandidateKey: favoriteKey,
              placeName,
              provider,
              providerPlaceId,
            }}
          />
        )}
      </View>
      {/* FE-34: thành viên mở lại album Khoảnh khắc từ lịch sử */}
      <Button
        label={t('moments.album.open_from_history')}
        icon={Camera}
        size="sm"
        variant="ghost"
        fullWidth
        onPress={() => router.push(routes.meetupMoments(item.meetupId))}
        testID={`history-moments-${item.meetupId}`}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  title: { flex: 1, fontSize: fontSize.md, fontWeight: fontWeight.bold },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  meta: { fontSize: fontSize.sm },
  place: { flex: 1, fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  address: { fontSize: fontSize.xs, marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  flex: { flex: 1 },
});
