import type { MeetupTravelMode } from './api';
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
  /** Mức chi tối đa của riêng mình (VND). null = không đặt */
  budgetVnd: number | null;
  /** Ngưỡng thời gian di chuyển tối đa một chiều (giây, 1..10800). null = không giới hạn */
  maxTravelSeconds: number | null;
  /** Phương tiện di chuyển cá nhân. null = chưa chọn (engine mặc định xe máy) */
  travelMode: MeetupTravelMode | null;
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
  /** null = backend không cho xem tóm tắt nhóm. BE PR #19 bỏ `submittedCount`/`fallbackCount` (privacy) → chỉ còn tổng số người. */
  group: { totalParticipants: number } | null;
};

/** Trạng thái chọn trong UI: tagCode → mức. Tag không có key = chưa chọn. */
export type PreferenceSelection = Readonly<Record<string, PreferenceLevel>>;

/**
 * FE-09 — bản nháp AI (`POST /meetups/:id/preferences/suggest`, schemaVersion 2).
 * Server giữ phiên (suggestionId + revision, hết hạn sau ~15 phút); app không gửi lịch sử hội thoại.
 * - `clarification`: AI hỏi thêm (`replyText`) → người dùng trả lời tiếp trong cùng phiên.
 * - `proposal`: đã đủ thông tin → điền vào form, người dùng xem/sửa rồi tự bấm Lưu (không tự lưu).
 * - `manual_fallback`: AI tắt / lỗi / quá lượt → phiên kết thúc, chọn thủ công.
 */
export type PreferenceDraftMode = 'clarification' | 'proposal' | 'manual_fallback';
export type PreferenceDraftClarification =
  | 'none'
  | 'activity'
  | 'budget'
  | 'budget_scope'
  | 'travel_limit'
  | 'travel_mode'
  | 'unsupported';

export type PreferenceDraft = {
  suggestionId: string;
  revision: number;
  mode: PreferenceDraftMode;
  replyText: string;
  clarification: PreferenceDraftClarification;
  /** Lựa chọn đầy đủ sẽ lưu. [] = giữ mặc định từ hồ sơ */
  preferences: { activityTagId: number; level: PreferenceLevel }[];
  budgetVnd: number | null;
  /** keep = không đổi ngân sách đang có */
  budgetAction: 'keep' | 'set' | 'clear';
  maxTravelSeconds: number | null;
  travelLimitAction: 'keep' | 'set' | 'clear';
  travelMode: MeetupTravelMode | null;
  travelModeAction: 'keep' | 'set' | 'clear';
  /** Có khi `mode = 'manual_fallback'`: disabled, rate_limited, turn_limit, unsupported_constraint, … */
  fallbackReason?: string;
  /** Catalog tag server dùng cho bản nháp — để đổi activityTagId → tagCode */
  availableTags: ActivityTag[];
};

/** Liên kết bản nháp AI gửi kèm PUT khi lưu (BE dùng để kiểm tra bản nháp còn hợp lệ + đo lường) */
export type PreferenceDraftLink = { suggestionId: string; revision: number };
