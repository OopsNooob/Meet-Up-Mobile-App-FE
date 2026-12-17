import { toMeetupError } from '@/services/meetupService';
import { recommendationService } from '@/services/recommendationService';
import type { RecommendationRunResponse } from '@/types/api';
import type { MeetupError, VoteBoard, VoteOption } from '@/types/meetup';

/**
 * FE-12 — vote và chốt địa điểm. Dùng lại HTTP của FE2 (`recommendationService`), contract:
 * docs/12_huong_dan_tich_hop_api_fe1.md STT 48–49.
 *
 * PUT  /meetups/:id/recommendation-runs/:runId/vote      { recommendationPlaceId } → CastMeetupVoteResponse
 *      Một phiếu/người: gọi lại với địa điểm khác = đổi phiếu (`changed: true`).
 * POST /meetups/:id/recommendation-runs/:runId/finalize  { recommendationPlaceId } → FinalizeMeetupResponse (chỉ người tạo)
 * GET  /meetups/:id/recommendation-runs/:runId           → số phiếu từng địa điểm (`results[].voteCount`)
 *
 * TODO BE: chưa có API "phiếu của tôi" và "run hiện tại của meetup" — xem hooks/useMeetupVote.ts.
 */

/**
 * - 409 (đã chốt/hủy/hết hạn vote) → `vote_closed`: màn hình refetch rồi khóa
 * - 403 khi vote → `not_member`; khi chốt → `not_organizer`
 */
export function toVoteError(err: unknown, action: 'vote' | 'finalize'): MeetupError {
  const error = toMeetupError(err);
  if (error.meetupCode === 'meetup_not_found') return error;
  if (error.status === 409 || error.meetupCode === 'not_editable') return { ...error, meetupCode: 'vote_closed' };
  if (error.status === 403 || error.code === 'forbidden') {
    return { ...error, meetupCode: action === 'finalize' ? 'not_organizer' : 'not_member' };
  }
  return error;
}

function toBoard(run: RecommendationRunResponse): VoteBoard {
  const options: VoteOption[] = run.results
    // Chỉ địa điểm có recommendationPlaceId mới vote được
    .filter((r) => !!r.recommendationPlaceId)
    .map((r) => ({
      recommendationPlaceId: r.recommendationPlaceId as string,
      canonicalCandidateKey: r.candidate.canonicalCandidateKey,
      rank: r.rank,
      name: r.candidate.name,
      address: r.candidate.formattedAddress ?? null,
      rating: r.candidate.rating0To5 ?? null,
      avgEtaSeconds: r.avgEtaSeconds,
      maxEtaSeconds: r.maxEtaSeconds,
      voteCount: typeof r.voteCount === 'number' ? r.voteCount : 0,
    }))
    .sort((a, b) => a.rank - b.rank);
  return {
    meetupId: run.meetupId,
    runId: run.id,
    stale: run.contextStatus === 'STALE_CONTEXT',
    options,
    totalVotes: options.reduce((sum, o) => sum + o.voteCount, 0),
    ...(run.myVoteRecommendationPlaceId !== undefined
      ? { myVoteRecommendationPlaceId: run.myVoteRecommendationPlaceId }
      : {}),
    missingVoteIds: run.results.length > 0 && options.length === 0,
  };
}

export const meetupVoteService = {
  async getBoard(meetupId: string, runId: string): Promise<VoteBoard> {
    try {
      return toBoard(await recommendationService.getRun(meetupId, runId));
    } catch (err) {
      throw toMeetupError(err);
    }
  },

  async castVote(meetupId: string, runId: string, recommendationPlaceId: string) {
    try {
      return await recommendationService.castVote(meetupId, runId, recommendationPlaceId);
    } catch (err) {
      throw toVoteError(err, 'vote');
    }
  },

  async finalize(meetupId: string, runId: string, recommendationPlaceId: string) {
    try {
      return await recommendationService.finalizeMeetup(meetupId, runId, recommendationPlaceId);
    } catch (err) {
      throw toVoteError(err, 'finalize');
    }
  },
};
