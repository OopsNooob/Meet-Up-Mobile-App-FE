import { apiClient } from '@/services/apiClient';
import { toMeetupError } from '@/services/meetupService';
import type {
  MeetupMemberPreferenceResponse,
  MeetupPreferenceInput,
  MeetupPreferenceSummaryResponse,
  MeetupPreferenceTagResponse,
  MeetupPreferenceWriteScope,
  MeetupTravelMode,
  SetMeetupPreferencesRequest,
  SuggestMeetupPreferencesRequest,
  SuggestMeetupPreferencesResponse,
} from '@/types/api';
import type { Meetup, MeetupError } from '@/types/meetup';
import type {
  MeetupMemberPreference,
  MeetupPreferenceOverview,
  MeetupPreferenceStatus,
  MyMeetupPreference,
  PreferenceDraft,
  PreferenceDraftLink,
} from '@/types/preference';

/**
 * FE-09 — sở thích tạm thời của mình trong một meetup (`meetup_participant_preferences`).
 * Contract: docs/12_huong_dan_tich_hop_api_fe1.md STT 45–47, type trong types/api.ts.
 *
 * GET /meetups/:meetupId/preferences          → MeetupMemberPreferenceResponse
 * PUT /meetups/:meetupId/preferences          SetMeetupPreferencesRequest → MeetupMemberPreferenceResponse (thay toàn bộ)
 * GET /meetups/:meetupId/preferences/summary  → MeetupPreferenceSummaryResponse
 * POST /meetups/:meetupId/preferences/suggest SuggestMeetupPreferencesRequest → SuggestMeetupPreferencesResponse (AI draft v2, KHÔNG lưu)
 *
 * KHÔNG gọi API hồ sơ (`profileService`) — sửa ở đây không đổi sở thích profile và ngược lại.
 * Chưa làm: gửi giọng nói (`audioBase64`) cho AI draft — cần thư viện ghi âm + development build.
 */

