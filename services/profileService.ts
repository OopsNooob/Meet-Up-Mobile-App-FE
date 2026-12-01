import { Platform } from 'react-native';
import { apiClient, USE_MOCK_API } from '@/services/apiClient';
import { toUser, type UserDto } from '@/services/authService';
import type { User } from '@/types/auth';
import type { PreferenceLevel } from '@/types/domain';
import type { ActivityTag, ProfilePreference } from '@/types/preference';

/**
 * Service hồ sơ + sở thích mặc định (FE-02). Mọi chỗ phụ thuộc contract backend nằm trong file này.
 *
 * Contract đã đối chiếu với BE (auth.controller.ts):
 * PATCH /auth/profile      { displayName?, avatarUrl? }          → 200 UserDto (không có role)
 * GET   /auth/preferences                                       → 200 PreferencesDto
 * PUT   /auth/preferences  { tags: { tagCode, level }[] }       → 200 PreferencesDto (thay toàn bộ)
 * GET   /auth/activity-tags (public)                            → 200 ActivityTagDto[] (chỉ tag đang bật)
 *
 * PreferencesDto của BE luôn liệt kê MỌI tag đang bật; tag người dùng chưa chọn được điền 'normal',
 * `id = null` khi chưa lưu lần nào. BE coi "không chọn" ≡ 'normal' → FE bỏ các tag 'normal' khi đọc.
 *
 * BE KHÔNG có API upload ảnh (chỉ nhận `avatarUrl` dạng chuỗi) → upload file chỉ bật ở mock (AVATAR_UPLOAD_ENABLED);
 * với BE thật, màn sửa hồ sơ cho dán link ảnh rồi gửi qua `PATCH /auth/profile { avatarUrl }`.
 *
 * Chỉ ghi `user_preferences` — KHÔNG đụng tới preference của meetup (FE-09).
 */

export const PROFILE_PATHS = {
  profile: '/auth/profile',
  /** Chỉ mock server có */
  avatar: '/auth/profile/avatar',
  preferences: '/auth/preferences',
  activityTags: '/auth/activity-tags',
} as const;

/** TODO BE: bật lại khi BE có API upload ảnh (hoặc presigned URL) — sửa uploadAvatar() theo contract đó */
export const AVATAR_UPLOAD_ENABLED = USE_MOCK_API;

export type PreferenceTagDto = {
  tagCode: string;
  level: PreferenceLevel;
  activityTagId?: number;
  displayName?: string;
};
export type PreferencesDto = { id?: string | null; tags: PreferenceTagDto[]; updatedAt: string | null };
export type ActivityTagDto = { id: number; code: string; displayName: string; isActive: boolean };

export type AvatarFile = { uri: string; mimeType: string; fileName: string };
export type ProfilePatch = { displayName?: string; avatarUrl?: string | null };

/** Upload ảnh lâu hơn request thường */
const UPLOAD_TIMEOUT_MS = 30_000;

/** Chưa lưu lần nào → rỗng; đã lưu → chỉ giữ tag khác 'normal' (xem chú thích đầu file) */
function toProfilePreferences(dto: PreferencesDto): ProfilePreference[] {
  if (dto.id === null || dto.updatedAt === null) return [];
  return dto.tags.filter((tag) => tag.level !== 'normal').map(({ tagCode, level }) => ({ tagCode, level }));
}

export const profileService = {
  /**
   * Chỉ gửi trường có trong `input`. `avatarUrl: null` = xóa ảnh (BE nhận null/'' là xóa).
   * Kết quả không có role — nơi gọi phải giữ role hiện tại (xem useProfileStore).
   */
  async updateProfile(input: ProfilePatch): Promise<User> {
    const body: ProfilePatch = {};
    if (input.displayName !== undefined) body.displayName = input.displayName.trim();
    if (input.avatarUrl !== undefined) body.avatarUrl = input.avatarUrl?.trim() || null;
    const res = await apiClient.patch<UserDto>(PROFILE_PATHS.profile, body);
    return toUser(res.data);
  },

  /** Chỉ dùng khi AVATAR_UPLOAD_ENABLED (mock) */
  async uploadAvatar(file: AvatarFile): Promise<User> {
    const form = new FormData();
    if (Platform.OS === 'web') {
      // Trình duyệt cần Blob thật; file.uri là blob:/data: URL cục bộ, không phải gọi API
      const blob = await (await fetch(file.uri)).blob();
      form.append('file', blob, file.fileName);
    } else {
      // React Native nhận object { uri, name, type } làm file trong FormData
      form.append('file', { uri: file.uri, name: file.fileName, type: file.mimeType } as unknown as Blob);
    }
    const res = await apiClient.post<UserDto>(PROFILE_PATHS.avatar, form, {
      // Bắt buộc ghi rõ: mặc định apiClient là JSON → axios sẽ đổi FormData thành JSON.
      // Trình duyệt/RN tự thay bằng multipart kèm boundary (axios resolveConfig).
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: UPLOAD_TIMEOUT_MS,
    });
    return toUser(res.data);
  },

  async getPreferences(): Promise<ProfilePreference[]> {
    const res = await apiClient.get<PreferencesDto>(PROFILE_PATHS.preferences);
    return toProfilePreferences(res.data);
  },

  async updatePreferences(prefs: readonly ProfilePreference[]): Promise<ProfilePreference[]> {
    const tags = prefs.map(({ tagCode, level }) => ({ tagCode, level }));
    const res = await apiClient.put<PreferencesDto>(PROFILE_PATHS.preferences, { tags });
    return toProfilePreferences(res.data);
  },

  async getActivityTags(): Promise<ActivityTag[]> {
    const res = await apiClient.get<ActivityTagDto[]>(PROFILE_PATHS.activityTags);
    return res.data.filter((tag) => tag.isActive).map(({ id, code, displayName }) => ({ id, code, displayName }));
  },
};
