import type { Href } from 'expo-router';
import * as Linking from 'expo-linking';

export type MeetupRouteParams = { meetupId: string };
export type PlaceRouteParams = { placeId: string };
export type PlaceExplanationParams = { placeId: string; placeName?: string };
/** FE-28: token link mời meetup — KHÔNG log giá trị này */
export type MeetupInviteRouteParams = { token: string };
/** FE-29: QR kết bạn — mã cố định (handle) hoặc QR tạm (token), đúng một trong hai */
export type FriendAddParams = { handle?: string; token?: string };
/** FE-34/35: chi tiết một bài Khoảnh khắc */
export type MomentPostRouteParams = { postId: string; commentId?: string };

export const routes = {
  login: '/login',
  register: '/register',

  tabMap: '/',
  tabMeetups: '/meetups',
  tabFriends: '/friends',
  /** FE-35: Bảng tin Khoảnh khắc */
  tabFeed: '/feed',
  tabProfile: '/profile',

  profileEdit: '/profile/edit',

  meetupCreate: '/meetup/create',
  meetupInvitations: '/meetup/invitations',
  meetupDetail: (meetupId: string) => ({ pathname: '/meetup/[meetupId]', params: { meetupId } }),
  meetupEdit: (meetupId: string) => ({ pathname: '/meetup/[meetupId]/edit', params: { meetupId } }),
  meetupPreferences: (meetupId: string) => ({
    pathname: '/meetup/[meetupId]/preferences',
    params: { meetupId },
  }),
  meetupRecommendations: (meetupId: string) => ({
    pathname: '/meetup/[meetupId]/recommendations',
    params: { meetupId },
  }),
  meetupVote: (meetupId: string) => ({ pathname: '/meetup/[meetupId]/vote', params: { meetupId } }),
  meetupChat: (meetupId: string) => ({ pathname: '/meetup/[meetupId]/chat', params: { meetupId } }),
  meetupMomentsMedia: (meetupId: string) => ({
    pathname: '/meetup/[meetupId]/moments-media',
    params: { meetupId },
  }),
  /** FE-30: bình chọn giờ rảnh + host chốt giờ */
  meetupTimePoll: (meetupId: string) => ({ pathname: '/meetup/[meetupId]/time-poll', params: { meetupId } }),
  /** FE-34: album Khoảnh khắc riêng của meetup */
  meetupMoments: (meetupId: string) => ({ pathname: '/meetup/[meetupId]/moments', params: { meetupId } }),
  meetupMomentCreate: (meetupId: string) => ({ pathname: '/meetup/[meetupId]/moments/new', params: { meetupId } }),
  /** FE-34/35: chi tiết bài (ảnh, bình luận) — cũng là đích của link chia sẻ bài */
  momentPost: (postId: string, commentId?: string) => ({
    pathname: '/moment/[postId]',
    params: commentId ? { postId, commentId } : { postId },
  }),
  directChat: (peerId: string, peerName?: string) => ({
    pathname: '/chat/[peerId]',
    params: peerName ? { peerId, peerName } : { peerId },
  }),

  friendSearch: '/friend/search',
  friendRequests: '/friend/requests',
  friendQr: '/friend/qr',
  friendScan: '/friend/scan',
  friendAddByHandle: (handle: string) => ({ pathname: '/friend/add', params: { handle } }),
  friendAddByToken: (token: string) => ({ pathname: '/friend/add', params: { token } }),

  meetupInvite: (token: string) => ({ pathname: '/invite/[token]', params: { token } }),

  placeDetail: (placeId: string) => ({ pathname: '/place/[placeId]', params: { placeId } }),
  placeExplanation: (placeId: string, placeName?: string) => ({
    pathname: '/place/[placeId]/explanation',
    params: placeName ? { placeId, placeName } : { placeId },
  }),
  history: '/history',
  favorites: '/favorites',

  settingsLocation: '/settings/location',
  settingsNearby: '/settings/nearby',

  adminUsers: '/admin/users',
  adminReports: '/admin/reports',

  devComponents: '/dev/components',
  devAuth: '/dev/auth',
} as const satisfies Record<string, Href | ((...args: string[]) => Href)>;

export const deepLinks = {
  meetup: (meetupId: string) => Linking.createURL(`/meetup/${meetupId}`),
  recommendations: (meetupId: string) => Linking.createURL(`/meetup/${meetupId}/recommendations`),
  chat: (meetupId: string) => Linking.createURL(`/meetup/${meetupId}/chat`),
  directChat: (peerId: string) => Linking.createURL(`/chat/${peerId}`),
  place: (placeId: string) => Linking.createURL(`/place/${placeId}`),
  /** FE-28: mở app/(app)/invite/[token].tsx */
  meetupInvite: (token: string) => Linking.createURL(`/invite/${encodeURIComponent(token)}`),
  /** FE-29: nội dung mã QR kết bạn → mở app/(app)/friend/add.tsx */
  friendAdd: (target: { handle: string } | { token: string }) =>
    Linking.createURL('/friend/add', { queryParams: target }),
  /** FE-35: link chia sẻ bài — người nhận mở theo đúng quyền xem của mình */
  momentPost: (postId: string) => Linking.createURL(`/moment/${encodeURIComponent(postId)}`),
  locationSettings: () => Linking.createURL('/settings/location'),
  nearbySettings: () => Linking.createURL('/settings/nearby'),
};
