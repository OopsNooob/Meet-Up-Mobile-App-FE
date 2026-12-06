export const PROTOTYPE_MOMENT_LIMITS = {
  maxFiles: 6,
  maxImageSizeBytes: 10 * 1024 * 1024,
  maxVideoSizeBytes: 50 * 1024 * 1024,
  maxVideoDurationSec: 60,
} as const;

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
  | 'duration_exceeded'
  | 'unsupported_format';

export interface MomentMediaItem {
  id: string;
  kind: MomentMediaKind;
  uri: string;
  thumbnailUri?: string;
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
