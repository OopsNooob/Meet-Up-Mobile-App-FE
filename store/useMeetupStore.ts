import { create } from 'zustand';
import {
  canRespondToInvitation,
  isMeetupActive,
  isMeetupScheduleOverdue,
  isPendingInvitation,
} from '@/constants/meetup';
import { isMeetupGoneError, meetupService, MEETUP_LIST_PAGE_SIZE, toMeetupError } from '@/services/meetupService';
import { onLogout, useAuthStore } from '@/store/useAuthStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';
import type { MeetupInviteLinkResponse } from '@/types/api';
import type { AppError } from '@/types/async';
import type { InvitationResponse, Meetup, MeetupDetail, MeetupError } from '@/types/meetup';

export interface MeetupListMeta {
  status: 'idle' | 'loading' | 'success' | 'error';
  error?: AppError;
  updatedAt?: string;
}

interface MeetupState {
  meetups: Meetup[];
  meta: MeetupListMeta;
  total: number;
  serverLoadedCount: number;
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreError: AppError | null;
  details: Record<string, MeetupDetail>;
  invitationIds: string[];
  invitationsMeta: MeetupListMeta;
  respondingIds: Record<string, InvitationResponse>;
  /**
   * FE-28: link mời đang hiệu lực mà MÌNH tạo trong phiên này (backend không có API liệt kê link).
   * Chỉ giữ trong bộ nhớ — không lưu xuống máy vì URL chứa token.
   */
  inviteLinks: Record<string, MeetupInviteLinkResponse>;

  loadMine: (options?: { reset?: boolean }) => Promise<AppError | null>;
  loadMoreMine: () => Promise<AppError | null>;
  upsert: (meetup: Meetup) => void;
  setDetail: (detail: MeetupDetail) => void;
  removeMeetup: (meetupId: string) => void;
  refreshDetail: (meetupId: string) => Promise<MeetupError | null>;

  loadInvitations: () => Promise<AppError | null>;
  respondInvitation: (meetupId: string, response: InvitationResponse) => Promise<boolean>;
  setInviteLink: (meetupId: string, link: MeetupInviteLinkResponse | null) => void;
  reset: () => void;
}

const INITIAL = {
  meetups: [] as Meetup[],
  meta: { status: 'idle' } as MeetupListMeta,
  total: 0,
  serverLoadedCount: 0,
  hasMore: false,
  loadingMore: false,
  loadMoreError: null as AppError | null,
  details: {} as Record<string, MeetupDetail>,
  invitationIds: [] as string[],
  invitationsMeta: { status: 'idle' } as MeetupListMeta,
  respondingIds: {} as Record<string, InvitationResponse>,
  inviteLinks: {} as Record<string, MeetupInviteLinkResponse>,
};

const getMyUserId = () => useAuthStore.getState().user?.id ?? null;

