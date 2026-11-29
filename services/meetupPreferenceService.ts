import { apiClient } from '@/services/apiClient';
import { toMeetupError } from '@/services/meetupService';
import type {
  MeetupMemberPreferenceResponse,
  MeetupPreferenceInput,
  MeetupPreferenceSummaryResponse,
  MeetupPreferenceTagResponse,
  SetMeetupPreferencesRequest,
} from '@/types/api';
import type { MeetupError } from '@/types/meetup';
import type {
  MeetupMemberPreference,
  MeetupPreferenceOverview,
  MeetupPreferenceStatus,
  MyMeetupPreference,
} from '@/types/preference';

/**
 * FE-09 — sở thích tạm thời của mình trong một meetup (`meetup_participant_preferences`).
 * Contract: docs/12_huong_dan_tich_hop_api_fe1.md STT 45–47, type trong types/api.ts.
 *
 * GET /meetups/:meetupId/preferences          → MeetupMemberPreferenceResponse
 * PUT /meetups/:meetupId/preferences          SetMeetupPreferencesRequest → MeetupMemberPreferenceResponse (thay toàn bộ)
 * GET /meetups/:meetupId/preferences/summary  → MeetupPreferenceSummaryResponse
 *
 * KHÔNG gọi API hồ sơ (`profileService`) — sửa ở đây không đổi sở thích profile và ngược lại.
 * TODO FE-09: `POST .../preferences/suggest` (AI draft) và UI `budgetVnd` chưa làm.
 */

export const MEETUP_PREFERENCE_PATHS = {
  mine: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/preferences`,
  summary: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/preferences/summary`,
} as const;

/**
 * Lỗi riêng cho thao tác preference:
 * - 409 / meetup đã chốt-hủy → `not_editable` (màn hình refetch rồi khóa)
 * - 403 → `not_member` (không phải thành viên đã tham gia)
 */
export function toPreferenceError(err: unknown): MeetupError {
  const error = toMeetupError(err);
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

const toMine = (dto: MeetupMemberPreferenceResponse): MyMeetupPreference => ({
  meetupId: dto.meetupId,
  participantId: dto.participantId,
  userId: dto.userId,
  hasExplicitMeetupPreference: dto.hasExplicitMeetupPreference,
  budgetVnd: dto.budgetVnd ?? null,
  tags: (dto.tags ?? []).map(toTag),
});

export function getMeetupPreferenceStatus(pref: { hasExplicitMeetupPreference: boolean; tagCount: number }): MeetupPreferenceStatus {
  if (pref.hasExplicitMeetupPreference) return 'set';
  return pref.tagCount > 0 ? 'profile_default' : 'not_set';
}

export const meetupPreferenceService = {
  getMine(meetupId: string): Promise<MyMeetupPreference> {
    return call(async () => toMine((await apiClient.get<MeetupMemberPreferenceResponse>(MEETUP_PREFERENCE_PATHS.mine(meetupId))).data));
  },

  /** Thay toàn bộ sở thích của mình trong meetup. `budgetVnd` gửi lại giá trị đang có để không bị xóa. */
  saveMine(meetupId: string, preferences: readonly MeetupPreferenceInput[], budgetVnd: number | null): Promise<MyMeetupPreference> {
    return call(async () => {
      const body: SetMeetupPreferencesRequest = { preferences: [...preferences], budgetVnd };
      return toMine((await apiClient.put<MeetupMemberPreferenceResponse>(MEETUP_PREFERENCE_PATHS.mine(meetupId), body)).data);
    });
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
        group: {
          totalParticipants: data.totalParticipants,
          submittedCount: data.submittedCount,
          fallbackCount: data.fallbackCount,
        },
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
