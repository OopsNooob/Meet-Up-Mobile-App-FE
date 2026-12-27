import * as Clipboard from 'expo-clipboard';
import { Platform } from 'react-native';

/**
 * Sao chép văn bản vào bộ nhớ tạm của thiết bị.
 * - Native (Android/iOS): dùng `expo-clipboard` (`setStringAsync`).
 * - Web fallback: `navigator.clipboard.writeText` nếu `expo-clipboard` lỗi quyền.
 * Tuyệt đối KHÔNG log nội dung `text` vì tin nhắn có thể chứa invite/QR token.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  const value = text.trim();
  if (!value) return false;

  try {
    await Clipboard.setStringAsync(value);
    return true;
  } catch {
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.clipboard?.writeText === 'function'
    ) {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

