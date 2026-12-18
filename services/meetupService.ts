import { apiClient, toApiError, USE_MOCK_API, type ApiError } from '@/services/apiClient';
import {
  computeInvitationDeadline,
  DEFAULT_MEETUP_PLACE_TYPES,
  isActiveMember,
  isMeetupActive,
} from '@/constants/meetup';
import type {
  ChangeMeetupSelectedPlaceRequest,
  CreateDirectMeetupRequest,
  CreateMeetupRequest,
  CreateMeetupV2Request,
  InviteParticipantsRequest,
  MeetupDetailResponse,
  MeetupHistoryListResponse,
  MeetupListResponse,
  MeetupParticipantResponse,
  MeetupSummaryResponse,
  OffsetPage,
  UpdateMeetupRequest,
} from '@/types/api';
import { mapServerTimePoll } from '@/utils/timePoll';
import type {
  InvitationResponse,
  Meetup,
  MeetupDetail,
  MeetupError,
  MeetupErrorCode,
  MeetupFormValues,
  MeetupMember,
} from '@/types/meetup';

export const MEETUP_PATHS = {
  list: '/meetups',
  /** FE-14: meetup đã kết thúc + địa điểm đã chốt (không có dữ liệu GPS) */
  history: '/meetups/history',
  meetup: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}`,
  selectedPlace: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/selected-place`,
  finalizeDirect: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/finalize`,
  cancel: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/cancel`,
  /** FE-07: thành viên (không phải người tạo) rời meetup */
  leave: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/leave`,
  /** FE-07: người tạo kết thúc meetup đã chốt, sau giờ hẹn */
  finish: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/finish`,
  invitations: (meetupId: string) => `/meetups/${encodeURIComponent(meetupId)}/invitations`,
  respondInvitation: (meetupId: string, response: InvitationResponse) =>
    `/meetups/${encodeURIComponent(meetupId)}/invitations/${response}`,
  participant: (meetupId: string, userId: string) =>
    `/meetups/${encodeURIComponent(meetupId)}/participants/${encodeURIComponent(userId)}`,
} as const;

export const MEETUP_LIST_PAGE_SIZE = 10;
export const MEETUP_HISTORY_PAGE_SIZE = 20;
const MEETUP_BULK_PAGE_SIZE = 50;
const MAX_MEETUP_PAGES = 10;

const MEETUP_SERVER_CODES: Record<string, MeetupErrorCode> = {
  MEETUP_NOT_FOUND: 'meetup_not_found',
  MEETUP_FORBIDDEN: 'not_organizer',
  NOT_MEETUP_MEMBER: 'not_member',
  MEETUP_INVITEE_UNAVAILABLE: 'invitee_not_friend',
  NOT_MEETUP_ORGANIZER: 'not_organizer',
  MEETUP_NOT_EDITABLE: 'not_editable',
  MEETUP_CANCELLED: 'not_editable',
  MEETUP_FINALIZED: 'not_editable',
  INVALID_SCHEDULED_AT: 'invalid_schedule',
  SCHEDULED_AT_IN_PAST: 'invalid_schedule',
  INVITEE_NOT_FRIEND: 'invitee_not_friend',
  PREFERENCE_DRAFT_NOT_FOUND: 'draft_expired',
  PREFERENCE_DRAFT_CONFLICT: 'draft_expired',
  PREFERENCE_DRAFT_STALE: 'draft_expired',
  PREFERENCE_DRAFT_UNAVAILABLE: 'draft_unavailable',
  MEETUP_TIME_POLL_UNAVAILABLE: 'time_poll_unavailable',
  PLACE_NOT_FOUND: 'place_not_found',
  PLACE_LOOKUP_UNAVAILABLE: 'place_lookup_unavailable',
  MEETUP_PLACE_SELECTION_MODE_MISMATCH: 'mode_mismatch',
};

