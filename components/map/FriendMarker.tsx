/**
 * FriendMarker — Marker bạn bè trên bản đồ (FE-05)
 * Hỗ trợ độ chính xác vị trí theo contract Backend 1 S2:
 * - Precise: ghim chính xác với độ chính xác gốc
 * - Approximate: làm tròn 2 số thập phân (~1.1 km), hiển thị huy hiệu khiên bảo mật
 */
import { memo, useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Marker } from 'react-native-maps';
import { useTranslation } from 'react-i18next';
import { Shield } from 'lucide-react-native';
import { useSinglePress } from '../../hooks/useSinglePress';
import { LocationPrecision } from '../../types/privacy';

export type Friend = {
  userId: string;
  name: string;
  lat: number;
  lng: number;
  accuracy: number;
  updatedAt: Date;
  isStale: boolean;
  precision?: LocationPrecision;
};

type Props = {
  friend: Friend;
  onPress?: (friend: Friend) => void;
};

const FRESH_COLOR = '#3b82f6';
const STALE_COLOR = '#f97316';
const APPROX_COLOR = '#8b5cf6';

const FriendMarkerPin = memo(function FriendMarkerPin({
  lat,
  lng,
  name,
  timeLabel,
  isStale,
  isApproximate,
  roundedAccuracy,
  bubbleColor,
  staleLabel,
  approxLabel,
  onPress,
}: {
  lat: number;
  lng: number;
  name: string;
  timeLabel: string;
  isStale: boolean;
  isApproximate: boolean;
  roundedAccuracy: number;
  bubbleColor: string;
  staleLabel: string;
  approxLabel: string;
  onPress: () => void;
}) {
  const [tracksChanges, setTracksChanges] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setTracksChanges(false), 350);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Marker
      coordinate={{ latitude: lat, longitude: lng }}
      zIndex={160}
      onPress={onPress}
      tracksViewChanges={tracksChanges}
    >
      <View style={styles.container} collapsable={false}>
        <View style={[styles.bubble, { backgroundColor: bubbleColor }]}>
          <View style={styles.titleRow}>
            {isApproximate && <Shield size={12} color="#fff" style={{ marginRight: 3 }} />}
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
          </View>

          <Text style={styles.time}>{timeLabel}</Text>

          {isStale && <Text style={styles.staleLabel}>{staleLabel}</Text>}

          {isApproximate && !isStale && (
            <Text style={styles.approxLabel}>{approxLabel}</Text>
          )}

          {!isApproximate && roundedAccuracy > 100 && !isStale && (
            <Text style={styles.accuracyWarn}>~{roundedAccuracy}m</Text>
          )}
        </View>
        <View style={[styles.pin, { borderTopColor: bubbleColor }]} />
      </View>
    </Marker>
  );
});

export const FriendMarker = memo(function FriendMarker({ friend, onPress }: Props) {
  const { t } = useTranslation();
  const handlePress = useSinglePress(() => onPress?.(friend), 600);

  const diffMin = Math.max(0, Math.floor((Date.now() - friend.updatedAt.getTime()) / 60_000));
  let timeLabel = t('fe2.map.just_updated');
  if (diffMin >= 60) {
    timeLabel = t('fe2.map.hours_ago', { count: Math.floor(diffMin / 60) });
  } else if (diffMin >= 1) {
    timeLabel = t('fe2.map.minutes_ago', { count: diffMin });
  }

  const isApproximate = friend.precision === 'approximate' || friend.accuracy >= 1000;
  let bubbleColor = friend.isStale ? STALE_COLOR : FRESH_COLOR;
  if (isApproximate && !friend.isStale) {
    bubbleColor = APPROX_COLOR;
  }
  const roundedAccuracy = !isApproximate && friend.accuracy > 100 ? Math.round(friend.accuracy) : 0;
  const staleLabel = t('fe2.common.stale_label');
  const approxLabel = t('fe2.map.precision_approximate');
  const visualKey = `${friend.name}|${timeLabel}|${friend.isStale}|${isApproximate}|${roundedAccuracy}|${staleLabel}|${approxLabel}`;

  return (
    <FriendMarkerPin
      key={visualKey}
      lat={friend.lat}
      lng={friend.lng}
      name={friend.name}
      timeLabel={timeLabel}
      isStale={friend.isStale}
      isApproximate={isApproximate}
      roundedAccuracy={roundedAccuracy}
      bubbleColor={bubbleColor}
      staleLabel={staleLabel}
      approxLabel={approxLabel}
      onPress={handlePress}
    />
  );
});

const styles = StyleSheet.create({
  container: { alignItems: 'center' },
  bubble: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 145,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 4,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  name: { color: '#fff', fontWeight: '700', fontSize: 12 },
  time: { color: 'rgba(255,255,255,0.85)', fontSize: 10, marginTop: 2 },
  staleLabel: { color: '#fff', fontSize: 10, fontWeight: '600', marginTop: 2 },
  approxLabel: { color: '#ede9fe', fontSize: 9, fontWeight: '700', marginTop: 2 },
  accuracyWarn: { color: '#fde68a', fontSize: 10, marginTop: 2 },
  pin: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
});
