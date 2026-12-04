import { create } from 'zustand';
import { onLogout } from '@/store/useAuthStore';
import {
  PROTOTYPE_MOMENT_LIMITS,
  type MomentMediaItem,
  type MomentPost,
  type MomentVisibility,
} from '@/types/moments';

const SAMPLE_VIDEO_PRIMARY =
  'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';
const SAMPLE_VIDEO_SECONDARY =
  'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4';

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
          uploadStatus: 'processing',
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

export interface MomentsSimulationFlags {
  simulatePartialFailure: boolean;
  simulateBackendProcessing: boolean;
  simulatePlaybackError: boolean;
}

interface MomentsMediaStoreState {
  postsByMeetupId: Record<string, MomentPost[]>;
  draftMedia: MomentMediaItem[];
  draftCaption: string;
  draftVisibility: MomentVisibility;
  draftValidationErrorKey: string | null;
  isPublishing: boolean;
  simulationFlags: MomentsSimulationFlags;

  ensureFeedLoaded: (meetupId: string) => void;
  refreshFeed: (meetupId: string) => Promise<void>;
  addDraftAssets: (items: MomentMediaItem[]) => { addedCount: number; rejectedKey: string | null };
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
  draftMedia: [],
  draftCaption: '',
  draftVisibility: 'meetup_only',
  draftValidationErrorKey: null,
  isPublishing: false,
  simulationFlags: DEFAULT_FLAGS,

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

  addDraftAssets: (items) => {
    const current = get().draftMedia;
    const valid: MomentMediaItem[] = [];
    let rejectedKey: string | null = null;

    for (const item of items) {
      if (current.length + valid.length >= PROTOTYPE_MOMENT_LIMITS.maxFiles) {
        rejectedKey = 'moments.errors.max_files';
        break;
      }
      if (
        item.kind === 'image' &&
        item.sizeBytes > PROTOTYPE_MOMENT_LIMITS.maxImageSizeBytes
      ) {
        rejectedKey = 'moments.errors.image_too_large';
        continue;
      }
      if (
        item.kind === 'video' &&
        item.sizeBytes > PROTOTYPE_MOMENT_LIMITS.maxVideoSizeBytes
      ) {
        rejectedKey = 'moments.errors.video_too_large';
        continue;
      }
      if (
        item.kind === 'video' &&
        typeof item.durationSec === 'number' &&
        item.durationSec > PROTOTYPE_MOMENT_LIMITS.maxVideoDurationSec
      ) {
        rejectedKey = 'moments.errors.duration_exceeded';
        continue;
      }
      valid.push(item);
    }

    set((state) => ({
      draftMedia: [...state.draftMedia, ...valid],
      draftValidationErrorKey: rejectedKey,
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
    })),

  clearDraftValidationError: () => set({ draftValidationErrorKey: null }),

  setDraftCaption: (draftCaption) => set({ draftCaption }),

  setDraftVisibility: (draftVisibility) => set({ draftVisibility }),

  setSimulationFlag: (key, value) =>
    set((state) => ({
      simulationFlags: {
        ...state.simulationFlags,
        [key]: value,
      },
    })),

  publishDraft: async (meetupId, author) => {
    const state = get();
    if (state.isPublishing || state.draftMedia.length === 0) {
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

  reset: () =>
    set({
      postsByMeetupId: {},
      draftMedia: [],
      draftCaption: '',
      draftVisibility: 'meetup_only',
      draftValidationErrorKey: null,
      isPublishing: false,
      simulationFlags: DEFAULT_FLAGS,
    }),
}));

onLogout(() => useMomentsMediaStore.getState().reset());
