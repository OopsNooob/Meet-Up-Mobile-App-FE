import type { TFunction } from 'i18next';

const EN_DAY_TO_INDEX: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
  'chủ nhật': 0,
  cn: 0,
  'thứ hai': 1,
  'thứ 2': 1,
  'thứ ba': 2,
  'thứ 3': 2,
  'thứ tư': 3,
  'thứ 4': 3,
  'thứ năm': 4,
  'thứ 5': 4,
  'thứ sáu': 5,
  'thứ 6': 5,
  'thứ bảy': 6,
  'thứ 7': 6,
};

function parseTimeToMinutes(token: string, inheritedPeriod?: 'AM' | 'PM'): {
  minutes: number;
  period?: 'AM' | 'PM';
} | null {
  const cleaned = token
    .replace(/\u202f|\u00a0/g, ' ')
    .trim()
    .toUpperCase();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return null;
  let hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  const period = (match[3]?.toUpperCase() as 'AM' | 'PM' | undefined) ?? inheritedPeriod;
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute < 0 || minute > 59) return null;

  if (period) {
    if (hour < 1 || hour > 12) return null;
    if (period === 'AM') {
      if (hour === 12) hour = 0;
    } else if (hour !== 12) {
      hour += 12;
    }
    return { minutes: hour * 60 + minute, period: match[3]?.toUpperCase() as 'AM' | 'PM' | undefined };
  }

  if (hour < 0 || hour > 24 || (hour === 24 && minute > 0)) return null;
  return { minutes: hour * 60 + minute };
}

function parseDayIndex(prefix: string): number | null {
  const key = prefix.trim().toLowerCase();
  return key in EN_DAY_TO_INDEX ? EN_DAY_TO_INDEX[key] : null;
}

type DayRule =
  | { type: 'closed' }
  | { type: 'open24h' }
  | { type: 'ranges'; ranges: { startMin: number; endMin: number }[] };

function parseDayLine(line: string): { dayIndex: number; rule: DayRule } | null {
  const colonIdx = line.indexOf(':');
  if (colonIdx <= 0) return null;
  const dayIndex = parseDayIndex(line.slice(0, colonIdx));
  if (dayIndex === null) return null;

  const rest = line.slice(colonIdx + 1).replace(/\u202f|\u00a0/g, ' ').trim();
  const lower = rest.toLowerCase();
  if (!rest) return null;
  if (lower.includes('closed') || lower.includes('đóng cửa')) {
    return { dayIndex, rule: { type: 'closed' } };
  }
  if (lower.includes('open 24 hours') || lower.includes('mở cửa cả ngày') || lower.includes('24 giờ')) {
    return { dayIndex, rule: { type: 'open24h' } };
  }

  const segments = rest
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const ranges: { startMin: number; endMin: number }[] = [];

  for (const seg of segments) {
    const parts = seg.split(/\s*[–—-]\s*/);
    if (parts.length !== 2) return null;
    const endParsed = parseTimeToMinutes(parts[1]);
    if (!endParsed) return null;
    // Google often omits AM/PM on the start time when both share a period (e.g. "1:00 – 5:00 PM")
    const startParsed = parseTimeToMinutes(parts[0], endParsed.period);
    if (!startParsed) return null;
    ranges.push({ startMin: startParsed.minutes, endMin: endParsed.minutes });
  }

  return ranges.length > 0 ? { dayIndex, rule: { type: 'ranges', ranges } } : null;
}

/**
 * Evaluates whether a place is open right now from Google Places `weekdayDescriptions`.
 * Handles overnight intervals (e.g. 6:00 PM – 2:00 AM checked against yesterday's schedule)
 * and returns `null` if descriptions are missing or unparseable.
 */
export function computeOpenNowFromWeekdayDescriptions(
  weekdayDescriptions?: readonly string[] | null,
  now: Date = new Date()
): boolean | null {
  if (!weekdayDescriptions || weekdayDescriptions.length === 0) return null;

  const rulesByDay = new Map<number, DayRule>();
  for (const line of weekdayDescriptions) {
    const parsed = parseDayLine(line);
    if (parsed) rulesByDay.set(parsed.dayIndex, parsed.rule);
  }

  const today = now.getDay();
  const yesterday = (today + 6) % 7;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const todayRule = rulesByDay.get(today);
  const yesterdayRule = rulesByDay.get(yesterday);
  if (!todayRule && !yesterdayRule) return null;

  // Check spillover from yesterday's overnight range first
  if (yesterdayRule?.type === 'ranges') {
    for (const r of yesterdayRule.ranges) {
      if (r.endMin < r.startMin && nowMinutes < r.endMin) {
        return true;
      }
    }
  }

  if (!todayRule) return null;
  if (todayRule.type === 'open24h') return true;
  if (todayRule.type === 'closed') return false;

  for (const r of todayRule.ranges) {
    if (r.endMin < r.startMin) {
      // Overnight interval starting today
      if (nowMinutes >= r.startMin) return true;
    } else if (r.startMin === r.endMin) {
      return true;
    } else if (nowMinutes >= r.startMin && nowMinutes < r.endMin) {
      return true;
    }
  }
  return false;
}

function formatMinutes24(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.trunc(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Translates a single Google Places `weekdayDescriptions` line (e.g. "Monday: 10:00 AM – 8:00 PM")
 * into the active locale (`place_details.day_*`, `closed_day`, `open_24_7`) with 24-hour intervals.
 */
export function localizeWeekdayDescription(line: string, t: TFunction): string {
  const trimmed = line.replace(/\u202f|\u00a0/g, ' ').trim();
  if (!trimmed) return line;

  const parsed = parseDayLine(trimmed);
  if (parsed) {
    const dayLabel = t(`place_details.day_${parsed.dayIndex}`);
    if (parsed.rule.type === 'closed') {
      return `${dayLabel}: ${t('place_details.closed_day')}`;
    }
    if (parsed.rule.type === 'open24h') {
      return `${dayLabel}: ${t('place_details.open_24_7')}`;
    }
    const ranges = parsed.rule.ranges
      .map((r) => `${formatMinutes24(r.startMin)} – ${formatMinutes24(r.endMin)}`)
      .join(', ');
    return `${dayLabel}: ${ranges}`;
  }

  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const dayIndex = parseDayIndex(trimmed.slice(0, colonIdx));
    if (dayIndex !== null) {
      const rest = trimmed.slice(colonIdx + 1).trim();
      const lower = rest.toLowerCase();
      const localizedRest =
        lower === 'closed' || lower === 'đóng cửa'
          ? t('place_details.closed_day')
          : lower.includes('open 24 hours') ||
              lower.includes('mở cửa cả ngày') ||
              lower.includes('24 giờ')
            ? t('place_details.open_24_7')
            : rest;
      return `${t(`place_details.day_${dayIndex}`)}: ${localizedRest}`;
    }
  }

  const lowerAll = trimmed.toLowerCase();
  if (lowerAll === 'closed' || lowerAll === 'đóng cửa') return t('place_details.closed_day');
  if (lowerAll.includes('open 24 hours') || lowerAll.includes('mở cửa cả ngày')) {
    return t('place_details.open_24_7');
  }
  return line;
}

/**
 * Translates an array of Google Places `weekdayDescriptions` lines using `i18next`.
 */
export function localizeWeekdayDescriptions(
  lines: readonly string[] | undefined | null,
  t: TFunction
): string[] {
  if (!lines || lines.length === 0) return [];
  return lines.map((line) => localizeWeekdayDescription(line, t));
}