const STATUS_FALLBACK: Partial<Record<number, MeetupErrorCode>> = {
  403: 'not_organizer',
  404: 'meetup_not_found',
  409: 'not_editable',
};

export function toMeetupError(err: unknown): MeetupError {
  const raw = err as MeetupError | undefined;
  const normalized = toApiError(err);
  const error: ApiError = {
    ...normalized,
    status: normalized.status ?? raw?.status,
    serverCode: normalized.serverCode ?? raw?.serverCode,
  };
  const meetupCode =
    raw?.meetupCode ??
    (error.serverCode ? MEETUP_SERVER_CODES[error.serverCode] : undefined) ??
    (error.status ? STATUS_FALLBACK[error.status] : undefined);
  return { ...error, ...(meetupCode ? { meetupCode } : {}), ...(raw?.partial ? { partial: true } : {}) };
}

export function toInvitationError(err: unknown): MeetupError {
  const error = toMeetupError(err);
  if (error.meetupCode === 'meetup_not_found') return error;
  if (error.status === 409 || error.meetupCode === 'not_editable') return { ...error, meetupCode: 'invitation_closed' };
  if (error.status === 403 || error.code === 'forbidden' || error.meetupCode === 'not_organizer') {
    return { ...error, meetupCode: 'not_member' };
  }
  return error;
}

/**
 * FE-07 — lỗi BE khi rời/kết thúc:
 *   leave:  409 MEETUP_NOT_EDITABLE (đã chốt/hủy/kết thúc) · 409 MEETUP_MEMBER_CONFLICT (không còn là accepted)
 *           403 MEETUP_FORBIDDEN (người tạo phải hủy) · 404 MEETUP_NOT_FOUND
 *   finish: 409 MEETUP_INVALID_TRANSITION (chưa chốt / chưa tới giờ hẹn / đã đóng) · 403 MEETUP_FORBIDDEN · 404
 */
function toLifecycleError(err: unknown, conflictCode: MeetupErrorCode): MeetupError {
  const error = toMeetupError(err);
  if (error.status === 409 || error.meetupCode === 'not_editable') return { ...error, meetupCode: conflictCode };
  return error;
}

export const isMeetupGoneError =(error: MeetupError) =>
  error.meetupCode === 'meetup_not_found' ||
  error.meetupCode === 'not_member' ||
  error.status === 404 ||
  error.status === 403;

async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (err) {
    throw toMeetupError(err);
  }
}

const toMeetup = (dto: MeetupSummaryResponse): Meetup => ({
  id: dto.id,
  organizerId: dto.organizerId,
  title: dto.title,
  description: dto.description ?? null,
  scheduledAt: dto.scheduledAt,
  invitationDeadlineAt: dto.invitationDeadlineAt,
  voteDeadlineAt: dto.voteDeadlineAt,
  searchRadiusM: dto.searchRadiusM ?? null,
  placeType: dto.placeType ?? null,
  placeSelectionMode: dto.placeSelectionMode ?? 'RECOMMENDATION',
  selectedPlace: dto.selectedPlace ?? null,
  status: dto.status,
  createdAt: dto.createdAt,
  updatedAt: dto.updatedAt,
  cancelledAt: dto.cancelledAt,
  finishedAt: dto.finishedAt,
  chosenRunId: dto.chosenRunId ?? null,
  chosenRecommendationPlaceId: dto.chosenRecommendationPlaceId ?? null,
  chosenAt: dto.chosenAt ?? null,
  latestRunId: dto.activeRecommendationRunId ?? dto.latestRecommendationRunId ?? null,
  scheduleStatus: dto.scheduleStatus,
  scheduleRevision: dto.scheduleRevision,
  collectionCycle: dto.collectionCycle,
  preferenceCollectionStatus: dto.preferenceCollectionStatus,
  preferenceRound: dto.preferenceRound,
  preferenceDeadlineAt: dto.preferenceDeadlineAt,
  preferenceClosedAt: dto.preferenceClosedAt,
  preferenceDeadlinePassed: dto.preferenceDeadlinePassed,
});

