/**
 * Shared HTTP service for Meetup Moments (album, newsfeed, mixed photo/video media)
 * matching Backend Phase 9.7–9.9 (moments.controller.ts).
 */
import { API_BASE_URL, apiClient } from '@/services/apiClient';
import { useAuthStore } from '@/store/useAuthStore';
import type {
  CreateMomentRequest,
  DeletedMomentCommentResponse,
  DeletedResponse,
  MomentAudience,
  MomentCapabilitiesResponse,
  MomentCommentLikeResponse,
  MomentCommentPageResponse,
  MomentCommentResponse,
  MomentMediaUrlResponse,
  MomentPageParams,
  MomentPageResponse,
  MomentPostResponse,
  MomentPostStatus,
  ReactNativeUploadFile,
  UUID,
} from '@/types/api';
import type { MomentComment, MomentMediaItem, MomentPost, MomentVisibility } from '@/types/moments';
import { normalizeApiError } from '@/utils/apiError';

async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

function normalizePageParams(params?: MomentPageParams): MomentPageParams | undefined {
  if (!params) return undefined;
  const query: MomentPageParams = {};
  if (params.cursor) query.cursor = params.cursor;
  if (params.limit !== undefined) query.limit = params.limit;
  return Object.keys(query).length > 0 ? query : undefined;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

export function normalizeMomentMimeType(mime?: string, kind?: 'image' | 'video'): string {
  const lower = (mime ?? '').trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (lower in MIME_TO_EXT) return lower;
  return kind === 'video' ? 'video/mp4' : 'image/jpeg';
}

export function ensureMatchingFileName(fileName: string, mimeType: string, idx: number): string {
  const normalizedMime = normalizeMomentMimeType(mimeType);
  const expectedExt = MIME_TO_EXT[normalizedMime] ?? '.jpg';
  const trimmed = fileName.trim();
  const base = trimmed.length > 0 ? trimmed.replace(/\.[^.]+$/, '') : `moment_${Date.now()}_${idx}`;
  const currentExt = trimmed.match(/(\.[^.]+)$/)?.[1]?.toLowerCase();
  if (currentExt === expectedExt || (normalizedMime === 'image/jpeg' && currentExt === '.jpeg')) {
    return `${base}${currentExt}`;
  }
  return `${base}${expectedExt}`;
}

export function visibilityToAudience(visibility: MomentVisibility): MomentAudience {
  return visibility === 'meetup_and_friends' ? 'friends' : 'members';
}

export function audienceToVisibility(audience: MomentAudience): MomentVisibility {
  return audience === 'friends' ? 'meetup_and_friends' : 'meetup_only';
}

function appendUploadFiles(
  formData: FormData,
  files: (ReactNativeUploadFile | File)[]
): void {
  files.forEach((file, idx) => {
    if (typeof File !== 'undefined' && file instanceof File) {
      formData.append('files', file);
    } else {
      const rnFile = file as ReactNativeUploadFile;
      const mimeType = normalizeMomentMimeType(
        rnFile.type,
        rnFile.type?.startsWith('video/') ? 'video' : 'image'
      );
      const safeName = ensureMatchingFileName(rnFile.name, mimeType, idx);
      // Backend FilesInterceptor('files') requires exact field name 'files' in order
      formData.append('files', {
        uri: rnFile.uri,
        name: safeName,
        type: mimeType,
      } as unknown as Blob);
    }
  });
}

function buildCreateMomentFormData(payload: CreateMomentRequest): FormData {
  const formData = new FormData();
  formData.append('clientRequestId', payload.clientRequestId);

  if (payload.content !== undefined && payload.content.trim().length > 0) {
    formData.append('content', payload.content.trim());
  }

  if (payload.audience) {
    formData.append('audience', payload.audience);
  }

  if (payload.files && payload.files.length > 0) {
    appendUploadFiles(formData, payload.files);
  }

  return formData;
}

export const momentsService = {
  /** GET /moments/capabilities */
  getCapabilities(): Promise<MomentCapabilitiesResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MomentCapabilitiesResponse>('/moments/capabilities');
      return data;
    });
  },

  /** GET /meetups/:meetupId/moments */
  listAlbum(meetupId: UUID, params?: MomentPageParams): Promise<MomentPageResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MomentPageResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/moments`,
        { params: normalizePageParams(params) }
      );
      return data;
    });
  },

  /** POST /meetups/:meetupId/moments */
  createMoment(
    meetupId: UUID,
    payload: CreateMomentRequest,
    options?: { onUploadProgress?: (pct: number) => void }
  ): Promise<MomentPostResponse> {
    return call(async () => {
      const formData = buildCreateMomentFormData(payload);
      const { data } = await apiClient.post<MomentPostResponse>(
        `/meetups/${encodeURIComponent(meetupId)}/moments`,
        formData,
        {
          timeout: 120_000,
          headers: {
            'Content-Type': 'multipart/form-data',
          },
          transformRequest: (body) => body,
          onUploadProgress: (evt) => {
            if (!options?.onUploadProgress) return;
            const total = evt.total ?? 0;
            if (total > 0) {
              const pct = Math.min(95, Math.max(5, Math.round((evt.loaded / total) * 100)));
              options.onUploadProgress(pct);
            }
          },
        }
      );
      return data;
    });
  },

  /** GET /moments/feed */
  listFeed(params?: MomentPageParams): Promise<MomentPageResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MomentPageResponse>('/moments/feed', {
        params: normalizePageParams(params),
      });
      return data;
    });
  },

  /** GET /moments/:postId */
  getPost(postId: UUID): Promise<MomentPostResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MomentPostResponse>(
        `/moments/${encodeURIComponent(postId)}`
      );
      return data;
    });
  },

  /** PUT /moments/:postId/audience */
  changeAudience(postId: UUID, audience: MomentAudience): Promise<MomentPostResponse> {
    return call(async () => {
      const { data } = await apiClient.put<MomentPostResponse>(
        `/moments/${encodeURIComponent(postId)}/audience`,
        { audience }
      );
      return data;
    });
  },

  /** PATCH /moments/:postId — update caption (empty string allowed when >= 1 attachment exists) */
  updatePostContent(postId: UUID, content: string): Promise<MomentPostResponse> {
    return call(async () => {
      const { data } = await apiClient.patch<MomentPostResponse>(
        `/moments/${encodeURIComponent(postId)}`,
        { content: content.trim() }
      );
      return data;
    });
  },

  /** PUT /moments/:postId/status — toggle published / hidden */
  changePostStatus(postId: UUID, status: MomentPostStatus): Promise<MomentPostResponse> {
    return call(async () => {
      const { data } = await apiClient.put<MomentPostResponse>(
        `/moments/${encodeURIComponent(postId)}/status`,
        { status }
      );
      return data;
    });
  },

  /** POST /moments/:postId/attachments — add photos/videos to an existing post */
  addPostAttachments(
    postId: UUID,
    files: (ReactNativeUploadFile | File)[],
    options?: { onUploadProgress?: (pct: number) => void }
  ): Promise<MomentPostResponse> {
    return call(async () => {
      const formData = new FormData();
      appendUploadFiles(formData, files);
      const { data } = await apiClient.post<MomentPostResponse>(
        `/moments/${encodeURIComponent(postId)}/attachments`,
        formData,
        {
          timeout: 120_000,
          headers: {
            'Content-Type': 'multipart/form-data',
          },
          transformRequest: (body) => body,
          onUploadProgress: (evt) => {
            if (!options?.onUploadProgress) return;
            const total = evt.total ?? 0;
            if (total > 0) {
              const pct = Math.min(95, Math.max(5, Math.round((evt.loaded / total) * 100)));
              options.onUploadProgress(pct);
            }
          },
        }
      );
      return data;
    });
  },

  /** DELETE /moments/:postId/attachments/:attachmentId */
  deletePostAttachment(postId: UUID, attachmentId: UUID): Promise<MomentPostResponse> {
    return call(async () => {
      const { data } = await apiClient.delete<MomentPostResponse>(
        `/moments/${encodeURIComponent(postId)}/attachments/${encodeURIComponent(attachmentId)}`
      );
      return data;
    });
  },

  /** DELETE /moments/:postId */
  deletePost(postId: UUID): Promise<DeletedResponse> {
    return call(async () => {
      const { data } = await apiClient.delete<DeletedResponse>(
        `/moments/${encodeURIComponent(postId)}`
      );
      return data;
    });
  },

  /** PUT /moments/:postId/like */
  likePost(postId: UUID): Promise<MomentPostResponse> {
    return call(async () => {
      const { data } = await apiClient.put<MomentPostResponse>(
        `/moments/${encodeURIComponent(postId)}/like`
      );
      return data;
    });
  },

  /** DELETE /moments/:postId/like */
  unlikePost(postId: UUID): Promise<MomentPostResponse> {
    return call(async () => {
      const { data } = await apiClient.delete<MomentPostResponse>(
        `/moments/${encodeURIComponent(postId)}/like`
      );
      return data;
    });
  },

  /** GET /moments/:postId/comments */
  listComments(postId: UUID, params?: MomentPageParams): Promise<MomentCommentPageResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MomentCommentPageResponse>(
        `/moments/${encodeURIComponent(postId)}/comments`,
        { params: normalizePageParams(params) }
      );
      return data;
    });
  },

  /** POST /moments/:postId/comments */
  addComment(postId: UUID, content: string): Promise<MomentCommentResponse> {
    return call(async () => {
      const { data } = await apiClient.post<MomentCommentResponse>(
        `/moments/${encodeURIComponent(postId)}/comments`,
        { content: content.trim() }
      );
      return data;
    });
  },

  /** PATCH /moments/comments/:commentId */
  editComment(commentId: UUID, content: string): Promise<MomentCommentResponse> {
    return call(async () => {
      const { data } = await apiClient.patch<MomentCommentResponse>(
        `/moments/comments/${encodeURIComponent(commentId)}`,
        { content: content.trim() }
      );
      return data;
    });
  },

  /** POST /moments/comments/:commentId/replies */
  replyToComment(commentId: UUID, content: string): Promise<MomentCommentResponse> {
    return call(async () => {
      const { data } = await apiClient.post<MomentCommentResponse>(
        `/moments/comments/${encodeURIComponent(commentId)}/replies`,
        { content: content.trim() }
      );
      return data;
    });
  },

  /** PUT /moments/comments/:commentId/like */
  likeComment(commentId: UUID): Promise<MomentCommentLikeResponse> {
    return call(async () => {
      const { data } = await apiClient.put<MomentCommentLikeResponse>(
        `/moments/comments/${encodeURIComponent(commentId)}/like`
      );
      return data;
    });
  },

  /** DELETE /moments/comments/:commentId/like */
  unlikeComment(commentId: UUID): Promise<MomentCommentLikeResponse> {
    return call(async () => {
      const { data } = await apiClient.delete<MomentCommentLikeResponse>(
        `/moments/comments/${encodeURIComponent(commentId)}/like`
      );
      return data;
    });
  },

  /** DELETE /moments/comments/:commentId */
  deleteComment(commentId: UUID): Promise<DeletedResponse> {
    return call(async () => {
      const { data } = await apiClient.delete<DeletedResponse>(
        `/moments/comments/${encodeURIComponent(commentId)}`
      );
      return data;
    });
  },

  /** GET /moments/attachments/:attachmentId/url */
  getAttachmentUrl(attachmentId: UUID): Promise<MomentMediaUrlResponse> {
    return call(async () => {
      const { data } = await apiClient.get<MomentMediaUrlResponse>(
        `/moments/attachments/${encodeURIComponent(attachmentId)}/url`
      );
      return data;
    });
  },

  /** Authenticated source for GET /moments/attachments/:attachmentId/thumbnail (returns JPEG bytes). */
  getAttachmentThumbnailSource(attachmentId: UUID): {
    uri: string;
    headers?: Record<string, string>;
  } {
    const uri = `${API_BASE_URL}/moments/attachments/${encodeURIComponent(attachmentId)}/thumbnail`;
    const token = useAuthStore.getState().accessToken;
    return token ? { uri, headers: { Authorization: `Bearer ${token}` } } : { uri };
  },
};

export function toMomentUploadFiles(items: MomentMediaItem[]): ReactNativeUploadFile[] {
  return items
    .filter((item) => Boolean(item.uri))
    .map((item, idx) => {
      const mimeType = normalizeMomentMimeType(item.mimeType, item.kind);
      return {
        uri: item.uri,
        name: ensureMatchingFileName(item.fileName, mimeType, idx),
        type: mimeType,
      };
    });
}

export function mapMomentPostResponseToUi(
  dto: MomentPostResponse,
  meetupId: string
): MomentPost {
  const sortedAttachments = [...dto.attachments].sort((a, b) => a.position - b.position);
  return {
    id: dto.id,
    meetupId,
    authorId: dto.author?.id ?? '',
    authorName: dto.author?.displayName ?? 'MeetUp',
    authorAvatarUrl: dto.author?.avatarUrl ?? undefined,
    caption: dto.content ?? '',
    visibility: audienceToVisibility(dto.audience),
    status: dto.status ?? 'published',
    createdAt: dto.createdAt,
    likeCount: dto.likeCount,
    likedByMe: Boolean(dto.likedByMe),
    commentCount: dto.commentCount,
    media: sortedAttachments.map((att): MomentMediaItem => {
      const thumb = att.thumbnailAvailable
        ? momentsService.getAttachmentThumbnailSource(att.id)
        : undefined;
      return {
        id: att.id,
        attachmentId: att.id,
        kind: att.kind === 'video' ? 'video' : 'image',
        uri: '',
        thumbnailUri: thumb?.uri,
        thumbnailHeaders: thumb?.headers,
        thumbnailAvailable: att.thumbnailAvailable,
        fileName: `${att.kind}_${att.position + 1}.${att.mimeType.split('/')[1] ?? (att.kind === 'video' ? 'mp4' : 'jpg')}`,
        mimeType: att.mimeType,
        sizeBytes: att.bytes,
        durationSec: att.durationSeconds ?? undefined,
        uploadStatus: 'ready',
        uploadProgress: 100,
        isServerBacked: true,
      };
    }),
  };
}

export function mapMomentCommentDtoToUi(
  dto: MomentCommentResponse | DeletedMomentCommentResponse
): MomentComment {
  if ('isDeleted' in dto && dto.isDeleted) {
    return {
      id: dto.id,
      postId: dto.postId,
      authorId: '',
      authorName: '',
      text: '',
      createdAt: dto.createdAt,
      parentCommentId: null,
      likeCount: 0,
      likedByMe: false,
      isDeleted: true,
    };
  }
  return {
    id: dto.id,
    postId: dto.postId,
    authorId: dto.author?.id ?? dto.authorId,
    authorName: dto.author?.displayName ?? 'MeetUp',
    authorAvatarUrl: dto.author?.avatarUrl ?? undefined,
    text: dto.content,
    createdAt: dto.createdAt,
    parentCommentId: dto.parentCommentId ?? null,
    likeCount: dto.likeCount ?? 0,
    likedByMe: Boolean(dto.likedByMe),
    isDeleted: false,
  };
}

