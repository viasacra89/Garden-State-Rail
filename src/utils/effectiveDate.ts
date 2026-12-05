const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function formatDateParts(month: number, day: number, year: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const fullYear = year < 100 ? 2000 + year : year;
  if (fullYear < 1990 || fullYear > 2100) return null;
  const check = new Date(fullYear, month - 1, day);
  if (
    check.getFullYear() !== fullYear ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }
  return `${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}/${fullYear}`;
}

function parseDateFromSegment(segment: string): string | null {
  // 1. Month name format: "November 15, 2026", "November_15_2026", "Dec-6-2026", "Jan 18 2027"
  const monthNameRe =
    /(?:^|[^a-zA-Z])(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[.\s_-]+(\d{1,2})(?:st|nd|rd|th)?[,\s_-]+(\d{4}|\d{2})(?:$|[^0-9])/i;
  const mName = segment.match(monthNameRe);
  if (mName) {
    const month = MONTH_MAP[mName[1].toLowerCase()];
    const day = parseInt(mName[2], 10);
    const year = parseInt(mName[3], 10);
    const formatted = formatDateParts(month, day, year);
    if (formatted) return formatted;
  }

  // 2. ISO YYYY-MM-DD / YYYY_MM_DD / YYYY.MM.DD / YYYY/MM/DD
  const isoRe = /(?:^|[^0-9])(\d{4})[-_./](\d{1,2})[-_./](\d{1,2})(?:$|[^0-9])/;
  const mIso = segment.match(isoRe);
  if (mIso) {
    const year = parseInt(mIso[1], 10);
    const month = parseInt(mIso[2], 10);
    const day = parseInt(mIso[3], 10);
    const formatted = formatDateParts(month, day, year);
    if (formatted) return formatted;
  }

  // 3. US MM-DD-YYYY / M-D-YYYY / MM_DD_YYYY / MM.DD.YYYY / MM/DD/YYYY (and 2-digit year)
  const usRe = /(?:^|[^0-9])(\d{1,2})[-_./](\d{1,2})[-_./](\d{4}|\d{2})(?:$|[^0-9])/;
  const mUs = segment.match(usRe);
  if (mUs) {
    const month = parseInt(mUs[1], 10);
    const day = parseInt(mUs[2], 10);
    const year = parseInt(mUs[3], 10);
    const formatted = formatDateParts(month, day, year);
    if (formatted) return formatted;
  }

  // 4. Compact 8-digit date: YYYYMMDD or MMDDYYYY (not adjacent to hex letters to avoid hashes)
  const compactRe = /(?:^|[^0-9a-zA-Z])(\d{8})(?:$|[^0-9a-zA-Z])/;
  const mCompact = segment.match(compactRe);
  if (mCompact) {
    const raw = mCompact[1];
    const maybeIsoYear = parseInt(raw.slice(0, 4), 10);
    if (maybeIsoYear >= 1990 && maybeIsoYear <= 2100) {
      const formatted = formatDateParts(
        parseInt(raw.slice(4, 6), 10),
        parseInt(raw.slice(6, 8), 10),
        maybeIsoYear
      );
      if (formatted) return formatted;
    }
    const maybeUsYear = parseInt(raw.slice(4, 8), 10);
    if (maybeUsYear >= 1990 && maybeUsYear <= 2100) {
      const formatted = formatDateParts(
        parseInt(raw.slice(0, 2), 10),
        parseInt(raw.slice(2, 4), 10),
        maybeUsYear
      );
      if (formatted) return formatted;
    }
  }

  return null;
}

/**
 * Extracts a calendar date from arbitrary text in MM/DD/YYYY format.
 * Prioritizes dates appearing after EFF / EFF_DATE / EFFECTIVE markers when present,
 * and returns null if no valid date is found.
 */
export function extractDatePreferringEffectiveMarker(
  text: string | undefined | null
): string | null {
  if (!text) return null;
  const effMarker = text.match(/(?:^|[^a-zA-Z])eff(?:ective)?(?:[\s._-]*date)?(?=$|[^a-zA-Z])(.*)$/i);
  if (effMarker && effMarker[1]) {
    const fromEff = parseDateFromSegment(effMarker[1]);
    if (fromEff) return fromEff;
  }
  return parseDateFromSegment(text);
}

/**
 * Extracts an effective date from a file name (or path) in MM/DD/YYYY format.
 * Prioritizes dates appearing after EFF / EFF_DATE / EFFECTIVE markers when present.
 */
export function extractEffectiveDateFromFilename(filename: string | undefined | null): string | null {
  if (!filename) return null;
  // Strip folder path and file extension
  const base = filename
    .split(/[/\\]/)
    .pop()
    ?.replace(/\.(pdf|docx?|rtf)$/i, '')
    .trim();
  if (!base) return null;

  return extractDatePreferringEffectiveMarker(base);
}

/**
 * Resolves the authoritative effective date by checking the file name first,
 * then normalizing/falling back to any date parsed from document contents.
 */
export function resolveEffectiveDate(
  sourceFile?: string | null,
  fallbackDate?: string | null
): string {
  const fromName = extractEffectiveDateFromFilename(sourceFile);
  if (fromName) return fromName;

  if (fallbackDate) {
    const normalizedFallback = parseDateFromSegment(fallbackDate);
    if (normalizedFallback) return normalizedFallback;
    return fallbackDate;
  }

  return '';
}

/**
 * Converts a display effective date (e.g. "12/06/2026", "2026-12-06", "November 15, 2026")
 * into canonical ISO "YYYY-MM-DD" for chronological comparison.
 */
export function effectiveDateToIso(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  const isoDirect = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDirect) {
    const formatted = formatDateParts(
      parseInt(isoDirect[2], 10),
      parseInt(isoDirect[3], 10),
      parseInt(isoDirect[1], 10)
    );
    if (formatted) {
      const [m, d, y] = formatted.split('/');
      return `${y}-${m}-${d}`;
    }
  }

  const normalizedUs = parseDateFromSegment(trimmed);
  if (!normalizedUs) return null;
  const [m, d, y] = normalizedUs.split('/');
  return `${y}-${m}-${d}`;
}

/**
 * Converts ISO "YYYY-MM-DD" into "MM/DD/YYYY" display format.
 */
export function isoDateToUs(isoDate?: string | null): string {
  if (!isoDate) return '';
  const m = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[2]}/${m[3]}/${m[1]}`;
}

/**
 * Returns local calendar date as "YYYY-MM-DD".
 */
export function getLocalTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Extracts a clean display filename without any asset directory prefix.
 */
export function getBaseFileName(filePath?: string | null): string {
  if (!filePath) return '';
  return filePath.split(/[/\\]/).pop()?.trim() || filePath;
}