const toMember = (dto: MeetupParticipantResponse): MeetupMember => ({
  participantId: dto.id,
  userId: dto.userId,
  invitedById: dto.invitedById,
  status: dto.status,
  respondedAt: dto.respondedAt,
});

export const toDetail = (dto: MeetupDetailResponse): MeetupDetail => ({
  ...toMeetup(dto),
  timePoll: dto.timePoll
    ? mapServerTimePoll(dto.id, dto.timePoll, {
        createdAt: dto.createdAt,
        updatedAt: dto.updatedAt,
        collectionCycle: dto.collectionCycle,
        preferenceRound: dto.preferenceRound,
      })
    : null,
  members: (dto.participants ?? []).map(toMember),
});

const uniqueIds = (ids: string[]) => [...new Set(ids)];

export function getActiveInviteeIds(meetup: MeetupDetail): string[] {
  return meetup.members.filter((m) => m.userId !== meetup.organizerId && isActiveMember(m)).map((m) => m.userId);
}

function buildUpdatePatch(original: Meetup, values: MeetupFormValues): UpdateMeetupRequest {
  const patch: UpdateMeetupRequest = {};
  const title = values.title.trim();
  if (title !== original.title) patch.title = title;
  if (
    original.scheduledAt &&
    values.scheduledAt.getTime() !== new Date(original.scheduledAt).getTime()
  ) {
    patch.scheduledAt = values.scheduledAt.toISOString();
    patch.invitationDeadlineAt = computeInvitationDeadline(values.scheduledAt).toISOString();
  }
  if (original.placeSelectionMode !== 'DIRECT') {
    if (values.placeType && values.placeType !== original.placeType) {
      patch.placeType = values.placeType;
    }
    if (values.searchRadiusM !== original.searchRadiusM) {
      patch.searchRadiusM = values.searchRadiusM;
    }
  }
  return patch;
}

export interface MeetupListFilters {
  q?: string;
  placeTypes?: readonly string[];
}

function buildMeetupFilterParams(filters?: MeetupListFilters) {
  const q = filters?.q?.trim();
  const placeTypes = [
    ...new Set((filters?.placeTypes ?? []).map((item) => item.trim()).filter(Boolean)),
  ];
  return {
    ...(q ? { q } : {}),
    ...(placeTypes.length > 0 ? { placeTypes: placeTypes.join(',') } : {}),
  };
}

