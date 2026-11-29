import type { PreferenceLevel } from './domain';

export type { PreferenceLevel } from './domain';

/** Tag hoạt động/bối cảnh (bảng `activity_tags`). `displayName` chỉ có khi lấy từ backend. */
export type ActivityTag = {
  code: string;
  displayName?: string;
  /** `activity_tags.id` — bắt buộc khi lưu preference meetup (`MeetupPreferenceInput.activityTagId`). DEFAULT_ACTIVITY_TAGS không có. */
  id?: number;
};

/**
 * FE-02 — sở thích dài hạn trong hồ sơ (`user_preference_tags`).
 * CHỈ dùng để điền sẵn form meetup, không bao giờ ghi vào preference của meetup đã có.
 */
export type ProfilePreference = {
  tagCode: string;
  level: PreferenceLevel;
};

export type MeetupPreferenceSource = 'meetup_input' | 'profile_fallback';

/**
 * FE-09 — sở thích tạm thời của một thành viên cho MỘT meetup (`meetup_participant_preferences`).
 * Đây là nguồn chính khi xếp hạng địa điểm (BR-21).
 */
export type MeetupMemberPreference = {
  tagCode: string;
  level: PreferenceLevel;
  source: MeetupPreferenceSource;
  /** Có khi dữ liệu đến từ backend; bản prefill từ hồ sơ có thể chưa có */
  activityTagId?: number;
  displayName?: string;
};

/**
 * FE-09 — sở thích của CHÍNH MÌNH trong một meetup (`GET/PUT /meetups/:meetupId/preferences`).
 * `hasExplicitMeetupPreference = false` → mình chưa lưu lần nào; `tags` (nếu có) là bản backend lấy từ hồ sơ (`profile_fallback`).
 * FE-10 có thể dùng lại type này để hiển thị "sở thích của bạn".
 */
export type MyMeetupPreference = {
  meetupId: string;
  participantId: string;
  userId: string;
  hasExplicitMeetupPreference: boolean;
  /** FE-09 chưa có UI ngân sách — gửi lại nguyên giá trị khi lưu để không làm mất */
  budgetVnd: number | null;
  tags: MeetupMemberPreference[];
};

/** Tình trạng sở thích của mình trong meetup (hiện ở màn chi tiết) */
export type MeetupPreferenceStatus = 'set' | 'profile_default' | 'not_set';

/**
 * Tóm tắt cho màn chi tiết (`GET .../preferences/summary`).
 * CHỈ giữ số đếm + phần của mình — service bỏ tag của người khác trước khi đưa vào state
 * (FE-27: không hiển thị preference của người khác).
 */
export type MeetupPreferenceOverview = {
  me: { status: MeetupPreferenceStatus; tagCount: number } | null;
  /** null = backend không cho xem tóm tắt nhóm */
  group: { totalParticipants: number; submittedCount: number; fallbackCount: number } | null;
};

/** Trạng thái chọn trong UI: tagCode → mức. Tag không có key = chưa chọn. */
export type PreferenceSelection = Readonly<Record<string, PreferenceLevel>>;
