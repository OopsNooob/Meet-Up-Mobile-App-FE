import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Camera, CalendarCheck, MapPin, Navigation, Tag } from 'lucide-react-native';
import { router } from 'expo-router';
import { routes } from '@/constants/routes';
import { Badge, Button, Card, StatusLabel, useToast } from '@/components/common';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { MeetupHistoryItemResponse } from '@/types/api';
import { openDirections } from '@/utils/maps';
import { formatMeetupDateTime } from '@/utils/meetup';
import { FavoriteToggleButton } from './FavoriteToggleButton';

export interface HistoryCardProps {
  item: MeetupHistoryItemResponse;
  onPress: () => void;
}

/**
 * FE-14 — một meetup đã kết thúc: thời gian + địa điểm đã chốt + dẫn đường + lưu yêu thích.
 * Không hiển thị bất kỳ dữ liệu vị trí/GPS nào của thành viên.
 */
export function HistoryCard({ item, onPress }: HistoryCardProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const place = item.selectedPlace;
  const placeType = item.placeType?.trim();

  return (
    <Card onPress={onPress} style={styles.card} testID={`history-card-${item.meetupId}`}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
          {item.title}
        </Text>
        <StatusLabel kind="meetup_finished" />
      </View>
      {Boolean(placeType) && (
        <Badge
          icon={Tag}
          tone="neutral"
          label={t(`meetup.place_types.${placeType}`, { defaultValue: placeType })}
        />
      )}
      <View style={styles.row}>
        <CalendarCheck size={iconSize.sm} color={colors.subtext} />
        <Text style={[styles.meta, { color: colors.subtext }]}>
          {formatMeetupDateTime(item.scheduledAt, i18n.language)}
        </Text>
      </View>
      <View style={styles.row}>
        <MapPin size={iconSize.sm} color={colors.success} />
        <Text style={[styles.place, { color: colors.text }]} numberOfLines={2}>
          {place.name}
        </Text>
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
              name: place.name,
              provider: place.provider,
              providerPlaceId: place.providerPlaceId,
            });
            if (!ok) toast.show(t('history.maps_open_failed'), { tone: 'danger' });
          }}
        />
        <FavoriteToggleButton
          style={styles.flex}
          place={{
            canonicalCandidateKey: place.canonicalCandidateKey,
            placeName: place.name,
            provider: place.provider,
            providerPlaceId: place.providerPlaceId,
          }}
        />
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
  title: { flex: 1, fontSize: fontSize.md, fontWeight: fontWeight.bold },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  meta: { fontSize: fontSize.sm },
  place: { flex: 1, fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  flex: { flex: 1 },
});
