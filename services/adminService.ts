import { apiClient, USE_MOCK_API } from '@/services/apiClient';
import type {
  AdminAccountListParams,
  AdminAccountListResponse,
  AdminAccountLockRequest,
  AdminAccountLockResponse,
  AdminMetricsResponse,
  AdminReportListParams,
  AdminReportListResponse,
  AdminReportResponse,
  UpdateAdminReportRequest,
  UserRole,
} from '@/types/api';
import { normalizeApiError } from '@/utils/apiError';

/**
 * FE-18 ↔ BE-19 — quản trị tối giản.
 *
 * BE thật CHỈ có:
 *   POST   /admin/accounts/:accountId/lock { reason?, publicMessage? } → { id, locked, updatedAt }
 *          reason = ghi chú nội bộ (≤500, không lộ cho người dùng); publicMessage = lý do người dùng thấy khi đăng nhập (≤300)
 *   DELETE /admin/accounts/:accountId/lock            → { id, locked, updatedAt }
 *   Lỗi: ADMIN_SELF_LOCK (khóa chính mình), ACCOUNT_NOT_FOUND (404), id sai định dạng (400).
 *
 * ĐỀ XUẤT (BE chưa có, chỉ mock trả về — bật khi `ADMIN_DIRECTORY_API_ENABLED`):
 *   GET    /admin/accounts?q=&offset=&limit=          → AdminAccountListResponse
 *   GET    /admin/reports?status=&offset=&limit=      → AdminReportListResponse
 *   PATCH  /admin/reports/:reportId { status }        → AdminReportResponse
 *   GET    /admin/metrics                             → AdminMetricsResponse
 *
 * Khi dùng BE thật, tìm tài khoản bằng GET /friends/search (chỉ trả tài khoản ĐANG hoạt động, không email,
 * không role, bỏ chính mình) → tài khoản đã khóa không tìm lại được, nên màn admin tự nhớ những tài khoản
 * mình đã khóa (store/useAdminLockStore.ts) và cho mở khóa bằng ID.
 * TODO BE-19: khi có GET /admin/accounts, /admin/reports, /admin/metrics thì bật cờ này theo BE thật.
 */
export const ADMIN_DIRECTORY_API_ENABLED = USE_MOCK_API;

export const ADMIN_PATHS = {
  accounts: '/admin/accounts',
  lock: (accountId: string) => `/admin/accounts/${encodeURIComponent(accountId)}/lock`,
  reports: '/admin/reports',
  report: (reportId: string) => `/admin/reports/${encodeURIComponent(reportId)}`,
  metrics: '/admin/metrics',
  /** Thay thế danh sách tài khoản khi BE chưa có /admin/accounts */
  userSearch: '/friends/search',
} as const;

export const ADMIN_PAGE_SIZE = 20;
/** Lý do công khai (publicMessage) */
export const LOCK_REASON_MAX = 300;
/** Ghi chú nội bộ (reason) */
export const LOCK_NOTE_MAX = 500;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isAccountId = (value: string) => UUID_RE.test(value.trim());

/**
 * Tài khoản hiển thị ở màn admin. Nguồn tìm kiếm thay thế (/friends/search) không có email/role
 * → hai trường này có thể null.
 */
export interface AdminAccountItem {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  email: string | null;
  role: UserRole | null;
  isLocked: boolean;
  lockedReason: string | null;
}
export interface AdminAccountPage {
  items: AdminAccountItem[];
  total: number;
  offset: number;
  limit: number;
}

type UserSearchPage = {
  items: { id: string; displayName: string; avatarUrl: string | null }[];
  total: number;
  offset: number;
  limit: number;
};

async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export const adminService = {
  /**
   * Danh sách tài khoản. BE thật: q rỗng → mọi tài khoản đang hoạt động; kết quả không có tài khoản đã khóa và chính mình.
   */
  listAccounts(params: AdminAccountListParams): Promise<AdminAccountPage> {
    if (ADMIN_DIRECTORY_API_ENABLED) {
      return call(async () => (await apiClient.get<AdminAccountListResponse>(ADMIN_PATHS.accounts, { params })).data);
    }
    // BE bắt buộc q (minLength 1) và tìm ILIKE theo tên/email → mọi email đều có '@' nên q='@' = tất cả tài khoản hoạt động
    const q = params.q?.trim() || '@';
    const offset = params.offset ?? 0;
    const limit = params.limit ?? ADMIN_PAGE_SIZE;
    return call(async () => {
      const { data } = await apiClient.get<UserSearchPage>(ADMIN_PATHS.userSearch, { params: { q, offset, limit } });
      return {
        ...data,
        items: data.items.map((u) => ({
          id: u.id,
          displayName: u.displayName,
          avatarUrl: u.avatarUrl,
          email: null,
          role: null,
          isLocked: false,
          lockedReason: null,
        })),
      };
    });
  },

  /** `publicReason` → người dùng thấy khi đăng nhập; `note` → chỉ admin */
  lock(accountId: string, publicReason: string, note?: string): Promise<AdminAccountLockResponse> {
    const privateNote = note?.trim().slice(0, LOCK_NOTE_MAX);
    const body: AdminAccountLockRequest = {
      publicMessage: publicReason.trim().slice(0, LOCK_REASON_MAX),
      ...(privateNote ? { reason: privateNote } : {}),
    };
    return call(async () => (await apiClient.post<AdminAccountLockResponse>(ADMIN_PATHS.lock(accountId), body)).data);
  },

  unlock(accountId: string): Promise<AdminAccountLockResponse> {
    return call(async () => (await apiClient.delete<AdminAccountLockResponse>(ADMIN_PATHS.lock(accountId.trim()))).data);
  },

  /** Chỉ mock — BE chưa có. Màn hình ẩn khi `!ADMIN_DIRECTORY_API_ENABLED`. */
  listReports(params: AdminReportListParams): Promise<AdminReportListResponse> {
    return call(async () => (await apiClient.get<AdminReportListResponse>(ADMIN_PATHS.reports, { params })).data);
  },

  /** Chỉ mock — BE chưa có. */
  updateReport(reportId: string, status: UpdateAdminReportRequest['status']): Promise<AdminReportResponse> {
    const body: UpdateAdminReportRequest = { status };
    return call(async () => (await apiClient.patch<AdminReportResponse>(ADMIN_PATHS.report(reportId), body)).data);
  },

  /** Chỉ mock — BE chưa có. AdminMetricsCard chỉ hiện trạng thái dịch vụ khi `!ADMIN_DIRECTORY_API_ENABLED`. */
  getMetrics(): Promise<AdminMetricsResponse> {
    return call(async () => (await apiClient.get<AdminMetricsResponse>(ADMIN_PATHS.metrics)).data);
  },
};
