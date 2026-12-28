import type { MeetupTimePollStatus } from '@/types/api';

/**
 * FE-30 — Chọn giờ hẹn & bình chọn giờ rảnh (Mục 9.2 Backend & hỗ trợ prototype fallback).
 */

/** Cách chọn giờ khi tạo meetup */
export type MeetupScheduleMode = 'fixed' | 'poll';

export interface TimePollOption {
  id: string;
  startsAt: string;
}

export interface MeetupTimePoll {
  id?: string;
  meetupId: string;
  options: TimePollOption[];
  /** Hạn bình chọn giờ — luôn trước khung giờ sớm nhất */
  deadlineAt: string;
  status?: MeetupTimePollStatus;
  /** Dữ liệu server (GET /meetups/:id): lựa chọn hiện tại của chính mình */
  myOptionIds?: string[];
  /** Số phiếu theo optionId (server chỉ trả cho host) */
  voteCounts?: Record<string, number>;
  /** Có được xem số phiếu từng khung giờ hay không */
  hasVoteCounts?: boolean;
  /** true = dữ liệu thật từ Backend; false/undefined = prototype AsyncStorage */
  isServerBacked?: boolean;
  collectionCycle?: number;
  preferenceRound?: number;
  /** optionId → danh sách userId đã đánh dấu đi được (chế độ mock) */
  votes: Record<string, string[]>;
  finalizedOptionId: string | null;
  finalizedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * - voting: còn hạn, thành viên đánh dấu giờ rảnh
 * - awaiting_host: hết hạn, chờ host chốt giờ
 * - finalized: đã chốt giờ → mở Tìm địa điểm
 */
export type TimePollPhase = 'voting' | 'awaiting_host' | 'finalized';

export const TIME_POLL_ERROR_CODES = [
  'time_poll_not_found',
  'time_poll_closed',
  'time_poll_not_closed',
  'time_poll_finalized',
  'time_option_past',
  'deadline_conflict',
  'time_poll_unavailable',
  'not_organizer',
  'round_mismatch',
  'close_early_unavailable',
  'network_error',
  'save_failed',
] as const;

export type TimePollErrorCode = (typeof TIME_POLL_ERROR_CODES)[number];

export interface TimePollError {
  code: TimePollErrorCode;
}

export interface CreateTimePollInput {
  options: string[];
  deadlineAt: string;
}
