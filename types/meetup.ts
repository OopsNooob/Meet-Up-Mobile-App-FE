import type { ApiError } from '@/services/apiClient';
import type { MeetupPlaceSelectionMode } from '@/types/api';
import type { MeetupMemberStatus, MeetupStatus } from '@/types/domain';
import type { FriendUser } from '@/types/friend';
import type { MeetupScheduleMode, MeetupTimePoll } from '@/types/timePoll';

export type { MeetupMemberStatus, MeetupPlaceSelectionMode, MeetupStatus };

export interface MeetupSelectedPlaceFormValue {
  provider: 'GOOGLE_PLACES';
  placeId: string;
  name?: string;
  formattedAddress?: string | null;
  googleMapsUri?: string | null;
  rating?: number | null;
  userRatingCount?: number | null;
}

export interface Meetup {
  id: string;
  organizerId: string;
  title: string;
  description: string | null;
  scheduledAt: string | null;
  invitationDeadlineAt: string;
  voteDeadlineAt: string | null;
  searchRadiusM: number | null;
  placeType: string | null;
  placeSelectionMode: MeetupPlaceSelectionMode;
  selectedPlace: { provider: string; placeId: string; name?: string } | null;
  status: MeetupStatus;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  finishedAt: string | null;
  /** FE-12: run + địa điểm đã chốt (null khi chưa chốt) */
  chosenRunId: string | null;
  chosenRecommendationPlaceId: string | null;
  chosenAt: string | null;
  /** Run gợi ý đang hiệu lực — BE PR #19 trả `activeRecommendationRunId` (fallback `latestRecommendationRunId` của mock/BE cũ) */
  latestRunId: string | null;
  /** BE PR #19 — lịch & chu kỳ thu thập sở thích (vắng khi mock/BE cũ) */
  scheduleStatus?: 'PENDING';
  scheduleRevision?: number;
  collectionCycle?: number;
  preferenceCollectionStatus?: 'COLLECTING' | 'LOCKED';
  preferenceRound?: number;
  preferenceDeadlineAt?: string;
  preferenceClosedAt?: string;
  preferenceDeadlinePassed?: boolean;
}

export interface MeetupMember {
  participantId: string;
  userId: string;
  invitedById: string;
  status: MeetupMemberStatus;
  respondedAt: string | null;
}

export interface MeetupDetail extends Meetup {
  members: MeetupMember[];
  /** BE 9.2: bình chọn giờ hẹn (null khi meetup hẹn giờ cố định) */
  timePoll?: MeetupTimePoll | null;
}

export interface MeetupMemberView {
  member: MeetupMember;
  user: FriendUser;
  isMe: boolean;
  isOrganizer: boolean;
}

export type InvitationResponse = 'accept' | 'reject';

export type InvitationBlockReason = 'cancelled' | 'selected' | 'finished' | 'expired' | 'not_open';

export interface MeetupFormValues {
  title: string;
  scheduledAt: Date;
  placeSelectionMode?: MeetupPlaceSelectionMode;
  selectedPlace?: MeetupSelectedPlaceFormValue | null;
  placeType: string | null;
  searchRadiusM: number;
  inviteeIds: string[];
  /** FE-30 (chỉ khi tạo): 'fixed' = hẹn ngay một giờ, 'poll' = bình chọn giờ rảnh */
  scheduleMode?: MeetupScheduleMode;
  /** FE-30: các khung giờ đưa ra bình chọn (≥ 2) */
  timeOptions?: Date[];
  /** FE-30: hạn bình chọn giờ — trước khung giờ sớm nhất */
  timePollDeadline?: Date;
}

export const MEETUP_ERROR_CODES = [
  'meetup_not_found',
  'not_organizer',
  'not_editable',
  'invalid_schedule',
  'invitee_not_friend',
  'not_member',
  'invitation_closed',
  'vote_closed',
  /** FE-07: rời meetup bị từ chối — meetup đã chốt/hủy/kết thúc, hoặc mình không còn là thành viên đã tham gia */
  'leave_unavailable',
  /** FE-07: kết thúc meetup bị từ chối — chưa chốt địa điểm hoặc chưa đến giờ hẹn */
  'finish_unavailable',
  /** FE-09: bản nháp AI hết hạn / đã dùng / sở thích vừa đổi ở nơi khác → bắt đầu bản nháp mới */
  'draft_expired',
  /** FE-09: BE tạm không xác nhận được bản nháp AI (503) → vẫn lưu thủ công được */
  'draft_unavailable',
  /** BE 9.2: cờ MEETUP_TIME_POLL_CREATION_ENABLED trên máy chủ đang tắt */
  'time_poll_unavailable',
  /** BE PR #23: Place Directory & DIRECT meetup errors */
  'place_not_found',
  'place_lookup_unavailable',
  'mode_mismatch',
] as const;
export type MeetupErrorCode = (typeof MEETUP_ERROR_CODES)[number];

/** FE-12 — một địa điểm trong run gợi ý, dưới góc nhìn vote */
export interface VoteOption {
  recommendationPlaceId: string;
  canonicalCandidateKey: string;
  rank: number;
  name: string;
  address: string | null;
  rating: number | null;
  avgEtaSeconds: number;
  maxEtaSeconds: number;
  voteCount: number;
}

export interface VoteBoard {
  meetupId: string;
  runId: string;
  /** STALE_CONTEXT = giờ gặp đã đổi sau khi chạy gợi ý → không nên vote trên run này */
  stale: boolean;
  options: VoteOption[];
  /** Một phiếu/người → tổng phiếu = số người đã vote */
  totalVotes: number;
  myVoteRecommendationPlaceId?: string | null;
  /** Run có địa điểm nhưng BE không trả recommendationPlaceId → chưa vote được */
  missingVoteIds: boolean;
}

export type VoteLockReason = 'selected' | 'cancelled' | 'finished' | 'not_open' | 'not_accepted' | 'deadline_passed';

export type MeetupError = ApiError & {
  meetupCode?: MeetupErrorCode;
  partial?: boolean;
};
