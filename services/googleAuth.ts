import { Alert, Platform, TurboModuleRegistry } from 'react-native';
import i18n from '@/locales/i18n';
import { USE_MOCK_API, type ApiError } from '@/services/apiClient';
import { MOCK_GOOGLE_ID_TOKEN } from '@/services/mock/mockAuthServer';

export type GoogleSignInResult = { type: 'success'; idToken: string } | { type: 'cancelled' };

type GoogleSigninModule = typeof import('@react-native-google-signin/google-signin');

/**
 * FE-01 — lấy Google ID token rồi gửi cho backend (`POST /auth/google/id-token`, xem authService).
 * Người dùng hủy → `{ type: 'cancelled' }` (KHÔNG phải lỗi, UI không hiện thông báo lỗi).
 *
 * Dùng `@react-native-google-signin/google-signin` (Expo khuyên dùng — https://docs.expo.dev/guides/google-authentication/).
 * Là thư viện native → chỉ chạy trên development/production build, KHÔNG chạy trên Expo Go.
 *
 * Cấu hình (Google Cloud Console, cùng project với BE):
 *   - OAuth client loại **Web** → `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (FE) và BE phải chấp nhận audience này
 *     (GOOGLE_CLIENT_ID hoặc GOOGLE_MOBILE_CLIENT_IDS).
 *   - OAuth client loại **Android**: package name của app + SHA-1 của keystore (debug/EAS). Không dùng trong code;
 *     thiếu/sai → lỗi DEVELOPER_ERROR khi đăng nhập.
 *   - iOS (khi cần): client loại iOS, reversed client ID → GOOGLE_IOS_URL_SCHEME (app.config.js).
 * Chưa có Web client ID hoặc bản build chưa có native module → nút Google bị ẩn.
 */
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || undefined;

/** Không ném lỗi như import thẳng (getEnforcing) khi bản build chưa có module native — vd. Expo Go */
const hasNativeModule = () => Platform.OS !== 'web' && TurboModuleRegistry.get('RNGoogleSignin') != null;

export const GOOGLE_SIGN_IN_AVAILABLE = USE_MOCK_API || (Boolean(GOOGLE_WEB_CLIENT_ID) && hasNativeModule());

let googleModule: GoogleSigninModule | null = null;

function loadGoogleSignin(): GoogleSigninModule {
  if (googleModule) return googleModule;
  // require trễ: chỉ nạp module native khi thật sự đăng nhập Google
  const mod = require('@react-native-google-signin/google-signin') as GoogleSigninModule;
  mod.GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
  googleModule = mod;
  return mod;
}

const unavailable = (): ApiError => ({ code: 'google_unavailable' });

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (USE_MOCK_API) return mockGoogleSignIn();
  if (!GOOGLE_SIGN_IN_AVAILABLE) throw unavailable();

  const { GoogleSignin, isErrorWithCode, statusCodes } = loadGoogleSignin();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Luôn hiện hộp chọn tài khoản (không tự dùng lại tài khoản Google của lần trước)
    await GoogleSignin.signOut().catch(() => null);
    const response = await GoogleSignin.signIn();
    if (response.type === 'cancelled') return { type: 'cancelled' };
    const idToken = response.data.idToken;
    if (!idToken) throw unavailable();
    return { type: 'success', idToken };
  } catch (err) {
    if (isErrorWithCode(err)) {
      // Đang có một lần đăng nhập khác chạy → coi như hủy lần bấm này
      if (err.code === statusCodes.IN_PROGRESS) return { type: 'cancelled' };
      if (__DEV__) console.warn(`[google-signin] code=${err.code}`);
      // PLAY_SERVICES_NOT_AVAILABLE, DEVELOPER_ERROR (sai SHA-1/package/client ID)...
      throw unavailable();
    }
    throw err;
  }
}

/** Chỉ bản web cần dựng sẵn URL đăng nhập (xem googleAuth.web.ts) — điện thoại không cần */
export function prepareGoogleSignIn(): void {}

/** Đăng xuất khỏi Google trên máy (không ảnh hưởng phiên BE). Không ném lỗi. */
export async function signOutFromGoogle(): Promise<void> {
  if (USE_MOCK_API || !GOOGLE_SIGN_IN_AVAILABLE || !googleModule) return;
  await googleModule.GoogleSignin.signOut().catch(() => null);
}

/** Giả lập hộp thoại chọn tài khoản Google: cho phép test cả nhánh thành công lẫn người dùng hủy */
function mockGoogleSignIn(): Promise<GoogleSignInResult> {
  const success: GoogleSignInResult = { type: 'success', idToken: MOCK_GOOGLE_ID_TOKEN };
  const cancelled: GoogleSignInResult = { type: 'cancelled' };
  const title = i18n.t('auth.google_mock_title');
  const message = i18n.t('auth.google_mock_message');

  if (Platform.OS === 'web') {
    return Promise.resolve(window.confirm(`${title}\n${message}`) ? success : cancelled);
  }

  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: i18n.t('common.cancel'), style: 'cancel', onPress: () => resolve(cancelled) },
        { text: i18n.t('auth.google_mock_continue'), onPress: () => resolve(success) },
      ],
      { cancelable: true, onDismiss: () => resolve(cancelled) },
    );
  });
}