export const meetupService = {
  async getPlaceTypes(): Promise<string[]> {
    return [...DEFAULT_MEETUP_PLACE_TYPES];
  },

  listPage(
    offset = 0,
    limit = MEETUP_LIST_PAGE_SIZE,
    filters?: MeetupListFilters,
  ): Promise<OffsetPage<Meetup>> {
    return call(async () => {
      const { data } = await apiClient.get<MeetupListResponse>(MEETUP_PATHS.list, {
        params: { offset, limit, ...buildMeetupFilterParams(filters) },
      });
      return {
        items: data.items.map(toMeetup),
        total: data.total,
        offset: data.offset,
        limit: data.limit,
      };
    });
  },

  listMine(): Promise<Meetup[]> {
    return call(async () => {
      const items: Meetup[] = [];
      for (let page = 0; page < MAX_MEETUP_PAGES; page += 1) {
        const { data } = await apiClient.get<MeetupListResponse>(MEETUP_PATHS.list, {
          params: { offset: items.length, limit: MEETUP_BULK_PAGE_SIZE },
        });
        items.push(...data.items.map(toMeetup));
        if (data.items.length < MEETUP_BULK_PAGE_SIZE || items.length >= data.total) break;
      }
      return items;
    });
  },

  /** FE-14 — GET /meetups/history (phân trang offset, lọc tên + nhiều loại địa điểm) */
  listHistory(
    offset = 0,
    limit = MEETUP_HISTORY_PAGE_SIZE,
    filters?: MeetupListFilters,
  ): Promise<MeetupHistoryListResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MeetupHistoryListResponse>(MEETUP_PATHS.history, {
        params: { offset, limit, ...buildMeetupFilterParams(filters) },
      });
      return data;
    });
  },

  get(meetupId: string): Promise<MeetupDetail> {
    return call(async () => toDetail((await apiClient.get<MeetupDetailResponse>(MEETUP_PATHS.meetup(meetupId))).data));
  },

  create(values: MeetupFormValues): Promise<string> {
    return call(async () => {
      const isDirect = values.placeSelectionMode === 'DIRECT';
      const isPoll =
        values.scheduleMode === 'poll' &&
        Boolean(values.timeOptions?.length) &&
        Boolean(values.timePollDeadline);

      if (isDirect && !USE_MOCK_API) {
        if (!values.selectedPlace?.placeId) {
          throw toMeetupError({ code: 'unknown', status: 400, serverCode: 'INVALID_INPUT' });
        }
        const directPlace = {
          provider: 'GOOGLE_PLACES' as const,
          placeId: values.selectedPlace.placeId,
        };
        const invitees = uniqueIds(values.inviteeIds);
        let body: CreateDirectMeetupRequest;
        if (isPoll) {
          const sortedOptions = [...(values.timeOptions ?? [])]
            .sort((a, b) => a.getTime() - b.getTime())
            .map((d) => d.toISOString());
          const earliest = new Date(sortedOptions[0]);
          body = {
            title: values.title.trim(),
            placeSelectionMode: 'DIRECT',
            selectedPlace: directPlace,
            timePoll: {
              options: sortedOptions,
              deadlineAt: (values.timePollDeadline as Date).toISOString(),
            },
            invitationDeadlineAt: computeInvitationDeadline(earliest).toISOString(),
            inviteeIds: invitees,
          };
        } else {
          body = {
            title: values.title.trim(),
            placeSelectionMode: 'DIRECT',
            selectedPlace: directPlace,
            scheduledAt: values.scheduledAt.toISOString(),
            invitationDeadlineAt: computeInvitationDeadline(values.scheduledAt).toISOString(),
            inviteeIds: invitees,
          };
        }
        const { data } = await apiClient.post<MeetupDetailResponse>(MEETUP_PATHS.list, body);
        return data.id;
      }

      if (isPoll && !USE_MOCK_API) {
        const sortedOptions = [...(values.timeOptions ?? [])]
          .sort((a, b) => a.getTime() - b.getTime())
          .map((d) => d.toISOString());
        const earliest = new Date(sortedOptions[0]);
        const body: CreateMeetupV2Request = {
          title: values.title.trim(),
          timePoll: { options: sortedOptions },
          preferenceDeadlineAt: (values.timePollDeadline as Date).toISOString(),
          invitationDeadlineAt: computeInvitationDeadline(earliest).toISOString(),
          searchRadiusM: values.searchRadiusM,
          placeType: values.placeType ?? '',
          inviteeIds: uniqueIds(values.inviteeIds),
        };
        const { data } = await apiClient.post<MeetupDetailResponse>(MEETUP_PATHS.list, body);
        return data.id;
      }
      const body: CreateMeetupRequest = {
        title: values.title.trim(),
        scheduledAt: values.scheduledAt.toISOString(),
        invitationDeadlineAt: computeInvitationDeadline(values.scheduledAt).toISOString(),
        searchRadiusM: values.searchRadiusM,
        placeType: values.placeType ?? '',
        inviteeIds: uniqueIds(values.inviteeIds),
      };
      const { data } = await apiClient.post<MeetupSummaryResponse>(MEETUP_PATHS.list, body);
      return data.id;
    });
  },

  changeSelectedPlace(
    meetupId: string,
    selectedPlace: ChangeMeetupSelectedPlaceRequest,
  ): Promise<MeetupDetail> {
    return call(async () => {
      const { data } = await apiClient.patch<MeetupDetailResponse>(
        MEETUP_PATHS.selectedPlace(meetupId),
        {
          provider: selectedPlace.provider,
          placeId: selectedPlace.placeId,
        },
      );
      return toDetail(data);
    });
  },

  finalizeDirect(meetupId: string): Promise<MeetupDetail> {
    return call(async () => {
      const { data } = await apiClient.post<MeetupDetailResponse>(
        MEETUP_PATHS.finalizeDirect(meetupId),
        {},
      );
      return toDetail(data);
    });
  },

  async update(original: MeetupDetail, values: MeetupFormValues): Promise<void> {
    const patch = buildUpdatePatch(original, values);
    const before = new Set(getActiveInviteeIds(original));
    const after = new Set(uniqueIds(values.inviteeIds).filter((id) => id !== original.organizerId));
    const added = [...after].filter((id) => !before.has(id));
    const removed = [...before].filter((id) => !after.has(id));

    const steps: (() => Promise<unknown>)[] = [];
    if (Object.keys(patch).length > 0) steps.push(() => apiClient.patch(MEETUP_PATHS.meetup(original.id), patch));
    if (added.length > 0) {
      const body: InviteParticipantsRequest = { inviteeIds: added };
      steps.push(() => apiClient.post(MEETUP_PATHS.invitations(original.id), body));
    }
    for (const userId of removed) steps.push(() => apiClient.delete(MEETUP_PATHS.participant(original.id, userId)));

    let done = 0;
    try {
      for (const step of steps) {
        await step();
        done += 1;
      }
    } catch (err) {
      const error = toMeetupError(err);
      throw done > 0 ? { ...error, partial: true } : error;
    }
  },

  cancel(meetupId: string): Promise<void> {
    return call(async () => {
      await apiClient.post(MEETUP_PATHS.cancel(meetupId));
    });
  },

  /** FE-07 — POST /meetups/:id/leave → MeetupDetail (mình ở trạng thái `left`; sau đó GET trả 404 với mình) */
  async leave(meetupId: string): Promise<MeetupDetail> {
    try {
      const { data } = await apiClient.post<MeetupDetailResponse>(MEETUP_PATHS.leave(meetupId));
      return toDetail(data);
    } catch (err) {
      throw toLifecycleError(err, 'leave_unavailable');
    }
  },

  /** FE-07 — POST /meetups/:id/finish → MeetupDetail (status `finished`, có finishedAt) */
  async finish(meetupId: string): Promise<MeetupDetail> {
    try {
      const { data } = await apiClient.post<MeetupDetailResponse>(MEETUP_PATHS.finish(meetupId));
      return toDetail(data);
    } catch (err) {
      throw toLifecycleError(err, 'finish_unavailable');
    }
  },

  async listInvitedMeetupDetails(myId: string): Promise<MeetupDetail[]> {
    const summaries = await meetupService.listMine();
    const candidates = summaries.filter((m) => m.organizerId !== myId && isMeetupActive(m.status));
    const results = await Promise.allSettled(candidates.map((m) => meetupService.get(m.id)));

    const details: MeetupDetail[] = [];
    let firstError: MeetupError | null = null;
    for (const result of results) {
      if (result.status === 'fulfilled') details.push(result.value);
      else if (!isMeetupGoneError(result.reason as MeetupError)) firstError ??= result.reason as MeetupError;
    }
    if (firstError && details.length === 0) throw firstError;
    return details;
  },

  async respondInvitation(meetupId: string, response: InvitationResponse): Promise<MeetupDetail | null> {
    try {
      const { data } = await apiClient.post<MeetupDetailResponse | undefined>(
        MEETUP_PATHS.respondInvitation(meetupId, response),
      );
      return data?.participants ? toDetail(data) : null;
    } catch (err) {
      throw toInvitationError(err);
    }
  },
};
