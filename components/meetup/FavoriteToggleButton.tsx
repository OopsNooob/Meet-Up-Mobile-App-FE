import { useTranslation } from 'react-i18next';
import { Heart, HeartOff } from 'lucide-react-native';
import { Button, useToast } from '@/components/common';
import { useFavoriteStore, type FavoritePlaceInput } from '@/store/useFavoriteStore';
import { getApiErrorText } from '@/utils/apiError';

export interface FavoriteToggleButtonProps {
  place: FavoritePlaceInput;
  size?: 'sm' | 'md';
  style?: Parameters<typeof Button>[0]['style'];
}

/** FE-14 — lưu / bỏ lưu địa điểm yêu thích. Không trùng: đã lưu thì nút chuyển thành "Bỏ lưu". */
export function FavoriteToggleButton({ place, size = 'sm', style }: FavoriteToggleButtonProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const key = place.canonicalCandidateKey;
  const saved = useFavoriteStore((s) => s.items.some((i) => i.canonicalCandidateKey === key));
  const pending = useFavoriteStore((s) => s.pendingKeys[key] === true);

  const onPress = async () => {
    try {
      const result = await useFavoriteStore.getState().toggle(place);
      toast.show(t(result === 'added' ? 'favorite.toast_added' : 'favorite.toast_removed', { name: place.placeName }), {
        tone: 'success',
      });
    } catch (err) {
      toast.show(getApiErrorText(t, err).description, { tone: 'danger' });
    }
  };

  return (
    <Button
      label={saved ? t('favorite.remove') : t('favorite.add')}
      icon={saved ? HeartOff : Heart}
      variant={saved ? 'ghost' : 'secondary'}
      size={size}
      loading={pending}
      onPress={onPress}
      style={style}
      testID={`favorite-toggle-${key}`}
    />
  );
}
