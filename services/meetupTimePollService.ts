import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiClient, USE_MOCK_API } from '@/services/apiClient';
import { meetupSchedulingService } from '@/services/meetupSchedulingService';
import { MEETUP_PATHS, toDetail } from '@/services/meetupService';
import type { MeetupDetailResponse } from '@/types/api';
import type { MeetupDetail } from '@/types/meetup';
import type {
  CreateTimePollInput,
  MeetupTimePoll,
  TimePollError,
  TimePollErrorCode,
} from '@/types/timePoll';
import { isTimePollError, mapServerTimePoll } from '@/utils/timePoll';

export { isTimePollError };

/**
 * FE-30 — Dịch vụ Bình chọn giờ hẹn:
 *   - Real API (`!USE_MOCK_API`): gọi endpoints 9.2 (`GET /meetups/:id`, `PUT /time-poll/votes/me`,
 *     `POST /time-poll/finalize`, `POST /preference-collection/close-early`).
 *   - Mock API (`USE_MOCK_API`): lưu cục bộ trong AsyncStorage cho luồng demo offline.
 */

const STORAGE_KEY = '@meetup_time_polls_v1';
const MOCK_LATENCY_MS = 450;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let db: Record<string, MeetupTimePoll> | null = null;
/** Dev: lần lưu giờ rảnh kế tiếp sẽ lỗi (kiểm thử trạng thái "Lưu lỗi") */
let failNextSave = false;

async function load(): Promise<Record<string, MeetupTimePoll>> {
  if (db) return db;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    db = raw ? (JSON.parse(raw) as Record<string, MeetupTimePoll>) : {};
  } catch {
    db = {};
  }
  return db;
}

async function save(next: MeetupTimePoll): Promise<MeetupTimePoll> {
  const all = await load();
  all[next.meetupId] = next;
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(all)).catch(() => undefined);
  return next;
}

const fail = (code: TimePollErrorCode): TimePollError => ({ code });

const SERVER_TIME_POLL_ERRORS: Record<string, TimePollErrorCode> = {
  MEETUP_TIME_POLL_NOT_FOUND: 'time_poll_not_found',
  MEETUP_TIME_POLL_CLOSED: 'time_poll_closed',
  MEETUP_TIME_POLL_DEADLINE_PASSED: 'time_poll_closed',
  MEETUP_TIME_POLL_OPEN: 'time_poll_not_closed',
  MEETUP_TIME_POLL_FINALIZED: 'time_poll_finalized',
  MEETUP_TIME_POLL_EXPIRED: 'time_option_past',
  MEETUP_TIME_OPTION_EXPIRED: 'time_option_past',
  MEETUP_TIME_DEADLINE_CONFLICT: 'deadline_conflict',
  MEETUP_TIME_POLL_UNAVAILABLE: 'time_poll_unavailable',
  PREFERENCE_ROUND_MISMATCH: 'round_mismatch',
  MEETUP_COLLECTION_CYCLE_MISMATCH: 'round_mismatch',
  PREFERENCE_COLLECTION_CLOSED: 'close_early_unavailable',
  PREFERENCE_CLOSE_EARLY_UNAVAILABLE: 'close_early_unavailable',
  MEETUP_NOT_EDITABLE: 'close_early_unavailable',
  MEETUP_FORBIDDEN: 'not_organizer',
};

function mapServerTimePollError(err: unknown): TimePollError {
  if (isTimePollError(err)) return err;
  const serverCode = (err as { serverCode?: string } | undefined)?.serverCode;
  if (serverCode && SERVER_TIME_POLL_ERRORS[serverCode]) {
    return fail(SERVER_TIME_POLL_ERRORS[serverCode]);
  }
  const apiCode = (err as { code?: string } | undefined)?.code;
  if (apiCode === 'offline' || apiCode === 'network' || apiCode === 'timeout') {
    return fail('network_error');
  }
  return fail('save_failed');
}

/** Đọc đồng bộ từ cache đã nạp (mock server dùng để gắn trạng thái chọn giờ vào preview link mời) */
export function peekCachedTimePoll(meetupId: string): MeetupTimePoll | null {
  return db?.[meetupId] ?? null;
}

