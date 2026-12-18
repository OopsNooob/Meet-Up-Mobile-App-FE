import { useEffect, useRef } from 'react';
import { useSocket, type SocketEvent } from '@/hooks/useSocket';
import { useAuthStore } from '@/store/useAuthStore';
import { useMeetupMembershipStore } from '@/store/useMeetupMembershipStore';

const MEETUP_EVENTS: SocketEvent[] = [
  'MeetupMemberChanged.v1',
  'MeetupMemberChanged',
  // FE-28: có người vào meetup qua link mời
  'MeetupInviteLinkAccepted.v1',
  'MeetupInviteLinkAccepted',
  'MeetupUpdated.v1',
  'MeetupTimeConfirmed.v1',
  'MeetupScheduleChanged.v1',
  'PreferenceCollectionChanged.v1',
  'MeetupCancelled.v1',
  'MeetupFinished.v1',
  'MeetupFinalized.v2',
  'MeetupFinalized.v1',
  'MeetupFinalized',
];

const COALESCE_MS = 400;
const normalizeId = (value?: string | null) => (value ?? '').trim().toLowerCase();

const hasSelfLeft = (meetupId: string) => {
  const target = normalizeId(meetupId);
  if (!target) return false;
  return useMeetupMembershipStore
    .getState()
    .selfLeftMeetupIds.some((id) => normalizeId(id) === target);
};

type RealtimeMeetupPayload = {
  meetupId?: string;
  userId?: string;
  membershipStatus?: string;
  status?: string;
  action?: string;
  changeType?: string;
} | null;

export function useMeetupRealtime(meetupId: string | undefined, onChange: () => void) {
  const { status, on, off, joinMeetup } = useSocket();
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const connected = status === 'connected';
  const wasConnected = useRef(false);

  useEffect(() => {
    if (!meetupId || !connected) return;
    const normalizedMeetupId = normalizeId(meetupId);

    joinMeetup(meetupId);
    if (wasConnected.current && !hasSelfLeft(meetupId)) {
      onChangeRef.current();
    }
    wasConnected.current = true;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = (payload: RealtimeMeetupPayload) => {
      if (payload?.meetupId && normalizeId(payload.meetupId) !== normalizedMeetupId) return;
      if (hasSelfLeft(meetupId)) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        return;
      }
      const nextStatus = (
        payload?.membershipStatus ??
        payload?.status ??
        payload?.action ??
        payload?.changeType
      )?.toLowerCase();
      const myId = useAuthStore.getState().user?.id;
      const isSelfLeftEvent = Boolean(
        payload?.userId &&
          myId &&
          normalizeId(payload.userId) === normalizeId(myId) &&
          nextStatus === 'left'
      );
      if (isSelfLeftEvent) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (!hasSelfLeft(meetupId)) {
          onChangeRef.current();
        }
      }, COALESCE_MS);
    };

    MEETUP_EVENTS.forEach((event) => on(event, handler));
    return () => {
      if (timer) clearTimeout(timer);
      MEETUP_EVENTS.forEach((event) => off(event));
    };
  }, [meetupId, connected, on, off, joinMeetup]);

  return { connected };
}
