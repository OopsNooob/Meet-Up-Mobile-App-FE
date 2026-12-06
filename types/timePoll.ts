/**
 * FE-30 — Chọn giờ hẹn & bình chọn giờ rảnh.
 * Contract đề xuất cho "Mở rộng BE - Mục 1". Hiện chạy bằng dữ liệu mẫu (services/meetupTimePollService.ts).
 */

/** Cách chọn giờ khi tạo meetup */
export type MeetupScheduleMode = 'fixed' | 'poll';

export interface TimePollOption {
  id: string;
  startsAt: string;
}

export interface MeetupTimePoll {
  meetupId: string;
  options: TimePollOption[];
  /** Hạn bình chọn giờ — luôn trước khung giờ sớm nhất */
  deadlineAt: string;
  /** optionId → danh sách userId đã đánh dấu đi được */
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

export type TimePollErrorCode =
  | 'time_poll_not_found'
  | 'time_poll_closed'
  | 'time_poll_not_closed'
  | 'time_poll_finalized'
  | 'time_option_past'
  | 'not_organizer'
  | 'save_failed';

export interface TimePollError {
  code: TimePollErrorCode;
}

export interface CreateTimePollInput {
  options: string[];
  deadlineAt: string;
}
