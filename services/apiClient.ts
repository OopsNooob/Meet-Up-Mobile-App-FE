import axios, {
  create,
  getAdapter,
  isAxiosError,
  isCancel,
  type AxiosAdapter,
  type AxiosError,
  type AxiosRequestConfig,
} from 'axios';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { toAppError, type AppError, type AppErrorCode } from '@/types/async';
import type { LogoutReason } from '@/types/auth';
import { networkStatus } from './networkStatus';

/**
 * Axios instance dùng chung cho mọi service gọi backend.
 * - Tự gắn `Authorization: Bearer <accessToken>`
 * - 401 → làm mới token (nhiều request lỗi cùng lúc chỉ gọi refresh MỘT lần) rồi thử lại request gốc đúng 1 lần
 * - Refresh thất bại / tài khoản bị khóa → báo store kết thúc phiên (về màn Đăng nhập)
 * - Lỗi luôn được chuẩn hóa thành `ApiError` (AppError + status) → dùng thẳng với ErrorState/AsyncView
 */

const LOCAL_API_HOST = /^(https?:\/\/)(localhost|127\.0\.0\.1|10\.0\.2\.2)(?=[:/]|$)/;
const PRIVATE_IPV4 = /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/**
 * Dev trên máy thật: `localhost`/`10.0.2.2` trong .env không trỏ tới máy tính → thay bằng IP LAN mà app
 * đang dùng để tải bundle từ Metro (`hostUri`, vd. "192.168.1.77:8081").
 * Trên Android Emulator / iOS Simulator (`!Device.isDevice`): giữ nguyên `10.0.2.2` / `localhost` để không bị
 * rớt mạng khi IP Wi-Fi LAN thay đổi hoặc firewall chặn.
 */
function resolveDevHost(url: string): string {
  if (!__DEV__ || Platform.OS === 'web' || !LOCAL_API_HOST.test(url)) return url;
  if (!Device.isDevice) return url;
  const metroHost = Constants.expoConfig?.hostUri?.split(':')[0];
  return metroHost && PRIVATE_IPV4.test(metroHost) ? url.replace(LOCAL_API_HOST, `$1${metroHost}`) : url;
}

// Web chạy trong trình duyệt: không gọi được 10.0.2.2 (chỉ có trong Android emulator) và cần CORS
// → dùng EXPO_PUBLIC_WEB_API_URL (proxy `npm run proxy:web`) nếu có
export const API_BASE_URL = resolveDevHost(
  (Platform.OS === 'web' ? process.env.EXPO_PUBLIC_WEB_API_URL : undefined) ??
    process.env.EXPO_PUBLIC_API_URL ??
    'http://10.0.2.2:3000/api/v1',
);
if (__DEV__) console.log(`[api] ${API_BASE_URL}`);

// TODO BE-01: đặt EXPO_PUBLIC_USE_MOCK_API=false khi backend auth sẵn sàng
export const USE_MOCK_API = process.env.EXPO_PUBLIC_USE_MOCK_API !== 'false';

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Không gắn token, không tự refresh (login, register, refresh...) */
    skipAuth?: boolean;
    /** Có gắn token nhưng 401 thì không refresh (logout) */
    skipAuthRefresh?: boolean;
    /** Nội bộ: request đã được thử lại sau refresh */
    _retried?: boolean;
    /** Nội bộ: GET request đã được thử lại 1 lần khi rớt socket keep-alive thoáng qua */
    _networkRetried?: boolean;
  }
}

export type ApiError = AppError & {
  status?: number;
  /** Lý do khóa công khai do admin nhập — BE trả ở `details.publicReason` (chỉ có khi code = account_locked) */
  lockedReason?: string;
  /** Mã lỗi nghiệp vụ gốc trong body (vd. FRIEND_REQUEST_EXISTS) để service từng domain tự chuẩn hóa */
  serverCode?: string;
};

/** Mã lỗi nghiệp vụ backend → AppErrorCode. TODO BE-01: đối chiếu lại với mã thật của backend. */
const SERVER_ERROR_CODES: Record<string, AppErrorCode> = {
  INVALID_CREDENTIALS: 'invalid_credentials',
  ACCOUNT_LOCKED: 'account_locked',
  EMAIL_ALREADY_EXISTS: 'email_exists',
};

/** Lỗi tạm thời (mất mạng, server lỗi) — không được coi là hết phiên */
const TRANSIENT_ERROR_CODES = new Set<AppErrorCode>(['offline', 'network', 'timeout', 'server']);
export const isTransientError = (error: AppError) => TRANSIENT_ERROR_CODES.has(error.code);

const TIMEOUT_MESSAGE_REGEX = /\btimeout\b|timed out/i;

