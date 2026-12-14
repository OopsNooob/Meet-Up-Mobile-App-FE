import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

const GENERIC_MIME_TYPES = new Set([
  '',
  'application/octet-stream',
  '*/*',
  'image/*',
  'video/*',
]);

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.3gp': 'video/3gpp',
  '.avi': 'video/x-msvideo',
};

const MIME_TO_DEFAULT_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

function extractExtension(input?: string | null): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const stripped = trimmed.split(/[?#]/)[0] ?? '';
  let decoded = stripped;
  try {
    decoded = decodeURIComponent(stripped);
  } catch {
    decoded = stripped;
  }
  const match = decoded.match(/(\.[a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Infers a normalized MIME type from the reported MIME, filename, or URI extension.
 * Generic MIME values such as `application/octet-stream` fall back to filename/URI
 * extension lookup; unsupported concrete MIME types remain unchanged for validation.
 */
export function inferMomentMimeType(
  rawMime?: string | null,
  fileName?: string | null,
  uri?: string | null,
  fallbackKind: 'image' | 'video' = 'image'
): string {
  const cleaned = rawMime?.trim().toLowerCase() ?? '';
  if (cleaned === 'image/jpg') return 'image/jpeg';
  if (cleaned && !GENERIC_MIME_TYPES.has(cleaned)) {
    return cleaned;
  }

  const fromName = extractExtension(fileName);
  if (fromName && EXT_TO_MIME[fromName]) {
    return EXT_TO_MIME[fromName];
  }

  const fromUri = extractExtension(uri);
  if (fromUri && EXT_TO_MIME[fromUri]) {
    return EXT_TO_MIME[fromUri];
  }

  return fallbackKind === 'video' ? 'video/mp4' : 'image/jpeg';
}

/**
 * Resolves Moment media kind when platform pickers omit `asset.type`.
 */
export function inferMomentKind(
  assetType?: string | null,
  mimeType?: string | null
): 'image' | 'video' {
  if (assetType === 'video') return 'video';
  if (mimeType && mimeType.trim().toLowerCase().startsWith('video/')) {
    return 'video';
  }
  return 'image';
}

/**
 * Returns a canonical filename extension matching a supported Moment MIME type.
 */
export function getDefaultExtensionForMime(
  mimeType: string,
  kind: 'image' | 'video'
): string {
  return (
    MIME_TO_DEFAULT_EXT[mimeType.trim().toLowerCase()] ??
    (kind === 'video' ? '.mp4' : '.jpg')
  );
}

/**
 * Converts expo-image-picker video duration (milliseconds) to exact float seconds.
 */
export function durationMsToSeconds(durationMs?: number | null): number | undefined {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) {
    return undefined;
  }
  return durationMs / 1000;
}

/**
 * Formats known video duration seconds as `m:ss`, returning `null` when unknown.
 */
export function formatMomentDuration(sec?: number | null): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) {
    return null;
  }
  const total = Math.max(1, Math.round(sec));
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Resolves actual local byte size via `FileSystem.getInfoAsync` when picker metadata omits `fileSize`.
 */
export async function resolveLocalFileSizeBytes(
  uri: string,
  reportedSize?: number | null,
  fallbackKind: 'image' | 'video' = 'image'
): Promise<number> {
  if (typeof reportedSize === 'number' && Number.isFinite(reportedSize) && reportedSize > 0) {
    return reportedSize;
  }
  if (Platform.OS !== 'web' && uri) {
    try {
      const info = await FileSystem.getInfoAsync(uri);
      if (info.exists && 'size' in info && typeof info.size === 'number' && info.size > 0) {
        return info.size;
      }
    } catch {
      // Ignore probe error and fall back to safe default estimate
    }
  }
  return fallbackKind === 'video' ? 5_000_000 : 1_500_000;
}

