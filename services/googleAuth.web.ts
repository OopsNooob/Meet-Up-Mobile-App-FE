import { AuthRequest, ResponseType, type DiscoveryDocument } from 'expo-auth-session';
import * as Crypto from 'expo-crypto';
import { USE_MOCK_API, type ApiError } from '@/services/apiClient';
import { MOCK_GOOGLE_ID_TOKEN } from '@/services/mock/mockAuthServer';
import i18n from '@/locales/i18n';

export type GoogleSignInResult = { type: 'success'; idToken: string } | { type: 'cancelled' };

/**
 * FE-01 bản WEB — thư viện native (googleAuth.ts) không chạy trên trình duyệt nên dùng `expo-auth-session`:
 * mở popup Google (OAuth implicit, response_type=id_token) → popup quay về `window.location.origin`
 * → `WebBrowser.maybeCompleteAuthSession()` ở app/_layout.tsx gửi kết quả về cửa sổ chính
 * → gửi idToken cho BE (`POST /auth/google/id-token`) như bản điện thoại.
 *
 * Cấu hình client **Web** trên Google Cloud (cùng EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID):
 *   - Authorized JavaScript origins: http://localhost:8081
 *   - Authorized redirect URIs:      http://localhost:8081
 *   (deploy web ở domain khác thì thêm domain đó vào cả hai mục)
 *
 * Trình duyệt chỉ cho mở popup ngay trong lúc người dùng bấm → URL đăng nhập phải dựng sẵn
 * (`prepareGoogleSignIn()` khi màn Đăng nhập mở) để lúc bấm mở popup ngay, không chờ async.
 */
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || undefined;

export const GOOGLE_SIGN_IN_AVAILABLE = USE_MOCK_API || Boolean(GOOGLE_WEB_CLIENT_ID);

const DISCOVERY: DiscoveryDocument = { authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth' };

let prepared: Promise<AuthRequest> | null = null;

function createRequest(): Promise<AuthRequest> {
  const request = new AuthRequest({
    clientId: GOOGLE_WEB_CLIENT_ID ?? '',
    redirectUri: window.location.origin,
    responseType: ResponseType.IdToken,
    scopes: ['openid', 'email', 'profile'],
    usePKCE: false,
    // Google bắt buộc nonce khi trả id_token qua implicit flow
    extraParams: { nonce: Crypto.randomUUID(), prompt: 'select_account' },
  });
  return request.makeAuthUrlAsync(DISCOVERY).then(() => request);
}

/** Dựng sẵn URL đăng nhập (gọi khi màn Đăng nhập mở). Mỗi request chỉ dùng một lần (state/nonce riêng). */
export function prepareGoogleSignIn(): void {
  if (USE_MOCK_API || !GOOGLE_SIGN_IN_AVAILABLE || typeof window === 'undefined') return;
  prepared ??= createRequest();
  prepared.catch(() => {
    prepared = null;
  });
}

const unavailable = (): ApiError => ({ code: 'google_unavailable' });

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (USE_MOCK_API) {
    const ok = window.confirm(`${i18n.t('auth.google_mock_title')}\n${i18n.t('auth.google_mock_message')}`);
    return ok ? { type: 'success', idToken: MOCK_GOOGLE_ID_TOKEN } : { type: 'cancelled' };
  }
  if (!GOOGLE_SIGN_IN_AVAILABLE) throw unavailable();

  const pending = prepared ?? createRequest();
  prepared = null;
  const request = await pending;
  try {
    const result = await request.promptAsync(DISCOVERY);
    if (result.type === 'success') {
      const idToken = result.params.id_token;
      if (!idToken) throw unavailable();
      return { type: 'success', idToken };
    }
    // Người dùng đóng popup / bấm hủy trên trang Google
    if (result.type === 'cancel' || result.type === 'dismiss' || result.type === 'locked') return { type: 'cancelled' };
    if (result.type === 'error' && result.error?.code === 'access_denied') return { type: 'cancelled' };
    if (__DEV__) console.warn(`[google-signin:web] ${result.type} ${result.type === 'error' ? result.error?.code : ''}`);
    throw unavailable();
  } finally {
    // Chuẩn bị sẵn cho lần bấm tiếp theo
    prepareGoogleSignIn();
  }
}

/** Phiên Google trên trình duyệt do Google quản lý — đăng xuất app không cần làm gì thêm */
export async function signOutFromGoogle(): Promise<void> {}