function getSortableMeetupMs(
  meetup?: Pick<Meetup, 'scheduledAt' | 'invitationDeadlineAt' | 'createdAt'>,
): number {
  const raw = meetup?.scheduledAt ?? meetup?.invitationDeadlineAt ?? meetup?.createdAt;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function sortMeetups(list: Meetup[]): Meetup[] {
  const now = Date.now();
  const upcoming = list
    .filter((m) => isMeetupActive(m.status) && !isMeetupScheduleOverdue(m, now))
    .sort((a, b) => getSortableMeetupMs(a) - getSortableMeetupMs(b));
  const overdue = list
    .filter((m) => isMeetupActive(m.status) && isMeetupScheduleOverdue(m, now))
    .sort((a, b) => getSortableMeetupMs(b) - getSortableMeetupMs(a));
  const closed = list
    .filter((m) => !isMeetupActive(m.status))
    .sort((a, b) => getSortableMeetupMs(b) - getSortableMeetupMs(a));
  return [...upcoming, ...overdue, ...closed];
}

const toSummary = ({ members: _members, ...meetup }: MeetupDetail): Meetup => meetup;

function syncMeetupSharingScope(meetups: Meetup[], details: Record<string, MeetupDetail>, myId: string | null) {
  if (!myId) return;
  const activeIds = meetups
    .filter((m) => {
      if (!isMeetupActive(m.status)) return false;
      if (m.organizerId === myId) return true;
      const detail = details[m.id];
      if (!detail) return false;
      const me = detail.members.find((mem) => mem.userId === myId);
      return me?.status === 'accepted';
    })
    .map((m) => m.id);
  useMeetupMembershipStore.getState().syncActiveMeetupSharingIds(activeIds);
}

function sortInvitationIds(ids: Iterable<string>, details: Record<string, MeetupDetail>): string[] {
  return [...new Set(ids)]
    .filter((id) => details[id])
    .sort((a, b) => getSortableMeetupMs(details[a]) - getSortableMeetupMs(details[b]));
}

let requestSeq = 0;
let invitationSeq = 0;
let session = 0;
let responseSeq = 0;

export const useMeetupStore = create<MeetupState>((set, get) => ({
  ...INITIAL,

  loadMine: async (options) => {
    const seq = ++requestSeq;
    if (get().meta.status !== 'success') set({ meta: { status: 'loading' } });
    const targetLimit = options?.reset
      ? MEETUP_LIST_PAGE_SIZE
      : Math.min(100, Math.max(MEETUP_LIST_PAGE_SIZE, get().serverLoadedCount));
    try {
      const page = await meetupService.listPage(0, targetLimit);
      if (seq !== requestSeq) return null;
      const loaded = page.items.length;
      const nextMeetups = sortMeetups(page.items);
      syncMeetupSharingScope(nextMeetups, get().details, getMyUserId());
      set({
        meetups: nextMeetups,
        total: page.total,
        serverLoadedCount: loaded,
        hasMore: loaded < page.total && loaded > 0,
        loadingMore: false,
        loadMoreError: null,
        meta: { status: 'success', updatedAt: new Date().toISOString() },
      });
      return null;
    } catch (err) {
      const error = err as AppError;
      if (seq !== requestSeq) return null;
      if (get().meta.status !== 'success') set({ meta: { status: 'error', error } });
      return error;
    }
  },

  loadMoreMine: async () => {
    const state = get();
    if (state.loadingMore || !state.hasMore || state.meta.status !== 'success') return null;
    const seq = requestSeq;
    const nextOffset = state.serverLoadedCount;
    set({ loadingMore: true, loadMoreError: null });
    try {
      const page = await meetupService.listPage(nextOffset, MEETUP_LIST_PAGE_SIZE);
      if (seq !== requestSeq) return null;
      const current = get();
      // BUG-014: không sắp lại toàn bộ khi tải thêm — mục mới bị chèn lên trên chỗ đang xem.
      // Giữ nguyên thứ tự các mục đã hiển thị (cập nhật tại chỗ), trang mới sắp riêng rồi nối xuống dưới.
      const incomingById = new Map(page.items.map((m) => [m.id, m]));
      const kept = current.meetups.map((m) => incomingById.get(m.id) ?? m);
      const keptIds = new Set(kept.map((m) => m.id));
      const appended = sortMeetups(page.items.filter((m) => !keptIds.has(m.id)));
      const merged = [...kept, ...appended];
      const loaded = nextOffset + page.items.length;
      syncMeetupSharingScope(merged, current.details, getMyUserId());
      set({
        meetups: merged,
        total: page.total,
        serverLoadedCount: loaded,
        hasMore: loaded < page.total && page.items.length > 0,
        loadingMore: false,
        loadMoreError: null,
      });
      return null;
    } catch (err) {
      const error = err as AppError;
      if (seq !== requestSeq) return null;
      set({ loadingMore: false, loadMoreError: error });
      return error;
    }
  },

  upsert: (meetup) => {
    set((s) => {
      const existed = s.meetups.some((m) => m.id === meetup.id);
      const next = sortMeetups([...s.meetups.filter((m) => m.id !== meetup.id), meetup]);
      syncMeetupSharingScope(next, s.details, getMyUserId());
      return {
        meetups: next,
        total: existed ? Math.max(next.length, s.total) : Math.max(next.length, s.total + (s.meta.status === 'success' ? 1 : 0)),
        serverLoadedCount: !existed && s.meta.status === 'success' ? s.serverLoadedCount + 1 : s.serverLoadedCount,
      };
    });
  },

  setDetail: (detail) => {
    const myId = getMyUserId();
    const myMember = myId ? detail.members.find((m) => m.userId === myId) : undefined;
    const isMyAcceptedActive =
      Boolean(myId) &&
      isMeetupActive(detail.status) &&
      (detail.organizerId === myId || myMember?.status === 'accepted');
    if (isMyAcceptedActive) {
      useMeetupMembershipStore.getState().markMeetupSharingActive(detail.id);
    }
    set((s) => {
      const details = { ...s.details, [detail.id]: detail };
      const ids = s.invitationIds.filter((id) => id !== detail.id);
      if (isPendingInvitation(detail, myId)) ids.push(detail.id);
      const inList = s.meetups.some((m) => m.id === detail.id);
      const nextMeetups =
        inList || s.meta.status === 'success'
          ? sortMeetups([...s.meetups.filter((m) => m.id !== detail.id), toSummary(detail)])
          : s.meetups;
      if (!isMyAcceptedActive) {
        syncMeetupSharingScope(nextMeetups, details, myId);
      }
      return {
        details,
        invitationIds: sortInvitationIds(ids, details),
        meetups: nextMeetups,
      };
    });
  },

  removeMeetup: (meetupId) => {
    set((s) => {
      const { [meetupId]: _removed, ...details } = s.details;
      const existed = s.meetups.some((m) => m.id === meetupId);
      const meetups = s.meetups.filter((m) => m.id !== meetupId);
      syncMeetupSharingScope(meetups, details, getMyUserId());
      return {
        details,
        invitationIds: s.invitationIds.filter((id) => id !== meetupId),
        meetups,
        total: existed ? Math.max(meetups.length, s.total - 1) : s.total,
        serverLoadedCount: existed ? Math.max(0, s.serverLoadedCount - 1) : s.serverLoadedCount,
      };
    });
  },

  refreshDetail: async (meetupId) => {
    const s = session;
    try {
      const detail = await meetupService.get(meetupId);
      if (s === session) get().setDetail(detail);
      return null;
    } catch (err) {
      const error = toMeetupError(err);
      if (s === session && isMeetupGoneError(error)) get().removeMeetup(meetupId);
      return error;
    }
  },

  loadInvitations: async () => {
    const myId = getMyUserId();
    if (!myId) return null;
    const s = session;
    const seq = ++invitationSeq;
    const responseSeqAtStart = responseSeq;
    if (get().invitationsMeta.status !== 'success') set({ invitationsMeta: { status: 'loading' } });
    try {
      const fetched = await meetupService.listInvitedMeetupDetails(myId);
      if (s !== session || seq !== invitationSeq) return null;
      if (responseSeq !== responseSeqAtStart) return get().loadInvitations();
      set((st) => {
        const details = { ...st.details };
        fetched.forEach((d) => (details[d.id] = d));
        const pendingIds = fetched.filter((d) => isPendingInvitation(d, myId)).map((d) => d.id);
        const keep = st.invitationIds.filter((id) => st.respondingIds[id]);
        return {
          details,
          invitationIds: sortInvitationIds([...pendingIds, ...keep], details),
          invitationsMeta: { status: 'success', updatedAt: new Date().toISOString() },
        };
      });
      return null;
    } catch (err) {
      const error = toMeetupError(err);
      if (s !== session || seq !== invitationSeq) return null;
      if (get().invitationsMeta.status !== 'success') set({ invitationsMeta: { status: 'error', error } });
      return error;
    }
  },

  respondInvitation: async (meetupId, response) => {
    if (get().respondingIds[meetupId]) return false;
    const s = session;
    set((st) => ({ respondingIds: { ...st.respondingIds, [meetupId]: response } }));
    try {
      const detail = await meetupService.respondInvitation(meetupId, response);
      if (s !== session) return true;
      responseSeq += 1;
      if (detail) get().setDetail(detail);
      else if (await get().refreshDetail(meetupId)) {
        const cached = get().details[meetupId];
        const myId = getMyUserId();
        if (cached && myId) {
          const status = response === 'accept' ? 'accepted' : 'declined';
          const respondedAt = new Date().toISOString();
          get().setDetail({
            ...cached,
            members: cached.members.map((m) => (m.userId === myId ? { ...m, status, respondedAt } : m)),
          });
        }
      }
      set((st) => ({ invitationIds: st.invitationIds.filter((id) => id !== meetupId) }));
      return true;
    } catch (err) {
      const error = toMeetupError(err);
      if (s === session) {
        if (isMeetupGoneError(error)) get().removeMeetup(meetupId);
        else if (error.meetupCode === 'invitation_closed') await get().refreshDetail(meetupId);
      }
      throw error;
    } finally {
      if (s === session) {
        set((st) => {
          const { [meetupId]: _done, ...rest } = st.respondingIds;
          return { respondingIds: rest };
        });
      }
    }
  },

  setInviteLink: (meetupId, link) =>
    set((s) => {
      const { [meetupId]: _old, ...rest } = s.inviteLinks;
      return { inviteLinks: link ? { ...rest, [meetupId]: link } : rest };
    }),

  reset: () => {
    session += 1;
    requestSeq += 1;
    invitationSeq += 1;
    set(INITIAL);
  },
}));

export const selectInvitations = (s: MeetupState): MeetupDetail[] =>
  s.invitationIds.map((id) => s.details[id]).filter((d): d is MeetupDetail => !!d);

export const selectRespondableInvitationCount = (s: MeetupState): number => {
  const myId = getMyUserId();
  const now = Date.now();
  return s.invitationIds.reduce((n, id) => {
    const detail = s.details[id];
    return detail && canRespondToInvitation(detail, myId, now) ? n + 1 : n;
  }, 0);
};

onLogout(() => useMeetupStore.getState().reset());
