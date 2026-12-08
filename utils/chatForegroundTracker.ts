/**
 * Tracks the currently focused chat screen so foreground push notifications
 * for that exact meetup or direct conversation are suppressed cleanly while refreshing messages.
 */
export type ActiveChatTarget =
  | { type: 'meetup'; meetupId: string; refreshLatest: () => void }
  | { type: 'direct'; peerId: string; refreshLatest: () => void };

let activeChatTarget: ActiveChatTarget | null = null;

export function setActiveChatTarget(target: ActiveChatTarget | null): void {
  activeChatTarget = target;
}

export function getActiveChatTarget(): ActiveChatTarget | null {
  return activeChatTarget;
}

