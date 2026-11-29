import type { TFunction } from 'i18next';
import type {
  NormalizedPlaceOpeningHours,
  PlaceBusinessStatus,
  PlacePriceLevel,
} from '@/types/api';

const DISPLAY_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

function formatTime24(hour: number, minute: number): string {
  const hh = String(Math.max(0, Math.min(23, Math.trunc(hour)))).padStart(2, '0');
  const mm = String(Math.max(0, Math.min(59, Math.trunc(minute)))).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Formats normalized Google Places opening periods into localized weekday lines (Mon-Sun).
 */
export function formatOpeningPeriods(
  hours: NormalizedPlaceOpeningHours | undefined,
  t: TFunction
): string[] {
  const periods = hours?.periods;
  if (!periods || periods.length === 0) return [];

  if (
    periods.length === 1 &&
    periods[0].open.day === 0 &&
    periods[0].open.hour === 0 &&
    periods[0].open.minute === 0 &&
    !periods[0].close
  ) {
    return [t('place_details.open_24_7')];
  }

  const byDay = new Map<number, string[]>();
  for (const period of periods) {
    const day = period.open.day;
    const openTime = formatTime24(period.open.hour, period.open.minute);
    const closeTime = period.close
      ? formatTime24(period.close.hour, period.close.minute)
      : '24:00';
    const existing = byDay.get(day) ?? [];
    existing.push(`${openTime} – ${closeTime}`);
    byDay.set(day, existing);
  }

  const lines: string[] = [];
  for (const day of DISPLAY_DAY_ORDER) {
    const slots = byDay.get(day);
    if (!slots || slots.length === 0) continue;
    const dayLabel = t(`place_details.day_${day}`);
    lines.push(`${dayLabel}: ${slots.join(', ')}`);
  }
  return lines;
}

const PRICE_LEVEL_KEYS: Record<PlacePriceLevel, string> = {
  PRICE_LEVEL_FREE: 'place_details.price_free',
  PRICE_LEVEL_INEXPENSIVE: 'place_details.price_inexpensive',
  PRICE_LEVEL_MODERATE: 'place_details.price_moderate',
  PRICE_LEVEL_EXPENSIVE: 'place_details.price_expensive',
  PRICE_LEVEL_VERY_EXPENSIVE: 'place_details.price_very_expensive',
};

export function getPriceLevelLabel(
  priceLevel: PlacePriceLevel | undefined,
  t: TFunction
): string | null {
  if (!priceLevel) return null;
  const key = PRICE_LEVEL_KEYS[priceLevel];
  return key ? t(key) : null;
}

const BUSINESS_STATUS_MAP: Record<
  PlaceBusinessStatus,
  { key: string; tone: 'success' | 'warning' | 'danger' }
> = {
  OPERATIONAL: {
    key: 'place_details.status_operational',
    tone: 'success',
  },
  CLOSED_TEMPORARILY: {
    key: 'place_details.status_closed_temporarily',
    tone: 'warning',
  },
  CLOSED_PERMANENTLY: {
    key: 'place_details.status_closed_permanently',
    tone: 'danger',
  },
};

export function getBusinessStatusInfo(
  status: PlaceBusinessStatus | undefined,
  t: TFunction
): { label: string; tone: 'success' | 'warning' | 'danger' } | null {
  if (!status) return null;
  const meta = BUSINESS_STATUS_MAP[status];
  if (!meta) return null;
  return { label: t(meta.key), tone: meta.tone };
}

/**
 * Validates that an external URL uses http(s) before passing to Linking.openURL.
 */
export function toSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * Formats a phone number into a safe `tel:` URI when it contains enough digits.
 */
export function toSafePhoneUri(phone?: string): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/[^\d+]/g, '');
  const digitCount = cleaned.replace(/\D/g, '').length;
  if (digitCount < 3) return null;
  return `tel:${cleaned}`;
}

