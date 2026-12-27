import { Linking } from 'react-native';
import { router, type Href } from 'expo-router';
import type { ChatLocationData, ChatMessage } from '@/components/meetup/ChatBubble';
import { routes } from '@/constants/routes';
import { parseScannedPayload } from '@/utils/qrPayload';

export type ChatLinkKind = 'in_app' | 'external';

export type ChatTextSegment =
  | { type: 'text'; text: string }
  | { type: 'link'; text: string; url: string; kind: ChatLinkKind };

export type ExtractedChatLink = { url: string; kind: ChatLinkKind };

// Chỉ nhận http(s):// và mobile:// (hoặc mobile:///). Tránh các scheme nguy hiểm (javascript:, file:, intent:, ...)
const CHAT_URL_REGEX = /(?:https?:\/\/|mobile:\/\/\/?)[^\s<>"{}|\\^`]+/gi;
const TRAILING_PUNCTUATION_REGEX = /[.,!?;:'"’”\])>]+$/;
const SAFE_ID = /^[A-Za-z0-9._~-]{1,128}$/;

function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function splitTrailingPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = '';

  while (url.length > 0) {
    const match = TRAILING_PUNCTUATION_REGEX.exec(url);
    if (!match) break;

    const lastChar = url[url.length - 1];
    // Giữ lại dấu ')' cuối cùng nếu bên trong URL có '(' tương ứng (ví dụ Wikipedia URL)
    if (lastChar === ')') {
      const openCount = (url.match(/\(/g) ?? []).length;
      const closeCount = (url.match(/\)/g) ?? []).length;
      if (closeCount <= openCount) break;
    }

    trailing = lastChar + trailing;
    url = url.slice(0, -1);
  }

  return { url, trailing };
}

function parseMobilePathSegments(url: string): string[] | null {
  const match = /^mobile:\/\/\/?([^?#]*)/i.exec(url.trim());
  if (!match) return null;
  return (match[1] ?? '').split('/').filter(Boolean).map(safeDecode);
}

/**
 * Chuyển deep link `mobile://...` hợp lệ sang Href nội bộ của Expo Router.
 * Trả về `null` nếu không phải link `mobile://` hoặc route không được hỗ trợ.
 */
export function resolveChatInAppHref(url: string): Href | null {
  if (!/^mobile:\/\/\/?/i.test(url.trim())) return null;

  const parsed = parseScannedPayload(url);
  if (parsed?.kind === 'meetup_invite') {
    return routes.meetupInvite(parsed.token);
  }
  if (parsed?.kind === 'friend_handle') {
    return routes.friendAddByHandle(parsed.handle);
  }
  if (parsed?.kind === 'friend_token') {
    return routes.friendAddByToken(parsed.token);
  }

  const segments = parseMobilePathSegments(url);
  if (!segments || segments.length === 0) return null;

  const head = segments[0].toLowerCase();
  if (segments.length === 2 && SAFE_ID.test(segments[1])) {
    if (head === 'moment') return routes.momentPost(segments[1]);
    if (head === 'meetup') return routes.meetupDetail(segments[1]);
    if (head === 'place') return routes.placeDetail(segments[1]);
  }

  if (segments.length === 3 && head === 'meetup' && SAFE_ID.test(segments[1])) {
    const sub = segments[2].toLowerCase();
    if (sub === 'recommendations') return routes.meetupRecommendations(segments[1]);
    if (sub === 'chat') return routes.meetupChat(segments[1]);
  }

  return null;
}

/**
 * Tách nội dung tin nhắn thành các đoạn văn bản thường và liên kết bấm được.
 * - `mobile://...` chỉ thành link nếu map được sang route nội bộ hợp lệ (tránh tạo link hỏng).
 * - `http://` và `https://` là link ngoài.
 */
export function splitChatTextWithLinks(text: string): ChatTextSegment[] {
  if (!text) return [];

  const segments: ChatTextSegment[] = [];
  CHAT_URL_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = CHAT_URL_REGEX.exec(text)) !== null) {
    const matchStart = match.index;
    const rawMatch = match[0];

    if (matchStart > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, matchStart) });
    }

    const { url, trailing } = splitTrailingPunctuation(rawMatch);
    const inAppHref = resolveChatInAppHref(url);

    if (inAppHref) {
      segments.push({ type: 'link', text: url, url, kind: 'in_app' });
    } else if (/^https?:\/\//i.test(url)) {
      segments.push({ type: 'link', text: url, url, kind: 'external' });
    } else {
      segments.push({ type: 'text', text: url });
    }

    if (trailing) {
      segments.push({ type: 'text', text: trailing });
    }

    lastIndex = matchStart + rawMatch.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return segments;
}

/** Trích xuất danh sách liên kết duy nhất (giữ nguyên thứ tự xuất hiện) trong tin nhắn. */
export function extractChatLinks(text: string): ExtractedChatLink[] {
  const seen = new Set<string>();
  const links: ExtractedChatLink[] = [];

  for (const segment of splitChatTextWithLinks(text)) {
    if (segment.type !== 'link' || seen.has(segment.url)) continue;
    seen.add(segment.url);
    links.push({ url: segment.url, kind: segment.kind });
  }

  return links;
}

/** Mở liên kết trong tin nhắn (in-app bằng Expo Router, external bằng Linking). */
export async function openChatLink(url: string): Promise<boolean> {
  const href = resolveChatInAppHref(url);
  if (href) {
    router.push(href);
    return true;
  }

  if (/^https?:\/\//i.test(url)) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

export function formatLocationForCopy(location: ChatLocationData): string {
  const coords = `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
  const address = location.address?.trim();
  return address ? `${address}\n${coords}` : coords;
}

export function hasChatMessageActions(message: ChatMessage): boolean {
  return message.text.trim().length > 0 || Boolean(message.location);
}

