import { create } from 'zustand';
import type { ApiError } from '@/services/apiClient';
import {
  audienceToVisibility,
  mapMomentCommentDtoToUi,
  mapMomentPostResponseToUi,
  momentsService,
  toMomentUploadFiles,
  visibilityToAudience,
} from '@/services/momentsService';
import type { MomentPostStatus } from '@/types/api';
import { onLogout } from '@/store/useAuthStore';
import {
  DEFAULT_MOMENT_CAPABILITIES,
  PROTOTYPE_MOMENT_LIMITS,
  type MomentAlbumStatus,
  type MomentCapabilities,
  type MomentComment,
  type MomentMediaItem,
  type MomentPost,
  type MomentPostAccess,
  type MomentVisibility,
} from '@/types/moments';
import { normalizeApiError } from '@/utils/apiError';
import { generateUuidV4 } from '@/utils/uuid';

const inFlightUrlRequests = new Map<string, Promise<string | null>>();

function dedupeMomentPosts(list: MomentPost[]): MomentPost[] {
  const seen = new Set<string>();
  const out: MomentPost[] = [];
  for (const item of list) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function dedupeMomentComments(list: MomentComment[]): MomentComment[] {
  const seen = new Set<string>();
  const out: MomentComment[] = [];
  for (const item of list) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function validateMomentAssetAdditions(
  items: MomentMediaItem[],
  existingItems: MomentMediaItem[],
  caps: MomentCapabilities | null
): { valid: MomentMediaItem[]; rejectedKey: string | null } {
  const maxFiles = caps ? caps.maxAttachments : PROTOTYPE_MOMENT_LIMITS.maxFiles;
  const maxImageBytes = caps ? caps.maxPhotoBytes : PROTOTYPE_MOMENT_LIMITS.maxImageSizeBytes;
  const maxVideoBytes = caps ? caps.maxVideoBytes : PROTOTYPE_MOMENT_LIMITS.maxVideoSizeBytes;
  const maxVideoDurationSec = caps
    ? caps.maxVideoDurationSeconds
    : PROTOTYPE_MOMENT_LIMITS.maxVideoDurationSec;
  const maxTotalBytes = caps ? caps.maxTotalBytes : PROTOTYPE_MOMENT_LIMITS.maxTotalSizeBytes;

  const currentBytes = existingItems.reduce((sum, m) => sum + (m.sizeBytes || 0), 0);
  let addedBytes = 0;
  const valid: MomentMediaItem[] = [];
  let rejectedKey: string | null = null;

  for (const item of items) {
    if (existingItems.length + valid.length >= maxFiles) {
      rejectedKey = 'moments.errors.max_files';
      break;
    }
    if (item.kind === 'video' && caps && !caps.videoEnabled) {
      rejectedKey = 'moments.errors.video_disabled';
      continue;
    }
    if (caps && item.mimeType) {
      const lowerMime = item.mimeType.trim().toLowerCase();
      const normalizedMime = lowerMime === 'image/jpg' ? 'image/jpeg' : lowerMime;
      const allowedList: readonly string[] =
        item.kind === 'video' ? caps.supportedVideoTypes : caps.supportedPhotoTypes;
      if (!allowedList.includes(normalizedMime)) {
        rejectedKey = 'moments.errors.unsupported_format';
        continue;
      }
    }
    if (item.kind === 'image' && item.sizeBytes > maxImageBytes) {
      rejectedKey = 'moments.errors.image_too_large';
      continue;
    }
    if (item.kind === 'video' && item.sizeBytes > maxVideoBytes) {
      rejectedKey = 'moments.errors.video_too_large';
      continue;
    }
    if (
      item.kind === 'video' &&
      typeof item.durationSec === 'number' &&
      item.durationSec > maxVideoDurationSec
    ) {
      rejectedKey = 'moments.errors.duration_exceeded';
      continue;
    }
    if (currentBytes + addedBytes + item.sizeBytes > maxTotalBytes) {
      rejectedKey = 'moments.errors.total_size_exceeded';
      continue;
    }
    addedBytes += item.sizeBytes;
    valid.push(item);
  }

  return { valid, rejectedKey };
}

function mergeServerComments(
  existing: MomentComment[],
  incoming: MomentComment[],
  placeholders: MomentComment[] = []
): MomentComment[] {
  const byId = new Map<string, MomentComment>();
  for (const ph of placeholders) {
    byId.set(ph.id, ph);
  }
  for (const item of existing) {
    const prev = byId.get(item.id);
    if (!prev || prev.isDeleted || !item.isDeleted) {
      byId.set(item.id, item);
    }
  }
  for (const item of incoming) {
    const prev = byId.get(item.id);
    if (!prev || prev.isDeleted || !item.isDeleted) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
}

function applyCachedAttachmentUrls(
  post: MomentPost,
  cache: Record<string, { url: string; expiresAtMs: number }>
): MomentPost {
  const now = Date.now();
  let changed = false;
  const nextMedia = post.media.map((m) => {
    const attId = m.attachmentId ?? m.id;
    const cached = cache[attId];
    if (!m.uri && cached && cached.expiresAtMs - 30_000 > now) {
      changed = true;
      return {
        ...m,
        uri: cached.url,
        urlExpiresAt: new Date(cached.expiresAtMs).toISOString(),
        playbackError: false,
      };
    }
    return m;
  });
  return changed ? { ...post, media: nextMedia } : post;
}

function patchPostArray(
  posts: MomentPost[],
  postId: string,
  updater: (post: MomentPost) => MomentPost
): { posts: MomentPost[]; changed: boolean } {
  let changed = false;
  const next = posts.map((post) => {
    if (post.id !== postId) return post;
    changed = true;
    return updater(post);
  });
  return { posts: changed ? next : posts, changed };
}

function patchServerPostCollections(
  state: Pick<
    MomentsMediaStoreState,
    'serverPostsByMeetupId' | 'serverFeedPosts' | 'serverPostById'
  >,
  postId: string,
  updater: (post: MomentPost) => MomentPost
): Partial<
  Pick<MomentsMediaStoreState, 'serverPostsByMeetupId' | 'serverFeedPosts' | 'serverPostById'>
> {
  let meetupsChanged = false;
  const nextMeetups: Record<string, MomentPost[]> = {};
  for (const [mId, list] of Object.entries(state.serverPostsByMeetupId)) {
    const res = patchPostArray(list, postId, updater);
    if (res.changed) meetupsChanged = true;
    nextMeetups[mId] = res.posts;
  }

  const feedRes = patchPostArray(state.serverFeedPosts, postId, updater);
  const cachedPost = state.serverPostById[postId];
  const nextPostById = cachedPost
    ? { ...state.serverPostById, [postId]: updater(cachedPost) }
    : state.serverPostById;

  return {
    ...(meetupsChanged ? { serverPostsByMeetupId: nextMeetups } : {}),
    ...(feedRes.changed ? { serverFeedPosts: feedRes.posts } : {}),
    ...(cachedPost ? { serverPostById: nextPostById } : {}),
  };
}

function removeServerPostFromCollections(
  state: Pick<
    MomentsMediaStoreState,
    'serverPostsByMeetupId' | 'serverFeedPosts' | 'serverPostById'
  >,
  postId: string
): Partial<
  Pick<MomentsMediaStoreState, 'serverPostsByMeetupId' | 'serverFeedPosts' | 'serverPostById'>
> {
  let meetupsChanged = false;
  const nextMeetups: Record<string, MomentPost[]> = {};
  for (const [mId, list] of Object.entries(state.serverPostsByMeetupId)) {
    const filtered = list.filter((p) => p.id !== postId);
    if (filtered.length !== list.length) meetupsChanged = true;
    nextMeetups[mId] = filtered;
  }
  const filteredFeed = state.serverFeedPosts.filter((p) => p.id !== postId);
  const nextById = { ...state.serverPostById };
  const hadCached = postId in nextById;
  if (hadCached) delete nextById[postId];

  return {
    ...(meetupsChanged ? { serverPostsByMeetupId: nextMeetups } : {}),
    ...(filteredFeed.length !== state.serverFeedPosts.length
      ? { serverFeedPosts: filteredFeed }
      : {}),
    ...(hadCached ? { serverPostById: nextById } : {}),
  };
}

function patchAttachmentInList(
  posts: MomentPost[],
  attachmentId: string,
  updater: (att: MomentMediaItem) => MomentMediaItem
): { posts: MomentPost[]; changed: boolean } {
  let changed = false;
  const next = posts.map((post) => {
    if (!post.media.some((m) => m.attachmentId === attachmentId || m.id === attachmentId)) {
      return post;
    }
    changed = true;
    return {
      ...post,
      media: post.media.map((m) =>
        m.attachmentId === attachmentId || m.id === attachmentId ? updater(m) : m
      ),
    };
  });
  return { posts: changed ? next : posts, changed };
}

function patchAttachmentAcrossMeetups(
  map: Record<string, MomentPost[]>,
  attachmentId: string,
  updater: (att: MomentMediaItem) => MomentMediaItem
): Record<string, MomentPost[]> {
  let changed = false;
  const next: Record<string, MomentPost[]> = {};
  for (const [meetupId, posts] of Object.entries(map)) {
    const res = patchAttachmentInList(posts, attachmentId, updater);
    if (res.changed) changed = true;
    next[meetupId] = res.posts;
  }
  return changed ? next : map;
}

function patchAttachmentAcrossPostMap(
  map: Record<string, MomentPost>,
  attachmentId: string,
  updater: (att: MomentMediaItem) => MomentMediaItem
): Record<string, MomentPost> {
  let changed = false;
  const next: Record<string, MomentPost> = {};
  for (const [postId, post] of Object.entries(map)) {
    if (!post.media.some((m) => m.attachmentId === attachmentId || m.id === attachmentId)) {
      next[postId] = post;
      continue;
    }
    changed = true;
    next[postId] = {
      ...post,
      media: post.media.map((m) =>
        m.attachmentId === attachmentId || m.id === attachmentId ? updater(m) : m
      ),
    };
  }
  return changed ? next : map;
}

const SAMPLE_VIDEO_PRIMARY =
  'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4';
const SAMPLE_VIDEO_SECONDARY =
  'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/friday.mp4';

const SAMPLE_THUMB_1 =
  'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=900&h=900&fit=crop';
const SAMPLE_THUMB_2 =
  'https://images.unsplash.com/photo-1521017432531-fbd92d768814?w=900&h=900&fit=crop';
const SAMPLE_THUMB_3 =
  'https://images.unsplash.com/photo-1511920170033-f8396924c348?w=900&h=900&fit=crop';

function createInitialPostsForMeetup(meetupId: string): MomentPost[] {
  const now = Date.now();
  return [
    {
      id: `moment_${meetupId}_1`,
      meetupId,
      authorId: 'u2',
      authorName: 'Minh Anh',
      authorAvatarUrl:
        'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=120&h=120&fit=crop',
      caption: 'moments.sample.post_1_caption',
      visibility: 'meetup_and_friends',
      createdAt: new Date(now - 18 * 60 * 1000).toISOString(),
      media: [
        {
          id: `media_${meetupId}_1_vid`,
          kind: 'video',
          uri: SAMPLE_VIDEO_PRIMARY,
          thumbnailUri: SAMPLE_THUMB_1,
          fileName: 'meetup_arrival_clip.mp4',
          mimeType: 'video/mp4',
          sizeBytes: 6_400_000,
          durationSec: 15,
          uploadStatus: 'ready',
          uploadProgress: 100,
        },
        {
          id: `media_${meetupId}_1_img`,
          kind: 'image',
          uri: SAMPLE_THUMB_2,
          thumbnailUri: SAMPLE_THUMB_2,
          fileName: 'coffee_table.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1_850_000,
          uploadStatus: 'ready',
          uploadProgress: 100,
        },
      ],
      likeCount: 5,
      likedByMe: false,
      commentCount: 2,
    },
    {
      id: `moment_${meetupId}_2`,
      meetupId,
      authorId: 'u3',
      authorName: 'Gia Bảo',
      authorAvatarUrl:
        'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=120&h=120&fit=crop',
      caption: 'moments.sample.post_2_caption',
      visibility: 'meetup_only',
      createdAt: new Date(now - 45 * 60 * 1000).toISOString(),
      media: [
        {
          id: `media_${meetupId}_2_vid`,
          kind: 'video',
          uri: SAMPLE_VIDEO_SECONDARY,
          thumbnailUri: SAMPLE_THUMB_3,
          fileName: 'after_hours_toast.mp4',
          mimeType: 'video/mp4',
          sizeBytes: 9_200_000,
          durationSec: 28,
          uploadStatus: 'ready',
          uploadProgress: 100,
        },
      ],
      likeCount: 3,
      likedByMe: true,
      commentCount: 1,
    },
    {
      id: `moment_${meetupId}_3`,
      meetupId,
      authorId: 'u1',
      authorName: 'Bạn',
      caption: 'moments.sample.post_3_caption',
      visibility: 'meetup_and_friends',
      createdAt: new Date(now - 90 * 60 * 1000).toISOString(),
      media: [
        {
          id: `media_${meetupId}_3_img`,
          kind: 'image',
          uri: SAMPLE_THUMB_1,
          thumbnailUri: SAMPLE_THUMB_1,
          fileName: 'rooftop_view.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1_420_000,
          uploadStatus: 'ready',
          uploadProgress: 100,
        },
      ],
      likeCount: 7,
      likedByMe: true,
      commentCount: 3,
    },
    {
      id: `moment_${meetupId}_4`,
      meetupId,
      authorId: 'u2',
      authorName: 'Minh Anh',
      authorAvatarUrl:
        'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=120&h=120&fit=crop',
      caption: 'moments.sample.post_4_caption',
      visibility: 'meetup_only',
      createdAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      media: [
        {
          id: `media_${meetupId}_4_img`,
          kind: 'image',
          uri: SAMPLE_THUMB_2,
          thumbnailUri: SAMPLE_THUMB_2,
          fileName: 'group_cheers.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 2_100_000,
          uploadStatus: 'ready',
          uploadProgress: 100,
        },
      ],
      likeCount: 4,
      likedByMe: false,
      commentCount: 0,
    },
    {
      id: `moment_${meetupId}_5`,
      meetupId,
      authorId: 'u3',
      authorName: 'Gia Bảo',
      authorAvatarUrl:
        'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=120&h=120&fit=crop',
      caption: 'moments.sample.post_5_caption',
      visibility: 'meetup_and_friends',
      createdAt: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
      media: [
        {
          id: `media_${meetupId}_5_img`,
          kind: 'image',
          uri: SAMPLE_THUMB_3,
          thumbnailUri: SAMPLE_THUMB_3,
          fileName: 'coffee_wrapup.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1_650_000,
          uploadStatus: 'ready',
          uploadProgress: 100,
        },
      ],
      likeCount: 6,
      likedByMe: false,
      commentCount: 2,
    },
  ];
}

// ─── FE-34/35: bài của bạn bè từ meetup mình KHÔNG tham gia (dữ liệu mẫu cho Bảng tin) ───

/** Meetup của bạn bè: người xem không phải thành viên → không được thấy chi tiết riêng tư của meetup */
const FOREIGN_MEETUP_IDS = ['friend_meetup_a', 'friend_meetup_b'] as const;

function createForeignFriendPosts(): Record<string, MomentPost[]> {
  const now = Date.now();
  const mk = (
    id: string,
    meetupId: string,
    authorId: string,
    authorName: string,
    caption: string,
    visibility: MomentVisibility,
    minutesAgo: number,
    imageUri: string | null,
    likeCount: number,
    commentCount: number,
  ): MomentPost => ({
    id,
    meetupId,
    authorId,
    authorName,
    caption,
    visibility,
    createdAt: new Date(now - minutesAgo * 60 * 1000).toISOString(),
    media: imageUri
      ? [
          {
            id: `${id}_img`,
            kind: 'image',
            uri: imageUri,
            thumbnailUri: imageUri,
            fileName: `${id}.jpg`,
            mimeType: 'image/jpeg',
            sizeBytes: 1_600_000,
            uploadStatus: 'ready',
            uploadProgress: 100,
          },
        ]
      : [],
    likeCount,
    likedByMe: false,
    commentCount,
  });
  return {
    friend_meetup_a: [
      mk('friend_post_1', 'friend_meetup_a', 'friend_u7', 'Thu Trang', 'moments.sample.friend_post_1_caption', 'meetup_and_friends', 35, SAMPLE_THUMB_3, 12, 2),
      mk('friend_post_2', 'friend_meetup_a', 'friend_u7', 'Thu Trang', 'moments.sample.friend_post_2_caption', 'meetup_only', 50, SAMPLE_THUMB_2, 4, 0),
    ],
    friend_meetup_b: [
      mk('friend_post_3', 'friend_meetup_b', 'friend_u8', 'Quốc Huy', 'moments.sample.friend_post_3_caption', 'meetup_and_friends', 140, null, 3, 1),
      mk('friend_post_4', 'friend_meetup_b', 'friend_u8', 'Quốc Huy', 'moments.sample.friend_post_4_caption', 'meetup_and_friends', 300, SAMPLE_THUMB_1, 9, 0),
    ],
  };
}

const SAMPLE_COMMENTERS = [
  { id: 'u2', name: 'Minh Anh' },
  { id: 'u3', name: 'Gia Bảo' },
  { id: 'friend_u7', name: 'Thu Trang' },
];

function createSampleComments(post: MomentPost): MomentComment[] {
  const base = new Date(post.createdAt).getTime();
  return Array.from({ length: post.commentCount }, (_, i) => {
    const who = SAMPLE_COMMENTERS[i % SAMPLE_COMMENTERS.length];
    return {
      id: `cmt_${post.id}_${i}`,
      postId: post.id,
      authorId: who.id,
      authorName: who.name,
      text: `moments.sample.comment_${(i % 3) + 1}`,
      createdAt: new Date(base + (i + 1) * 4 * 60 * 1000).toISOString(),
    };
  });
}

export const isForeignMeetup = (meetupId: string) => (FOREIGN_MEETUP_IDS as readonly string[]).includes(meetupId);

/** Tìm bài theo id trên toàn bộ album đã nạp */
export function findMomentPost(postsByMeetupId: Record<string, MomentPost[]>, postId: string): MomentPost | undefined {
  for (const posts of Object.values(postsByMeetupId)) {
    const found = posts.find((p) => p.id === postId);
    if (found) return found;
  }
  return undefined;
}

/** Quyền xem bài theo người xem (mock: thành viên = mọi meetup không thuộc FOREIGN_MEETUP_IDS) */
export function getMomentPostAccess(post: MomentPost | undefined): MomentPostAccess {
  if (!post) return 'deleted';
  if (isForeignMeetup(post.meetupId) && post.visibility !== 'meetup_and_friends') return 'no_permission';
  return 'ok';
}

export interface MomentsSimulationFlags {
  simulatePartialFailure: boolean;
  simulateBackendProcessing: boolean;
  simulatePlaybackError: boolean;
}

interface MomentsMediaStoreState {
  postsByMeetupId: Record<string, MomentPost[]>;
  /** FE-34: trạng thái tải album theo meetup */
  albumStatusByMeetupId: Record<string, MomentAlbumStatus>;
  /** FE-35: trạng thái tải Bảng tin */
  feedStatus: MomentAlbumStatus | 'idle';
  /** FE-34/35: bình luận đã tải theo bài */
  commentsByPostId: Record<string, MomentComment[]>;
  /** Dev: lần tải album/bảng tin kế tiếp lỗi */
  simulateLoadError: boolean;
  draftMedia: MomentMediaItem[];
  draftCaption: string;
  draftVisibility: MomentVisibility;
  draftValidationErrorKey: string | null;
  isPublishing: boolean;
  simulationFlags: MomentsSimulationFlags;

  ensureFeedLoaded: (meetupId: string) => void;
  refreshFeed: (meetupId: string) => Promise<void>;
  addDraftAssets: (
    items: MomentMediaItem[],
    options?: { respectCapabilities?: boolean }
  ) => { addedCount: number; rejectedKey: string | null };
  addSampleMixedDraft: () => { addedCount: number; rejectedKey: string | null };
  removeDraftAsset: (mediaId: string) => void;
  clearDraftValidationError: () => void;
  setDraftCaption: (caption: string) => void;
  setDraftVisibility: (visibility: MomentVisibility) => void;
  setSimulationFlag: <K extends keyof MomentsSimulationFlags>(
    key: K,
    value: MomentsSimulationFlags[K]
  ) => void;
  publishDraft: (
    meetupId: string,
    author: { id: string; name: string; avatarUrl?: string }
  ) => Promise<{ ok: boolean; partialFailed: boolean }>;
  retryDraftMedia: (mediaId: string) => Promise<void>;
  retryPostMedia: (meetupId: string, postId: string, mediaId: string) => Promise<void>;
  markPostMediaReady: (meetupId: string, postId: string, mediaId: string) => void;
  togglePlaybackError: (meetupId: string, postId: string, mediaId: string) => void;
  toggleLike: (meetupId: string, postId: string) => void;

  // ─── Server-backed Moments state & actions (Phase 9.7–9.9) ───
  capabilities: MomentCapabilities;
  capabilitiesStatus: 'idle' | 'loading' | 'ready' | 'error';
  serverPostsByMeetupId: Record<string, MomentPost[]>;
  serverCursorByMeetupId: Record<string, string | null>;
  serverHasMoreByMeetupId: Record<string, boolean>;
  serverAlbumStatusByMeetupId: Record<string, 'idle' | 'loading' | 'ready' | 'error'>;
  serverAlbumErrorByMeetupId: Record<string, ApiError | null>;
  serverLoadingMoreByMeetupId: Record<string, boolean>;
  serverLoadMoreErrorByMeetupId: Record<string, ApiError | null>;
  serverFeedPosts: MomentPost[];
  serverFeedCursor: string | null;
  serverFeedHasMore: boolean;
  serverFeedStatus: 'idle' | 'loading' | 'ready' | 'error';
  serverFeedError: ApiError | null;
  serverFeedLoadingMore: boolean;
  serverFeedLoadMoreError: ApiError | null;
  serverPostById: Record<string, MomentPost>;
  serverPostStatusById: Record<string, 'idle' | 'loading' | 'ready' | 'error'>;
  serverPostErrorById: Record<string, ApiError | null>;
  serverCommentsByPostId: Record<string, MomentComment[]>;
  serverCommentsCursorByPostId: Record<string, string | null>;
  serverCommentsHasMoreByPostId: Record<string, boolean>;
  serverCommentsStatusByPostId: Record<string, 'idle' | 'loading' | 'ready' | 'error'>;
  serverCommentsErrorByPostId: Record<string, ApiError | null>;
  serverCommentsLoadingMoreByPostId: Record<string, boolean>;
  serverCommentsLoadMoreErrorByPostId: Record<string, ApiError | null>;
  attachmentUrlCache: Record<string, { url: string; expiresAtMs: number }>;
  draftClientRequestId: string | null;
  serverUploadProgress: number;
  serverPublishError: ApiError | null;

  loadCapabilities: (force?: boolean) => Promise<MomentCapabilities>;
  loadServerAlbum: (meetupId: string) => Promise<void>;
  loadMoreServerAlbum: (meetupId: string) => Promise<void>;
  loadServerFeed: () => Promise<void>;
  loadMoreServerFeed: () => Promise<void>;
  loadServerPost: (postId: string) => Promise<void>;
  deleteServerPost: (postId: string) => Promise<{ ok: boolean; error?: ApiError }>;
  changeServerAudience: (
    postId: string,
    visibility: MomentVisibility
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  updateServerPostContent: (
    postId: string,
    content: string
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  changeServerPostStatus: (
    postId: string,
    status: MomentPostStatus
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  addServerPostAttachments: (
    postId: string,
    items: MomentMediaItem[],
    options?: { onUploadProgress?: (pct: number) => void }
  ) => Promise<{ ok: boolean; uncertainUpload?: boolean; error?: ApiError }>;
  deleteServerPostAttachment: (
    postId: string,
    attachmentId: string
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  loadServerComments: (postId: string) => Promise<void>;
  loadMoreServerComments: (postId: string) => Promise<void>;
  addServerComment: (
    postId: string,
    content: string
  ) => Promise<{ ok: boolean; comment?: MomentComment; error?: ApiError }>;
  editServerComment: (
    postId: string,
    commentId: string,
    content: string
  ) => Promise<{ ok: boolean; comment?: MomentComment; error?: ApiError }>;
  replyToServerComment: (
    postId: string,
    parentCommentId: string,
    content: string
  ) => Promise<{ ok: boolean; comment?: MomentComment; error?: ApiError }>;
  toggleServerCommentLike: (
    postId: string,
    commentId: string
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  deleteServerComment: (
    postId: string,
    commentId: string
  ) => Promise<{ ok: boolean; error?: ApiError }>;
  resolveAttachmentUrl: (attachmentId: string, forceRefresh?: boolean) => Promise<string | null>;
  publishServerDraft: (meetupId: string) => Promise<{ ok: boolean; error?: ApiError }>;
  toggleServerLike: (meetupId: string, postId: string) => Promise<void>;

  // ─── FE-34: Album riêng ───
  loadAlbum: (meetupId: string) => Promise<void>;
  /** Chỉ tác giả xóa được bài của mình */
  deletePost: (meetupId: string, postId: string, requesterId: string) => Promise<void>;
  // ─── FE-35: Bảng tin & bình luận ───
  /** Nạp album các meetup của mình + bài bạn bè chia sẻ */
  loadFeed: (myMeetupIds: string[]) => Promise<void>;
  /** Đảm bảo có dữ liệu để mở link bài khi app vừa mở (deep link) */
  ensureSharedPostsLoaded: () => void;
  setPostVisibility: (meetupId: string, postId: string, visibility: MomentVisibility) => void;
  loadComments: (postId: string) => Promise<void>;
  addComment: (
    post: Pick<MomentPost, 'id' | 'meetupId'>,
    author: { id: string; name: string; avatarUrl?: string },
    text: string,
  ) => Promise<boolean>;
  /** Bỏ bình luận gửi lỗi (trước khi gửi lại) */
  removeComment: (postId: string, commentId: string) => void;
  setSimulateLoadError: (value: boolean) => void;
  devClearAlbum: (meetupId: string) => void;
  reset: () => void;
}

const DEFAULT_FLAGS: MomentsSimulationFlags = {
  simulatePartialFailure: false,
  simulateBackendProcessing: false,
  simulatePlaybackError: false,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const useMomentsMediaStore = create<MomentsMediaStoreState>((set, get) => ({
  postsByMeetupId: {},
  albumStatusByMeetupId: {},
  feedStatus: 'idle',
  commentsByPostId: {},
  simulateLoadError: false,
  draftMedia: [],
  draftCaption: '',
  draftVisibility: 'meetup_only',
  draftValidationErrorKey: null,
  isPublishing: false,
  simulationFlags: DEFAULT_FLAGS,

  capabilities: DEFAULT_MOMENT_CAPABILITIES,
  capabilitiesStatus: 'idle',
  serverPostsByMeetupId: {},
  serverCursorByMeetupId: {},
  serverHasMoreByMeetupId: {},
  serverAlbumStatusByMeetupId: {},
  serverAlbumErrorByMeetupId: {},
  serverLoadingMoreByMeetupId: {},
  serverLoadMoreErrorByMeetupId: {},
  serverFeedPosts: [],
  serverFeedCursor: null,
  serverFeedHasMore: false,
  serverFeedStatus: 'idle',
  serverFeedError: null,
  serverFeedLoadingMore: false,
  serverFeedLoadMoreError: null,
  serverPostById: {},
  serverPostStatusById: {},
  serverPostErrorById: {},
  serverCommentsByPostId: {},
  serverCommentsCursorByPostId: {},
  serverCommentsHasMoreByPostId: {},
  serverCommentsStatusByPostId: {},
  serverCommentsErrorByPostId: {},
  serverCommentsLoadingMoreByPostId: {},
  serverCommentsLoadMoreErrorByPostId: {},
  attachmentUrlCache: {},
  draftClientRequestId: null,
  serverUploadProgress: 0,
  serverPublishError: null,

  ensureFeedLoaded: (meetupId) => {
    if (get().postsByMeetupId[meetupId]) return;
    set((state) => ({
      postsByMeetupId: {
        ...state.postsByMeetupId,
        [meetupId]: createInitialPostsForMeetup(meetupId),
      },
    }));
  },

  refreshFeed: async (meetupId) => {
    await sleep(350);
    set((state) => {
      const existing = state.postsByMeetupId[meetupId] ?? createInitialPostsForMeetup(meetupId);
      // Advance any 'processing' videos to 'ready' on pull-to-refresh (simulating BE completion)
      const advanced = existing.map((post) => ({
        ...post,
        media: post.media.map((m) =>
          m.uploadStatus === 'processing'
            ? { ...m, uploadStatus: 'ready' as const, uploadProgress: 100 }
            : m
        ),
      }));
      return {
        postsByMeetupId: {
          ...state.postsByMeetupId,
          [meetupId]: advanced,
        },
      };
    });
  },

  addDraftAssets: (items, options) => {
    const current = get().draftMedia;
    const caps = options?.respectCapabilities ? get().capabilities : null;
    const { valid, rejectedKey } = validateMomentAssetAdditions(items, current, caps);

    set((state) => ({
      draftMedia: [...state.draftMedia, ...valid],
      draftValidationErrorKey: rejectedKey,
      ...(valid.length > 0 ? { draftClientRequestId: null, serverPublishError: null } : {}),
    }));

    return { addedCount: valid.length, rejectedKey };
  },

  addSampleMixedDraft: () => {
    const stamp = Date.now();
    const sampleItems: MomentMediaItem[] = [
      {
        id: `draft_img_${stamp}`,
        kind: 'image',
        uri: SAMPLE_THUMB_2,
        thumbnailUri: SAMPLE_THUMB_2,
        fileName: `meetup_photo_${String(stamp).slice(-4)}.jpg`,
        mimeType: 'image/jpeg',
        sizeBytes: 2_300_000,
        uploadStatus: 'queued',
        uploadProgress: 0,
      },
      {
        id: `draft_vid_${stamp + 1}`,
        kind: 'video',
        uri: SAMPLE_VIDEO_PRIMARY,
        thumbnailUri: SAMPLE_THUMB_1,
        fileName: `meetup_video_${String(stamp).slice(-4)}.mp4`,
        mimeType: 'video/mp4',
        sizeBytes: 8_500_000,
        durationSec: 15,
        uploadStatus: 'queued',
        uploadProgress: 0,
      },
    ];
    return get().addDraftAssets(sampleItems);
  },

  removeDraftAsset: (mediaId) =>
    set((state) => ({
      draftMedia: state.draftMedia.filter((m) => m.id !== mediaId),
      draftValidationErrorKey: null,
      draftClientRequestId: null,
      serverPublishError: null,
    })),

  clearDraftValidationError: () => set({ draftValidationErrorKey: null }),

  setDraftCaption: (draftCaption) =>
    set({ draftCaption, draftClientRequestId: null, serverPublishError: null }),

  setDraftVisibility: (draftVisibility) =>
    set({ draftVisibility, draftClientRequestId: null, serverPublishError: null }),

  setSimulationFlag: (key, value) =>
    set((state) => ({
      simulationFlags: {
        ...state.simulationFlags,
        [key]: value,
      },
    })),

  publishDraft: async (meetupId, author) => {
    const state = get();
    // FE-34: bài chỉ có chữ cũng hợp lệ
    if (state.isPublishing || (state.draftMedia.length === 0 && !state.draftCaption.trim())) {
      return { ok: false, partialFailed: false };
    }

    set({ isPublishing: true });

    const {
      simulatePartialFailure,
      simulateBackendProcessing,
      simulatePlaybackError,
    } = state.simulationFlags;

    const targetIds = state.draftMedia.map((m) => m.id);
    const failTargetId =
      simulatePartialFailure && targetIds.length > 0
        ? targetIds[targetIds.length - 1]
        : null;

    // Simulate step-by-step per-file upload progress
    for (const stepProgress of [30, 70, 100]) {
      await sleep(220);
      set((s) => ({
        draftMedia: s.draftMedia.map((m) => {
          if (m.uploadStatus === 'ready') return m;
          if (stepProgress === 100 && m.id === failTargetId) {
            return {
              ...m,
              uploadStatus: 'failed',
              uploadProgress: 70,
              errorCode: 'upload_failed',
            };
          }
          if (stepProgress === 100) {
            const nextStatus =
              m.kind === 'video' && simulateBackendProcessing ? 'processing' : 'ready';
            return {
              ...m,
              uploadStatus: nextStatus,
              uploadProgress: 100,
              errorCode: undefined,
              playbackError: m.kind === 'video' && simulatePlaybackError,
            };
          }
          return {
            ...m,
            uploadStatus: 'uploading',
            uploadProgress: stepProgress,
            errorCode: undefined,
          };
        }),
      }));
    }

    const updatedDraft = get().draftMedia;
    const anyFailed = updatedDraft.some((m) => m.uploadStatus === 'failed');

    if (anyFailed) {
      set({ isPublishing: false });
      return { ok: false, partialFailed: true };
    }

    const newPost: MomentPost = {
      id: `moment_${meetupId}_${Date.now()}`,
      meetupId,
      authorId: author.id,
      authorName: author.name,
      authorAvatarUrl: author.avatarUrl,
      caption: get().draftCaption.trim(),
      visibility: get().draftVisibility,
      createdAt: new Date().toISOString(),
      media: updatedDraft,
      likeCount: 0,
      likedByMe: false,
      commentCount: 0,
    };

    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        [meetupId]: [newPost, ...(s.postsByMeetupId[meetupId] ?? [])],
      },
      draftMedia: [],
      draftCaption: '',
      draftValidationErrorKey: null,
      isPublishing: false,
    }));

    return { ok: true, partialFailed: false };
  },

  retryDraftMedia: async (mediaId) => {
    set((s) => ({
      draftMedia: s.draftMedia.map((m) =>
        m.id === mediaId
          ? { ...m, uploadStatus: 'uploading', uploadProgress: 50, errorCode: undefined }
          : m
      ),
    }));
    await sleep(300);
    const { simulateBackendProcessing, simulatePlaybackError } = get().simulationFlags;
    set((s) => ({
      draftMedia: s.draftMedia.map((m) =>
        m.id === mediaId
          ? {
              ...m,
              uploadStatus:
                m.kind === 'video' && simulateBackendProcessing ? 'processing' : 'ready',
              uploadProgress: 100,
              errorCode: undefined,
              playbackError: m.kind === 'video' && simulatePlaybackError,
            }
          : m
      ),
    }));
  },

  retryPostMedia: async (meetupId, postId, mediaId) => {
    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        [meetupId]: (s.postsByMeetupId[meetupId] ?? []).map((p) =>
          p.id === postId
            ? {
                ...p,
                media: p.media.map((m) =>
                  m.id === mediaId
                    ? { ...m, uploadStatus: 'uploading', uploadProgress: 60, errorCode: undefined }
                    : m
                ),
              }
            : p
        ),
      },
    }));
    await sleep(350);
    get().markPostMediaReady(meetupId, postId, mediaId);
  },

  markPostMediaReady: (meetupId, postId, mediaId) =>
    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        [meetupId]: (s.postsByMeetupId[meetupId] ?? []).map((p) =>
          p.id === postId
            ? {
                ...p,
                media: p.media.map((m) =>
                  m.id === mediaId
                    ? {
                        ...m,
                        uploadStatus: 'ready',
                        uploadProgress: 100,
                        errorCode: undefined,
                        playbackError: false,
                      }
                    : m
                ),
              }
            : p
        ),
      },
    })),

  togglePlaybackError: (meetupId, postId, mediaId) =>
    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        [meetupId]: (s.postsByMeetupId[meetupId] ?? []).map((p) =>
          p.id === postId
            ? {
                ...p,
                media: p.media.map((m) =>
                  m.id === mediaId ? { ...m, playbackError: !m.playbackError } : m
                ),
              }
            : p
        ),
      },
    })),

  toggleLike: (meetupId, postId) =>
    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        [meetupId]: (s.postsByMeetupId[meetupId] ?? []).map((p) => {
          if (p.id !== postId) return p;
          const nextLiked = !p.likedByMe;
          return {
            ...p,
            likedByMe: nextLiked,
            likeCount: Math.max(0, p.likeCount + (nextLiked ? 1 : -1)),
          };
        }),
      },
    })),

  loadAlbum: async (meetupId) => {
    set((s) => ({ albumStatusByMeetupId: { ...s.albumStatusByMeetupId, [meetupId]: 'loading' } }));
    await sleep(450);
    if (get().simulateLoadError) {
      set((s) => ({ albumStatusByMeetupId: { ...s.albumStatusByMeetupId, [meetupId]: 'error' } }));
      return;
    }
    get().ensureFeedLoaded(meetupId);
    set((s) => ({ albumStatusByMeetupId: { ...s.albumStatusByMeetupId, [meetupId]: 'ready' } }));
  },

  deletePost: async (meetupId, postId, requesterId) => {
    const post = (get().postsByMeetupId[meetupId] ?? []).find((p) => p.id === postId);
    if (!post || post.authorId !== requesterId) throw new Error('not_author');
    await sleep(400);
    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        [meetupId]: (s.postsByMeetupId[meetupId] ?? []).filter((p) => p.id !== postId),
      },
    }));
  },

  ensureSharedPostsLoaded: () => {
    const state = get();
    if (FOREIGN_MEETUP_IDS.every((id) => state.postsByMeetupId[id])) return;
    const seeded = createForeignFriendPosts();
    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        ...Object.fromEntries(Object.entries(seeded).filter(([id]) => !s.postsByMeetupId[id])),
      },
    }));
  },

  loadFeed: async (myMeetupIds) => {
    set({ feedStatus: 'loading' });
    await sleep(500);
    if (get().simulateLoadError) {
      set({ feedStatus: 'error' });
      return;
    }
    get().ensureSharedPostsLoaded();
    for (const id of myMeetupIds) get().ensureFeedLoaded(id);
    set({ feedStatus: 'ready' });
  },

  setPostVisibility: (meetupId, postId, visibility) =>
    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        [meetupId]: (s.postsByMeetupId[meetupId] ?? []).map((p) => (p.id === postId ? { ...p, visibility } : p)),
      },
    })),

  loadComments: async (postId) => {
    if (get().commentsByPostId[postId]) return;
    await sleep(250);
    const post = findMomentPost(get().postsByMeetupId, postId);
    if (!post) return;
    set((s) => ({ commentsByPostId: { ...s.commentsByPostId, [postId]: createSampleComments(post) } }));
  },

  addComment: async (post, author, text) => {
    const id = `cmt_${post.id}_${Date.now()}`;
    const draft: MomentComment = {
      id,
      postId: post.id,
      authorId: author.id,
      authorName: author.name,
      authorAvatarUrl: author.avatarUrl,
      text: text.trim(),
      createdAt: new Date().toISOString(),
      status: 'sending',
    };
    const patchComment = (status: MomentComment['status']) =>
      set((s) => ({
        commentsByPostId: {
          ...s.commentsByPostId,
          [post.id]: (s.commentsByPostId[post.id] ?? []).map((c) => (c.id === id ? { ...c, status } : c)),
        },
      }));
    set((s) => ({ commentsByPostId: { ...s.commentsByPostId, [post.id]: [...(s.commentsByPostId[post.id] ?? []), draft] } }));
    await sleep(350);
    if (get().simulateLoadError) {
      patchComment('failed');
      return false;
    }
    patchComment(undefined);
    set((s) => ({
      postsByMeetupId: {
        ...s.postsByMeetupId,
        [post.meetupId]: (s.postsByMeetupId[post.meetupId] ?? []).map((p) =>
          p.id === post.id ? { ...p, commentCount: p.commentCount + 1 } : p,
        ),
      },
    }));
    return true;
  },

  removeComment: (postId, commentId) =>
    set((s) => ({
      commentsByPostId: {
        ...s.commentsByPostId,
        [postId]: (s.commentsByPostId[postId] ?? []).filter((c) => c.id !== commentId),
      },
    })),

  setSimulateLoadError: (simulateLoadError) => set({ simulateLoadError }),

  devClearAlbum: (meetupId) => set((s) => ({ postsByMeetupId: { ...s.postsByMeetupId, [meetupId]: [] } })),

  loadCapabilities: async (force = false) => {
    const currentStatus = get().capabilitiesStatus;
    if (!force && currentStatus === 'ready') {
      return get().capabilities;
    }
    if (currentStatus !== 'ready') {
      set({ capabilitiesStatus: 'loading' });
    }
    try {
      const caps = await momentsService.getCapabilities();
      set({ capabilities: caps, capabilitiesStatus: 'ready' });
      return caps;
    } catch {
      if (currentStatus !== 'ready') {
        set({ capabilitiesStatus: 'error' });
      }
      return get().capabilities;
    }
  },

  loadServerAlbum: async (meetupId) => {
    set((s) => ({
      serverAlbumStatusByMeetupId: { ...s.serverAlbumStatusByMeetupId, [meetupId]: 'loading' },
      serverAlbumErrorByMeetupId: { ...s.serverAlbumErrorByMeetupId, [meetupId]: null },
      serverLoadMoreErrorByMeetupId: { ...s.serverLoadMoreErrorByMeetupId, [meetupId]: null },
    }));
    try {
      const page = await momentsService.listAlbum(meetupId, { limit: 20 });
      const urlCache = get().attachmentUrlCache;
      const mapped = dedupeMomentPosts(
        page.items.map((item) =>
          applyCachedAttachmentUrls(mapMomentPostResponseToUi(item, meetupId), urlCache)
        )
      );
      set((s) => ({
        serverPostsByMeetupId: { ...s.serverPostsByMeetupId, [meetupId]: mapped },
        serverCursorByMeetupId: { ...s.serverCursorByMeetupId, [meetupId]: page.nextCursor },
        serverHasMoreByMeetupId: {
          ...s.serverHasMoreByMeetupId,
          [meetupId]: Boolean(page.nextCursor),
        },
        serverAlbumStatusByMeetupId: { ...s.serverAlbumStatusByMeetupId, [meetupId]: 'ready' },
      }));
    } catch (err) {
      const apiErr = normalizeApiError(err);
      set((s) => ({
        serverAlbumStatusByMeetupId: { ...s.serverAlbumStatusByMeetupId, [meetupId]: 'error' },
        serverAlbumErrorByMeetupId: { ...s.serverAlbumErrorByMeetupId, [meetupId]: apiErr },
      }));
    }
  },

  loadMoreServerAlbum: async (meetupId) => {
    const state = get();
    const cursor = state.serverCursorByMeetupId[meetupId];
    if (
      state.serverLoadingMoreByMeetupId[meetupId] ||
      !state.serverHasMoreByMeetupId[meetupId] ||
      !cursor
    ) {
      return;
    }
    set((s) => ({
      serverLoadingMoreByMeetupId: { ...s.serverLoadingMoreByMeetupId, [meetupId]: true },
      serverLoadMoreErrorByMeetupId: { ...s.serverLoadMoreErrorByMeetupId, [meetupId]: null },
    }));
    try {
      const page = await momentsService.listAlbum(meetupId, { cursor, limit: 20 });
      const urlCache = get().attachmentUrlCache;
      const incoming = page.items.map((item) =>
        applyCachedAttachmentUrls(mapMomentPostResponseToUi(item, meetupId), urlCache)
      );
      set((s) => {
        const merged = dedupeMomentPosts([...(s.serverPostsByMeetupId[meetupId] ?? []), ...incoming]);
        return {
          serverPostsByMeetupId: { ...s.serverPostsByMeetupId, [meetupId]: merged },
          serverCursorByMeetupId: { ...s.serverCursorByMeetupId, [meetupId]: page.nextCursor },
          serverHasMoreByMeetupId: {
            ...s.serverHasMoreByMeetupId,
            [meetupId]: Boolean(page.nextCursor),
          },
          serverLoadingMoreByMeetupId: { ...s.serverLoadingMoreByMeetupId, [meetupId]: false },
        };
      });
    } catch (err) {
      const apiErr = normalizeApiError(err);
      set((s) => ({
        serverLoadingMoreByMeetupId: { ...s.serverLoadingMoreByMeetupId, [meetupId]: false },
        serverLoadMoreErrorByMeetupId: { ...s.serverLoadMoreErrorByMeetupId, [meetupId]: apiErr },
      }));
    }
  },

  loadServerFeed: async () => {
    set({
      serverFeedStatus: 'loading',
      serverFeedError: null,
      serverFeedLoadMoreError: null,
    });
    try {
      const page = await momentsService.listFeed({ limit: 20 });
      const urlCache = get().attachmentUrlCache;
      const mapped = dedupeMomentPosts(
        page.items.map((item) =>
          applyCachedAttachmentUrls(mapMomentPostResponseToUi(item, ''), urlCache)
        )
      );
      set({
        serverFeedPosts: mapped,
        serverFeedCursor: page.nextCursor,
        serverFeedHasMore: Boolean(page.nextCursor),
        serverFeedStatus: 'ready',
      });
    } catch (err) {
      set({
        serverFeedStatus: 'error',
        serverFeedError: normalizeApiError(err),
      });
    }
  },

  loadMoreServerFeed: async () => {
    const state = get();
    const cursor = state.serverFeedCursor;
    if (state.serverFeedLoadingMore || !state.serverFeedHasMore || !cursor) {
      return;
    }
    set({ serverFeedLoadingMore: true, serverFeedLoadMoreError: null });
    try {
      const page = await momentsService.listFeed({ cursor, limit: 20 });
      const urlCache = get().attachmentUrlCache;
      const incoming = page.items.map((item) =>
        applyCachedAttachmentUrls(mapMomentPostResponseToUi(item, ''), urlCache)
      );
      set((s) => ({
        serverFeedPosts: dedupeMomentPosts([...s.serverFeedPosts, ...incoming]),
        serverFeedCursor: page.nextCursor,
        serverFeedHasMore: Boolean(page.nextCursor),
        serverFeedLoadingMore: false,
      }));
    } catch (err) {
      set({
        serverFeedLoadingMore: false,
        serverFeedLoadMoreError: normalizeApiError(err),
      });
    }
  },

  loadServerPost: async (postId) => {
    set((s) => ({
      serverPostStatusById: { ...s.serverPostStatusById, [postId]: 'loading' },
      serverPostErrorById: { ...s.serverPostErrorById, [postId]: null },
    }));
    try {
      const dto = await momentsService.getPost(postId);
      const curr = get();
      let knownMeetupId = curr.serverPostById[postId]?.meetupId ?? '';
      if (!knownMeetupId) {
        for (const [mId, list] of Object.entries(curr.serverPostsByMeetupId)) {
          if (list.some((p) => p.id === postId)) {
            knownMeetupId = mId;
            break;
          }
        }
      }
      const mapped = applyCachedAttachmentUrls(
        mapMomentPostResponseToUi(dto, knownMeetupId),
        curr.attachmentUrlCache
      );
      set((s) => ({
        ...patchServerPostCollections(s, postId, (existing) => ({
          ...mapped,
          meetupId: existing.meetupId || mapped.meetupId,
        })),
        serverPostById: { ...s.serverPostById, [postId]: mapped },
        serverPostStatusById: { ...s.serverPostStatusById, [postId]: 'ready' },
      }));
    } catch (err) {
      const apiErr = normalizeApiError(err);
      set((s) => {
        const nextPostById = { ...s.serverPostById };
        if (apiErr.status === 404 || apiErr.status === 403) {
          delete nextPostById[postId];
        }
        return {
          ...(apiErr.status === 404 ? removeServerPostFromCollections(s, postId) : {}),
          serverPostById: nextPostById,
          serverPostStatusById: { ...s.serverPostStatusById, [postId]: 'error' },
          serverPostErrorById: { ...s.serverPostErrorById, [postId]: apiErr },
        };
      });
    }
  },

  deleteServerPost: async (postId) => {
    try {
      await momentsService.deletePost(postId);
      set((s) => removeServerPostFromCollections(s, postId));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  changeServerAudience: async (postId, visibility) => {
    try {
      const updated = await momentsService.changeAudience(postId, visibilityToAudience(visibility));
      const mappedVisibility = audienceToVisibility(updated.audience);
      set((s) =>
        patchServerPostCollections(s, postId, (post) => ({
          ...post,
          visibility: mappedVisibility,
          likeCount: updated.likeCount,
          commentCount: updated.commentCount,
          likedByMe: updated.likedByMe ?? post.likedByMe,
        }))
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  updateServerPostContent: async (postId, content) => {
    try {
      const updated = await momentsService.updatePostContent(postId, content);
      set((s) =>
        patchServerPostCollections(s, postId, (post) => ({
          ...post,
          caption: updated.content ?? '',
          status: updated.status ?? post.status ?? 'published',
          likeCount: updated.likeCount,
          commentCount: updated.commentCount,
          likedByMe: updated.likedByMe ?? post.likedByMe,
        }))
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  changeServerPostStatus: async (postId, status) => {
    try {
      const updated = await momentsService.changePostStatus(postId, status);
      const nextStatus = updated.status ?? status;
      set((s) => {
        const patched = patchServerPostCollections(s, postId, (post) => ({
          ...post,
          status: nextStatus,
        }));
        if (nextStatus === 'hidden') {
          return {
            ...patched,
            serverFeedPosts: s.serverFeedPosts.filter((p) => p.id !== postId),
          };
        }
        return patched;
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  addServerPostAttachments: async (postId, items, options) => {
    try {
      const updated = await momentsService.addPostAttachments(
        postId,
        toMomentUploadFiles(items),
        options
      );
      const curr = get();
      const urlCache = curr.attachmentUrlCache;
      const findMeetupId = () => {
        if (curr.serverPostById[postId]?.meetupId) return curr.serverPostById[postId].meetupId;
        for (const [mId, list] of Object.entries(curr.serverPostsByMeetupId)) {
          if (list.some((p) => p.id === postId)) return mId;
        }
        return '';
      };
      const mapped = applyCachedAttachmentUrls(
        mapMomentPostResponseToUi(updated, findMeetupId()),
        urlCache
      );
      set((s) =>
        patchServerPostCollections(s, postId, (post) => ({
          ...mapped,
          meetupId: post.meetupId || mapped.meetupId,
        }))
      );
      return { ok: true };
    } catch (err) {
      const normalized = normalizeApiError(err);
      // POST /moments/:postId/attachments has no idempotency key -> reconcile server state on network ambiguity
      if (normalized.status === undefined) {
        await get().loadServerPost(postId);
        return { ok: false, uncertainUpload: true, error: normalized };
      }
      return { ok: false, error: normalized };
    }
  },

  deleteServerPostAttachment: async (postId, attachmentId) => {
    try {
      const updated = await momentsService.deletePostAttachment(postId, attachmentId);
      const curr = get();
      const urlCache = curr.attachmentUrlCache;
      const findMeetupId = () => {
        if (curr.serverPostById[postId]?.meetupId) return curr.serverPostById[postId].meetupId;
        for (const [mId, list] of Object.entries(curr.serverPostsByMeetupId)) {
          if (list.some((p) => p.id === postId)) return mId;
        }
        return '';
      };
      const mapped = applyCachedAttachmentUrls(
        mapMomentPostResponseToUi(updated, findMeetupId()),
        urlCache
      );
      set((s) =>
        patchServerPostCollections(s, postId, (post) => ({
          ...mapped,
          meetupId: post.meetupId || mapped.meetupId,
        }))
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  loadServerComments: async (postId) => {
    set((s) => ({
      serverCommentsStatusByPostId: { ...s.serverCommentsStatusByPostId, [postId]: 'loading' },
      serverCommentsErrorByPostId: { ...s.serverCommentsErrorByPostId, [postId]: null },
      serverCommentsLoadMoreErrorByPostId: {
        ...s.serverCommentsLoadMoreErrorByPostId,
        [postId]: null,
      },
    }));
    try {
      const page = await momentsService.listComments(postId, { limit: 20 });
      const incoming = page.items.map(mapMomentCommentDtoToUi);
      const placeholders = (page.parentPlaceholders ?? []).map(mapMomentCommentDtoToUi);
      const mapped = mergeServerComments([], incoming, placeholders);
      set((s) => ({
        serverCommentsByPostId: { ...s.serverCommentsByPostId, [postId]: mapped },
        serverCommentsCursorByPostId: {
          ...s.serverCommentsCursorByPostId,
          [postId]: page.nextCursor,
        },
        serverCommentsHasMoreByPostId: {
          ...s.serverCommentsHasMoreByPostId,
          [postId]: Boolean(page.nextCursor),
        },
        serverCommentsStatusByPostId: { ...s.serverCommentsStatusByPostId, [postId]: 'ready' },
      }));
    } catch (err) {
      const apiErr = normalizeApiError(err);
      set((s) => ({
        serverCommentsStatusByPostId: { ...s.serverCommentsStatusByPostId, [postId]: 'error' },
        serverCommentsErrorByPostId: { ...s.serverCommentsErrorByPostId, [postId]: apiErr },
      }));
    }
  },

  loadMoreServerComments: async (postId) => {
    const state = get();
    const cursor = state.serverCommentsCursorByPostId[postId];
    if (
      state.serverCommentsLoadingMoreByPostId[postId] ||
      !state.serverCommentsHasMoreByPostId[postId] ||
      !cursor
    ) {
      return;
    }
    set((s) => ({
      serverCommentsLoadingMoreByPostId: {
        ...s.serverCommentsLoadingMoreByPostId,
        [postId]: true,
      },
      serverCommentsLoadMoreErrorByPostId: {
        ...s.serverCommentsLoadMoreErrorByPostId,
        [postId]: null,
      },
    }));
    try {
      const page = await momentsService.listComments(postId, { cursor, limit: 20 });
      const incoming = page.items.map(mapMomentCommentDtoToUi);
      const placeholders = (page.parentPlaceholders ?? []).map(mapMomentCommentDtoToUi);
      set((s) => ({
        serverCommentsByPostId: {
          ...s.serverCommentsByPostId,
          [postId]: mergeServerComments(
            s.serverCommentsByPostId[postId] ?? [],
            incoming,
            placeholders
          ),
        },
        serverCommentsCursorByPostId: {
          ...s.serverCommentsCursorByPostId,
          [postId]: page.nextCursor,
        },
        serverCommentsHasMoreByPostId: {
          ...s.serverCommentsHasMoreByPostId,
          [postId]: Boolean(page.nextCursor),
        },
        serverCommentsLoadingMoreByPostId: {
          ...s.serverCommentsLoadingMoreByPostId,
          [postId]: false,
        },
      }));
    } catch (err) {
      const apiErr = normalizeApiError(err);
      set((s) => ({
        serverCommentsLoadingMoreByPostId: {
          ...s.serverCommentsLoadingMoreByPostId,
          [postId]: false,
        },
        serverCommentsLoadMoreErrorByPostId: {
          ...s.serverCommentsLoadMoreErrorByPostId,
          [postId]: apiErr,
        },
      }));
    }
  },

  addServerComment: async (postId, content) => {
    const trimmed = content.trim();
    if (!trimmed) {
      return { ok: false };
    }
    try {
      const dto = await momentsService.addComment(postId, trimmed);
      const comment = mapMomentCommentDtoToUi(dto);
      set((s) => ({
        serverCommentsByPostId: {
          ...s.serverCommentsByPostId,
          [postId]: dedupeMomentComments([comment, ...(s.serverCommentsByPostId[postId] ?? [])]),
        },
        ...patchServerPostCollections(s, postId, (post) => ({
          ...post,
          commentCount: post.commentCount + 1,
        })),
      }));
      return { ok: true, comment };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  editServerComment: async (postId, commentId, content) => {
    const trimmed = content.trim();
    if (!trimmed) {
      return { ok: false };
    }
    try {
      const dto = await momentsService.editComment(commentId, trimmed);
      const mapped = {
        ...mapMomentCommentDtoToUi(dto),
        updatedAt: new Date().toISOString(),
      };
      set((s) => ({
        serverCommentsByPostId: {
          ...s.serverCommentsByPostId,
          [postId]: (s.serverCommentsByPostId[postId] ?? []).map((c) =>
            c.id === commentId ? { ...c, ...mapped } : c
          ),
        },
      }));
      return { ok: true, comment: mapped };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  replyToServerComment: async (postId, parentCommentId, content) => {
    const trimmed = content.trim();
    if (!trimmed) {
      return { ok: false };
    }
    try {
      const dto = await momentsService.replyToComment(parentCommentId, trimmed);
      const mapped = mapMomentCommentDtoToUi(dto);
      set((s) => ({
        serverCommentsByPostId: {
          ...s.serverCommentsByPostId,
          [postId]: dedupeMomentComments([...(s.serverCommentsByPostId[postId] ?? []), mapped]),
        },
        ...patchServerPostCollections(s, postId, (post) => ({
          ...post,
          commentCount: post.commentCount + 1,
        })),
      }));
      return { ok: true, comment: mapped };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  toggleServerCommentLike: async (postId, commentId) => {
    const currList = get().serverCommentsByPostId[postId] ?? [];
    const target = currList.find((c) => c.id === commentId);
    if (!target || target.isDeleted) {
      return { ok: false };
    }
    const wasLiked = Boolean(target.likedByMe);
    const prevCount = target.likeCount ?? 0;
    const optimisticLiked = !wasLiked;
    const optimisticCount = optimisticLiked ? prevCount + 1 : Math.max(0, prevCount - 1);

    set((s) => ({
      serverCommentsByPostId: {
        ...s.serverCommentsByPostId,
        [postId]: (s.serverCommentsByPostId[postId] ?? []).map((c) =>
          c.id === commentId
            ? { ...c, likedByMe: optimisticLiked, likeCount: optimisticCount }
            : c
        ),
      },
    }));

    try {
      const res = wasLiked
        ? await momentsService.unlikeComment(commentId)
        : await momentsService.likeComment(commentId);
      set((s) => ({
        serverCommentsByPostId: {
          ...s.serverCommentsByPostId,
          [postId]: (s.serverCommentsByPostId[postId] ?? []).map((c) =>
            c.id === commentId
              ? { ...c, likedByMe: res.likedByMe, likeCount: res.likeCount }
              : c
          ),
        },
      }));
      return { ok: true };
    } catch (err) {
      set((s) => ({
        serverCommentsByPostId: {
          ...s.serverCommentsByPostId,
          [postId]: (s.serverCommentsByPostId[postId] ?? []).map((c) =>
            c.id === commentId ? { ...c, likedByMe: wasLiked, likeCount: prevCount } : c
          ),
        },
      }));
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  deleteServerComment: async (postId, commentId) => {
    try {
      await momentsService.deleteComment(commentId);
      set((s) => {
        const current = s.serverCommentsByPostId[postId] ?? [];
        const hasReplies = current.some((c) => c.parentCommentId === commentId);
        const nextComments = hasReplies
          ? current.map((c) =>
              c.id === commentId
                ? {
                    ...c,
                    isDeleted: true,
                    authorId: '',
                    authorName: '',
                    authorAvatarUrl: undefined,
                    text: '',
                    likeCount: 0,
                    likedByMe: false,
                  }
                : c
            )
          : current.filter((c) => c.id !== commentId);
        return {
          serverCommentsByPostId: {
            ...s.serverCommentsByPostId,
            [postId]: nextComments,
          },
          ...patchServerPostCollections(s, postId, (post) => ({
            ...post,
            commentCount: Math.max(0, post.commentCount - 1),
          })),
        };
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: normalizeApiError(err) };
    }
  },

  resolveAttachmentUrl: async (attachmentId, forceRefresh = false) => {
    const cached = get().attachmentUrlCache[attachmentId];
    if (!forceRefresh && cached && cached.expiresAtMs - 30_000 > Date.now()) {
      return cached.url;
    }
    const existingInFlight = inFlightUrlRequests.get(attachmentId);
    if (existingInFlight) return existingInFlight;

    const req = (async () => {
      try {
        const res = await momentsService.getAttachmentUrl(attachmentId);
        const parsedExp = new Date(res.expiresAt).getTime();
        const expiresAtMs = Number.isFinite(parsedExp) ? parsedExp : Date.now() + 240_000;
        const patchAtt = (att: MomentMediaItem): MomentMediaItem => ({
          ...att,
          uri: res.url,
          urlExpiresAt: res.expiresAt,
          playbackError: false,
        });
        set((s) => {
          const feedPatch = patchAttachmentInList(s.serverFeedPosts, attachmentId, patchAtt);
          return {
            attachmentUrlCache: {
              ...s.attachmentUrlCache,
              [attachmentId]: { url: res.url, expiresAtMs },
            },
            serverPostsByMeetupId: patchAttachmentAcrossMeetups(
              s.serverPostsByMeetupId,
              attachmentId,
              patchAtt
            ),
            ...(feedPatch.changed ? { serverFeedPosts: feedPatch.posts } : {}),
            serverPostById: patchAttachmentAcrossPostMap(
              s.serverPostById,
              attachmentId,
              patchAtt
            ),
          };
        });
        return res.url;
      } catch {
        return null;
      } finally {
        inFlightUrlRequests.delete(attachmentId);
      }
    })();

    inFlightUrlRequests.set(attachmentId, req);
    return req;
  },

  publishServerDraft: async (meetupId) => {
    const state = get();
    const trimmedContent = state.draftCaption.trim();
    if (state.isPublishing || (state.draftMedia.length === 0 && !trimmedContent)) {
      return { ok: false };
    }

    const clientRequestId = state.draftClientRequestId ?? generateUuidV4();
    const initialProgress = state.draftMedia.length > 0 ? 5 : 50;

    set((s) => ({
      isPublishing: true,
      draftClientRequestId: clientRequestId,
      serverPublishError: null,
      serverUploadProgress: initialProgress,
      draftMedia: s.draftMedia.map((m) => ({
        ...m,
        uploadStatus: 'uploading' as const,
        uploadProgress: initialProgress,
        errorCode: undefined,
      })),
    }));

    try {
      const files = state.draftMedia.length > 0 ? toMomentUploadFiles(state.draftMedia) : undefined;
      const created = await momentsService.createMoment(
        meetupId,
        {
          clientRequestId,
          ...(trimmedContent ? { content: trimmedContent } : {}),
          audience: visibilityToAudience(state.draftVisibility),
          ...(files ? { files } : {}),
        },
        {
          onUploadProgress: (pct) => {
            set((s) => ({
              serverUploadProgress: pct,
              draftMedia: s.draftMedia.map((m) => ({
                ...m,
                uploadStatus: 'uploading' as const,
                uploadProgress: pct,
              })),
            }));
          },
        }
      );
      const mapped = mapMomentPostResponseToUi(created, meetupId);
      set((s) => ({
        serverPostsByMeetupId: {
          ...s.serverPostsByMeetupId,
          [meetupId]: dedupeMomentPosts([mapped, ...(s.serverPostsByMeetupId[meetupId] ?? [])]),
        },
        draftMedia: [],
        draftCaption: '',
        draftValidationErrorKey: null,
        draftClientRequestId: null,
        serverPublishError: null,
        serverUploadProgress: 0,
        isPublishing: false,
      }));
      return { ok: true };
    } catch (err) {
      const error = normalizeApiError(err);
      set((s) => ({
        isPublishing: false,
        serverPublishError: error,
        serverUploadProgress: 0,
        draftMedia: s.draftMedia.map((m) => ({
          ...m,
          uploadStatus: 'failed' as const,
          uploadProgress: 0,
          errorCode: 'upload_failed',
        })),
      }));
      return { ok: false, error };
    }
  },

  toggleServerLike: async (meetupId, postId) => {
    const s = get();
    let existing =
      (meetupId ? (s.serverPostsByMeetupId[meetupId] ?? []).find((p) => p.id === postId) : undefined) ??
      s.serverFeedPosts.find((p) => p.id === postId) ??
      s.serverPostById[postId];
    if (!existing) {
      for (const list of Object.values(s.serverPostsByMeetupId)) {
        const found = list.find((p) => p.id === postId);
        if (found) {
          existing = found;
          break;
        }
      }
    }
    if (!existing) return;
    const prevLiked = existing.likedByMe;
    const prevCount = existing.likeCount;
    const nextLiked = !prevLiked;

    set((curr) =>
      patchServerPostCollections(curr, postId, (post) => ({
        ...post,
        likedByMe: nextLiked,
        likeCount: Math.max(0, post.likeCount + (nextLiked ? 1 : -1)),
      }))
    );

    try {
      const updated = nextLiked
        ? await momentsService.likePost(postId)
        : await momentsService.unlikePost(postId);
      set((curr) =>
        patchServerPostCollections(curr, postId, (post) => ({
          ...post,
          likedByMe: updated.likedByMe ?? nextLiked,
          likeCount: updated.likeCount,
          commentCount: updated.commentCount,
        }))
      );
    } catch {
      set((curr) =>
        patchServerPostCollections(curr, postId, (post) => ({
          ...post,
          likedByMe: prevLiked,
          likeCount: prevCount,
        }))
      );
    }
  },

  reset: () => {
    inFlightUrlRequests.clear();
    set({
      postsByMeetupId: {},
      albumStatusByMeetupId: {},
      feedStatus: 'idle',
      commentsByPostId: {},
      simulateLoadError: false,
      draftMedia: [],
      draftCaption: '',
      draftVisibility: 'meetup_only',
      draftValidationErrorKey: null,
      isPublishing: false,
      simulationFlags: DEFAULT_FLAGS,
      capabilities: DEFAULT_MOMENT_CAPABILITIES,
      capabilitiesStatus: 'idle',
      serverPostsByMeetupId: {},
      serverCursorByMeetupId: {},
      serverHasMoreByMeetupId: {},
      serverAlbumStatusByMeetupId: {},
      serverAlbumErrorByMeetupId: {},
      serverLoadingMoreByMeetupId: {},
      serverLoadMoreErrorByMeetupId: {},
      serverFeedPosts: [],
      serverFeedCursor: null,
      serverFeedHasMore: false,
      serverFeedStatus: 'idle',
      serverFeedError: null,
      serverFeedLoadingMore: false,
      serverFeedLoadMoreError: null,
      serverPostById: {},
      serverPostStatusById: {},
      serverPostErrorById: {},
      serverCommentsByPostId: {},
      serverCommentsCursorByPostId: {},
      serverCommentsHasMoreByPostId: {},
      serverCommentsStatusByPostId: {},
      serverCommentsErrorByPostId: {},
      serverCommentsLoadingMoreByPostId: {},
      serverCommentsLoadMoreErrorByPostId: {},
      attachmentUrlCache: {},
      draftClientRequestId: null,
      serverUploadProgress: 0,
      serverPublishError: null,
    });
  },
}));

onLogout(() => useMomentsMediaStore.getState().reset());
