import { Linking } from 'react-native';

/**
 * FE-14 — dẫn đường tới địa điểm đã chốt / yêu thích bằng Google Maps (URL công khai, không cần API key).
 * App KHÔNG gửi/lưu vị trí GPS của người dùng: Google Maps tự lấy điểm xuất phát trên máy.
 * https://developers.google.com/maps/documentation/urls/get-started#directions-action
 */
export interface MapsDestination {
  name: string;
  /** Google place id (provider `google`) — giúp Maps mở đúng địa điểm */
  providerPlaceId?: string | null;
  provider?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  googleMapsUri?: string | null;
}

const isGooglePlaceId = (d: MapsDestination) =>
  !!d.providerPlaceId && (!d.provider || d.provider.toLowerCase().includes('google')) && !d.providerPlaceId.startsWith('mock');

export function buildDirectionsUrl(destination: MapsDestination): string {
  if (destination.googleMapsUri && /^https?:\/\//i.test(destination.googleMapsUri.trim())) {
    return destination.googleMapsUri.trim();
  }
  const hasCoords = typeof destination.latitude === 'number' && typeof destination.longitude === 'number';
  const params: [string, string][] = [
    ['api', '1'],
    ['destination', hasCoords ? `${destination.latitude},${destination.longitude}` : destination.name],
  ];
  if (isGooglePlaceId(destination)) params.push(['destination_place_id', destination.providerPlaceId as string]);
  const query = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `https://www.google.com/maps/dir/?${query}`;
}

/** Mở Google Maps (app nếu có, không thì trình duyệt). Trả false nếu máy không mở được. */
export async function openDirections(destination: MapsDestination): Promise<boolean> {
  try {
    await Linking.openURL(buildDirectionsUrl(destination));
    return true;
  } catch {
    return false;
  }
}
