import {
  effectiveDateToIso,
  extractEffectiveDateFromFilename,
  isoDateToUs,
} from './effectiveDate';

export interface ParsedBulletinCode {
  code: string;              // Canonical A-BT code, e.g. "48-26T"
  week: number;              // A: week of year (1..53)
  year: number;              // Full 4-digit year, e.g. 2026
  sortNumber: number;        // Canonical numeric key: year * 100 + week (e.g. 202648)
  effectiveIsoDate: string;  // YYYY-MM-DD of the 2nd Sunday after the given week
  effectiveDisplay: string;  // "MM/DD/YYYY"
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIso(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatUsDate(d: Date): string {
  return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()}`;
}

/**
 * Computes the effective Sunday (two Sundays at 12:01 AM after the given week A of year B).
 * Week 1 of year B is the calendar week containing Jan 1 (starting on the Sunday on or before Jan 1).
 * For any day within Week A (Sun..Sat), the 2nd Sunday after is always week1Sunday + (A - 1) * 7 + 14.
 */
export function computeBulletinEffectiveSunday(
  week: number,
  fullYear: number
): { effectiveIsoDate: string; effectiveDisplay: string } {
  const jan1 = new Date(fullYear, 0, 1);
  const week1Sunday = new Date(fullYear, 0, 1 - jan1.getDay());
  const effectiveSunday = new Date(
    week1Sunday.getFullYear(),
    week1Sunday.getMonth(),
    week1Sunday.getDate() + (week - 1) * 7 + 14
  );
  return {
    effectiveIsoDate: formatIso(effectiveSunday),
    effectiveDisplay: formatUsDate(effectiveSunday),
  };
}

/**
 * Computes two Sundays at 12:01 AM after a specific calendar date (YYYY-MM-DD or MM/DD/YYYY).
 */
export function computeTwoSundaysAfterDate(
  dateStr: string
): { effectiveIsoDate: string; effectiveDisplay: string } | null {
  let y: number;
  let m: number;
  let d: number;

  const iso = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const us = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (iso) {
    y = parseInt(iso[1], 10);
    m = parseInt(iso[2], 10);
    d = parseInt(iso[3], 10);
  } else if (us) {
    m = parseInt(us[1], 10);
    d = parseInt(us[2], 10);
    y = parseInt(us[3], 10);
  } else {
    return null;
  }

  const base = new Date(y, m - 1, d);
  if (isNaN(base.getTime())) return null;
  const daysToFirstSunday = (7 - base.getDay()) % 7 || 7;
  const secondSunday = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + daysToFirstSunday + 7
  );
  return {
    effectiveIsoDate: formatIso(secondSunday),
    effectiveDisplay: formatUsDate(secondSunday),
  };
}

function parseABTFromString(text: string): ParsedBulletinCode | null {
  if (!text) return null;
  const cleaned = text.replace(/\.(pdf|docx?|rtf)$/i, '').trim();

  // Pattern 1: Week (1-53) separator Year (2 or 4 digits) with optional trailing T or B
  // Matches e.g. "49-2026T", "49-2026", "49-26T", "49-26", "49 2026", "49_2026T"
  const match1 = cleaned.match(/(?:^|[^0-9a-zA-Z])(\d{1,2})[\s_/-]+(\d{2}|\d{4})(?:T|B)?(?=$|[^0-9a-zA-Z])/i);
  if (match1) {
    const week = parseInt(match1[1], 10);
    const rawYear = parseInt(match1[2], 10);
    if (Number.isFinite(week) && week >= 1 && week <= 53) {
      const fullYear = match1[2].length === 2 ? 2000 + rawYear : rawYear;
      if (fullYear >= 1990 && fullYear <= 2100) {
        const code = `${week}-${match1[2]}T`;
        const sortNumber = fullYear * 100 + week;
        const { effectiveIsoDate, effectiveDisplay } = computeBulletinEffectiveSunday(week, fullYear);
        return {
          code,
          week,
          year: fullYear,
          sortNumber,
          effectiveIsoDate,
          effectiveDisplay,
        };
      }
    }
  }

  // Pattern 2: "Bulletin [No.] <week>" with 4-digit year in string or defaulting to current year
  const match2 = cleaned.match(/(?:bulletin|bltn|bull)[\s._#-]*(?:no\.?|#)?[\s._#-]*(\d{1,2})(?=$|[^0-9])/i);
  if (match2) {
    const week = parseInt(match2[1], 10);
    if (Number.isFinite(week) && week >= 1 && week <= 53) {
      const yearMatch = cleaned.match(/(?:^|[^0-9])(20\d{2})(?=$|[^0-9])/);
      const fullYear = yearMatch ? parseInt(yearMatch[1], 10) : new Date().getFullYear();
      const code = `${week}-${fullYear}T`;
      const sortNumber = fullYear * 100 + week;
      const { effectiveIsoDate, effectiveDisplay } = computeBulletinEffectiveSunday(week, fullYear);
      return {
        code,
        week,
        year: fullYear,
        sortNumber,
        effectiveIsoDate,
        effectiveDisplay,
      };
    }
  }

  return null;
}

export interface BulletinFilenameValidationResult {
  valid: boolean;
  parsed: ParsedBulletinCode | null;
  isRevised: boolean;
  reason?: 'format' | 'year';
  allowedYears: [number, number, number];
}

export function isRevisedBulletinFilename(fileName?: string | null): boolean {
  if (!fileName) return false;
  const baseName =
    fileName
      .split(/[/\\]/)
      .pop()
      ?.replace(/\.(pdf|docx?|rtf)$/i, '')
      .trim() || '';
  if (!baseName) return false;
  return /(?:^|[^a-zA-Z0-9])revised(?:$|[^a-zA-Z0-9])/i.test(baseName);
}

/**
 * Strictly validates that an uploaded Bulletin filename starts with an optional "Bulletin"
 * prefix followed by two digits (the week of the year, 01–53), a dash "-", the year
 * (2-digit or 4-digit matching previous, current, or next year), and a trailing "T"
 * (e.g. "48-26T.pdf", "Bulletin 48-26T.pdf", or "Bulletin48-2026T.docx").
 */
export function validateBulletinFilename(
  fileName?: string | null,
  now: Date = new Date()
): BulletinFilenameValidationResult {
  const currentYear = now.getFullYear();
  const allowedYears: [number, number, number] = [currentYear - 1, currentYear, currentYear + 1];
  const isRevised = isRevisedBulletinFilename(fileName);

  if (!fileName) {
    return { valid: false, parsed: null, isRevised: false, reason: 'format', allowedYears };
  }
  const baseName =
    fileName
      .split(/[/\\]/)
      .pop()
      ?.replace(/\.(pdf|docx?|rtf)$/i, '')
      .trim() || '';
  if (!baseName) {
    return { valid: false, parsed: null, isRevised: false, reason: 'format', allowedYears };
  }

  const match = baseName.match(/^(?:Bulletin[\s._#-]*)?(?:no\.?\s*)?(\d{1,2})[\s_/-]+(\d{2}|\d{4})(?:T|B)?(?=$|[^0-9a-zA-Z])/i);
  if (!match) {
    const singleMatch = baseName.match(/^(?:Bulletin[\s._#-]*)?(?:no\.?\s*)?(\d{1,2})(?=$|[^0-9a-zA-Z])/i);
    if (singleMatch) {
      const week = parseInt(singleMatch[1], 10);
      if (Number.isFinite(week) && week >= 1 && week <= 53) {
        const fullYear = currentYear;
        const code = `${week}-${fullYear}T`;
        const sortNumber = fullYear * 100 + week;
        const { effectiveIsoDate, effectiveDisplay } = computeBulletinEffectiveSunday(week, fullYear);
        return {
          valid: true,
          parsed: {
            code,
            week,
            year: fullYear,
            sortNumber,
            effectiveIsoDate,
            effectiveDisplay,
          },
          isRevised,
          allowedYears,
        };
      }
    }
    return { valid: false, parsed: null, isRevised: false, reason: 'format', allowedYears };
  }

  const week = parseInt(match[1], 10);
  const rawYear = parseInt(match[2], 10);
  if (!Number.isFinite(week) || week < 1 || week > 53) {
    return { valid: false, parsed: null, isRevised, reason: 'format', allowedYears };
  }

  const fullYear =
    match[2].length === 2
      ? (allowedYears.find((y) => y % 100 === rawYear) ?? null)
      : allowedYears.includes(rawYear)
        ? rawYear
        : null;

  if (fullYear === null) {
    return { valid: false, parsed: null, isRevised, reason: 'year', allowedYears };
  }

  const code = `${match[1]}-${match[2]}T`;
  const sortNumber = fullYear * 100 + week;
  const { effectiveIsoDate, effectiveDisplay } = computeBulletinEffectiveSunday(week, fullYear);

  return {
    valid: true,
    parsed: {
      code,
      week,
      year: fullYear,
      sortNumber,
      effectiveIsoDate,
      effectiveDisplay,
    },
    isRevised,
    allowedYears,
  };
}

export function parseStrictBulletinFilename(
  fileName?: string | null,
  now: Date = new Date()
): ParsedBulletinCode | null {
  return validateBulletinFilename(fileName, now).parsed;
}

export function isValidBulletinFilename(
  fileName?: string | null,
  now: Date = new Date()
): boolean {
  return validateBulletinFilename(fileName, now).valid;
}

/**
 * Parses a Bulletin's A-BT code (e.g. "48-26T") from a filename or document hints.
 * Also supports direct manual input like "48-26T" or "4-2027T".
 */
export function parseBulletinCode(
  filenameOrCode?: string | null,
  documentHints?: string[]
): ParsedBulletinCode | null {
  if (filenameOrCode) {
    const cleaned =
      filenameOrCode
        .split(/[/\\]/)
        .pop()
        ?.replace(/\.(pdf|docx?|rtf)$/i, '')
        .trim() || '';
    const fromName = parseABTFromString(cleaned);
    if (fromName) return fromName;
  }

  if (documentHints && documentHints.length > 0) {
    for (const hint of documentHints) {
      const found = parseABTFromString(hint);
      if (found) return found;
    }
  }

  return null;
}

export interface BulletinFilenameEffectiveInfo {
  parsedCode: ParsedBulletinCode | null;
  effectiveDate: string;
  effectiveIsoDate: string | null;
}

/**
 * Determines a Bulletin's effective date strictly from its filename:
 * 1. A-BT code (e.g. "49-2026T.pdf" -> "12/13/2026")
 * 2. Explicit calendar date in filename -> 2 Sundays after
 */
export function resolveBulletinEffectiveFromFilename(
  filename?: string | null
): BulletinFilenameEffectiveInfo {
  const fromCode = parseStrictBulletinFilename(filename) || parseBulletinCode(filename);
  if (fromCode) {
    return {
      parsedCode: fromCode,
      effectiveDate: fromCode.effectiveDisplay,
      effectiveIsoDate: fromCode.effectiveIsoDate,
    };
  }

  const fromDate = extractEffectiveDateFromFilename(filename);
  if (fromDate) {
    const twoSun = computeTwoSundaysAfterDate(fromDate);
    if (twoSun) {
      return {
        parsedCode: null,
        effectiveDate: twoSun.effectiveDisplay,
        effectiveIsoDate: twoSun.effectiveIsoDate,
      };
    }
    const iso = effectiveDateToIso(fromDate);
    return {
      parsedCode: null,
      effectiveDate: iso ? isoDateToUs(iso) : fromDate,
      effectiveIsoDate: iso,
    };
  }

  return {
    parsedCode: null,
    effectiveDate: '',
    effectiveIsoDate: null,
  };
}

/**
 * Returns true if a Bulletin with the given effectiveIsoDate is in effect at `now`
 * (effective starting at 12:01 AM local time on `effectiveIsoDate`).
 */
export function isBulletinInEffectAt(
  effectiveIsoDate?: string | null,
  now: Date = new Date()
): boolean {
  if (!effectiveIsoDate) return true;
  const m = effectiveIsoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return true;
  const effTime = new Date(
    parseInt(m[1], 10),
    parseInt(m[2], 10) - 1,
    parseInt(m[3], 10),
    0,
    1,
    0,
    0
  );
  return now.getTime() >= effTime.getTime();
}

/**
 * Returns true if a Bulletin is in effect on a specific calendar date (YYYY-MM-DD).
 * - Before effectiveIsoDate: false
 * - After effectiveIsoDate: true
 * - On effectiveIsoDate: if viewing today, checks >= 12:01 AM; otherwise true (effective starting 12:01 AM that day).
 */
export function isBulletinInEffectOnDate(
  effectiveIsoDate: string | null | undefined,
  targetIsoDate: string,
  now: Date = new Date(),
  expiresIsoDate?: string | null
): boolean {
  if (expiresIsoDate && targetIsoDate > expiresIsoDate) return false;
  if (!effectiveIsoDate) return true;
  if (targetIsoDate < effectiveIsoDate) return false;
  if (targetIsoDate > effectiveIsoDate) return true;
  const todayIso = formatIso(now);
  if (targetIsoDate === todayIso) {
    return isBulletinInEffectAt(effectiveIsoDate, now);
  }
  return true;
}

/**
 * Extracts an explicit expiration/end date (YYYY-MM-DD) from a filename or document hints
 * when markers like "through", "thru", "until", "expires", "ending", or a date range appear.
 */
export function extractBulletinExpirationIso(
  filename?: string | null,
  documentHints?: string[]
): string | null {
  const candidates = [filename || '', ...(documentHints || [])].filter(Boolean);
  const endMarkerRe =
    /(?:through|thru|until|expir(?:es|ing|ation)?|end(?:s|ing)?|valid[\s_]+to|to)[\s_:\-]+(\d{4}[-_./]\d{1,2}[-_./]\d{1,2}|\d{1,2}[-_./]\d{1,2}[-_./](?:\d{4}|\d{2})|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[.\s_-]+\d{1,2}(?:st|nd|rd|th)?[,\s_-]+(?:\d{4}|\d{2}))/i;

  for (const text of candidates) {
    const match = text.match(endMarkerRe);
    if (match && match[1]) {
      const parsed = parseSimpleDateToIso(match[1]);
      if (parsed) return parsed;
    }
  }
  return null;
}

function parseSimpleDateToIso(raw: string): string | null {
  const iso = raw.match(/^(\d{4})[-_./](\d{1,2})[-_./](\d{1,2})$/);
  if (iso) {
    const y = parseInt(iso[1], 10);
    const m = parseInt(iso[2], 10);
    const d = parseInt(iso[3], 10);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatIso(dt);
    }
  }
  const us = raw.match(/^(\d{1,2})[-_./](\d{1,2})[-_./](\d{4}|\d{2})$/);
  if (us) {
    const m = parseInt(us[1], 10);
    const d = parseInt(us[2], 10);
    const rawY = parseInt(us[3], 10);
    const y = rawY < 100 ? 2000 + rawY : rawY;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatIso(dt);
    }
  }
  const months: Record<string, number> = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
    september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const named = raw.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[.\s_-]+(\d{1,2})(?:st|nd|rd|th)?[,\s_-]+(\d{4}|\d{2})$/i
  );
  if (named) {
    const m = months[named[1].toLowerCase()];
    const d = parseInt(named[2], 10);
    const rawY = parseInt(named[3], 10);
    const y = rawY < 100 ? 2000 + rawY : rawY;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatIso(dt);
    }
  }
  return null;
}

/**
 * Returns true if a Bulletin's date is no longer in effect as of `referenceIsoDate` (YYYY-MM-DD):
 * 1. Explicit expiration date has passed (`expiresIsoDate < referenceIsoDate`), OR
 * 2. The Bulletin's effective date has been superseded by a newer in-effect Crew Board
 *    (`effectiveIsoDate < supersedingCrewBoardIsoDate`).
 */
export function isBulletinNoLongerInEffect(params: {
  effectiveIsoDate?: string | null;
  expiresIsoDate?: string | null;
  referenceIsoDate: string;
  supersedingCrewBoardIsoDate?: string | null;
}): boolean {
  const { effectiveIsoDate, expiresIsoDate, referenceIsoDate, supersedingCrewBoardIsoDate } = params;

  if (expiresIsoDate && referenceIsoDate > expiresIsoDate) {
    return true;
  }

  if (
    effectiveIsoDate &&
    supersedingCrewBoardIsoDate &&
    supersedingCrewBoardIsoDate <= referenceIsoDate &&
    effectiveIsoDate < supersedingCrewBoardIsoDate
  ) {
    return true;
  }

  return false;
}

/**
 * Extracts a numeric Bulletin sort key (preferring A-BT format -> year * 100 + week,
 * then falling back to explicit Bulletin # numbers if no A-BT code is present).
 */
export function extractBulletinNumber(
  filename?: string | null,
  documentHints?: string[]
): number | null {
  const abt = parseBulletinCode(filename, documentHints);
  if (abt) return abt.sortNumber;

  const fromName = filename ? parseFallbackNumberFromString(stripFilenameNoise(filename)) : null;
  if (fromName !== null) return fromName;

  if (documentHints && documentHints.length > 0) {
    for (const hint of documentHints) {
      const found = parseFallbackNumberFromString(hint, true);
      if (found !== null) return found;
    }
  }

  return null;
}

function stripFilenameNoise(filename: string): string {
  const base =
    filename
      .split(/[/\\]/)
      .pop()
      ?.replace(/\.(pdf|docx?|rtf)$/i, '')
      .trim() || '';

  return (
    base
      // Strip trailing hex hashes like _b1cc9a9f or -6a0cff24
      .replace(/[_-][0-9a-f]{7,10}$/i, '')
      // Strip explicit ISO / US dates so date digits aren't mistaken for bulletin numbers
      .replace(
        /(?:^|[^0-9])(?:19|20)\d{2}([-_./])(?:0?[1-9]|1[0-2])\1(?:0?[1-9]|[12]\d|3[01])(?=$|[^0-9])/g,
        ' '
      )
      .replace(
        /(?:^|[^0-9])(?:0?[1-9]|1[0-2])([-_./])(?:0?[1-9]|[12]\d|3[01])\1(?:(?:19|20)\d{2}|\d{2})(?=$|[^0-9])/g,
        ' '
      )
      .replace(
        /(?:^|[^a-zA-Z])(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[.\s_-]+\d{1,2}(?:st|nd|rd|th)?[,\s_-]+(?:\d{4}|\d{2})(?=$|[^0-9])/gi,
        ' '
      )
      // Strip 4-digit years like 2026
      .replace(/(?:^|[^0-9])(?:19|20)\d{2}(?=$|[^0-9])/g, ' ')
  );
}

function parseFallbackNumberFromString(text: string, requireKeyword = false): number | null {
  if (!text) return null;

  const keywordMatch = text.match(
    /(?:^|[^a-zA-Z])(?:bulletin|bltn|bull)(?:[\s._-]*(?:no\.?|num(?:ber)?|#))?[\s._#-]*(\d{1,5})(?:$|[^0-9])/i
  );
  if (keywordMatch) {
    const n = parseInt(keywordMatch[1], 10);
    if (Number.isFinite(n) && n >= 0) return n;
  }

  const hashMatch = text.match(/(?:^|[^a-zA-Z0-9])(?:#|no\.?[\s._-]*)(\d{1,5})(?:$|[^0-9])/i);
  if (hashMatch) {
    const n = parseInt(hashMatch[1], 10);
    if (Number.isFinite(n) && n >= 0) return n;
  }

  if (requireKeyword) return null;

  const shortPrefixMatch = text.match(/(?:^|[^a-zA-Z])b[\s._-]?(\d{1,5})(?:$|[^0-9])/i);
  if (shortPrefixMatch) {
    const n = parseInt(shortPrefixMatch[1], 10);
    if (Number.isFinite(n) && n >= 0) return n;
  }

  const fallbackMatch = text.match(/(?:^|[^0-9a-zA-Z])(\d{1,4})(?:$|[^0-9a-zA-Z])/);
  if (fallbackMatch) {
    const n = parseInt(fallbackMatch[1], 10);
    if (Number.isFinite(n) && n >= 0) return n;
  }

  return null;
}

export function formatBulletinLabel(
  bulletinNumber: number | null,
  sourceFile: string,
  bulletinCode?: string | null,
  isRevised?: boolean
): string {
  const revisedSuffix =
    (isRevised ?? isRevisedBulletinFilename(sourceFile)) ? ' (Revised)' : '';
  if (bulletinCode) {
    return `Bulletin ${bulletinCode}${revisedSuffix}`;
  }
  const parsedFromFile = parseBulletinCode(sourceFile);
  if (parsedFromFile) {
    return `Bulletin ${parsedFromFile.code}${revisedSuffix}`;
  }
  if (bulletinNumber !== null) {
    return `Bulletin #${bulletinNumber}${revisedSuffix}`;
  }
  const base =
    sourceFile
      .split(/[/\\]/)
      .pop()
      ?.replace(/\.(pdf|docx?|rtf)$/i, '')
      .trim() || 'Bulletin';
  return `${base}${revisedSuffix}`;
}
