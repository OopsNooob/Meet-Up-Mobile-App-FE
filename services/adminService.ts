import { apiClient } from '@/services/apiClient';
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
} from '@/types/api';
import { normalizeApiError } from '@/utils/apiError';

/**
 * FE-18 ↔ BE-19 — quản trị tối giản.
 *
 * Đã có trong tài liệu (STT 71–72):
 *   POST   /admin/accounts/:accountId/lock { reason } → AdminAccountLockResponse
 *   DELETE /admin/accounts/:accountId/lock            → AdminAccountLockResponse
 * ĐỀ XUẤT (chưa có trong BE, hiện chỉ mock — xem types/api.ts `Admin*Response`):
 *   GET    /admin/accounts?q=&offset=&limit=          → AdminAccountListResponse
 *   GET    /admin/reports?status=&offset=&limit=      → AdminReportListResponse
 *   PATCH  /admin/reports/:reportId { status }        → AdminReportResponse
 *   GET    /admin/metrics                             → AdminMetricsResponse
 * TODO BE-19: xác nhận path/shape các API đề xuất.
 */
export const ADMIN_PATHS = {
  accounts: '/admin/accounts',
  lock: (accountId: string) => `/admin/accounts/${encodeURIComponent(accountId)}/lock`,
  reports: '/admin/reports',
  report: (reportId: string) => `/admin/reports/${encodeURIComponent(reportId)}`,
  metrics: '/admin/metrics',
} as const;

export const ADMIN_PAGE_SIZE = 20;
export const LOCK_REASON_MAX = 500;

async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export const adminService = {
  listAccounts(params: AdminAccountListParams): Promise<AdminAccountListResponse> {
    return call(async () => (await apiClient.get<AdminAccountListResponse>(ADMIN_PATHS.accounts, { params })).data);
  },

  lock(accountId: string, reason: string): Promise<AdminAccountLockResponse> {
    const body: AdminAccountLockRequest = { reason: reason.trim().slice(0, LOCK_REASON_MAX) };
    return call(async () => (await apiClient.post<AdminAccountLockResponse>(ADMIN_PATHS.lock(accountId), body)).data);
  },

  unlock(accountId: string): Promise<AdminAccountLockResponse> {
    return call(async () => (await apiClient.delete<AdminAccountLockResponse>(ADMIN_PATHS.lock(accountId))).data);
  },

  listReports(params: AdminReportListParams): Promise<AdminReportListResponse> {
    return call(async () => (await apiClient.get<AdminReportListResponse>(ADMIN_PATHS.reports, { params })).data);
  },

  updateReport(reportId: string, status: UpdateAdminReportRequest['status']): Promise<AdminReportResponse> {
    const body: UpdateAdminReportRequest = { status };
    return call(async () => (await apiClient.patch<AdminReportResponse>(ADMIN_PATHS.report(reportId), body)).data);
  },

  getMetrics(): Promise<AdminMetricsResponse> {
    return call(async () => (await apiClient.get<AdminMetricsResponse>(ADMIN_PATHS.metrics)).data);
  },
};