function extractNativeErrorDetail(err: AxiosError): string | undefined {
  const req = err.request as { _response?: unknown } | undefined;
  const raw =
    typeof req?._response === 'string' && req._response.trim().length > 0
      ? req._response
      : typeof err.message === 'string' && err.message.trim().length > 0
        ? err.message
        : undefined;
  if (!raw) return undefined;
  return raw
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/**
 * Trên Android, OkHttp callTimeout ném InterruptedIOException("timeout") khiến RN XHR bắn `onerror`
 * với `_response = "timeout"` thay vì `ontimeout` → kiểm tra thêm detail/message để phân biệt `timeout`.
 */
function isNativeTimeoutError(err: AxiosError): boolean {
  if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') return true;
  const detail = extractNativeErrorDetail(err);
  if (detail && TIMEOUT_MESSAGE_REGEX.test(detail)) return true;
  return typeof err.message === 'string' && TIMEOUT_MESSAGE_REGEX.test(err.message);
}

function redactLogPath(url?: string): string {
  if (!url) return '/';
  const pathOnly = url.split('?')[0] ?? '/';
  return pathOnly
    .replace(/(\/meetup-invites\/)[^/]+/gi, '$1:redacted')
    .replace(/(\/friends\/qr-sessions\/)[^/]+/gi, '$1:redacted');
}

function logDevApiError(err: unknown, error: ApiError, config?: AxiosRequestConfig) {
  if (!__DEV__) return;
  const method = (config?.method ?? 'GET').toUpperCase();
  const path = redactLogPath(config?.url);
  const axiosCode = isAxiosError(err) ? err.code : undefined;
  const detail = isAxiosError(err) ? extractNativeErrorDetail(err) : undefined;
  const parts = [
    `[api:error] ${method} ${path} -> code=${error.code}`,
    error.status !== undefined ? `status=${error.status}` : '',
    error.serverCode ? `serverCode=${error.serverCode}` : '',
    axiosCode ? `axios=${axiosCode}` : '',
    detail ? `detail=${detail}` : '',
  ].filter(Boolean);
  console.warn(parts.join(' '));
}

const MOMENT_MESSAGE_SERVER_CODES: readonly (readonly [RegExp, string])[] = [
  [/videos must be \d+ seconds or shorter/i, 'MOMENT_VIDEO_TOO_LONG'],
  [/video moments are temporarily unavailable/i, 'MOMENT_VIDEO_DISABLED'],
  [
    /file signature does not match|file type, extension, or size is invalid/i,
    'MOMENT_UNSUPPORTED_FORMAT',
  ],
  [/exceed the \d+ mb total limit/i, 'MOMENT_TOTAL_SIZE_EXCEEDED'],
  [/each video must be/i, 'MOMENT_VIDEO_TOO_LARGE'],
  [/each photo must be/i, 'MOMENT_PHOTO_TOO_LARGE'],
  [/at most \d+ files/i, 'MOMENT_TOO_MANY_FILES'],
  [/video thumbnail processing failed/i, 'MOMENT_THUMBNAIL_FAILED'],
  [/moment media upload failed/i, 'MOMENT_UPLOAD_FAILED'],
  [/file too large/i, 'MOMENT_FILE_TOO_LARGE'],
];

function inferServerCodeFromMessage(message: unknown, status?: number): string | undefined {
  const raw =
    typeof message === 'string'
      ? message
      : Array.isArray(message) && typeof message[0] === 'string'
        ? message[0]
        : '';
  for (const [pattern, code] of MOMENT_MESSAGE_SERVER_CODES) {
    if (pattern.test(raw)) return code;
  }
  if (status === 413) return 'MOMENT_FILE_TOO_LARGE';
  return undefined;
}

export function toApiError(err: unknown): ApiError {
  if (isAxiosError(err)) {
    const status = err.response?.status;
    const body = err.response?.data as
      | { code?: unknown; message?: unknown; details?: { publicReason?: unknown } }
      | undefined;
    const mapped = typeof body?.code === 'string' ? SERVER_ERROR_CODES[body.code] : undefined;
    const publicReason = body?.details?.publicReason;
    if (mapped) {
      return {
        code: mapped,
        status,
        // BE chỉ trả lý do công khai admin nhập (publicMessage) — ghi chú nội bộ không bao giờ lộ ra
        lockedReason: typeof publicReason === 'string' && publicReason.trim() ? publicReason.trim() : undefined,
      };
    }
    if (!err.response) {
      // FE-19: máy đang mất mạng → nói rõ "Bạn đang offline" thay vì đổ lỗi cho máy chủ
      if (networkStatus.isOffline()) return { code: 'offline' };
      return { code: isNativeTimeoutError(err) ? 'timeout' : 'network' };
    }
    const resolvedServerCode =
      typeof body?.code === 'string'
        ? body.code
        : inferServerCodeFromMessage(body?.message, status);
    // Không trả message thô từ server/axios (tiếng Anh, có thể lộ chi tiết) — UI dùng errors.<code>
    return {
      code: toAppError(err).code,
      status,
      ...(resolvedServerCode ? { serverCode: resolvedServerCode } : {}),
    };
  }
  if (err && typeof err === 'object' && 'code' in err) {
    const appError = toAppError(err);
    if (appError.code !== 'unknown') return { ...(err as ApiError), code: appError.code };
    // ApiError 'unknown' đã qua interceptor: giữ status/serverCode (vd. 400, 429) để nơi gọi còn phân biệt được
    const { status, serverCode } = err as ApiError;
    return {
      code: 'unknown',
      ...(typeof status === 'number' ? { status } : {}),
      ...(typeof serverCode === 'string' ? { serverCode } : {}),
    };
  }
  return { code: 'unknown' };
}

// ─── Kết nối với auth store (đăng ký từ useAuthStore để tránh import vòng) ─────────────

type AuthHandlers = {
  getAccessToken: () => string | null;
  /** Đổi refresh token lấy access token mới; ném ApiError nếu thất bại */
  refreshAccessToken: () => Promise<string>;
  onSessionInvalid: (reason: Exclude<LogoutReason, 'user'>, lockedReason?: string) => void;
};

let authHandlers: AuthHandlers | null = null;

export function registerAuthHandlers(handlers: AuthHandlers) {
  authHandlers = handlers;
}

let refreshInFlight: Promise<string> | null = null;
let refreshCount = 0;

/** Single-flight: mọi request 401 cùng lúc dùng chung một lần gọi refresh */
function refreshOnce(handlers: AuthHandlers): Promise<string> {
  if (!refreshInFlight) {
    refreshCount += 1;
    refreshInFlight = handlers.refreshAccessToken().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/** Chỉ dùng cho màn dev/auth: đếm số lần gọi refresh để kiểm tra single-flight */
export const getRefreshCount = () => refreshCount;

// ─── Instance ─────────────────────────────────────────────────────────────

export const apiClient = create({
  baseURL: API_BASE_URL,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

if (USE_MOCK_API) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createMockAdapter } = require('./mock/mockAuthServer') as typeof import('./mock/mockAuthServer');
  const realAdapter: AxiosAdapter = getAdapter(axios.defaults.adapter);
  apiClient.defaults.adapter = createMockAdapter(realAdapter);
}

apiClient.interceptors.request.use((config) => {
  const token = config.skipAuth ? null : authHandlers?.getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (response) => {
    networkStatus.markOnline();
    return response;
  },
  async (err: unknown) => {
    if (isAxiosError(err) && err.response) {
      networkStatus.markOnline();
    }
    const error = toApiError(err);
  const config = isAxiosError(err) ? err.config : undefined;
  const handlers = authHandlers;

  if (
    isAxiosError(err) &&
    !err.response &&
    !isCancel(err) &&
    config &&
    !config._networkRetried &&
    !config.signal?.aborted &&
    error.code === 'network' &&
    !networkStatus.isOffline() &&
    (config.method ?? 'get').toLowerCase() === 'get'
  ) {
    config._networkRetried = true;
    await new Promise<void>((resolve) => setTimeout(resolve, 250));
    return apiClient(config);
  }

  if (!config || !handlers || config.skipAuth) {
    logDevApiError(err, error, config);
    throw error;
  }

  // Admin khóa tài khoản giữa phiên → kết thúc phiên ngay, màn Đăng nhập hiện thông báo khóa
  if (error.code === 'account_locked' && !config.skipAuthRefresh) {
    logDevApiError(err, error, config);
    handlers.onSessionInvalid('locked', error.lockedReason);
    throw error;
  }

  if (error.status !== 401 || config.skipAuthRefresh || config._retried) {
    logDevApiError(err, error, config);
    throw error;
  }
  config._retried = true;

  const sentToken = String(config.headers.Authorization ?? '').replace(/^Bearer /, '');
  const currentToken = handlers.getAccessToken();

  let token: string;
  try {
    // Request bay trước khi refresh xong (mang token cũ) → chỉ cần thử lại với token mới
    token = currentToken && currentToken !== sentToken ? currentToken : await refreshOnce(handlers);
  } catch (refreshErr) {
    const refreshError = toApiError(refreshErr);
    logDevApiError(refreshErr, refreshError, config);
    // Mất mạng/server lỗi khi refresh: giữ phiên, báo lỗi mạng cho request gốc
    if (isTransientError(refreshError)) throw refreshError;
    handlers.onSessionInvalid(
      refreshError.code === 'account_locked' ? 'locked' : 'expired',
      refreshError.lockedReason,
    );
    throw { code: 'unauthorized', status: 401 } satisfies ApiError;
  }

  config.headers.Authorization = `Bearer ${token}`;
  return apiClient(config);
});