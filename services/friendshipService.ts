import { apiClient, toApiError, type ApiError } from '@/services/apiClient';
import type { OffsetPage } from '@/types/api';
import type {
  Friend,
  FriendError,
  FriendErrorCode,
  FriendRequest,
  FriendRequestDirection,
  FriendUser,
  UserSearchResult,
} from '@/types/friend';

/**
 * Service bạn bè (FE-03 ↔ BE-03). Mọi chỗ phụ thuộc contract backend nằm trong file này.
 * Contract theo `friends.controller.ts` + `friends.openapi.ts` của BE.
 *
 * GET    /friends/search?q=&offset=&limit=        → Page<FriendUserDto & { friendship: FriendshipDto | null }>
 * GET    /friends?offset=&limit=                  → Page<FriendshipListItemDto> (chỉ accepted)
 * GET    /friends/requests?direction=received|sent&offset=&limit= → Page<FriendshipListItemDto> (chỉ pending)
 * POST   /friends/requests { recipientId }        → 201 FriendshipDto (pending)
 * POST   /friends/requests/:requestId/accept      → 200 FriendshipDto
 * POST   /friends/requests/:requestId/reject      → 200 FriendshipDto
 * DELETE /friends/:friendshipId                   → 204
 * Lỗi: { statusCode, code, message }
 *
 * Lưu ý hành vi BE:
 * - Mỗi cặp người chỉ có MỘT bản ghi friendship; gửi lại dùng lại bản ghi đó (cùng id).
 * - Gửi lại khi lời mời của mình còn pending → BE trả lại bản ghi cũ (idempotent).
 * - `rejected`: chỉ người TỪ CHỐI được gửi lời mời mới; người bị từ chối nhận 409 FRIENDSHIP_RETRY_NOT_ALLOWED
 *   → FE hiện `unavailable` cho người bị từ chối, `none` cho người từ chối.
 * - `unfriended` (đã hủy kết bạn): cả hai bên gửi lại được → `none`.
 * - Hai người gửi chéo nhau / đã là bạn / `blocked` → 409 FRIENDSHIP_ALREADY_EXISTS, không tự chấp nhận.
 * - Không có API hủy lời mời đã gửi.
 * - Tài khoản bị khóa được coi như không tồn tại (404 FRIEND_USER_NOT_FOUND).
 * - `limit` tối đa 50.
 */

export const FRIEND_PATHS = {
  search: '/friends/search',
  discover: '/friends/discover',
  friends: '/friends',
  friendship: (friendshipId: string) => `/friends/${encodeURIComponent(friendshipId)}`,
  requests: '/friends/requests',
  accept: (requestId: string) => `/friends/requests/${encodeURIComponent(requestId)}/accept`,
  reject: (requestId: string) => `/friends/requests/${encodeURIComponent(requestId)}/reject`,
} as const;

export type FriendUserDto = { id: string; displayName: string; avatarUrl: string | null };
export type FriendshipStatusDto = 'pending' | 'accepted' | 'rejected' | 'unfriended' | 'blocked';
export type FriendshipDto = {
  id: string;
  userAId: string;
  userBId: string;
  requestedById: string;
  status: FriendshipStatusDto;
  requestedAt: string;
  respondedAt: string | null;
  updatedAt: string;
};
/** `user` là người còn lại; null khi tài khoản đó không còn hoạt động */
export type FriendshipListItemDto = FriendshipDto & { user: FriendUserDto | null };
export type FriendSearchItemDto = FriendUserDto & { friendship: FriendshipDto | null };
export type PageDto<T> = { items: T[]; total: number; offset: number; limit: number };

const SEARCH_LIMIT = 20;
const PAGE_LIMIT = 50;
/** Chặn vòng lặp nếu BE trả `total` sai */
const MAX_PAGES = 40;

const FRIEND_SERVER_CODES: Record<string, FriendErrorCode> = {
  SELF_FRIENDSHIP: 'self_request',
  FRIENDSHIP_ALREADY_EXISTS: 'request_exists',
  FRIENDSHIP_RETRY_NOT_ALLOWED: 'retry_not_allowed',
  FRIENDSHIP_NOT_FOUND: 'request_not_found',
  FRIENDSHIP_NOT_PENDING: 'request_not_found',
  FRIENDSHIP_RESPONSE_FORBIDDEN: 'request_not_found',
  FRIEND_USER_NOT_FOUND: 'target_not_found',
};

export function toFriendError(err: unknown, fallbackFor404?: FriendErrorCode): FriendError {
  const raw = err as FriendError | undefined;
  // Lỗi 4xx nghiệp vụ có code 'unknown' → toApiError trả object mới, không giữ serverCode/status đã chuẩn hóa ở interceptor
  const normalized = toApiError(err);
  const error: ApiError = {
    ...normalized,
    status: normalized.status ?? raw?.status,
    serverCode: normalized.serverCode ?? raw?.serverCode,
  };
  const friendCode =
    raw?.friendCode ??
    (error.serverCode ? FRIEND_SERVER_CODES[error.serverCode] : undefined) ??
    (error.status === 404 ? fallbackFor404 : undefined);
  return friendCode ? { ...error, friendCode } : error;
}

const toFriendUser = (dto: FriendUserDto): FriendUser => ({
  id: dto.id,
  name: dto.displayName,
  avatarUrl: dto.avatarUrl ?? undefined,
});

