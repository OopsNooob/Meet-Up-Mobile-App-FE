import type { TFunction } from 'i18next';
import { PREFERENCE_LEVEL_CYCLE } from '@/constants/activityTags';
import { PREFERENCE_LEVELS } from '@/types/domain';
import type {
  ActivityTag,
  MeetupMemberPreference,
  PreferenceLevel,
  PreferenceSelection,
  ProfilePreference,
} from '@/types/preference';

/**
 * FE-09 gọi khi điền sẵn form sở thích meetup từ hồ sơ.
 * Hàm thuần: không đọc store, không gọi API, không sửa input — luôn trả mảng MỚI.
 * Kết quả mang `source: 'profile_fallback'`; khi thành viên xác nhận/sửa trong meetup thì FE-09 đổi thành 'meetup_input'.
 */
export function buildMeetupPreferenceFromProfile(
  profilePrefs: readonly ProfilePreference[] | null | undefined,
): MeetupMemberPreference[] {
  const byTag = new Map<string, PreferenceLevel>();
  for (const pref of profilePrefs ?? []) {
    if ((PREFERENCE_LEVELS as readonly string[]).includes(pref.level)) byTag.set(pref.tagCode, pref.level);
  }
  return [...byTag].map(([tagCode, level]) => ({ tagCode, level, source: 'profile_fallback' }));
}

export function nextPreferenceLevel(
  level: PreferenceLevel | null,
  availableLevels?: readonly PreferenceLevel[],
): PreferenceLevel | null {
  const cycle: readonly (PreferenceLevel | null)[] = availableLevels
    ? [null, ...availableLevels]
    : PREFERENCE_LEVEL_CYCLE;
  const index = cycle.indexOf(level);
  return cycle[(index + 1) % cycle.length];
}

export function toSelection(prefs: readonly { tagCode: string; level: PreferenceLevel }[]): PreferenceSelection {
  return Object.fromEntries(prefs.map((p) => [p.tagCode, p.level]));
}

export function fromSelection(selection: PreferenceSelection): ProfilePreference[] {
  return Object.entries(selection).map(([tagCode, level]) => ({ tagCode, level }));
}

export function isSameSelection(a: PreferenceSelection, b: PreferenceSelection): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * FE-09: danh sách tag hiển thị = catalog + tag backend trả về trong preference meetup mà catalog chưa có.
 * Bổ sung `id` cho tag catalog từ `activityTagId` của response (catalog mặc định không có id).
 */
export function mergeActivityTags(
  catalog: readonly ActivityTag[],
  prefs: readonly Pick<MeetupMemberPreference, 'tagCode' | 'activityTagId' | 'displayName'>[],
): ActivityTag[] {
  const byCode = new Map<string, ActivityTag>(catalog.map((tag) => [tag.code, { ...tag }]));
  for (const pref of prefs) {
    const existing = byCode.get(pref.tagCode);
    if (existing) {
      if (existing.id === undefined && pref.activityTagId !== undefined) existing.id = pref.activityTagId;
    } else {
      byCode.set(pref.tagCode, { code: pref.tagCode, displayName: pref.displayName, id: pref.activityTagId });
    }
  }
  return [...byCode.values()];
}

/** Selection → body PUT. Trả `missing` = tag chưa biết `activityTagId` (không gửi được). */
export function toMeetupPreferenceInputs(
  selection: PreferenceSelection,
  tags: readonly ActivityTag[],
): { inputs: { activityTagId: number; level: PreferenceLevel }[]; missing: string[] } {
  const idByCode = new Map(tags.filter((tag) => tag.id !== undefined).map((tag) => [tag.code, tag.id as number]));
  const inputs: { activityTagId: number; level: PreferenceLevel }[] = [];
  const missing: string[] = [];
  for (const [tagCode, level] of Object.entries(selection)) {
    const activityTagId = idByCode.get(tagCode);
    if (activityTagId === undefined) missing.push(tagCode);
    else inputs.push({ activityTagId, level });
  }
  return { inputs, missing };
}

export function tagLabel(t: TFunction, tag: ActivityTag): string {
  return t(`tags.${tag.code}`, { defaultValue: tag.displayName ?? tag.code });
}

/** Resolve any backend activity tag code to a localized label without exposing raw `tags.*` keys. */
export function resolveActivityTagLabel(
  tagCode: string,
  t: TFunction,
  catalogTags?: readonly ActivityTag[],
): string {
  const translated = t(`tags.${tagCode}`, { defaultValue: '' });
  if (translated) return translated;
  const catalogMatch = catalogTags?.find((tag) => tag.code === tagCode);
  if (catalogMatch?.displayName) return catalogMatch.displayName;
  const spaced = tagCode.replace(/_/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : tagCode;
}

/** FE-09 — chuỗi trong ô ngân sách → số VND. Rỗng = null (không đặt). Bỏ mọi ký tự không phải số (dấu chấm/phẩy, "đ"). */
export function parseBudgetInput(text: string): number | null {
  const digits = text.replace(/\D/g, '');
  return digits === '' ? null : Number(digits);
}

/** FE-09 — số VND → "150.000" để hiện trong ô nhập / tóm tắt */
export function formatBudgetVnd(value: number | null): string {
  if (value === null) return '';
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** FE-09 — đổi lựa chọn trong bản nháp AI (theo activityTagId) sang selection của form (theo tagCode) */
export function draftToSelection(
  preferences: readonly { activityTagId: number; level: PreferenceLevel }[],
  tags: readonly ActivityTag[],
): PreferenceSelection {
  const codeById = new Map(tags.filter((tag) => tag.id !== undefined).map((tag) => [tag.id, tag.code]));
  const selection: Record<string, PreferenceLevel> = {};
  for (const { activityTagId, level } of preferences) {
    const code = codeById.get(activityTagId);
    if (code) selection[code] = level;
  }
  return selection;
}

/** Giới hạn BE cho `maxTravelSeconds` (nguyên 1..10800 giây = 1..180 phút; tuyệt đối không gửi 0). */
export const MAX_TRAVEL_SECONDS = 10_800;
export const MIN_TRAVEL_MINUTES = 1;
export const MAX_TRAVEL_MINUTES = 180;
export const TRAVEL_MINUTE_PRESETS = [15, 20, 30, 45, 60] as const;

export function parseTravelMinutesInput(text: string): number | null {
  const digits = text.replace(/\D/g, '');
  return digits === '' ? null : Number(digits);
}

export function formatTravelMinutes(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  return String(Math.max(MIN_TRAVEL_MINUTES, Math.round(seconds / 60)));
}

export function travelMinutesToSeconds(minutes: number | null): number | null {
  if (minutes === null) return null;
  return minutes * 60;
}

export function validateTravelMinutes(minutes: number | null): 'too_small' | 'too_large' | null {
  if (minutes === null) return null;
  if (minutes < MIN_TRAVEL_MINUTES) return 'too_small';
  if (minutes > MAX_TRAVEL_MINUTES) return 'too_large';
  return null;
}
