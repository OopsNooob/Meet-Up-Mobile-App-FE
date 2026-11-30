import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { UserDto } from '@/services/authService';
import type {
  CreateMeetupRequest,
  InviteParticipantsRequest,
  MeetupDetailResponse,
  MeetupListResponse,
  MeetupParticipantResponse,
  MeetupMemberPreferenceResponse,
  MeetupPreferenceSummaryResponse,
  MeetupPreferenceTagResponse,
  MeetupStatus,
  PreferenceLevel,
  SetMeetupPreferencesRequest,
  UpdateMeetupRequest,
  CandidateSearchResponse,
  CastMeetupVoteResponse,
  FinalizeMeetupResponse,
  RecommendationRunResponse,
  AcceptMeetupInviteResponse,
  CreateMeetupInviteLinkRequest,
  FavoritePlaceResponse,
  MeetupHistoryItemResponse,
  MeetupHistoryListResponse,
  MeetupInviteLinkResponse,
  MeetupInvitePreviewResponse,
} from '@/types/api';
import { generateUuidV4 } from '@/utils/uuid';
import { PREFERENCE_LEVELS } from '@/types/domain';
import { getMockActivityTags, getMockProfilePreferenceTags } from './mockProfileServer';

type Participant = MeetupParticipantResponse;
type Row = Omit<MeetupDetailResponse, 'participants'> & { participants: Participant[] };

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq += 1)}`;
const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 3_600_000;

function participant(meetupId: string, userId: string, invitedById: string, status: Participant['status']): Participant {
  const now = Date.now();
  return {
    id: nextId('mp'),
    userId,
    invitedById,
    status,
    respondedAt: status === 'invited' ? null : iso(now - HOUR),
    joinedAt: status === 'accepted' ? iso(now - HOUR) : null,
    leftAt: null,
  };
}

function seedMeetup(id: string, organizerId: string, title: string, status: MeetupStatus, inHours: number, others: [string, Participant['status']][]): Row {
  const now = Date.now();
  return {
    id,
    organizerId,
    title,
    description: null,
    scheduledAt: iso(now + inHours * HOUR),
    invitationDeadlineAt: iso(now + inHours * HOUR - HOUR / 2),
    voteDeadlineAt: null,
    searchRadiusM: 2000,
    placeType: 'cafe',
    status,
    createdAt: iso(now - 24 * HOUR),
    updatedAt: iso(now - HOUR),
    cancelledAt: status === 'cancelled' ? iso(now - HOUR) : null,
    finishedAt: null,
    chosenRecommendationPlaceId: null,
    chosenRunId: null,
    chosenById: null,
    chosenAt: null,
    latestRecommendationRunId: null,
    participants: [
      participant(id, organizerId, organizerId, 'accepted'),
      ...others.map(([userId, s]) => participant(id, userId, organizerId, s)),
    ],
  };
}

let rows: Row[] = [
  seedMeetup('m-demo-1', 'u1', 'Cà phê cuối tuần', 'inviting', 48, [
    ['u-lan', 'accepted'],
    ['u-minh', 'invited'],
    ['u-hoa', 'declined'],
  ]),
  seedMeetup('m-demo-2', 'u-lan', 'Meetup của Lan', 'choosing', 72, [['u1', 'accepted']]),
  seedMeetup('m-demo-3', 'u1', 'Đi xem phim (đã hủy)', 'cancelled', 24, [['u-lan', 'invited']]),
  seedMeetup('m-inv-1', 'u-lan', 'Ăn tối thứ Sáu', 'inviting', 30, [['u1', 'invited'], ['u-minh', 'accepted']]),
  seedMeetup('m-inv-2', 'u-lan', 'Chạy bộ sáng (đã chốt)', 'selected', 50, [['u1', 'invited']]),
  seedMeetup('m-inv-3', 'u-lan', 'Bowling #race', 'choosing', 40, [['u1', 'invited']]),
  // FE-09: lưu sở thích → meetup bị chốt ngay lúc đó (409) để test refetch + khóa
  seedMeetup('m-pref-race', 'u-lan', 'Trà sữa #prefrace', 'choosing', 36, [['u1', 'accepted']]),
  // FE-09: đã chốt, mình đã có sở thích riêng → chỉ xem
  // FE-12: vote xong thì người tạo vừa chốt (409) để test refetch + khóa
  seedMeetup('m-vote-race', 'u-lan', 'Lẩu tối #voterace', 'choosing', 44, [['u1', 'accepted'], ['u-minh', 'accepted']]),
  seedMeetup('m-pref-locked', 'u-lan', 'Đi dạo hồ (đã chốt)', 'selected', 20, [['u1', 'accepted'], ['u-minh', 'accepted']]),
];

// ─── FE-09: sở thích tạm thời theo meetup (meetup_participant_preferences) ─────────

type StoredMeetupPreference = { tags: { activityTagId: number; level: PreferenceLevel }[]; budgetVnd: number | null; updatedAt: string };
const preferenceKey = (meetupId: string, userId: string) => `${meetupId}:${userId}`;

const meetupPreferences = new Map<string, StoredMeetupPreference>([
  [preferenceKey('m-demo-1', 'u-lan'), { tags: [{ activityTagId: 2, level: 'high' }], budgetVnd: null, updatedAt: iso(Date.now() - HOUR) }],
  [
    preferenceKey('m-pref-locked', 'u1'),
    { tags: [{ activityTagId: 5, level: 'high' }, { activityTagId: 3, level: 'avoid' }], budgetVnd: null, updatedAt: iso(Date.now() - 2 * HOUR) },
  ],
]);

function preferenceTags(userId: string, meetupId: string): { explicit: boolean; tags: MeetupPreferenceTagResponse[]; budgetVnd: number | null } {
  const catalog = getMockActivityTags();
  const stored = meetupPreferences.get(preferenceKey(meetupId, userId));
  if (stored) {
    return {
      explicit: true,
      budgetVnd: stored.budgetVnd,
      tags: stored.tags.flatMap(({ activityTagId, level }) => {
        const tag = catalog.find((c) => c.id === activityTagId);
        return tag
          ? [{ activityTagId, tagCode: tag.code, displayName: tag.displayName, level, source: 'meetup_input' as const, updatedAt: stored.updatedAt }]
          : [];
      }),
    };
  }
  // Chưa chọn riêng → backend trả sở thích hồ sơ với source profile_fallback
  return {
    explicit: false,
    budgetVnd: null,
    tags: getMockProfilePreferenceTags(userId).flatMap(({ tagCode, level }) => {
      const tag = catalog.find((c) => c.code === tagCode);
      return tag
        ? [{ activityTagId: tag.id, tagCode, displayName: tag.displayName, level, source: 'profile_fallback' as const, updatedAt: null }]
        : [];
    }),
  };
}

function isValidMeetupPreferenceBody(body: Record<string, unknown>): body is SetMeetupPreferencesRequest & Record<string, unknown> {
  const catalogIds = new Set(getMockActivityTags().map((t) => t.id));
  return (
    Array.isArray(body.preferences) &&
    body.preferences.every(
      (p: { activityTagId?: unknown; level?: unknown }) =>
        typeof p?.activityTagId === 'number' &&
        catalogIds.has(p.activityTagId) &&
        (PREFERENCE_LEVELS as readonly string[]).includes(p?.level as string),
    )
  );
}

const EDITABLE: MeetupStatus[] = ['draft', 'inviting', 'choosing'];
const CANCELLABLE: MeetupStatus[] = ['draft', 'inviting', 'choosing', 'selected'];
const RESPONDABLE: MeetupStatus[] = ['inviting', 'choosing'];

type Fail = (status: number, code: string) => unknown;

export const isMockMeetupPath = (path: string) =>
  path === '/meetups' ||
  path === '/meetups/history' ||
  /^\/meetups\/[^/]+\/invite-links(\/[^/]+)?$/.test(path) ||
  /^\/meetup-invites\/[^/]+\/(preview|accept)$/.test(path) ||
  /^\/favorites\/places(\/[^/]+)?$/.test(path) ||
  /^\/meetups\/[^/]+(\/cancel|\/participants(\/[^/]+)?|\/invitations(\/(accept|reject))?|\/preferences(\/summary)?)?$/.test(path) ||
  /^\/meetups\/[^/]+\/(recommendations\/candidates|recommendation-runs(\/[^/]+(\/(vote|finalize|impressions|feedback-events|ai-explanations))?)?)$/.test(path);

// ─── FE-12: run gợi ý + vote + chốt (mock tối thiểu, đủ cho màn Gợi ý FE2 và màn Vote) ─────────

type MockPlace = { key: string; providerPlaceId: string; name: string; address: string; rating: number; lat: number; lng: number; eta: number };
const MOCK_PLACES: MockPlace[] = [
  { key: 'mock:p1', providerPlaceId: 'mock_p1', name: 'The Coffee House - Nguyễn Huệ', address: '86 Nguyễn Huệ, Q.1', rating: 4.5, lat: 10.7745, lng: 106.7032, eta: 720 },
  { key: 'mock:p2', providerPlaceId: 'mock_p2', name: 'Highlands Coffee - Nhà thờ Đức Bà', address: '1 Công xã Paris, Q.1', rating: 4.3, lat: 10.7798, lng: 106.699, eta: 840 },
  { key: 'mock:p3', providerPlaceId: 'mock_p3', name: 'Cộng Cà Phê - Lý Tự Trọng', address: '26 Lý Tự Trọng, Q.1', rating: 4.4, lat: 10.7781, lng: 106.7017, eta: 900 },
  { key: 'mock:p4', providerPlaceId: 'mock_p4', name: 'Phúc Long - Ngô Đức Kế', address: '42 Ngô Đức Kế, Q.1', rating: 4.2, lat: 10.7735, lng: 106.7052, eta: 960 },
  { key: 'mock:p5', providerPlaceId: 'mock_p5', name: 'Katinat - Đồng Khởi', address: '91 Đồng Khởi, Q.1', rating: 4.1, lat: 10.7752, lng: 106.7036, eta: 1080 },
];

type MockRun = {
  id: string;
  meetupId: string;
  requestedAt: string;
  scheduledAtSnapshot: string;
  placeIds: string[];
  /** userId → recommendationPlaceId (một phiếu/người) */
  votes: Map<string, string>;
};
const mockRuns = new Map<string, MockRun>();

function createMockRun(row: Row): MockRun {
  const run: MockRun = {
    id: generateUuidV4(),
    meetupId: row.id,
    requestedAt: new Date().toISOString(),
    scheduledAtSnapshot: row.scheduledAt,
    placeIds: MOCK_PLACES.map(() => generateUuidV4()),
    votes: new Map(),
  };
  mockRuns.set(run.id, run);
  // Mock hành vi đề xuất: run mới tạo trở thành run hiện tại của meetup (mọi thành viên dùng chung)
  row.latestRecommendationRunId = run.id;
  return run;
}

function toRunResponse(run: MockRun, row: Row, viewerId: string): RecommendationRunResponse {
  const accepted = row.participants.filter((p) => p.status === 'accepted');
  const counts = new Map<string, number>();
  run.votes.forEach((placeId) => counts.set(placeId, (counts.get(placeId) ?? 0) + 1));
  return {
    id: run.id,
    meetupId: row.id,
    requestId: run.id,
    status: 'COMPLETED',
    requestedAt: run.requestedAt,
    scheduledAtSnapshot: run.scheduledAtSnapshot,
    openingFilter: 'OPEN_AT_SCHEDULED_TIME',
    openingEvaluatorVersion: 'mock',
    routingPreferenceRequested: 'TRAFFIC_AWARE',
    routingPreferenceEffective: 'TRAFFIC_AWARE',
    weatherPolicyRequested: 'WARN_ONLY',
    weatherPolicyEffective: 'WARN_ONLY',
    contextStatus: run.scheduledAtSnapshot === row.scheduledAt ? 'CURRENT_CONTEXT' : 'STALE_CONTEXT',
    warnings: [],
    results: MOCK_PLACES.map((place, index) => ({
      rank: index + 1,
      recommendationPlaceId: run.placeIds[index],
      voteCount: counts.get(run.placeIds[index]) ?? 0,
      avgEtaSeconds: place.eta,
      maxEtaSeconds: place.eta + 300,
      etaRangeSeconds: 600,
      scheduledOpeningStatus: 'OPEN',
      candidate: {
        canonicalCandidateKey: place.key,
        provider: 'mock',
        providerPlaceId: place.providerPlaceId,
        name: place.name,
        rating0To5: place.rating,
        userRatingCount: 500,
        formattedAddress: place.address,
        latitude: place.lat,
        longitude: place.lng,
        categories: [row.placeType],
      },
      memberEtas: accepted.map((p, i) => ({ participantId: p.userId, etaSeconds: place.eta + i * 120 })),
      viewerFeature: { participantId: viewerId, matchedTags: [], travelUtility: 0.8, preferenceUtility: 0.7, placeQualityUtility: 0.8, memberUtility: 0.77 },
      explanation: { summaryCode: 'BALANCED_ETA', facts: [], warnings: [] },
    })),
  };
}

// Meetup đã chốt sẵn để test màn Vote ở trạng thái khóa
{
  const locked = rows.find((r) => r.id === 'm-pref-locked');
  if (locked) {
    const run = createMockRun(locked);
    Object.assign(locked, { chosenRunId: run.id, chosenRecommendationPlaceId: run.placeIds[0], chosenById: 'u-lan', chosenAt: iso(Date.now() - HOUR) });
  }
}

// FE-14: meetup đã kết thúc + đã chốt địa điểm → màn Lịch sử
function seedFinished(
  id: string,
  organizerId: string,
  title: string,
  hoursAgo: number,
  others: [string, Participant['status']][],
  placeIndex: number,
) {
  const row = seedMeetup(id, organizerId, title, 'finished', -hoursAgo, others);
  const run = createMockRun(row);
  Object.assign(row, {
    finishedAt: iso(Date.now() - (hoursAgo - 3) * HOUR),
    chosenRunId: run.id,
    chosenRecommendationPlaceId: run.placeIds[placeIndex],
    chosenById: organizerId,
    chosenAt: iso(Date.now() - (hoursAgo + 2) * HOUR),
  });
  rows.push(row);
}
seedFinished('m-hist-1', 'u1', 'Cà phê sinh nhật Minh', 72, [['u-lan', 'accepted'], ['u-minh', 'accepted']], 0);
seedFinished('m-hist-2', 'u-lan', 'Họp nhóm đồ án', 240, [['u1', 'accepted']], 2);
seedFinished('m-hist-3', 'u-lan', 'Trà chiều (mình đã từ chối)', 120, [['u1', 'declined']], 1);

/** FE-18: số liệu cho màn admin (mockAdminServer) */
export function getMockMeetupStats() {
  return {
    activeMeetups: rows.filter((r) => ['draft', 'inviting', 'choosing', 'selected'].includes(r.status)).length,
    finishedMeetups: rows.filter((r) => r.status === 'finished').length,
  };
}

// ─── FE-14: địa điểm yêu thích (theo user, khóa = canonicalCandidateKey) ─────────

const favorites = new Map<string, FavoritePlaceResponse[]>([
  [
    'u1',
    [
      {
        id: generateUuidV4(),
        provider: 'mock',
        providerPlaceId: 'mock_p2',
        canonicalCandidateKey: 'mock:p2',
        placeName: MOCK_PLACES[1].name,
        createdAt: iso(Date.now() - 48 * HOUR),
      },
    ],
  ],
]);

function handleFavoriteRequest(method: string, path: string, body: Record<string, unknown>, me: UserDto, fail: Fail) {
  const list = favorites.get(me.id) ?? [];
  const rawKey = path.split('/')[3];
  const key = rawKey ? decodeURIComponent(rawKey) : undefined;
  if (!key && method === 'get') return { status: 200, data: list };
  if (!key && method === 'post') {
    const placeId = typeof body.placeId === 'string' ? body.placeId.trim() : '';
    if (!placeId) throw fail(400, 'INVALID_INPUT');
    // Idempotent: đã lưu thì trả lại bản ghi cũ, không tạo trùng
    const existing = list.find((f) => f.canonicalCandidateKey === placeId);
    if (existing) return { status: 200, data: existing };
    const place = MOCK_PLACES.find((p) => p.key === placeId);
    const created: FavoritePlaceResponse = {
      id: generateUuidV4(),
      provider: 'mock',
      providerPlaceId: place?.providerPlaceId ?? placeId,
      canonicalCandidateKey: placeId,
      placeName: place?.name ?? placeId,
      createdAt: new Date().toISOString(),
    };
    favorites.set(me.id, [created, ...list]);
    return { status: 201, data: created };
  }
  if (key && method === 'delete') {
    if (!list.some((f) => f.canonicalCandidateKey === key)) throw fail(404, 'NOT_FOUND');
    favorites.set(
      me.id,
      list.filter((f) => f.canonicalCandidateKey !== key),
    );
    return { status: 204, data: undefined };
  }
  return null;
}

// ─── FE-28: link mời meetup ─────────

type MockInviteLink = { id: string; token: string; meetupId: string; expiresAt: string; revokedAt: string | null };
const inviteLinks = new Map<string, MockInviteLink>();
const MOCK_INVITE_ORIGIN = 'https://api.meetup.dev';

function handleInviteTokenRequest(method: string, path: string, me: UserDto, fail: Fail) {
  const [, , rawToken, action] = path.split('/');
  const link = inviteLinks.get(decodeURIComponent(rawToken));
  if (!link || link.revokedAt || new Date(link.expiresAt).getTime() <= Date.now()) {
    throw fail(404, 'MEETUP_INVITE_LINK_NOT_FOUND');
  }
  const row = rows.find((r) => r.id === link.meetupId);
  if (!row) throw fail(404, 'MEETUP_INVITE_LINK_NOT_FOUND');
  if (!RESPONDABLE.includes(row.status)) throw fail(409, 'MEETUP_NOT_EDITABLE');

  if (action === 'preview' && method === 'get') {
    // Preview tối thiểu: không thành viên, không vị trí
    const data: MeetupInvitePreviewResponse = { title: row.title, scheduledAt: row.scheduledAt, expiresAt: link.expiresAt };
    return { status: 200, data };
  }
  if (action === 'accept' && method === 'post') {
    const existing = row.participants.find((p) => p.userId === me.id);
    const alreadyMember = existing?.status === 'accepted';
    const now = new Date().toISOString();
    if (existing && !alreadyMember) {
      Object.assign(existing, { status: 'accepted', respondedAt: now, joinedAt: now, leftAt: null });
    }
    if (!existing) {
      row.participants.push({ ...participant(row.id, me.id, row.organizerId, 'accepted'), respondedAt: now, joinedAt: now });
    }
    row.updatedAt = now;
    const data: AcceptMeetupInviteResponse = { meetupId: row.id, status: 'accepted', alreadyMember };
    return { status: 200, data };
  }
  return null;
}

function handleInviteLinkRequest(
  method: string,
  row: Row,
  linkId: string | undefined,
  body: Record<string, unknown>,
  fail: Fail,
) {
  if (!RESPONDABLE.includes(row.status)) throw fail(409, 'MEETUP_NOT_EDITABLE');
  if (!linkId && method === 'post') {
    const req = body as unknown as CreateMeetupInviteLinkRequest;
    const expires = new Date(req.expiresAt ?? '').getTime();
    if (!Number.isFinite(expires) || expires <= Date.now() || expires > new Date(row.scheduledAt).getTime()) {
      throw fail(400, 'MEETUP_INVITE_LINK_INVALID_EXPIRY');
    }
    if (req.revokePrevious) {
      inviteLinks.forEach((l) => {
        if (l.meetupId === row.id && !l.revokedAt) l.revokedAt = new Date().toISOString();
      });
    }
    const link: MockInviteLink = {
      id: generateUuidV4(),
      token: `inv_${generateUuidV4().replace(/-/g, '')}`,
      meetupId: row.id,
      expiresAt: new Date(expires).toISOString(),
      revokedAt: null,
    };
    inviteLinks.set(link.token, link);
    const data: MeetupInviteLinkResponse = {
      id: link.id,
      inviteUrl: `${MOCK_INVITE_ORIGIN}/meetup-invites/${link.token}`,
      expiresAt: link.expiresAt,
      revokedAt: null,
    };
    return { status: 201, data };
  }
  if (linkId && method === 'delete') {
    const link = [...inviteLinks.values()].find((l) => l.id === linkId && l.meetupId === row.id && !l.revokedAt);
    if (!link) throw fail(404, 'MEETUP_INVITE_LINK_NOT_FOUND');
    link.revokedAt = new Date().toISOString();
    return { status: 204, data: undefined };
  }
  return null;
}

const VOTABLE: MeetupStatus[] = ['inviting', 'choosing'];

function handleRecommendationRequest(
  method: string,
  row: Row,
  sub: string,
  runId: string | undefined,
  action: string | undefined,
  body: Record<string, unknown>,
  me: UserDto,
  fail: Fail,
): { status: number; data: unknown } | null {
  const mine = row.participants.find((p) => p.userId === me.id);
  if (!mine || mine.status !== 'accepted') throw fail(403, 'MEETUP_FORBIDDEN');

  if (sub === 'recommendations' && runId === 'candidates' && method === 'post') {
    const data: CandidateSearchResponse = {
      meetupId: row.id,
      placeType: row.placeType,
      searchedAround: { latitude: 10.7769, longitude: 106.7009 },
      candidates: MOCK_PLACES.map((p) => ({
        providerPlaceId: p.providerPlaceId, name: p.name, categories: [row.placeType], latitude: p.lat, longitude: p.lng,
        formattedAddress: p.address, rating: p.rating, openingHours: { openNow: true },
      })),
    };
    return { status: 200, data };
  }
  if (sub !== 'recommendation-runs') return null;

  if (!runId && method === 'post') return { status: 201, data: toRunResponse(createMockRun(row), row, me.id) };

  const run = runId ? mockRuns.get(runId) : undefined;
  if (!run || run.meetupId !== row.id) throw fail(404, 'RECOMMENDATION_RUN_NOT_FOUND');

  if (!action && method === 'get') return { status: 200, data: toRunResponse(run, row, me.id) };
  if ((action === 'impressions' || action === 'feedback-events') && method === 'post') {
    return { status: 201, data: { eventId: String(body.eventId ?? generateUuidV4()), idempotent: false } };
  }
  if (action === 'ai-explanations' && method === 'get') return { status: 200, data: { runId: run.id, items: [] } };

  const assertOpen = () => {
    if (row.status === 'cancelled') throw fail(409, 'MEETUP_CANCELLED');
    if (!VOTABLE.includes(row.status)) throw fail(409, 'MEETUP_FINALIZED');
  };
  const voteCountOf = (placeId: string) => [...run.votes.values()].filter((v) => v === placeId).length;

  if (action === 'vote' && method === 'put') {
    // #voterace: vừa bấm vote thì người tạo chốt → 409, màn hình phải refetch và khóa
    if (row.title.includes('#voterace') && row.status !== 'selected') {
      Object.assign(row, { status: 'selected', chosenRunId: run.id, chosenRecommendationPlaceId: run.placeIds[0], chosenById: row.organizerId, chosenAt: new Date().toISOString() });
      row.updatedAt = new Date().toISOString();
      throw fail(409, 'MEETUP_FINALIZED');
    }
    assertOpen();
    if (row.voteDeadlineAt && new Date(row.voteDeadlineAt).getTime() <= Date.now()) throw fail(409, 'VOTE_DEADLINE_PASSED');
    const placeId = String(body.recommendationPlaceId ?? '');
    const index = run.placeIds.indexOf(placeId);
    if (index < 0) throw fail(400, 'VALIDATION_ERROR');
    const previous = run.votes.get(me.id);
    run.votes.set(me.id, placeId);
    const data: CastMeetupVoteResponse = {
      meetupId: row.id, runId: run.id, recommendationPlaceId: placeId,
      canonicalCandidateKey: MOCK_PLACES[index].key, voteCount: voteCountOf(placeId), changed: !!previous && previous !== placeId,
    };
    return { status: 200, data };
  }

  if (action === 'finalize' && method === 'post') {
    if (row.organizerId !== me.id) throw fail(403, 'NOT_MEETUP_ORGANIZER');
    assertOpen();
    const requested = typeof body.recommendationPlaceId === 'string' ? body.recommendationPlaceId : undefined;
    const placeId = requested ?? [...run.placeIds].sort((a, b) => voteCountOf(b) - voteCountOf(a))[0];
    const index = run.placeIds.indexOf(placeId);
    if (index < 0) throw fail(400, 'VALIDATION_ERROR');
    const chosenAt = new Date().toISOString();
    Object.assign(row, { status: 'selected', chosenRunId: run.id, chosenRecommendationPlaceId: placeId, chosenById: me.id, chosenAt });
    row.updatedAt = new Date().toISOString();
    const data: FinalizeMeetupResponse = {
      meetupId: row.id, runId: run.id, recommendationPlaceId: placeId,
      canonicalCandidateKey: MOCK_PLACES[index].key, chosenById: me.id, chosenAt, voteCount: voteCountOf(placeId),
    };
    return { status: 200, data };
  }
  return null;
}

const toSummary = ({ participants: _p, ...row }: Row) => row;

export function handleMeetupRequest(
  method: string,
  path: string,
  body: Record<string, unknown>,
  me: UserDto,
  config: InternalAxiosRequestConfig,
  fail: Fail,
): { status: number; data: unknown } | null {
  const isMember = (row: Row) => row.participants.some((p) => p.userId === me.id && p.status !== 'removed');
  const touch = (row: Row) => (row.updatedAt = new Date().toISOString());

  if (path.startsWith('/favorites/')) return handleFavoriteRequest(method, path, body, me, fail);
  if (path.startsWith('/meetup-invites/')) return handleInviteTokenRequest(method, path, me, fail);

  if (path === '/meetups/history') {
    if (method !== 'get') return null;
    const params = (config.params ?? {}) as { offset?: number; limit?: number };
    const offset = Number(params.offset ?? 0);
    const limit = Number(params.limit ?? 20);
    const finished = rows
      .filter(
        (r) =>
          r.status === 'finished' &&
          r.chosenRunId &&
          r.participants.some((p) => p.userId === me.id && p.status === 'accepted'),
      )
      .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime());
    const items: MeetupHistoryItemResponse[] = finished.map((r) => {
      const run = mockRuns.get(r.chosenRunId as string);
      const index = Math.max(0, run?.placeIds.indexOf(r.chosenRecommendationPlaceId ?? '') ?? 0);
      const place = MOCK_PLACES[index];
      return {
        meetupId: r.id,
        title: r.title,
        description: r.description ?? null,
        scheduledAt: r.scheduledAt,
        finishedAt: r.finishedAt ?? r.scheduledAt,
        selectedPlace: {
          recommendationPlaceId: r.chosenRecommendationPlaceId ?? '',
          canonicalCandidateKey: place.key,
          provider: 'mock',
          providerPlaceId: place.providerPlaceId,
          name: place.name,
        },
      };
    });
    const data: MeetupHistoryListResponse = { items: items.slice(offset, offset + limit), total: items.length, offset, limit };
    return { status: 200, data };
  }

  if (path === '/meetups') {
    if (method === 'get') {
      const params = (config.params ?? {}) as { offset?: number; limit?: number };
      const mine = rows.filter((r) => r.organizerId === me.id || isMember(r));
      const offset = Number(params.offset ?? 0);
      const limit = Number(params.limit ?? 20);
      const data: MeetupListResponse = { items: mine.slice(offset, offset + limit).map(toSummary), total: mine.length, offset, limit };
      return { status: 200, data };
    }
    if (method === 'post') {
      const req = body as unknown as CreateMeetupRequest;
      if (req.title?.includes('#offline')) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
      if (req.title?.includes('#500')) throw fail(500, 'INTERNAL_SERVER_ERROR');
      if (!req.title?.trim() || !req.placeType || !(req.searchRadiusM > 0)) throw fail(400, 'VALIDATION_ERROR');
      if (new Date(req.scheduledAt).getTime() <= Date.now()) throw fail(400, 'SCHEDULED_AT_IN_PAST');
      const id = nextId('m');
      const now = new Date().toISOString();
      const row: Row = {
        id,
        organizerId: me.id,
        title: req.title.trim(),
        description: req.description ?? null,
        scheduledAt: req.scheduledAt,
        invitationDeadlineAt: req.invitationDeadlineAt,
        voteDeadlineAt: req.voteDeadlineAt ?? null,
        searchRadiusM: req.searchRadiusM,
        placeType: req.placeType,
        status: 'inviting',
        createdAt: now,
        updatedAt: now,
        cancelledAt: null,
        finishedAt: null,
        chosenRecommendationPlaceId: null,
        chosenRunId: null,
        chosenById: null,
        chosenAt: null,
    latestRecommendationRunId: null,
        participants: [
          participant(id, me.id, me.id, 'accepted'),
          ...[...new Set(req.inviteeIds ?? [])].filter((u) => u !== me.id).map((u) => participant(id, u, me.id, 'invited')),
        ],
      };
      rows = [...rows, row];
      return { status: 201, data: toSummary(row) };
    }
    return null;
  }

  const [, , meetupId, sub, targetUserId, action] = path.split('/').map(decodeURIComponent);
  const row = rows.find((r) => r.id === meetupId);
  if (!row) throw fail(404, 'MEETUP_NOT_FOUND');
  if (!isMember(row) && row.organizerId !== me.id) throw fail(403, 'NOT_MEETUP_MEMBER');

  if (!sub && method === 'get') return { status: 200, data: row satisfies MeetupDetailResponse };

  if (sub === 'invitations' && (targetUserId === 'accept' || targetUserId === 'reject') && method === 'post') {
    const mine = row.participants.find((p) => p.userId === me.id);
    if (!mine || row.organizerId === me.id) throw fail(403, 'MEETUP_FORBIDDEN');
    if (row.title.includes('#race')) {
      row.status = 'selected';
      touch(row);
      throw fail(409, 'MEETUP_FINALIZED');
    }
    if (row.status === 'cancelled') throw fail(409, 'MEETUP_CANCELLED');
    if (!RESPONDABLE.includes(row.status)) throw fail(409, 'MEETUP_FINALIZED');
    if (new Date(row.invitationDeadlineAt).getTime() <= Date.now()) throw fail(409, 'INVITATION_DEADLINE_PASSED');
    if (mine.status !== 'invited') throw fail(409, 'INVITATION_NOT_PENDING');
    const now = new Date().toISOString();
    Object.assign(mine, targetUserId === 'accept' ? { status: 'accepted', respondedAt: now, joinedAt: now } : { status: 'declined', respondedAt: now });
    touch(row);
    return { status: 200, data: row satisfies MeetupDetailResponse };
  }

  if (sub === 'recommendations' || sub === 'recommendation-runs') {
    return handleRecommendationRequest(method, row, sub, targetUserId, action, body, me, fail);
  }

  if (sub === 'preferences') {
    const mine = row.participants.find((p) => p.userId === me.id);
    if (!mine || mine.status !== 'accepted') throw fail(403, 'MEETUP_FORBIDDEN');

    if (targetUserId === 'summary' && method === 'get') {
      const accepted = row.participants.filter((p) => p.status === 'accepted');
      const participants = accepted.map((p) => {
        const { explicit, tags, budgetVnd } = preferenceTags(p.userId, row.id);
        return {
          participantId: p.id,
          userId: p.userId,
          budgetVnd,
          status: p.status,
          hasExplicitMeetupPreference: explicit,
          source: explicit ? ('meetup_input' as const) : ('profile_fallback' as const),
          tags,
        };
      });
      const submittedCount = participants.filter((p) => p.hasExplicitMeetupPreference).length;
      const data: MeetupPreferenceSummaryResponse = {
        meetupId: row.id,
        totalParticipants: participants.length,
        submittedCount,
        fallbackCount: participants.length - submittedCount,
        participants,
      };
      return { status: 200, data };
    }

    if (targetUserId) return null;
    const respond = (): MeetupMemberPreferenceResponse => {
      const { explicit, tags, budgetVnd } = preferenceTags(me.id, row.id);
      return { meetupId: row.id, participantId: mine.id, userId: me.id, budgetVnd, hasExplicitMeetupPreference: explicit, tags };
    };

    if (method === 'get') return { status: 200, data: respond() };

    if (method === 'put') {
      if (row.title.includes('#prefrace') && row.status !== 'selected') {
        row.status = 'selected';
        touch(row);
        throw fail(409, 'MEETUP_FINALIZED');
      }
      if (row.status === 'cancelled') throw fail(409, 'MEETUP_CANCELLED');
      if (!EDITABLE.includes(row.status)) throw fail(409, 'MEETUP_FINALIZED');
      if (!isValidMeetupPreferenceBody(body)) throw fail(400, 'VALIDATION_ERROR');
      const byTag = new Map(body.preferences.map((p) => [p.activityTagId, p.level]));
      meetupPreferences.set(preferenceKey(row.id, me.id), {
        tags: [...byTag].map(([activityTagId, level]) => ({ activityTagId, level })),
        budgetVnd: typeof body.budgetVnd === 'number' ? body.budgetVnd : null,
        updatedAt: new Date().toISOString(),
      });
      return { status: 200, data: respond() };
    }
    return null;
  }

  if (row.organizerId !== me.id) {
    throw fail(403, sub === 'invite-links' ? 'MEETUP_INVITE_LINK_FORBIDDEN' : 'NOT_MEETUP_ORGANIZER');
  }

  if (sub === 'invite-links') return handleInviteLinkRequest(method, row, targetUserId, body, fail);

  if (sub === 'cancel' && method === 'post') {
    if (!CANCELLABLE.includes(row.status)) throw fail(409, 'MEETUP_NOT_EDITABLE');
    row.status = 'cancelled';
    row.cancelledAt = new Date().toISOString();
    touch(row);
    return { status: 200, data: row };
  }

  if (!EDITABLE.includes(row.status)) throw fail(409, 'MEETUP_NOT_EDITABLE');

  if (!sub && method === 'patch') {
    const req = body as UpdateMeetupRequest;
    if (req.scheduledAt && new Date(req.scheduledAt).getTime() <= Date.now()) throw fail(400, 'SCHEDULED_AT_IN_PAST');
    Object.assign(row, Object.fromEntries(Object.entries(req).filter(([, v]) => v !== undefined)));
    touch(row);
    return { status: 200, data: row };
  }

  if ((sub === 'invitations' || sub === 'participants') && !targetUserId && method === 'post') {
    const req = body as unknown as InviteParticipantsRequest;
    for (const userId of new Set(req.inviteeIds ?? [])) {
      if (userId === me.id) continue;
      const existing = row.participants.find((p) => p.userId === userId);
      if (existing) Object.assign(existing, { status: 'invited', respondedAt: null, joinedAt: null, leftAt: null });
      else row.participants.push(participant(row.id, userId, me.id, 'invited'));
    }
    touch(row);
    return { status: 200, data: row };
  }

  if (sub === 'participants' && targetUserId && method === 'delete') {
    const existing = row.participants.find((p) => p.userId === targetUserId);
    if (!existing || targetUserId === me.id) throw fail(404, 'PARTICIPANT_NOT_FOUND');
    existing.status = 'removed';
    existing.leftAt = new Date().toISOString();
    touch(row);
    return { status: 204, data: undefined };
  }

  return null;
}
