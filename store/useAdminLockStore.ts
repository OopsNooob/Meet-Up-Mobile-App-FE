import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * FE-18 — tài khoản admin đã khóa TỪ MÁY NÀY (chỉ dùng khi BE chưa có GET /admin/accounts).
 *
 * BE thật chỉ tìm được tài khoản đang hoạt động (/friends/search lọc `isLocked = false`), nên sau khi khóa
 * admin không tìm lại được để mở khóa. Store này nhớ những tài khoản đó (theo từng admin) và lưu vào
 * AsyncStorage để mở lại app vẫn còn. Chỉ là bản ghi nhớ phía client — tài khoản bị khóa bởi admin khác
 * hoặc từ máy khác không có ở đây (mở khóa bằng ID).
 * TODO BE-19: bỏ khi có GET /admin/accounts trả cả tài khoản bị khóa.
 */
export interface LockedAccountEntry {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  lockedReason: string | null;
  lockedAt: string;
}

interface AdminLockState {
  /** adminId → danh sách tài khoản đã khóa (mới nhất trước) */
  byAdmin: Record<string, LockedAccountEntry[]>;
  remember: (adminId: string, entry: LockedAccountEntry) => void;
  forget: (adminId: string, accountId: string) => void;
}

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const useAdminLockStore = create<AdminLockState>()(
  persist(
    (set) => ({
      byAdmin: {},
      remember: (adminId, entry) =>
        set((s) => ({
          byAdmin: {
            ...s.byAdmin,
            [adminId]: [entry, ...(s.byAdmin[adminId] ?? []).filter((e) => !sameId(e.id, entry.id))],
          },
        })),
      forget: (adminId, accountId) =>
        set((s) => ({
          byAdmin: { ...s.byAdmin, [adminId]: (s.byAdmin[adminId] ?? []).filter((e) => !sameId(e.id, accountId)) },
        })),
    }),
    {
      name: 'fe18.admin-locked-accounts',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
    },
  ),
);

const EMPTY: LockedAccountEntry[] = [];
export const selectLockedBy = (adminId: string | null) => (s: AdminLockState) =>
  (adminId ? s.byAdmin[adminId] : undefined) ?? EMPTY;
