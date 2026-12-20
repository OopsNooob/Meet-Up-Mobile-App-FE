import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

export type DetectedImageFormat = {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  ext: '.jpg' | '.png' | '.webp' | '.gif';
};

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Prefix(b64: string, maxBytes = 16): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.min(maxBytes, Math.floor((clean.length * 3) / 4)));
  let outIdx = 0;
  for (let i = 0; i + 3 < clean.length && outIdx < out.length; i += 4) {
    const a = BASE64_ALPHABET.indexOf(clean[i]);
    const b = BASE64_ALPHABET.indexOf(clean[i + 1]);
    const c = BASE64_ALPHABET.indexOf(clean[i + 2]);
    const d = BASE64_ALPHABET.indexOf(clean[i + 3]);
    if (a < 0 || b < 0) break;
    out[outIdx++] = (a << 2) | (b >> 4);
    if (c >= 0 && outIdx < out.length) out[outIdx++] = ((b & 0x0f) << 4) | (c >> 2);
    if (d >= 0 && outIdx < out.length) out[outIdx++] = ((c & 0x03) << 6) | d;
  }
  return out;
}

/**
 * Detects real image format from magic bytes in the first 12 bytes of a file.
 */
export function detectImageFormatFromBytes(bytes: Uint8Array): DetectedImageFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: '.jpg' };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: '.png' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return { mimeType: 'image/webp', ext: '.webp' };
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 && // G
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x38 && // 8
    (bytes[4] === 0x37 || bytes[4] === 0x39) && // 7 or 9
    bytes[5] === 0x61 // a
  ) {
    return { mimeType: 'image/gif', ext: '.gif' };
  }
  return null;
}

function replaceExtension(fileName: string, ext: string, fallbackBase: string): string {
  const trimmed = fileName.trim();
  const base = trimmed ? trimmed.replace(/\.[^.]+$/, '') : fallbackBase;
  const safeBase = base || fallbackBase;
  const currentExt = trimmed.match(/(\.[^.]+)$/)?.[1]?.toLowerCase();
  if (currentExt === ext || (ext === '.jpg' && currentExt === '.jpeg')) {
    return `${safeBase}${currentExt}`;
  }
  return `${safeBase}${ext}`;
}

/**
 * Inspects local image magic bytes so declared `fileName` extension and `mimeType`
 * always match the actual binary payload (prevents Android .webp/.jpg mismatches on BE upload).
 */
export async function normalizePickedImage(input: {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  fallbackPrefix?: string;
}): Promise<{ fileName: string; mimeType: string }> {
  const fallbackBase = `${input.fallbackPrefix ?? 'image'}-${Date.now()}`;
  const rawName = input.fileName?.trim() || `${fallbackBase}.jpg`;
  const cleanedMime = (input.mimeType ?? '').trim().toLowerCase();
  let mimeType =
    cleanedMime === 'image/jpg'
      ? 'image/jpeg'
      : cleanedMime || 'image/jpeg';

  if (Platform.OS !== 'web' && input.uri) {
    try {
      const b64 = await FileSystem.readAsStringAsync(input.uri, {
        encoding: 'base64',
        position: 0,
        length: 16,
      });
      const bytes = decodeBase64Prefix(b64.slice(0, 24), 16);
      const detected = detectImageFormatFromBytes(bytes);
      if (detected) {
        mimeType = detected.mimeType;
        return {
          fileName: replaceExtension(rawName, detected.ext, fallbackBase),
          mimeType,
        };
      }
    } catch {
      // Ignore header read failures on exotic URIs and align extension with MIME below
    }
  }

  const extFromMime: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
  };
  const targetExt = extFromMime[mimeType];
  return {
    fileName: targetExt ? replaceExtension(rawName, targetExt, fallbackBase) : rawName,
    mimeType,
  };
}