const sameId = (a: string, b: string | null) => b !== null && a.toLowerCase() === b.toLowerCase();

function toRelationship(friendship: FriendshipDto | null, myUserId: string | null): Pick<UserSearchResult, 'relationship' | 'requestId'> {
  if (!friendship) return { relationship: 'none' };
  switch (friendship.status) {
    case 'accepted':
      return { relationship: 'friend' };
    case 'pending':
      return {
        relationship: sameId(friendship.requestedById, myUserId) ? 'outgoing' : 'incoming',
        requestId: friendship.id,
      };
    case 'rejected':
      // Chỉ người từ chối được gửi lại; người bị từ chối thì không
      return { relationship: sameId(friendship.requestedById, myUserId) ? 'unavailable' : 'none' };
    case 'unfriended':
      return { relationship: 'none' };
    default:
      return { relationship: 'unavailable' };
  }
}

/** Tải hết các trang (danh sách bạn/lời mời cần đầy đủ để suy ra quan hệ) */
async function fetchAll(path: string, params: Record<string, string> = {}): Promise<FriendshipListItemDto[]> {
  const items: FriendshipListItemDto[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = await apiClient.get<PageDto<FriendshipListItemDto>>(path, {
      params: { ...params, offset: items.length, limit: PAGE_LIMIT },
    });
    items.push(...data.items);
    if (data.items.length < PAGE_LIMIT || items.length >= data.total) break;
  }
  return items;
}

const withUser = (items: FriendshipListItemDto[]) =>
  items.filter((item): item is FriendshipListItemDto & { user: FriendUserDto } => item.user !== null);

async function call<T>(request: () => Promise<T>, fallbackFor404?: FriendErrorCode): Promise<T> {
  try {
    return await request();
  } catch (err) {
    throw toFriendError(err, fallbackFor404);
  }
}

export const friendshipService = {
  /** `myUserId` để biết lời mời pending là mình gửi hay người kia gửi */
  searchPage(
    query: string,
    myUserId: string | null,
    offset = 0,
    limit = SEARCH_LIMIT,
  ): Promise<OffsetPage<UserSearchResult>> {
    return call(async () => {
      const { data } = await apiClient.get<PageDto<FriendSearchItemDto>>(FRIEND_PATHS.search, {
        params: { q: query, offset, limit },
      });
      return {
        items: data.items.map(({ friendship, ...user }) => ({
          user: toFriendUser(user),
          ...toRelationship(friendship, myUserId),
        })),
        total: data.total,
        offset: data.offset,
        limit: data.limit,
      };
    });
  },

  discoverPage(
    myUserId: string | null,
    offset = 0,
    limit = SEARCH_LIMIT,
  ): Promise<OffsetPage<UserSearchResult>> {
    return call(async () => {
      const { data } = await apiClient.get<PageDto<FriendSearchItemDto>>(FRIEND_PATHS.discover, {
        params: { offset, limit },
      });
      return {
        items: data.items.map(({ friendship, ...user }) => ({
          user: toFriendUser(user),
          ...toRelationship(friendship, myUserId),
        })),
        total: data.total,
        offset: data.offset,
        limit: data.limit,
      };
    });
  },

  async search(query: string, myUserId: string | null): Promise<UserSearchResult[]> {
    const page = await this.searchPage(query, myUserId, 0, SEARCH_LIMIT);
    return page.items;
  },

  listFriends(): Promise<Friend[]> {
    return call(async () =>
      withUser(await fetchAll(FRIEND_PATHS.friends)).map((item) => ({
        friendshipId: item.id,
        user: toFriendUser(item.user),
        since: item.respondedAt ?? item.requestedAt,
      })),
    );
  },

  listRequests(direction: FriendRequestDirection): Promise<FriendRequest[]> {
    return call(async () => {
      const items = await fetchAll(FRIEND_PATHS.requests, { direction: direction === 'incoming' ? 'received' : 'sent' });
      return withUser(items).map((item) => ({
        id: item.id,
        direction,
        user: toFriendUser(item.user),
        createdAt: item.requestedAt,
      }));
    });
  },

  sendRequest(user: FriendUser): Promise<FriendRequest> {
    return call(async () => {
      const { data } = await apiClient.post<FriendshipDto>(FRIEND_PATHS.requests, { recipientId: user.id });
      return { id: data.id, direction: 'outgoing', user, createdAt: data.requestedAt };
    }, 'target_not_found');
  },

  /** BE chỉ trả bản ghi friendship → ghép lại với thông tin người gửi đã có trong lời mời */
  acceptRequest(request: FriendRequest): Promise<Friend> {
    return call(async () => {
      const { data } = await apiClient.post<FriendshipDto>(FRIEND_PATHS.accept(request.id));
      return { friendshipId: data.id, user: request.user, since: data.respondedAt ?? data.updatedAt };
    }, 'request_not_found');
  },

  rejectRequest(requestId: string): Promise<void> {
    return call(async () => {
      await apiClient.post(FRIEND_PATHS.reject(requestId));
    }, 'request_not_found');
  },

  unfriend(friendshipId: string): Promise<void> {
    return call(async () => {
      await apiClient.delete(FRIEND_PATHS.friendship(friendshipId));
    });
  },
};
