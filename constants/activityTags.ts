import type { ActivityTag, PreferenceLevel } from '@/types/preference';

/**
 * Danh sách tag hoạt động mặc định khi backend chưa trả về (hoặc offline/mock).
 * Đồng bộ đủ 29 tag đang bật (`is_active = true`) của bảng `activity_tags` ở backend.
 * Nhãn hiển thị lấy từ i18n `tags.<code>`, thiếu key thì dùng `displayName` từ backend.
 */
export const DEFAULT_ACTIVITY_TAGS: readonly ActivityTag[] = [
  { id: 1, code: 'food' },
  { id: 2, code: 'coffee' },
  { id: 3, code: 'movie' },
  { id: 4, code: 'mall' },
  { id: 5, code: 'park' },
  { id: 6, code: 'entertainment' },
  { id: 20, code: 'food_noodles' },
  { id: 21, code: 'food_hot_pot' },
  { id: 22, code: 'food_family' },
  { id: 23, code: 'dessert' },
  { id: 24, code: 'dessert_ice_cream' },
  { id: 25, code: 'dessert_bakery' },
  { id: 26, code: 'bar' },
  { id: 32, code: 'sports' },
  { id: 33, code: 'live_music' },
  { id: 34, code: 'food_bbq' },
  { id: 35, code: 'food_buffet' },
  { id: 36, code: 'food_pizza' },
  { id: 37, code: 'food_sushi' },
  { id: 38, code: 'food_seafood' },
  { id: 39, code: 'food_vegetarian' },
  { id: 40, code: 'coffee_tea_house' },
  { id: 41, code: 'coffee_cat_cafe' },
  { id: 42, code: 'park_botanical' },
  { id: 43, code: 'entertainment_arcade' },
  { id: 44, code: 'dessert_cake_shop' },
  { id: 45, code: 'mall_flea_market' },
  { id: 46, code: 'sports_tennis' },
  { id: 47, code: 'sports_swimming' },
];

/** Thứ tự khi bấm TagChip: chưa chọn → high → normal → avoid → chưa chọn */
export const PREFERENCE_LEVEL_CYCLE: readonly (PreferenceLevel | null)[] = [null, 'high', 'normal', 'avoid'];
