import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import type { MomentMediaItem } from '@/types/moments';

type ExpoMediaLibraryModule = typeof import('expo-media-library');

let cachedMediaLibrary: ExpoMediaLibraryModule | null | undefined;
function getExpoMediaLibrary(): ExpoMediaLibraryModule | null {
  if (cachedMediaLibrary !== undefined) return cachedMediaLibrary;
  // Dev-client APK cũ chưa rebuild native module ExpoMediaLibraryNext → rơi về SAF folder picker thay vì crash
  if (Platform.OS === 'web' || !requireOptionalNativeModule('ExpoMediaLibraryNext')) {
    cachedMediaLibrary = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedMediaLibrary = require('expo-media-library') as ExpoMediaLibraryModule;
  } catch {
    cachedMediaLibrary = null;
  }
  return cachedMediaLibrary;
}

export type MomentDownloadResult =
  | { ok: true; destination: 'gallery' | 'folder'; fileName: string }
  | { ok: false; reason: 'permission_denied'; canAskAgain: boolean }
  | { ok: false; reason: 'cancelled' }
  | { ok: false; reason: 'failed' };

export interface DownloadMomentMediaOptions {
  onResolveUrl?: (attachmentId: string, forceRefresh?: boolean) => Promise<string | null>;
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

function buildSafeFileName(media: MomentMediaItem): string {
  const fallbackBase = media.kind === 'video' ? 'moment_video' : 'moment_photo';
  const defaultExt = media.kind === 'video' ? '.mp4' : '.jpg';
  const rawName = media.fileName.trim();
  const sanitized = rawName.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^\.+/, '');

  const dotIdx = sanitized.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < sanitized.length - 1) {
    return sanitized;
  }

  const mimeExt = media.mimeType ? MIME_EXTENSIONS[media.mimeType.toLowerCase()] : undefined;
  const ext = mimeExt ?? defaultExt;
  const base = sanitized || fallbackBase;
  return `${base}${ext}`;
}

function isPickerCancelledError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /cancel/i.test(message);
}

function deleteSafely(target: File | Directory | null) {
  if (!target) return;
  try {
    if (target.exists) target.delete();
  } catch {
    // Cache cleanup best-effort
  }
}

async function saveOnWeb(sourceUrl: string, fileName: string): Promise<MomentDownloadResult> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { ok: false, reason: 'failed' };
  }
  try {
    const response = await fetch(sourceUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return { ok: true, destination: 'gallery', fileName };
  } catch {
    const opened = window.open(sourceUrl, '_blank', 'noopener,noreferrer');
    return opened ? { ok: true, destination: 'gallery', fileName } : { ok: false, reason: 'failed' };
  }
}

/**
 * Tải ảnh hoặc video Khoảnh khắc về thiết bị:
 * - Native (APK có `ExpoMediaLibraryNext`): lưu thẳng vào Gallery/Photos qua `Asset.create`.
 * - Fallback APK dev cũ chưa rebuild native hoặc Expo Go: mở SAF `Directory.pickDirectoryAsync` và copy nhị phân qua stream (không đọc base64).
 * - Web: fetch blob tải xuống trình duyệt (fallback mở tab mới nếu CORS chặn).
 */
export async function downloadMomentMedia(
  media: MomentMediaItem,
  options?: DownloadMomentMediaOptions,
): Promise<MomentDownloadResult> {
  const fileName = buildSafeFileName(media);
  const onResolveUrl = options?.onResolveUrl;

  let sourceUrl = media.uri?.trim() || null;
  if (!sourceUrl && media.attachmentId && onResolveUrl) {
    sourceUrl = await onResolveUrl(media.attachmentId, false);
  }
  if (!sourceUrl) {
    return { ok: false, reason: 'failed' };
  }

  if (Platform.OS === 'web') {
    return saveOnWeb(sourceUrl, fileName);
  }

  let mediaLib = getExpoMediaLibrary();
  if (mediaLib) {
    try {
      const perm = await mediaLib.requestPermissionsAsync(true, ['photo', 'video']);
      if (!perm.granted) {
        return {
          ok: false,
          reason: 'permission_denied',
          canAskAgain: perm.canAskAgain ?? true,
        };
      }
    } catch {
      // VD: Expo Go không cho phép granular photo/video → dùng fallback SAF folder picker
      mediaLib = null;
    }
  }

  let tempDir: Directory | null = null;
  try {
    let localFile: File;
    if (sourceUrl.startsWith('file://')) {
      localFile = new File(sourceUrl);
      if (!localFile.exists) {
        return { ok: false, reason: 'failed' };
      }
    } else {
      tempDir = new Directory(
        Paths.cache,
        'moment-downloads',
        `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      );
      tempDir.create({ intermediates: true, idempotent: true });
      const tempFile = new File(tempDir, fileName);

      try {
        localFile = await File.downloadFileAsync(sourceUrl, tempFile, { idempotent: true });
      } catch {
        // Android có thể để lại tệp dở dang khi stream lỗi giữa chừng
        deleteSafely(tempFile);
        if (!media.attachmentId || !onResolveUrl) {
          return { ok: false, reason: 'failed' };
        }
        const refreshedUrl = await onResolveUrl(media.attachmentId, true);
        if (!refreshedUrl) {
          return { ok: false, reason: 'failed' };
        }
        localFile = await File.downloadFileAsync(refreshedUrl, tempFile, { idempotent: true });
      }
    }

    if (mediaLib) {
      await mediaLib.Asset.create(localFile.uri);
      return { ok: true, destination: 'gallery', fileName };
    }

    let pickedDir: Directory;
    try {
      pickedDir = await Directory.pickDirectoryAsync();
    } catch (err) {
      if (isPickerCancelledError(err)) {
        return { ok: false, reason: 'cancelled' };
      }
      return { ok: false, reason: 'failed' };
    }

    await localFile.copy(pickedDir, { overwrite: true });
    return { ok: true, destination: 'folder', fileName };
  } catch {
    return { ok: false, reason: 'failed' };
  } finally {
    deleteSafely(tempDir);
  }
}

