export type TimeFormatMode = '12h' | '24h';

export const TIME_FORMAT_STORAGE_KEY = 'gs_rail_time_format_v1';

export function loadTimeFormatPreference(): TimeFormatMode {
  try {
    const saved = localStorage.getItem(TIME_FORMAT_STORAGE_KEY);
    if (saved === '24h' || saved === '12h') {
      return saved;
    }
  } catch {
    // ignore storage access errors
  }
  return '12h';
}

export function saveTimeFormatPreference(mode: TimeFormatMode): void {
  try {
    localStorage.setItem(TIME_FORMAT_STORAGE_KEY, mode);
  } catch {
    // ignore storage access errors
  }
}

function parse12HourParts(
  raw: string
): { hour24: number; minute: number } | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})\s*(A\.?M\.?|P\.?M\.?)$/i);
  if (!m) return null;
  const h12 = parseInt(m[1], 10);
  const minute = parseInt(m[2], 10);
  if (h12 < 1 || h12 > 12 || minute < 0 || minute > 59) return null;
  const ap = m[3].replace(/\./g, '').toUpperCase();
  let hour24 = h12;
  if (ap === 'AM') {
    if (hour24 === 12) hour24 = 0;
  } else if (hour24 !== 12) {
    hour24 += 12;
  }
  return { hour24, minute };
}

function parse24HourParts(
  raw: string
): { hour24: number; minute: number } | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hour24 = parseInt(m[1], 10);
  const minute = parseInt(m[2], 10);
  if (hour24 < 0 || hour24 > 23 || minute < 0 || minute > 59) return null;
  return { hour24, minute };
}

export function formatDisplayTime(
  rawTime: string | null | undefined,
  mode: TimeFormatMode
): string {
  if (!rawTime) return '';
  const trimmed = rawTime.trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') return trimmed;

  const p12 = parse12HourParts(trimmed);
  if (p12) {
    if (mode === '24h') {
      return `${String(p12.hour24).padStart(2, '0')}:${String(p12.minute).padStart(2, '0')}`;
    }
    return trimmed;
  }

  const p24 = parse24HourParts(trimmed);
  if (p24) {
    if (mode === '24h') {
      return `${String(p24.hour24).padStart(2, '0')}:${String(p24.minute).padStart(2, '0')}`;
    }
    const ap = p24.hour24 >= 12 ? 'PM' : 'AM';
    const h12 = p24.hour24 % 12 === 0 ? 12 : p24.hour24 % 12;
    return `${String(h12).padStart(2, '0')}:${String(p24.minute).padStart(2, '0')} ${ap}`;
  }

  return trimmed;
}

const EMBEDDED_12H_TIME_RE = /\b(\d{1,2}):(\d{2})\s*(A\.?M\.?|P\.?M\.?)\b/gi;

export function formatClockTimesInText(text: string, mode: TimeFormatMode): string {
  if (!text || mode === '12h') return text;
  return text.replace(EMBEDDED_12H_TIME_RE, (match) => formatDisplayTime(match, '24h'));
}
