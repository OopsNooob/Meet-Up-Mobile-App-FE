import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Heart, HeartOff, MapPin, Navigation } from 'lucide-react-native';
import { AsyncView, Button, Card, ConfirmDialog, Screen, useToast } from '@/components/common';
import { routes } from '@/constants/routes';
import { useTheme } from '@/hooks/useTheme';
import { useFavoriteStore } from '@/store/useFavoriteStore';
import { fontSize, fontWeight, iconSize, spacing } from '@/theme';
import type { FavoritePlaceResponse } from '@/types/api';
import { asyncFromData, type AsyncState } from '@/types/async';
import { getApiErrorText } from '@/utils/apiError';
import { openDirections } from '@/utils/maps';
import { formatMeetupDate } from '@/utils/meetup';

/** FE-14 — địa điểm yêu thích: xem, dẫn đường, bỏ lưu (có xác nhận). */
export default function FavoritesScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast();
  const items = useFavoriteStore((s) => s.items);
  const meta = useFavoriteStore((s) => s.meta);
  const pendingKeys = useFavoriteStore((s) => s.pendingKeys);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<FavoritePlaceResponse | null>(null);

  useFocusEffect(
    useCallback(() => {
      void useFavoriteStore.getState().load();
    }, []),
  );

  const state = useMemo<AsyncState<FavoritePlaceResponse[]>>(() => {
    if (meta.status === 'error' && meta.error) return { status: 'error', error: meta.error };
    if (meta.status !== 'success') return { status: 'loading' };
    return asyncFromData(items, { updatedAt: meta.updatedAt, isStale: meta.isStale });
  }, [items, meta]);

  const onRefresh = async () => {
    setRefreshing(true);
    const error = await useFavoriteStore.getState().load();
    setRefreshing(false);
    if (error) toast.show(t(`errors.${error.code}.description`), { tone: 'danger' });
  };

  const confirmRemove = async () => {
    if (!confirmTarget) return;
    try {
      await useFavoriteStore.getState().remove(confirmTarget.canonicalCandidateKey);
    } catch (err) {
      throw { code: 'unknown', message: getApiErrorText(t, err).description };
    }
    toast.show(t('favorite.toast_removed', { name: confirmTarget.placeName }), { tone: 'success' });
    setConfirmTarget(null);
  };

  return (
    <Screen
      scroll
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <AsyncView
        state={state}
        onRetry={() => useFavoriteStore.getState().load()}
        empty={{
          icon: Heart,
          title: t('favorite.empty_title'),
          description: t('favorite.empty_description'),
          actionLabel: t('screens.history'),
          onAction: () => router.push(routes.history),
        }}
      >
        {(list) => (
          <View style={styles.list}>
            {list.map((place) => (
              <Card key={place.canonicalCandidateKey} style={styles.card} testID={`favorite-${place.canonicalCandidateKey}`}>
                <View style={styles.row}>
                  <MapPin size={iconSize.md} color={colors.danger} />
                  <View style={styles.flex}>
                    <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
                      {place.placeName}
                    </Text>
                    <Text style={[styles.meta, { color: colors.subtext }]}>
                      {t('favorite.saved_on', { date: formatMeetupDate(new Date(place.createdAt), i18n.language) })}
                    </Text>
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
                        name: place.placeName,
                        provider: place.provider,
                        providerPlaceId: place.providerPlaceId,
                      });
                      if (!ok) toast.show(t('history.maps_open_failed'), { tone: 'danger' });
                    }}
                  />
                  <Button
                    label={t('favorite.remove')}
                    icon={HeartOff}
                    size="sm"
                    variant="ghost"
                    style={styles.flex}
                    loading={pendingKeys[place.canonicalCandidateKey] === true}
                    onPress={() => setConfirmTarget(place)}
                  />
                </View>
              </Card>
            ))}
          </View>
        )}
      </AsyncView>

      <ConfirmDialog
        visible={confirmTarget !== null}
        title={t('favorite.remove_confirm_title')}
        message={t('favorite.remove_confirm_message', { name: confirmTarget?.placeName ?? '' })}
        confirmLabel={t('favorite.remove')}
        tone="danger"
        onCancel={() => setConfirmTarget(null)}
        onConfirm={confirmRemove}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  card: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  name: { fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  meta: { fontSize: fontSize.xs },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
