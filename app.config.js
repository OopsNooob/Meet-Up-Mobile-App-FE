/**
 * Google Maps key cho Android (chỉ dùng ở development/production build, Expo Go KHÔNG đọc key này).
 * Key lấy từ biến môi trường GOOGLE_MAPS_API_KEY: `.env` khi build local, EAS env khi build bằng EAS.
 * Theo tài liệu Expo SDK 57: khai báo qua config plugin `react-native-maps` (androidGoogleMapsApiKey).
 * Thiếu key → dùng key giả để app không crash khi mở bản đồ (bản đồ sẽ hiện đen kèm logo Google).
 */
/* global __dirname */ // file chạy trong Node (CommonJS), không phải bundle của app
const fs = require('node:fs');
const path = require('node:path');

const MAPS_PLUGIN = 'react-native-maps';
const GOOGLE_SIGNIN_PLUGIN = '@react-native-google-signin/google-signin';

/**
 * Đọc 1 biến: ưu tiên process.env, sau đó mới đến file `.env` local.
 * Cần đọc thẳng file vì EAS CLI cố ý tắt dotenv (EXPO_NO_DOTENV=1) khi đọc config,
 * mà owner/projectId phải biết TRƯỚC thì EAS mới chọn đúng project (và EAS env của project đó).
 * Chỉ dùng cho biến chọn project; các biến khác (Maps key…) lấy từ EAS env như thiết kế của EAS.
 */
function readLocalVar(name) {
  if (process.env[name]) return process.env[name];
  try {
    const content = fs.readFileSync(path.resolve(__dirname, '.env'), 'utf8');
    const match = content.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*?)\\s*$`, 'm'));
    return match?.[1].replace(/^['"]|['"]$/g, '') || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Firebase (FCM) cho Android: EAS file env GOOGLE_SERVICES_JSON, hoặc file ./google-services.json local.
 * Không có file → bỏ cấu hình để build vẫn chạy (chỉ thiếu thông báo đẩy), thay vì lỗi "File not found".
 */
function resolveGoogleServicesFile(fromConfig) {
  const candidate = process.env.GOOGLE_SERVICES_JSON || fromConfig || './google-services.json';
  return fs.existsSync(path.resolve(__dirname, candidate)) ? candidate : undefined;
}

module.exports = ({ config }) => {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || 'DUMMY_API_KEY_TO_PREVENT_CRASH';
  const plugins = (config.plugins ?? []).filter((p) => (Array.isArray(p) ? p[0] : p) !== MAPS_PLUGIN);
  const { googleMaps: _legacyGoogleMaps, ...androidConfig } = config.android?.config ?? {};
  const { googleServicesFile: configuredFile, ...android } = config.android ?? {};
  const googleServicesFile = resolveGoogleServicesFile(configuredFile);

  // Project EAS riêng của từng dev (build thử bằng tài khoản Expo của mình) mà không sửa app.json:
  // đặt EXPO_OWNER + EAS_PROJECT_ID trong `.env` (local) và trong EAS env của project đó (server).
  // Không đặt → dùng project chung trong app.json.
  const owner = readLocalVar('EXPO_OWNER') || config.owner;
  const projectId = readLocalVar('EAS_PROJECT_ID') || config.extra?.eas?.projectId;

  return {
    ...config,
    owner,
    extra: { ...config.extra, eas: { ...config.extra?.eas, projectId } },
    android: {
      ...android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
      config: androidConfig,
    },
    plugins: [
      ...plugins,
      [MAPS_PLUGIN, { androidGoogleMapsApiKey: apiKey }],
      // Google Sign-In: Android không cần plugin (autolinking là đủ). Plugin chỉ thêm URL scheme cho iOS và
      // bắt buộc có iosUrlScheme (reversed iOS client ID) → chỉ thêm khi đã có GOOGLE_IOS_URL_SCHEME.
      ...(process.env.GOOGLE_IOS_URL_SCHEME
        ? [[GOOGLE_SIGNIN_PLUGIN, { iosUrlScheme: process.env.GOOGLE_IOS_URL_SCHEME }]]
        : []),
    ],
  };
};