async function fetchDetailDto(meetupId: string): Promise<MeetupDetailResponse> {
  const { data } = await apiClient.get<MeetupDetailResponse>(MEETUP_PATHS.meetup(meetupId));
  return data;
}

async function getOrThrow(meetupId: string): Promise<MeetupTimePoll> {
  const poll = (await load())[meetupId];
  if (!poll) throw fail('time_poll_not_found');
  return poll;
}

export const meetupTimePollService = {
  async get(meetupId: string): Promise<MeetupTimePoll | null> {
    if (!USE_MOCK_API) {
      const dto = await fetchDetailDto(meetupId);
      return dto.timePoll
        ? mapServerTimePoll(meetupId, dto.timePoll, {
            createdAt: dto.createdAt,
            updatedAt: dto.updatedAt,
            collectionCycle: dto.collectionCycle,
            preferenceRound: dto.preferenceRound,
          })
        : null;
    }
    await sleep(MOCK_LATENCY_MS / 2);
    return (await load())[meetupId] ?? null;
  },

  async create(meetupId: string, input: CreateTimePollInput): Promise<MeetupTimePoll> {
    if (!USE_MOCK_API) {
      const existing = await meetupTimePollService.get(meetupId);
      if (existing) return existing;
      throw fail('time_poll_unavailable');
    }
    await sleep(MOCK_LATENCY_MS);
    const now = new Date().toISOString();
    const stamp = Date.now();
    const options = [...input.options]
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
      .map((startsAt, idx) => ({ id: `opt_${stamp}_${idx}`, startsAt }));
    return save({
      meetupId,
      options,
      deadlineAt: input.deadlineAt,
      votes: Object.fromEntries(options.map((o) => [o.id, []])),
      finalizedOptionId: null,
      finalizedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  },

  /** Ghi đè toàn bộ lựa chọn của mình (mảng rỗng = bỏ chọn hết) */
  async saveAvailability(
    meetupId: string,
    userId: string,
    optionIds: string[],
    expectedCollectionCycle?: number,
  ): Promise<MeetupTimePoll> {
    if (!USE_MOCK_API) {
      try {
        await meetupSchedulingService.replaceTimePollVotes(meetupId, {
          optionIds,
          ...(expectedCollectionCycle && expectedCollectionCycle > 1
            ? { expectedCollectionCycle }
            : {}),
        });
        const fresh = await meetupTimePollService.get(meetupId);
        if (!fresh) throw fail('time_poll_not_found');
        return fresh;
      } catch (err) {
        throw mapServerTimePollError(err);
      }
    }
    await sleep(MOCK_LATENCY_MS);
    const poll = await getOrThrow(meetupId);
    if (poll.finalizedOptionId) throw fail('time_poll_finalized');
    if (new Date(poll.deadlineAt).getTime() <= Date.now()) throw fail('time_poll_closed');
    if (failNextSave) {
      failNextSave = false;
      throw fail('save_failed');
    }
    const chosen = new Set(optionIds);
    const votes = Object.fromEntries(
      poll.options.map((o) => {
        const others = (poll.votes[o.id] ?? []).filter((id) => id !== userId);
        return [o.id, chosen.has(o.id) ? [...others, userId] : others];
      }),
    );
    return save({ ...poll, votes, updatedAt: new Date().toISOString() });
  },

  async finalize(
    meetupId: string,
    optionId: string,
    options?: {
      expectedCollectionCycle?: number;
      invitationDeadlineAt?: string;
      voteDeadlineAt?: string | null;
    },
  ): Promise<{ poll: MeetupTimePoll; detail: MeetupDetail | null }> {
    if (!USE_MOCK_API) {
      try {
        const dto = await meetupSchedulingService.finalizeTimePoll(meetupId, {
          optionId,
          ...(options?.expectedCollectionCycle && options.expectedCollectionCycle > 1
            ? { expectedCollectionCycle: options.expectedCollectionCycle }
            : {}),
          ...(options?.invitationDeadlineAt !== undefined
            ? { invitationDeadlineAt: options.invitationDeadlineAt }
            : {}),
          ...(options?.voteDeadlineAt !== undefined
            ? { voteDeadlineAt: options.voteDeadlineAt }
            : {}),
        });
        const detail = toDetail(dto);
        if (!detail.timePoll) throw fail('time_poll_not_found');
        return { poll: detail.timePoll, detail };
      } catch (err) {
        throw mapServerTimePollError(err);
      }
    }
    await sleep(MOCK_LATENCY_MS);
    const poll = await getOrThrow(meetupId);
    if (poll.finalizedOptionId) throw fail('time_poll_finalized');
    if (new Date(poll.deadlineAt).getTime() > Date.now()) throw fail('time_poll_not_closed');
    const option = poll.options.find((o) => o.id === optionId);
    if (!option || new Date(option.startsAt).getTime() <= Date.now()) throw fail('time_option_past');
    const now = new Date().toISOString();
    const updated = await save({ ...poll, finalizedOptionId: optionId, finalizedAt: now, updatedAt: now });
    return { poll: updated, detail: null };
  },

  async closeEarlyAndFinalize(
    meetupId: string,
    optionId: string,
    options: {
      expectedRound: number;
      expectedCollectionCycle?: number;
      invitationDeadlineAt?: string;
      voteDeadlineAt?: string | null;
    },
  ): Promise<{ poll: MeetupTimePoll; detail: MeetupDetail | null }> {
    if (!USE_MOCK_API) {
      try {
        await meetupSchedulingService.closePreferenceCollectionEarly(meetupId, {
          expectedRound: options.expectedRound,
          optionId,
          ...(options.expectedCollectionCycle && options.expectedCollectionCycle > 1
            ? { expectedCollectionCycle: options.expectedCollectionCycle }
            : {}),
          ...(options.invitationDeadlineAt !== undefined
            ? { invitationDeadlineAt: options.invitationDeadlineAt }
            : {}),
          ...(options.voteDeadlineAt !== undefined
            ? { voteDeadlineAt: options.voteDeadlineAt }
            : {}),
        });
        const dto = await fetchDetailDto(meetupId);
        const detail = toDetail(dto);
        if (!detail.timePoll) throw fail('time_poll_not_found');
        return { poll: detail.timePoll, detail };
      } catch (err) {
        throw mapServerTimePollError(err);
      }
    }
    await sleep(MOCK_LATENCY_MS);
    const poll = await getOrThrow(meetupId);
    if (poll.finalizedOptionId) throw fail('time_poll_finalized');
    if (new Date(poll.deadlineAt).getTime() <= Date.now()) throw fail('time_poll_closed');
    const option = poll.options.find((o) => o.id === optionId);
    if (!option || new Date(option.startsAt).getTime() <= Date.now()) throw fail('time_option_past');
    const now = new Date().toISOString();
    const updated = await save({ ...poll, finalizedOptionId: optionId, finalizedAt: now, updatedAt: now });
    return { poll: updated, detail: null };
  },

  // ---- Công cụ kiểm thử prototype (chỉ dùng trong __DEV__) ----
  dev: {
    async expireNow(meetupId: string): Promise<MeetupTimePoll> {
      const poll = await getOrThrow(meetupId);
      return save({ ...poll, deadlineAt: new Date(Date.now() - 1000).toISOString(), updatedAt: new Date().toISOString() });
    },
    /** Thêm vài phiếu giả của thành viên khác */
    async addSampleVotes(meetupId: string): Promise<MeetupTimePoll> {
      const poll = await getOrThrow(meetupId);
      const stamp = Date.now();
      const votes = Object.fromEntries(
        poll.options.map((o, idx) => {
          const extra = Array.from({ length: (idx % 3) + 1 }, (_, i) => `sample_${stamp}_${idx}_${i}`);
          return [o.id, [...(poll.votes[o.id] ?? []), ...extra]];
        }),
      );
      return save({ ...poll, votes, updatedAt: new Date().toISOString() });
    },
    failNextSave() {
      failNextSave = true;
    },
  },
};