export const MEETUP_PREFERENCE_PATHS = {
  mine: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/preferences`,
  summary: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/preferences/summary`,
  suggest: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/preferences/suggest`,
} as const;

/** Giới hạn của BE (int4) cho `budgetVnd` */
export const MAX_BUDGET_VND = 2_147_483_647;
/** Giới hạn của BE cho `message` gửi AI */
export const MAX_SUGGEST_MESSAGE_LENGTH = 2000;

/**
 * Lỗi riêng cho thao tác preference:
 * - 409 / meetup đã chốt-hủy → `not_editable` (màn hình refetch rồi khóa)
 * - 403 → `not_member` (không phải thành viên đã tham gia)
 */
export function toPreferenceError(err: unknown): MeetupError {
  const error = toMeetupError(err);
  // Lỗi bản nháp AI (404/409/503) — không phải meetup mất hay bị khóa
  if (error.meetupCode === 'draft_expired' || error.meetupCode === 'draft_unavailable') return error;
  if (error.meetupCode === 'meetup_not_found') return error;
  if (error.status === 409 || error.meetupCode === 'not_editable') return { ...error, meetupCode: 'not_editable' };
  if (error.status === 403 || error.code === 'forbidden' || error.meetupCode === 'not_organizer') {
    return { ...error, meetupCode: 'not_member' };
  }
  return error;
}

async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (err) {
    throw toPreferenceError(err);
  }
}

const toTag = (dto: MeetupPreferenceTagResponse): MeetupMemberPreference => ({
  tagCode: dto.tagCode,
  level: dto.level,
  source: dto.source,
  activityTagId: dto.activityTagId,
  displayName: dto.displayName,
});

const toDraft = (dto: SuggestMeetupPreferencesResponse): PreferenceDraft => ({
  suggestionId: dto.suggestionId,
  revision: dto.revision,
  mode: dto.mode,
  replyText: dto.replyText,
  clarification: dto.clarification,
  preferences: (dto.preferences ?? []).map(({ activityTagId, level }) => ({ activityTagId, level })),
  budgetVnd: dto.budgetVnd ?? null,
  budgetAction: dto.budgetAction,
  maxTravelSeconds: dto.maxTravelSeconds ?? null,
  travelLimitAction: dto.travelLimitAction ?? 'keep',
  travelMode: dto.travelMode ?? null,
  travelModeAction: dto.travelModeAction ?? 'keep',
  ...(dto.fallbackReason ? { fallbackReason: dto.fallbackReason } : {}),
  availableTags: (dto.availableTags ?? []).map(({ activityTagId, tagCode, displayName }) => ({ id: activityTagId, code: tagCode, displayName })),
});

const toMine = (dto: MeetupMemberPreferenceResponse): MyMeetupPreference => ({
  meetupId: dto.meetupId,
  participantId: dto.participantId,
  userId: dto.userId,
  hasExplicitMeetupPreference: dto.hasExplicitMeetupPreference,
  budgetVnd: dto.budgetVnd ?? null,
  maxTravelSeconds: dto.maxTravelSeconds ?? null,
  travelMode: dto.travelMode ?? null,
  tags: (dto.tags ?? []).map(toTag),
});

export function getMeetupPreferenceStatus(pref: { hasExplicitMeetupPreference: boolean; tagCount: number }): MeetupPreferenceStatus {
  if (pref.hasExplicitMeetupPreference) return 'set';
  return pref.tagCount > 0 ? 'profile_default' : 'not_set';
}

/**
 * BE PR #19: PUT preferences + AI suggest gửi kèm chu kỳ/vòng hiện tại (đọc từ GET detail),
 * bắt buộc sau khi host bấm **Tạo mới** (`start-new`). Lệch → 409 `*_MISMATCH` → màn hình refetch.
 */
export function getPreferenceWriteScope(meetup: Pick<Meetup, 'collectionCycle' | 'preferenceRound'>): MeetupPreferenceWriteScope {
  return {
    ...(meetup.collectionCycle !== undefined ? { expectedCollectionCycle: meetup.collectionCycle } : {}),
    ...(meetup.preferenceRound !== undefined ? { expectedPreferenceRound: meetup.preferenceRound } : {}),
  };
}

export const meetupPreferenceService = {
  getMine(meetupId: string): Promise<MyMeetupPreference> {
    return call(async () => toMine((await apiClient.get<MeetupMemberPreferenceResponse>(MEETUP_PREFERENCE_PATHS.mine(meetupId))).data));
  },

  /**
   * Thay toàn bộ sở thích của mình trong meetup.
   * `budgetVnd`: số = đặt, null = xóa ngân sách. `draft`: lưu từ bản nháp AI (BE kiểm tra bản nháp còn hợp lệ).
   * `travel`: chỉ gửi field khác `undefined` (omit = giữ giá trị cũ, `null` = xóa).
   */
  saveMine(
    meetupId: string,
    preferences: readonly MeetupPreferenceInput[],
    budgetVnd: number | null,
    draft?: PreferenceDraftLink | null,
    scope: MeetupPreferenceWriteScope = {},
    travel?: { maxTravelSeconds?: number | null; travelMode?: MeetupTravelMode | null },
  ): Promise<MyMeetupPreference> {
    return call(async () => {
      const hasValidMaxTravel =
        travel?.maxTravelSeconds !== undefined &&
        (travel.maxTravelSeconds === null || travel.maxTravelSeconds > 0);
      const body: SetMeetupPreferencesRequest = {
        ...scope,
        preferences: [...preferences],
        budgetVnd,
        ...(hasValidMaxTravel ? { maxTravelSeconds: travel?.maxTravelSeconds } : {}),
        ...(travel?.travelMode !== undefined ? { travelMode: travel.travelMode } : {}),
        ...(draft ? { aiSuggestionId: draft.suggestionId, aiSuggestionRevision: draft.revision } : {}),
      };
      return toMine((await apiClient.put<MeetupMemberPreferenceResponse>(MEETUP_PREFERENCE_PATHS.mine(meetupId), body)).data);
    });
  },

  /**
   * AI draft: không truyền gì để mở phiên mới (chưa tốn lượt AI), rồi gửi `message` kèm `suggestionId` + `revision`
   * của lần trả lời trước. `skipBudget` = bỏ qua câu hỏi ngân sách (cần phiên, không kèm message).
   */
  suggest(
    meetupId: string,
    request: SuggestMeetupPreferencesRequest = {},
    scope: MeetupPreferenceWriteScope = {},
  ): Promise<PreferenceDraft> {
    return call(async () =>
      toDraft(
        (await apiClient.post<SuggestMeetupPreferencesResponse>(MEETUP_PREFERENCE_PATHS.suggest(meetupId), { ...scope, ...request })).data,
      ),
    );
  },

  /**
   * Tóm tắt cho màn chi tiết. Response có tag của mọi người — chỉ giữ số đếm và phần của mình.
   * Backend chặn tóm tắt (403) → vẫn trả phần của mình từ GET preferences, `group = null`.
   */
  async getOverview(meetupId: string, myUserId: string | null): Promise<MeetupPreferenceOverview> {
    try {
      const { data } = await apiClient.get<MeetupPreferenceSummaryResponse>(MEETUP_PREFERENCE_PATHS.summary(meetupId));
      const mine = myUserId ? data.participants?.find((p) => p.userId === myUserId) : undefined;
      return {
        me: mine
          ? {
              status: getMeetupPreferenceStatus({ hasExplicitMeetupPreference: mine.hasExplicitMeetupPreference, tagCount: mine.tags?.length ?? 0 }),
              tagCount: mine.tags?.length ?? 0,
            }
          : null,
        group: { totalParticipants: data.totalParticipants },
      };
    } catch (err) {
      const error = toPreferenceError(err);
      if (error.meetupCode !== 'not_member') throw error;
      const mine = await meetupPreferenceService.getMine(meetupId);
      return {
        me: {
          status: getMeetupPreferenceStatus({ hasExplicitMeetupPreference: mine.hasExplicitMeetupPreference, tagCount: mine.tags.length }),
          tagCount: mine.tags.length,
        },
        group: null,
      };
    }
  },
};
