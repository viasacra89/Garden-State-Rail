import { DayCode, TrainSchedule, TrainServiceType } from '../types/schedule';
import { canonicalizeHolidayName } from './crewboardParser';
import {
  addDays,
  getDayCodeFromDate,
  getHolidayNameForDate,
  isRegularServiceHoliday,
  parseISODate,
} from './scheduleResolver';

const ORDERED_DAYS: DayCode[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const WEEKDAY_SET: DayCode[] = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
const WEEKEND_SET: DayCode[] = ['SAT', 'SUN'];

const MONTH_NAME_MAP: Record<string, number> = {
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

const MONTH_NAME_SRC =
  'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';

const NAMED_HOLIDAY_PATTERNS: Array<{ re: RegExp; canonical: string }> = [
  { re: /\b(?:day|friday)\s+after\s+thanksgiving\b/gi, canonical: 'day after thanksgiving' },
  { re: /\bthanksgiving(?:\s+day)?\b/gi, canonical: 'thanksgiving day' },
  { re: /\bchristmas\s+eve\b/gi, canonical: 'christmas eve' },
  { re: /\bchristmas(?:\s+day)?\b/gi, canonical: 'christmas day' },
  { re: /\bnew\s+year['’]?s?\s+eve\b/gi, canonical: "new year's eve" },
  { re: /\bnew\s+year['’]?s?(?:\s+day)?\b/gi, canonical: 'new years day' },
  { re: /\b(?:martin\s+luther\s+king(?:\s+jr\.?)?(?:\s+day)?|mlk(?:\s+day)?)\b/gi, canonical: 'mlk day' },
  { re: /\b(?:presidents?['’]?\s+day|washington['’]?s\s+birthday)\b/gi, canonical: 'presidents day' },
  { re: /\bmemorial\s+day\b/gi, canonical: 'memorial day' },
  { re: /\bjuneteenth\b/gi, canonical: 'juneteenth' },
  { re: /\b(?:independence\s+day|fourth\s+of\s+july|july\s+4(?:th)?)\b/gi, canonical: 'independence day' },
  { re: /\blabor\s+day\b/gi, canonical: 'labor day' },
  { re: /\bveterans?['’]?\s+day\b/gi, canonical: "veterans' day" },
];

const DAY_TOKEN_SRC =
  '(?:mondays?|mon\\.?|tuesdays?|tues\\.?|tue\\.?|wednesdays?|wed\\.?|thursdays?|thurs\\.?|thur\\.?|thu\\.?|th\\.?|fridays?|fri\\.?|saturdays?|sat\\.?|sundays?|sun\\.?)';

const COMPACT_DAY_RANGE_TOKEN_SRC =
  '(?:mondays?|mon\\.?|tuesdays?|tues\\.?|tue\\.?|wednesdays?|wed\\.?|thursdays?|thurs\\.?|thur\\.?|thu\\.?|th\\.?|fridays?|fri\\.?|saturdays?|sat\\.?|sundays?|sun\\.?|m|tu|w|f|sa|su)';

function normalizeSingleDay(raw: string): DayCode | null {
  const c = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (c === 'm' || c === 'mon' || c === 'monday' || c === 'mondays') return 'MON';
  if (c === 'tu' || c === 'tue' || c === 'tues' || c === 'tuesday' || c === 'tuesdays') return 'TUE';
  if (c === 'w' || c === 'wed' || c === 'wednesday' || c === 'wednesdays') return 'WED';
  if (c === 'th' || c === 'thu' || c === 'thur' || c === 'thurs' || c === 'thursday' || c === 'thursdays') {
    return 'THU';
  }
  if (c === 'f' || c === 'fri' || c === 'friday' || c === 'fridays') return 'FRI';
  if (c === 'sa' || c === 'sat' || c === 'saturday' || c === 'saturdays') return 'SAT';
  if (c === 'su' || c === 'sun' || c === 'sunday' || c === 'sundays') return 'SUN';
  return null;
}

function addDayRange(set: Set<DayCode>, start: DayCode, end: DayCode): void {
  const sIdx = ORDERED_DAYS.indexOf(start);
  const eIdx = ORDERED_DAYS.indexOf(end);
  if (sIdx < 0 || eIdx < 0) return;
  let cur = sIdx;
  for (let i = 0; i < 7; i += 1) {
    set.add(ORDERED_DAYS[cur]);
    if (cur === eIdx) break;
    cur = (cur + 1) % 7;
  }
}

function toIsoYmd(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseYearToken(raw?: string): number | null {
  if (!raw) return null;
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n)) return null;
  if (n < 100) return 2000 + n;
  return n;
}

function resolveDateIso(
  month: number,
  day: number,
  referenceIso: string,
  explicitYearRaw?: string
): string | null {
  const explicitYear = parseYearToken(explicitYearRaw);
  if (explicitYear !== null) {
    return toIsoYmd(explicitYear, month, day);
  }
  const refDate = parseISODate(referenceIso);
  const refYear = refDate.getFullYear();
  const refTime = refDate.getTime();
  let bestIso: string | null = null;
  let bestDiff = Infinity;
  for (const candidateYear of [refYear - 1, refYear, refYear + 1]) {
    const iso = toIsoYmd(candidateYear, month, day);
    if (!iso) continue;
    const diff = Math.abs(parseISODate(iso).getTime() - refTime);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIso = iso;
    }
  }
  return bestIso;
}

interface EffectiveDateWindow {
  startIso?: string;
  endIso?: string;
}

function extractEffectiveDateWindow(
  footnote: string,
  referenceIso: string
): EffectiveDateWindow | null {
  const text = footnote.trim();
  if (!text) return null;

  // 1. Named month range: "Effective Nov 15–Dec 5, 2026", "Nov 15 - 28, 2026"
  const namedRangeRe = new RegExp(
    `(?:effective|eff\\.?|from)?\\s*(${MONTH_NAME_SRC})\\.?\\s+(\\d{1,2})(?:,?\\s*(\\d{2,4}))?\\s*(?:[-–—]|\\bto\\b|\\bthrough\\b|\\bthru\\b)\\s*(?:(${MONTH_NAME_SRC})\\.?\\s+)?(\\d{1,2})(?:,?\\s*(\\d{2,4}))?\\b`,
    'i'
  );
  const namedRange = text.match(namedRangeRe);
  if (namedRange) {
    const m1 = MONTH_NAME_MAP[namedRange[1].toLowerCase()];
    const d1 = parseInt(namedRange[2], 10);
    const y1Raw = namedRange[3] || namedRange[6];
    const m2 = namedRange[4] ? MONTH_NAME_MAP[namedRange[4].toLowerCase()] : m1;
    const d2 = parseInt(namedRange[5], 10);
    const y2Raw = namedRange[6] || namedRange[3];
    if (m1 && m2) {
      const startIso = resolveDateIso(m1, d1, referenceIso, y1Raw);
      let endIso = resolveDateIso(m2, d2, startIso || referenceIso, y2Raw);
      if (startIso && endIso && endIso < startIso && !namedRange[6]) {
        const nextYear = parseISODate(startIso).getFullYear() + 1;
        endIso = toIsoYmd(nextYear, m2, d2) || endIso;
      }
      if (startIso && endIso) return { startIso, endIso };
    }
  }

  // 2. Numeric date range: "11/15 - 12/5", "From 11/15/2026 through 12/5/2026"
  const numericRangeRe =
    /(?:effective|eff\.?|from)?\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*(?:[-–—]|\bto\b|\bthrough\b|\bthru\b)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/i;
  const numericRange = text.match(numericRangeRe);
  if (numericRange) {
    const m1 = parseInt(numericRange[1], 10);
    const d1 = parseInt(numericRange[2], 10);
    const m2 = parseInt(numericRange[4], 10);
    const d2 = parseInt(numericRange[5], 10);
    const y1Raw = numericRange[3] || numericRange[6];
    const y2Raw = numericRange[6] || numericRange[3];
    const startIso = resolveDateIso(m1, d1, referenceIso, y1Raw);
    let endIso = resolveDateIso(m2, d2, startIso || referenceIso, y2Raw);
    if (startIso && endIso && endIso < startIso && !numericRange[6]) {
      const nextYear = parseISODate(startIso).getFullYear() + 1;
      endIso = toIsoYmd(nextYear, m2, d2) || endIso;
    }
    if (startIso && endIso) return { startIso, endIso };
  }

  // 3. Start-only date: "Effective Dec 6, 2026", "Starting 12/7", "Beginning Dec 6"
  const startNamedRe = new RegExp(
    `\\b(?:effective|eff\\.?|starting|starts|beginning|begins)\\s+(?:on\\s+)?(${MONTH_NAME_SRC})\\.?\\s+(\\d{1,2})(?:,?\\s*(\\d{2,4}))?\\b`,
    'i'
  );
  const startNamed = text.match(startNamedRe);
  if (startNamed) {
    const m = MONTH_NAME_MAP[startNamed[1].toLowerCase()];
    const d = parseInt(startNamed[2], 10);
    const startIso = m ? resolveDateIso(m, d, referenceIso, startNamed[3]) : null;
    if (startIso) return { startIso };
  }

  const startNumeric = text.match(
    /\b(?:effective|eff\.?|starting|starts|beginning|begins)\s+(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/i
  );
  if (startNumeric) {
    const m = parseInt(startNumeric[1], 10);
    const d = parseInt(startNumeric[2], 10);
    const startIso = resolveDateIso(m, d, referenceIso, startNumeric[3]);
    if (startIso) return { startIso };
  }

  // 4. End-only date: "Through 12/5", "Thru Dec 5, 2026", "Until 12/4"
  const endNamedRe = new RegExp(
    `\\b(?:through|thru|until|ending|ends)\\s+(?:on\\s+)?(${MONTH_NAME_SRC})\\.?\\s+(\\d{1,2})(?:,?\\s*(\\d{2,4}))?\\b`,
    'i'
  );
  const endNamed = text.match(endNamedRe);
  if (endNamed) {
    const m = MONTH_NAME_MAP[endNamed[1].toLowerCase()];
    const d = parseInt(endNamed[2], 10);
    const endIso = m ? resolveDateIso(m, d, referenceIso, endNamed[3]) : null;
    if (endIso) return { endIso };
  }

  const endNumeric = text.match(
    /\b(?:through|thru|until|ending|ends)\s+(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/i
  );
  if (endNumeric) {
    const m = parseInt(endNumeric[1], 10);
    const d = parseInt(endNumeric[2], 10);
    const endIso = resolveDateIso(m, d, referenceIso, endNumeric[3]);
    if (endIso) return { endIso };
  }

  return null;
}

function extractNamedHolidays(segment: string): { holidays: string[]; stripped: string } {
  const found = new Set<string>();
  let stripped = segment;
  for (const { re, canonical } of NAMED_HOLIDAY_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(stripped)) {
      found.add(canonical);
      re.lastIndex = 0;
      stripped = stripped.replace(re, ' ');
    }
  }
  return { holidays: Array.from(found), stripped };
}

function extractDaysFromSegment(segment: string): Set<DayCode> {
  const days = new Set<DayCode>();
  if (!segment) return days;

  // Strip named holidays first so "Friday After Thanksgiving" doesn't also register generic Friday
  const { stripped } = extractNamedHolidays(segment);
  let remaining = stripped;

  if (/\b(?:daily|every\s*day)\b/i.test(remaining)) {
    ORDERED_DAYS.forEach((d) => days.add(d));
    return days;
  }
  if (/\bweekdays?\b/i.test(remaining)) {
    WEEKDAY_SET.forEach((d) => days.add(d));
  }
  if (/\bweekends?\b/i.test(remaining)) {
    WEEKEND_SET.forEach((d) => days.add(d));
  }

  // 1. Day ranges: "Monday through Thursday", "Mon-Thu", "M-Th", "M-F", "Sat-Sun"
  const rangeRe = new RegExp(
    `\\b(${COMPACT_DAY_RANGE_TOKEN_SRC})\\s*(?:[-–—]|\\bthrough\\b|\\bthru\\b|\\bto\\b)\\s*(${COMPACT_DAY_RANGE_TOKEN_SRC})\\b`,
    'gi'
  );
  remaining = remaining.replace(rangeRe, (full, a: string, b: string) => {
    const d1 = normalizeSingleDay(a);
    const d2 = normalizeSingleDay(b);
    if (d1 && d2) {
      addDayRange(days, d1, d2);
      return ' ';
    }
    return full;
  });

  // 2. Individual day names/abbreviations (excluding single-letter M/W/F to avoid false positives)
  const singleDayRe = new RegExp(`\\b(${DAY_TOKEN_SRC})(?=\\b|[.,;:)\\s]|$)`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = singleDayRe.exec(remaining)) !== null) {
    const d = normalizeSingleDay(m[1]);
    if (d) days.add(d);
  }

  return days;
}

function mentionsGenericHolidays(segment: string): boolean {
  const { stripped } = extractNamedHolidays(segment);
  const withoutDayBefore = stripped.replace(
    /\b(?:day|eve)\s+before\s+(?:a\s+)?(?:major\s+)?holidays?\b/gi,
    ' '
  );
  return /\b(?:major\s+)?holidays?\b/i.test(withoutDayBefore);
}

function isStopOrRoutingOnlyClause(clause: string): boolean {
  const hasWholeTrainOp =
    /\b(?:train\s+)?(?:does\s+not|will\s+not|doesn'?t|won'?t)\s+(?:operate|run)\b/i.test(clause) ||
    /\btrain\s+(?:operates|runs)\b/i.test(clause);

  if (
    !hasWholeTrainOp &&
    /\b(?:stops?\b|stopping|does\s+not\s+stop|will\s+not\s+stop|discharge|receive|pick\s+up|drop\s+off|connecting|connection|shuttle|bus\b|bicycle|bike|quiet\s+car|flag\s+stop|change\s+at|transfer\s+at|board\s+at|alighting|event\s+days?)\b/i.test(
      clause
    )
  ) {
    return true;
  }

  // Routing extension note (e.g. "Operates to Long Branch on Saturdays only")
  if (
    /\b(?:operates|runs|will\s+operate|will\s+run)\s+(?:to|from|between|via|as\s+train|express|local)\b/i.test(
      clause
    ) &&
    !/\b(?:does\s+not|will\s+not|doesn'?t|won'?t)\s+(?:operate|run)\b/i.test(clause)
  ) {
    return true;
  }

  return false;
}

function looksLikePureDayHolidayLabel(segment: string): boolean {
  const cleaned = segment
    .replace(/\b(?:major\s+)?holidays?\b/gi, ' ')
    .replace(/\b(?:weekdays?|weekends?|daily|every\s*day)\b/gi, ' ')
    .replace(new RegExp(`\\b${COMPACT_DAY_RANGE_TOKEN_SRC}\\b`, 'gi'), ' ')
    .replace(/\b(?:and|or|through|thru|to|only|on)\b/gi, ' ')
    .replace(/[&,/\-–—.()'\s]+/g, '');
  return cleaned.length === 0;
}

export function isHolidayTimetableDate(isoDate: string): boolean {
  const holidayName = getHolidayNameForDate(isoDate);
  return Boolean(holidayName) && !isRegularServiceHoliday(holidayName);
}

export function getExpectedTrainServiceForDate(isoDate: string): TrainServiceType {
  const dayCode = getDayCodeFromDate(isoDate);
  if (dayCode === 'SAT' || dayCode === 'SUN' || isHolidayTimetableDate(isoDate)) {
    return 'WEEKEND_HOLIDAY';
  }
  return 'WEEKDAY';
}

function trainHasExplicitPositiveHolidayMatch(
  train: TrainSchedule,
  canonicalHoliday: string
): boolean {
  for (const note of train.footnotes || []) {
    const clauses = note
      .split(/[.;]+/)
      .map((c) => c.trim())
      .filter(Boolean);
    for (const clause of clauses) {
      if (isStopOrRoutingOnlyClause(clause)) continue;
      if (
        /^(?:train\s+)?(?:does\s+not|will\s+not|doesn'?t|won'?t|except|excluding|no\b)/i.test(
          clause
        )
      ) {
        continue;
      }
      const splitIdx = clause.search(
        /\b(?:except|excluding|does\s+not\s+(?:operate|run)|will\s+not\s+(?:operate|run))\b/i
      );
      const positivePart = splitIdx >= 0 ? clause.slice(0, splitIdx) : clause;
      const { holidays } = extractNamedHolidays(positivePart);
      if (holidays.includes(canonicalHoliday)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Evaluates whether a TrainSchedule operates on the given calendar ISO date (YYYY-MM-DD).
 * Returns null if the train operates, or a human-readable reason string if it does not.
 */
export function getTrainOperatingExclusionReason(
  train: TrainSchedule,
  isoDate: string
): string | null {
  const dayCode = getDayCodeFromDate(isoDate);
  const holidayName = getHolidayNameForDate(isoDate);
  const canonicalHoliday = holidayName
    ? canonicalizeHolidayName(holidayName).toLowerCase()
    : null;
  const isHolidayTimetable = Boolean(holidayName) && !isRegularServiceHoliday(holidayName);
  const expectedService = getExpectedTrainServiceForDate(isoDate);

  // 1. Service-type check (Weekday vs Weekend/Holiday)
  if (train.service !== expectedService) {
    const hasPositiveNamedHoliday =
      canonicalHoliday !== null && trainHasExplicitPositiveHolidayMatch(train, canonicalHoliday);
    if (!hasPositiveNamedHoliday) {
      return train.service === 'WEEKEND_HOLIDAY'
        ? 'Operates Sat / Sun / Holidays only'
        : 'Operates Mon–Fri weekdays only';
    }
  }

  // 2. Footnote effective-date & operating-day restrictions
  for (const rawNote of train.footnotes || []) {
    const note = rawNote.trim();
    if (!note) continue;

    // 2a. Effective date range / start / end cutoffs
    const dateWindow = extractEffectiveDateWindow(note, isoDate);
    if (dateWindow) {
      if (dateWindow.startIso && isoDate < dateWindow.startIso) {
        return note;
      }
      if (dateWindow.endIso && isoDate > dateWindow.endIso) {
        return note;
      }
    }

    // 2b. Day-of-week & holiday restrictions per clause
    const clauses = note
      .split(/[.;]+/)
      .map((c) => c.trim())
      .filter(Boolean);

    for (const clause of clauses) {
      if (isStopOrRoutingOnlyClause(clause)) continue;
      if (/\b(?:operates|runs)\s+(?:daily|every\s*day)\b/i.test(clause)) continue;

      let positiveSegment = '';
      let negativeSegment = '';

      const startsNegative =
        /^(?:train\s+)?(?:does\s+not|will\s+not|doesn'?t|won'?t|not\s+to)\s+(?:operate|run)\b/i.test(
          clause
        ) ||
        /^(?:except|excluding|not\s+operating(?:\s+on)?|no\s+(?:service\s+)?(?:on\s+)?)\b/i.test(
          clause
        );

      if (startsNegative) {
        negativeSegment = clause;
      } else {
        const inlineNegMatch = clause.match(
          /(?:,|\(|;|\s)\s*(?:except|excluding|does\s+not\s+(?:operate|run)|will\s+not\s+(?:operate|run)|doesn'?t\s+(?:operate|run)|won'?t\s+(?:operate|run)|no\s+(?=(?:major\s+)?holidays?\b|(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)))/i
        );
        if (inlineNegMatch && inlineNegMatch.index !== undefined) {
          positiveSegment = clause.slice(0, inlineNegMatch.index).trim();
          negativeSegment = clause.slice(inlineNegMatch.index).trim();
        } else {
          positiveSegment = clause;
        }
      }

      // Evaluate negative exclusions
      if (negativeSegment) {
        const { holidays: negNamedHolidays } = extractNamedHolidays(negativeSegment);
        if (canonicalHoliday && negNamedHolidays.includes(canonicalHoliday)) {
          return note;
        }
        if (mentionsGenericHolidays(negativeSegment) && isHolidayTimetable) {
          return note;
        }
        const negDays = extractDaysFromSegment(negativeSegment);
        if (!isHolidayTimetable && negDays.has(dayCode)) {
          return note;
        }
      }

      // Evaluate positive operating-day restrictions
      if (positiveSegment) {
        const hasPositiveSignal =
          /\bonly\b/i.test(positiveSegment) ||
          /\b(?:operates|runs|will\s+operate|will\s+run)\b/i.test(positiveSegment) ||
          looksLikePureDayHolidayLabel(positiveSegment);

        if (!hasPositiveSignal) continue;

        const { holidays: posNamedHolidays } = extractNamedHolidays(positiveSegment);
        const posGenericHoliday = mentionsGenericHolidays(positiveSegment);
        const posDayBeforeHoliday = /\b(?:day|eve)\s+before\s+(?:a\s+)?(?:major\s+)?holidays?\b/i.test(
          positiveSegment
        );
        const posDays = extractDaysFromSegment(positiveSegment);

        const hasAnyPositiveConstraint =
          posDays.size > 0 ||
          posNamedHolidays.length > 0 ||
          posGenericHoliday ||
          posDayBeforeHoliday;

        if (!hasAnyPositiveConstraint) continue;

        let matched = false;
        if (canonicalHoliday && posNamedHolidays.includes(canonicalHoliday)) {
          matched = true;
        } else if (posDayBeforeHoliday && isHolidayTimetableDate(addDays(isoDate, 1))) {
          matched = true;
        } else if (isHolidayTimetable) {
          matched = posGenericHoliday;
        } else {
          matched = posDays.has(dayCode);
        }

        if (!matched) {
          return note;
        }
      }
    }
  }

  return null;
}

export function isTrainOperatingOnDate(train: TrainSchedule, isoDate: string): boolean {
  return getTrainOperatingExclusionReason(train, isoDate) === null;
}
