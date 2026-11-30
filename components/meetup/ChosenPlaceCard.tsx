import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { MapPin, Navigation } from 'lucide-react-native';
import { Button, Card, SkeletonBox, useToast } from '@/components/common';
import { useChosenPlace } from '@/hooks/useChosenPlace';
import { useTheme } from '@/hooks/useTheme';
import { useFavoriteStore } from '@/store/useFavoriteStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { Meetup } from '@/types/meetup';
import { openDirections } from '@/utils/maps';
import { FavoriteToggleButton } from './FavoriteToggleButton';

/**
 * FE-14 — địa điểm đã chốt trên màn chi tiết meetup: tên, địa chỉ, nút "Chỉ đường" (Google Maps) và ♥.
 * Chỉ hiện khi meetup đã chốt / đã kết thúc.
 */
export function ChosenPlaceCard({ meetup }: { meetup: Meetup }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const { state, reload } = useChosenPlace(meetup);

  // Nút ♥ đọc từ useFavoriteStore — tải lại mỗi lần focus để khớp server
  // (màn này có thể mở trực tiếp, hoặc ♥ vừa được đổi ở màn chi tiết địa điểm của FE2).
  useFocusEffect(
    useCallback(() => {
      void useFavoriteStore.getState().load();
    }, []),
  );

  if (state.status === 'empty') return null;

  return (
    <Card style={styles.card} testID="chosen-place-card">
      <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
        {t('history.chosen_place_title')}
      </Text>
      {state.status === 'loading' && <SkeletonBox height={fontSize.lg * 2} />}
      {state.status === 'error' && (
        <View style={styles.row}>
          <Text style={[styles.sub, { color: colors.subtext }]}>{t(`errors.${state.error.code}.description`)}</Text>
          <Button label={t('common.retry')} size="sm" variant="ghost" onPress={reload} />
        </View>
      )}
      {state.status === 'success' && (
        <>
          <View style={styles.row}>
            <MapPin size={iconSize.md} color={colors.success} />
            <View style={styles.flex}>
              <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
                {state.data.name}
              </Text>
              {state.data.address && (
                <Text style={[styles.sub, { color: colors.subtext }]} numberOfLines={2}>
                  {state.data.address}
                </Text>
              )}
            </View>
          </View>
          <View style={styles.actions}>
            <Button
              label={t('history.directions')}
              icon={Navigation}
              size="sm"
              style={styles.flex}
              onPress={async () => {
                if (!(await openDirections(state.data))) toast.show(t('history.maps_open_failed'), { tone: 'danger' });
              }}
              testID="chosen-place-directions"
            />
            <FavoriteToggleButton
              style={styles.flex}
              place={{
                canonicalCandidateKey: state.data.canonicalCandidateKey,
                placeName: state.data.name,
                provider: state.data.provider ?? undefined,
                providerPlaceId: state.data.providerPlaceId ?? undefined,
              }}
            />
          </View>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  name: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  sub: { fontSize: fontSize.sm, flexShrink: 1 },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
