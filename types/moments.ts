import type { MomentCapabilitiesResponse, MomentPostStatus } from '@/types/api';

export type MomentCapabilities = MomentCapabilitiesResponse;

export const PROTOTYPE_MOMENT_LIMITS = {
  maxFiles: 5,
  maxImageSizeBytes: 10 * 1024 * 1024,
  maxVideoSizeBytes: 20 * 1024 * 1024,
  maxTotalSizeBytes: 50 * 1024 * 1024,
  maxVideoDurationSec: 60,
} as const;

export const DEFAULT_MOMENT_CAPABILITIES: MomentCapabilities = {
  maxAttachments: PROTOTYPE_MOMENT_LIMITS.maxFiles,
  maxPhotoBytes: PROTOTYPE_MOMENT_LIMITS.maxImageSizeBytes,
  maxVideoBytes: PROTOTYPE_MOMENT_LIMITS.maxVideoSizeBytes,
  maxTotalBytes: PROTOTYPE_MOMENT_LIMITS.maxTotalSizeBytes,
  maxVideoDurationSeconds: PROTOTYPE_MOMENT_LIMITS.maxVideoDurationSec,
  videoEnabled: false,
  supportedPhotoTypes: ['image/jpeg', 'image/png', 'image/webp'],
  supportedVideoTypes: ['video/mp4', 'video/webm'],
  mediaUrlTtlSeconds: 300,
};

export type MomentMediaKind = 'image' | 'video';

export type MomentMediaUploadStatus =
  | 'queued'
  | 'uploading'
  | 'processing'
  | 'ready'
  | 'failed';

export type MomentMediaErrorCode =
  | 'upload_failed'
  | 'processing_failed'
  | 'file_too_large'
  | 'total_size_exceeded'
  | 'duration_exceeded'
  | 'video_disabled'
  | 'unsupported_format';

export interface MomentMediaItem {
  id: string;
  attachmentId?: string;
  kind: MomentMediaKind;
  uri: string;
  thumbnailUri?: string;
  thumbnailHeaders?: Record<string, string>;
  thumbnailAvailable?: boolean;
  urlExpiresAt?: string;
  isServerBacked?: boolean;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  durationSec?: number;
  uploadStatus: MomentMediaUploadStatus;
  uploadProgress: number;
  errorCode?: MomentMediaErrorCode;
  playbackError?: boolean;
}

export type MomentVisibility = 'meetup_only' | 'meetup_and_friends';

export interface MomentPost {
  id: string;
  meetupId: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  caption: string;
  visibility: MomentVisibility;
  status?: MomentPostStatus;
  createdAt: string;
  media: MomentMediaItem[];
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
}


/** FE-34/35 — bình luận trên một bài Khoảnh khắc */
export interface MomentComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  text: string;
  createdAt: string;
  updatedAt?: string | null;
  parentCommentId?: string | null;
  likeCount?: number;
  likedByMe?: boolean;
  isDeleted?: boolean;
  /** sending/failed chỉ có ở bình luận của mình vừa gửi */
  status?: 'sending' | 'failed';
}

/** FE-34 — trạng thái tải album của một meetup */
export type MomentAlbumStatus = 'loading' | 'error' | 'ready';

/**
 * FE-35 — quyền xem một bài theo người xem:
 * - ok: được xem
 * - deleted: tác giả đã xóa / không còn tồn tại
 * - no_permission: bài chỉ cho thành viên meetup mà người xem không thuộc meetup đó
 */
export type MomentPostAccess = 'ok' | 'deleted' | 'no_permission';
