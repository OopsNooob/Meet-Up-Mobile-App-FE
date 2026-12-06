import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  CreateTimePollInput,
  MeetupTimePoll,
  TimePollError,
  TimePollErrorCode,
} from '@/types/timePoll';

/**
 * FE-30 — MOCK bình chọn giờ hẹn. BE "Mục 1 Chọn giờ hẹn" chưa có API nên dữ liệu lưu cục bộ (AsyncStorage)
 * và giả lập độ trễ mạng. Khi BE bàn giao: giữ nguyên chữ ký hàm, thay thân hàm bằng apiClient.
 *
 * Endpoint đề xuất:
 *   GET  /meetups/:id/time-poll                     → MeetupTimePoll | 404
 *   POST /meetups/:id/time-poll                     { options, deadlineAt }
 *   PUT  /meetups/:id/time-poll/availability        { optionIds }   (409 TIME_POLL_CLOSED sau hạn)
 *   POST /meetups/:id/time-poll/finalize            { optionId }    (chỉ host, sau hạn, giờ tương lai)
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

/** Đọc đồng bộ từ cache đã nạp (mock server dùng để gắn trạng thái chọn giờ vào preview link mời) */
export function peekCachedTimePoll(meetupId: string): MeetupTimePoll | null {
  return db?.[meetupId] ?? null;
}

export function isTimePollError(err: unknown): err is TimePollError {
  return typeof err === 'object' && err !== null && typeof (err as TimePollError).code === 'string';
}

async function getOrThrow(meetupId: string): Promise<MeetupTimePoll> {
  const poll = (await load())[meetupId];
  if (!poll) throw fail('time_poll_not_found');
  return poll;
}

export const meetupTimePollService = {
  async get(meetupId: string): Promise<MeetupTimePoll | null> {
    await sleep(MOCK_LATENCY_MS / 2);
    return (await load())[meetupId] ?? null;
  },

  async create(meetupId: string, input: CreateTimePollInput): Promise<MeetupTimePoll> {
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
  async saveAvailability(meetupId: string, userId: string, optionIds: string[]): Promise<MeetupTimePoll> {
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

  async finalize(meetupId: string, optionId: string): Promise<MeetupTimePoll> {
    await sleep(MOCK_LATENCY_MS);
    const poll = await getOrThrow(meetupId);
    if (poll.finalizedOptionId) throw fail('time_poll_finalized');
    if (new Date(poll.deadlineAt).getTime() > Date.now()) throw fail('time_poll_not_closed');
    const option = poll.options.find((o) => o.id === optionId);
    if (!option || new Date(option.startsAt).getTime() <= Date.now()) throw fail('time_option_past');
    const now = new Date().toISOString();
    return save({ ...poll, finalizedOptionId: optionId, finalizedAt: now, updatedAt: now });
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
