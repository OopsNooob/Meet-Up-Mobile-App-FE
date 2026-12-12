import type { UserDto } from '@/services/authService';
import type {
  AdminAccountResponse,
  AdminMetricsResponse,
  AdminReportResponse,
  AdminReportStatus,
} from '@/types/api';
import { getMockMeetupStats } from './mockMeetupServer';

/**
 * Mock FE-18 (BE-19): API admin. Được gọi từ adapter trong mockAuthServer.ts (dùng chung danh sách tài khoản
 * để khóa ở đây thì đăng nhập bằng tài khoản đó bị từ chối thật). TODO BE-19: xóa khi có API thật.
 */

export type MockAdminAccount = { user: UserDto; lockedReason?: string };
type Fail = (status: number, code: string) => unknown;

const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const createdAt = new Map<string, string>();

type ReportRow = Omit<AdminReportResponse, 'reporter' | 'reportedUser'> & { reporterId: string; reportedUserId: string };
let reportSeq = 0;
const report = (reporterId: string, reportedUserId: string, reason: string, status: AdminReportStatus, hoursAgo: number): ReportRow => ({
  id: `rp-${(reportSeq += 1)}`,
  reporterId,
  reportedUserId,
  reason,
  status,
  handledById: status === 'open' ? null : 'admin-1',
  handledAt: status === 'open' ? null : iso(Date.now() - (hoursAgo - 1) * HOUR),
  createdAt: iso(Date.now() - hoursAgo * HOUR),
});

const reports: ReportRow[] = [
  report('u1', 'u-locked', 'Gửi tin nhắn quấy rối trong chat nhóm.', 'open', 5),
  report('u-lan', 'u-google', 'Spam lời mời kết bạn liên tục.', 'open', 26),
  report('u1', 'u-lan', 'Đặt tên meetup phản cảm.', 'reviewing', 50),
  report('u-lan', 'u1', 'Báo cáo nhầm.', 'dismissed', 120),
];

export const isMockAdminPath = (path: string) => path.startsWith('/admin/');

function normalize(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export function handleAdminRequest(
  method: string,
  path: string,
  body: Record<string, unknown>,
  params: Record<string, unknown>,
  me: UserDto,
  accounts: MockAdminAccount[],
  fail: Fail,
): { status: number; data: unknown } | null {
  if (me.role !== 'admin') throw fail(403, 'FORBIDDEN');

  const toAccount = (a: MockAdminAccount): AdminAccountResponse => {
    if (!createdAt.has(a.user.id)) createdAt.set(a.user.id, iso(Date.now() - (createdAt.size + 3) * 24 * HOUR));
    return {
      id: a.user.id,
      email: a.user.email,
      displayName: a.user.displayName,
      avatarUrl: a.user.avatarUrl,
      role: a.user.role ?? 'user',
      isLocked: a.lockedReason !== undefined,
      lockedReason: a.lockedReason ?? null,
      lastLoginAt: null,
      createdAt: createdAt.get(a.user.id) as string,
    };
  };
  const nameOf = (userId: string) => accounts.find((a) => a.user.id === userId);
  const toReport = (r: ReportRow): AdminReportResponse => {
    const reporter = nameOf(r.reporterId);
    const reported = nameOf(r.reportedUserId);
    const { reporterId: _a, reportedUserId: _b, ...rest } = r;
    return {
      ...rest,
      reporter: reporter ? { id: reporter.user.id, displayName: reporter.user.displayName } : null,
      reportedUser: reported
        ? { id: reported.user.id, displayName: reported.user.displayName, isLocked: reported.lockedReason !== undefined }
        : null,
    };
  };
  const page = <T,>(items: T[]) => {
    const offset = Number(params.offset ?? 0);
    const limit = Number(params.limit ?? 20);
    return { items: items.slice(offset, offset + limit), total: items.length, offset, limit };
  };

  if (path === '/admin/accounts' && method === 'get') {
    const q = normalize(String(params.q ?? '').trim());
    const list = accounts.filter((a) => !q || normalize(a.user.displayName).includes(q) || a.user.email.toLowerCase().includes(q));
    return { status: 200, data: page(list.map(toAccount)) };
  }

  const lockMatch = /^\/admin\/accounts\/([^/]+)\/lock$/.exec(path);
  if (lockMatch) {
    const account = accounts.find((a) => a.user.id === decodeURIComponent(lockMatch[1]));
    if (!account) throw fail(404, 'ACCOUNT_NOT_FOUND');
    if (account.user.id === me.id) throw fail(400, 'ADMIN_SELF_LOCK');
    if (method === 'post') {
      // Giống BE: reason (ghi chú nội bộ) và publicMessage đều không bắt buộc; màn admin hiện lý do công khai
      const publicMessage = typeof body.publicMessage === 'string' ? body.publicMessage.trim() : '';
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      account.lockedReason = publicMessage || reason || '';
      return { status: 200, data: { ...toAccount(account), locked: true } };
    }
    if (method === 'delete') {
      account.lockedReason = undefined;
      return { status: 200, data: { ...toAccount(account), locked: false } };
    }
  }

  if (path === '/admin/reports' && method === 'get') {
    const status = params.status as AdminReportStatus | undefined;
    const list = reports
      .filter((r) => !status || r.status === status)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return { status: 200, data: page(list.map(toReport)) };
  }

  const reportMatch = /^\/admin\/reports\/([^/]+)$/.exec(path);
  if (reportMatch && method === 'patch') {
    const row = reports.find((r) => r.id === decodeURIComponent(reportMatch[1]));
    if (!row) throw fail(404, 'NOT_FOUND');
    const next = body.status as AdminReportStatus;
    const allowed: Record<AdminReportStatus, AdminReportStatus[]> = {
      open: ['reviewing', 'resolved', 'dismissed'],
      reviewing: ['resolved', 'dismissed'],
      resolved: [],
      dismissed: [],
    };
    if (!allowed[row.status].includes(next)) throw fail(409, 'INVALID_INPUT');
    Object.assign(row, { status: next, handledById: me.id, handledAt: new Date().toISOString() });
    return { status: 200, data: toReport(row) };
  }

  if (path === '/admin/metrics' && method === 'get') {
    const data: AdminMetricsResponse = {
      totalUsers: accounts.length,
      lockedUsers: accounts.filter((a) => a.lockedReason !== undefined).length,
      ...getMockMeetupStats(),
      openReports: reports.filter((r) => r.status === 'open').length,
      generatedAt: new Date().toISOString(),
    };
    return { status: 200, data };
  }

  return null;
}
