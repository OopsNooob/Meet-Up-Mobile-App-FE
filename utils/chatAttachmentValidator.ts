import { normalizePickedImage } from '@/utils/uploadImageNormalizer';

export const MAX_CHAT_ATTACHMENT_COUNT = 5;
export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_CHAT_MESSAGE_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/**
 * 1:1 mirror of BE `allowedMimeTypesByExtension` in `chat-attachment.service.ts`.
 */
export const ALLOWED_CHAT_MIMES_BY_EXTENSION: Record<string, readonly string[]> = {
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.gif': ['image/gif'],
  '.webp': ['image/webp'],
  '.pdf': ['application/pdf'],
  '.doc': ['application/msword'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xls': ['application/vnd.ms-excel'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.ppt': ['application/vnd.ms-powerpoint'],
  '.pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  '.txt': ['text/plain'],
  '.csv': ['text/csv', 'application/csv', 'text/plain'],
  '.md': ['text/markdown', 'text/plain'],
  '.zip': ['application/zip', 'application/x-zip-compressed'],
  '.rar': ['application/vnd.rar', 'application/x-rar-compressed'],
  '.7z': ['application/x-7z-compressed'],
  '.tar': ['application/x-tar'],
  '.gz': ['application/gzip', 'application/x-gzip'],
};

const CANONICAL_EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/csv': '.csv',
  'text/markdown': '.md',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/vnd.rar': '.rar',
  'application/x-rar-compressed': '.rar',
  'application/x-7z-compressed': '.7z',
  'application/x-tar': '.tar',
  'application/gzip': '.gz',
  'application/x-gzip': '.gz',
};

export const IMAGE_CHAT_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

/**
 * Exact OS document picker MIME filter (no catch-all wildcard, video, audio, or octet-stream).
 * Keeping only explicit image, document, and archive MIMEs blocks audio/video (.mp4/.mp3) in the system picker.
 */
export const DOCUMENT_PICKER_ALLOWED_TYPES: string[] = Array.from(
  new Set(Object.values(ALLOWED_CHAT_MIMES_BY_EXTENSION).flat())
);

export type ChatAttachmentRejectReason =
  | 'unsupported_type'
  | 'file_too_large'
  | 'total_too_large'
  | 'empty_file';

export type ValidatedChatAttachmentResult =
  | {
      ok: true;
      fileName: string;
      mimeType: string;
      bytes: number;
      kind: 'image' | 'file';
    }
  | {
      ok: false;
      reason: ChatAttachmentRejectReason;
    };

export function extractFileExtension(fileName?: string | null): string | null {
  if (!fileName) return null;
  const trimmed = fileName.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) return null;
  return trimmed.slice(dotIdx).toLowerCase();
}

export function cleanMimeType(mimeType?: string | null): string {
  const raw = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  return raw;
}

export function getChatAttachmentRejectFeedbackKey(reason: ChatAttachmentRejectReason): string {
  return `fe2.chat.attachment_${reason}`;
}

export function validateAttachmentSize(
  sizeBytes: number | null | undefined,
  currentTotalBytes: number,
  fallbackBytes: number
): { ok: true; bytes: number } | { ok: false; reason: ChatAttachmentRejectReason } {
  if (typeof sizeBytes === 'number' && Number.isFinite(sizeBytes)) {
    if (sizeBytes <= 0) {
      return { ok: false, reason: 'empty_file' };
    }
    if (sizeBytes > MAX_CHAT_ATTACHMENT_BYTES) {
      return { ok: false, reason: 'file_too_large' };
    }
    if (currentTotalBytes + sizeBytes > MAX_CHAT_MESSAGE_ATTACHMENT_BYTES) {
      return { ok: false, reason: 'total_too_large' };
    }
    return { ok: true, bytes: sizeBytes };
  }
  if (currentTotalBytes + fallbackBytes > MAX_CHAT_MESSAGE_ATTACHMENT_BYTES) {
    return { ok: false, reason: 'total_too_large' };
  }
  return { ok: true, bytes: fallbackBytes };
}

/**
 * Validates and normalizes an attachment picked via DocumentPicker / ImagePicker so it matches
 * BE `ChatAttachmentService` extension, MIME, and byte-limit rules before upload.
 */
export async function validateAndNormalizeChatDocument(
  input: {
    uri: string;
    fileName?: string | null;
    mimeType?: string | null;
    size?: number | null;
    fallbackPrefix: string;
  },
  currentTotalBytes = 0
): Promise<ValidatedChatAttachmentResult> {
  const sizeCheck = validateAttachmentSize(input.size, currentTotalBytes, 128 * 1024);
  if (!sizeCheck.ok) {
    return sizeCheck;
  }

  const normalizedMime = cleanMimeType(input.mimeType);
  let rawName = input.fileName?.trim() || input.fallbackPrefix;
  let ext = extractFileExtension(rawName);

  if (!ext && normalizedMime && CANONICAL_EXT_BY_MIME[normalizedMime]) {
    ext = CANONICAL_EXT_BY_MIME[normalizedMime];
    rawName = `${rawName}${ext}`;
  }

  if (!ext || !ALLOWED_CHAT_MIMES_BY_EXTENSION[ext]) {
    return { ok: false, reason: 'unsupported_type' };
  }

  if (IMAGE_CHAT_EXTENSIONS.has(ext)) {
    const normalizedImg = await normalizePickedImage({
      uri: input.uri,
      fileName: rawName,
      mimeType: normalizedMime || ALLOWED_CHAT_MIMES_BY_EXTENSION[ext][0],
      fallbackPrefix: input.fallbackPrefix,
    });
    const imgExt = extractFileExtension(normalizedImg.fileName);
    const imgMime = cleanMimeType(normalizedImg.mimeType);
    const allowedImgMimes = imgExt ? ALLOWED_CHAT_MIMES_BY_EXTENSION[imgExt] : undefined;
    if (!allowedImgMimes || !allowedImgMimes.includes(imgMime)) {
      return { ok: false, reason: 'unsupported_type' };
    }
    return {
      ok: true,
      fileName: normalizedImg.fileName,
      mimeType: imgMime,
      bytes: sizeCheck.bytes,
      kind: 'image',
    };
  }

  const allowedMimes = ALLOWED_CHAT_MIMES_BY_EXTENSION[ext];
  const canonicalMime = allowedMimes.includes(normalizedMime) ? normalizedMime : allowedMimes[0];

  return {
    ok: true,
    fileName: rawName,
    mimeType: canonicalMime,
    bytes: sizeCheck.bytes,
    kind: 'file',
  };
}
