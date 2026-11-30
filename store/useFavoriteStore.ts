import { create } from 'zustand';
import { recommendationService } from '@/services/recommendationService';
import { onLogout } from '@/store/useAuthStore';
import { useRecommendationStore } from '@/store/useRecommendationStore';
import type { FavoritePlaceResponse } from '@/types/api';
import { toAppError, type AppError } from '@/types/async';
import { normalizeApiError } from '@/utils/apiError';
import type { ApiError } from '@/services/apiClient';

/**
 * FE-14 — địa điểm yêu thích của tôi (GET/POST/DELETE /favorites/places).
 *
 * - Khóa duy nhất của một địa điểm là `canonicalCandidateKey` (giống nút ♥ ở màn chi tiết địa điểm của FE2)
 *   → "favorite không trùng": đã có thì không gọi POST lần nữa; bấm liên tục cũng chỉ gửi 1 request.
 * - Mọi thay đổi đồng bộ sang `useRecommendationStore.favoriteCandidateKeys` để nút ♥ của FE2 hiển thị đúng.
 */
export interface FavoritePlaceInput {
  canonicalCandidateKey: string;
  placeName: string;
  provider?: string;
  providerPlaceId?: string;
}

type Meta = { status: 'idle' | 'loading' | 'success' | 'error'; error?: AppError; updatedAt?: string; isStale?: boolean };

interface FavoriteState {
  items: FavoritePlaceResponse[];
  meta: Meta;
  /** canonicalCandidateKey đang thêm/xóa → khóa nút, chống gửi trùng */
  pendingKeys: Record<string, true>;

  load: () => Promise<AppError | null>;
  isFavorite: (key: string) => boolean;
  add: (place: FavoritePlaceInput) => Promise<void>;
  remove: (key: string) => Promise<void>;
  toggle: (place: FavoritePlaceInput) => Promise<'added' | 'removed'>;
  reset: () => void;
}

const INITIAL = { items: [] as FavoritePlaceResponse[], meta: { status: 'idle' } as Meta, pendingKeys: {} as Record<string, true> };

/** Gộp theo canonicalCandidateKey — phòng backend/cache trả bản ghi trùng */
function dedupe(items: FavoritePlaceResponse[]): FavoritePlaceResponse[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.canonicalCandidateKey) ? false : (seen.add(item.canonicalCandidateKey), true)));
}

function syncRecommendationStore(items: FavoritePlaceResponse[]) {
  useRecommendationStore.setState({ favoriteCandidateKeys: items.map((i) => i.canonicalCandidateKey) });
}

let loadSeq = 0;

export const useFavoriteStore = create<FavoriteState>((set, get) => {
  const setItems = (items: FavoritePlaceResponse[]) => {
    const unique = dedupe(items);
    set({ items: unique });
    syncRecommendationStore(unique);
  };

  const withPending = async <T>(key: string, run: () => Promise<T>): Promise<T> => {
    set((s) => ({ pendingKeys: { ...s.pendingKeys, [key]: true } }));
    try {
      return await run();
    } finally {
      set((s) => {
        const { [key]: _done, ...rest } = s.pendingKeys;
        return { pendingKeys: rest };
      });
    }
  };

  return {
    ...INITIAL,

    load: async () => {
      const id = ++loadSeq;
      set((s) => ({ meta: s.meta.status === 'success' ? s.meta : { status: 'loading' } }));
      try {
        const items = await recommendationService.listFavorites();
        if (id !== loadSeq) return null;
        setItems(items);
        set({ meta: { status: 'success', updatedAt: new Date().toISOString() } });
        return null;
      } catch (err) {
        if (id !== loadSeq) return null;
        const error = toAppError(normalizeApiError(err));
        // Đã có dữ liệu → giữ lại nhưng đánh dấu cũ (không giả vờ là mới nhất)
        set((s) => ({ meta: s.meta.status === 'success' ? { ...s.meta, isStale: true } : { status: 'error', error } }));
        return error;
      }
    },

    isFavorite: (key) => get().items.some((i) => i.canonicalCandidateKey === key),

    add: async (place) => {
      const key = place.canonicalCandidateKey;
      if (get().isFavorite(key) || get().pendingKeys[key]) return;
      await withPending(key, async () => {
        try {
          const created = await recommendationService.addFavorite(key);
          setItems([created, ...get().items]);
        } catch (err) {
          const error = normalizeApiError(err) as ApiError;
          // 409 = đã có trên server (thiết bị khác vừa lưu) → coi như thành công, tải lại cho khớp
          if (error.status === 409) {
            void get().load();
            return;
          }
          throw error;
        }
      });
    },

    remove: async (key) => {
      if (get().pendingKeys[key]) return;
      await withPending(key, async () => {
        try {
          await recommendationService.removeFavorite(key);
        } catch (err) {
          const error = normalizeApiError(err) as ApiError;
          // 404 = đã bị xóa ở nơi khác → kết quả cuối cùng vẫn đúng
          if (error.status !== 404) throw error;
        }
        setItems(get().items.filter((i) => i.canonicalCandidateKey !== key));
      });
    },

    toggle: async (place) => {
      if (get().isFavorite(place.canonicalCandidateKey)) {
        await get().remove(place.canonicalCandidateKey);
        return 'removed';
      }
      await get().add(place);
      return 'added';
    },

    reset: () => set(INITIAL),
  };
});

onLogout(() => useFavoriteStore.getState().reset());
