import { ALL_DAYS, CrewJob, DateOverride, DayCode, ResolvedDailySchedule } from '../types/schedule';
import { isBulletinInEffectOnDate } from './bulletinNumber';
import {
  canonicalizeHolidayName,
  extractLeadingHosFromAssignment,
  normalizeCrewRole,
} from './crewboardParser';
import { effectiveDateToIso, isoDateToUs } from './effectiveDate';

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

const DAY_CODE_BY_DATE_CACHE = new Map<string, DayCode>();
const HOLIDAYS_BY_YEAR_CACHE = new Map<number, HolidayDateEntry[]>();
const HOLIDAY_NAME_BY_DATE_CACHE = new Map<string, string | null>();

export function getDayCodeFromDate(dateStr: string): DayCode {
  const cached = DAY_CODE_BY_DATE_CACHE.get(dateStr);
  if (cached) return cached;
  const dt = parseISODate(dateStr);
  const jsDay = dt.getDay(); // 0=Sun, 1=Mon...6=Sat
  const map: DayCode[] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const code = map[jsDay];
  DAY_CODE_BY_DATE_CACHE.set(dateStr, code);
  return code;
}

export function formatReadableDate(dateStr: string): string {
  const dt = parseISODate(dateStr);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function addDays(dateStr: string, delta: number): string {
  const dt = parseISODate(dateStr);
  dt.setDate(dt.getDate() + delta);
  return toISODate(dt);
}

export function getWeekDates(anchorDateStr: string): string[] {
  const dt = parseISODate(anchorDateStr);
  const jsDay = dt.getDay();
  const offsetToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(dt);
  monday.setDate(dt.getDate() + offsetToMonday);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return toISODate(d);
  });
}

function nthWeekdayOfMonth(year: number, monthIndex: number, weekday: number, nth: number): Date {
  const first = new Date(year, monthIndex, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  return new Date(year, monthIndex, 1 + offset + (nth - 1) * 7);
}

function lastWeekdayOfMonth(year: number, monthIndex: number, weekday: number): Date {
  const last = new Date(year, monthIndex + 1, 0);
  const offset = (last.getDay() - weekday + 7) % 7;
  return new Date(year, monthIndex, last.getDate() - offset);
}

export interface HolidayDateEntry {
  date: string;
  name: string;
}

const REGULAR_SERVICE_HOLIDAYS = new Set([
  'juneteenth',
  "veterans' day",
  'christmas eve',
  "new year's eve",
]);

export function isRegularServiceHoliday(holidayName?: string | null): boolean {
  if (!holidayName) return false;
  return REGULAR_SERVICE_HOLIDAYS.has(canonicalizeHolidayName(holidayName).toLowerCase());
}

export function getHolidaysForYear(year: number): HolidayDateEntry[] {
  const cached = HOLIDAYS_BY_YEAR_CACHE.get(year);
  if (cached) return cached;

  const thanksgiving = nthWeekdayOfMonth(year, 10, 4, 4); // 4th Thu Nov
  const dayAfterThanksgiving = new Date(thanksgiving);
  dayAfterThanksgiving.setDate(thanksgiving.getDate() + 1);

  const list: HolidayDateEntry[] = [
    { date: toISODate(new Date(year, 0, 1)), name: 'New Years Day' },
    { date: toISODate(nthWeekdayOfMonth(year, 0, 1, 3)), name: 'MLK Day' },
    { date: toISODate(nthWeekdayOfMonth(year, 1, 1, 3)), name: 'Presidents Day' },
    { date: toISODate(lastWeekdayOfMonth(year, 4, 1)), name: 'Memorial Day' },
    { date: toISODate(new Date(year, 5, 19)), name: 'Juneteenth' },
    { date: toISODate(new Date(year, 6, 4)), name: 'Independence Day' },
    { date: toISODate(nthWeekdayOfMonth(year, 8, 1, 1)), name: 'Labor Day' },
    { date: toISODate(new Date(year, 10, 11)), name: "Veterans' Day" },
    { date: toISODate(thanksgiving), name: 'Thanksgiving Day' },
    { date: toISODate(dayAfterThanksgiving), name: 'Day After Thanksgiving' },
    { date: toISODate(new Date(year, 11, 24)), name: 'Christmas Eve' },
    { date: toISODate(new Date(year, 11, 25)), name: 'Christmas Day' },
    { date: toISODate(new Date(year, 11, 31)), name: "New Year's Eve" },
  ];
  HOLIDAYS_BY_YEAR_CACHE.set(year, list);
  return list;
}

export function getHolidayNameForDate(dateStr: string): string | null {
  if (HOLIDAY_NAME_BY_DATE_CACHE.has(dateStr)) {
    return HOLIDAY_NAME_BY_DATE_CACHE.get(dateStr) ?? null;
  }
  const year = parseISODate(dateStr).getFullYear();
  const list = getHolidaysForYear(year);
  const match = list.find((h) => h.date === dateStr);
  const name = match ? match.name : null;
  HOLIDAY_NAME_BY_DATE_CACHE.set(dateStr, name);
  return name;
}

export function getUpcomingHolidays(fromDateStr: string, count = 6): HolidayDateEntry[] {
  const startYear = parseISODate(fromDateStr).getFullYear();
  const combined = [...getHolidaysForYear(startYear), ...getHolidaysForYear(startYear + 1)];
  return combined.filter((h) => h.date >= fromDateStr).slice(0, count);
}

export function parseTimeToMinutes(timeStr: string): number {
  if (!timeStr) return 9999;
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 9999;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ap = m[3].toUpperCase();
  if (ap === 'AM') {
    if (h === 12) h = 0;
  } else {
    if (h !== 12) h += 12;
  }
  return h * 60 + min;
}

function parseDutyClockMinutes(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const trimmed = timeStr.trim().replace(/\b([ap])\.?\s*m\.?\b/gi, (_, ap: string) => `${ap.toUpperCase()}M`);
  if (!trimmed || trimmed === '—' || trimmed === '-') return null;

  const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const min = parseInt(ampmMatch[2], 10);
    if (h < 1 || h > 12 || min < 0 || min > 59) return null;
    const ap = ampmMatch[3].toUpperCase();
    if (ap === 'AM') {
      if (h === 12) h = 0;
    } else if (h !== 12) {
      h += 12;
    }
    return h * 60 + min;
  }

  const h24Match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (h24Match) {
    const h = parseInt(h24Match[1], 10);
    const min = parseInt(h24Match[2], 10);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  return null;
}

export function hasValidDutyTime(timeStr?: string | null): boolean {
  return parseDutyClockMinutes(timeStr) !== null;
}

export const INCOMPLETE_CREW_BOARD_MESSAGE =
  'INCOMPLETE INFORMATION IN THE CREW BOARD OR BULLETIN';

export const MAX_VALID_TOTAL_HOURS_MINUTES = 16 * 60;

export const CREW_BOARD_HOURS_ERROR_MESSAGE =
  'ERROR IN THE CREW BOARD OR BULLETIN (TOTAL HOURS > 16H)';

export const CREW_BOARD_HOURS_ERROR_SHORT_LABEL = 'Crew Board / Bulletin Error';

export const MIN_REGULAR_WORKING_DAYS = 5;

export const CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE =
  'ERROR IN THE CREW BOARD OR BULLETIN (FEWER THAN 5 WORKING DAYS)';

export function isExtraCrewJob(job?: Pick<CrewJob, 'category' | 'terminal'> | null): boolean {
  if (!job) return false;
  if (job.category === 'EXTRA') return true;
  const terminalUpper = (job.terminal || '').trim().toUpperCase();
  return (
    terminalUpper === 'EXTRA ASSIGNMENTS' ||
    terminalUpper === 'EXTRA YARD' ||
    terminalUpper === 'EXTRA YARD ASSIGNMENTS'
  );
}

export function getEffectiveWorkingDays(job?: Pick<CrewJob, 'regularSchedules' | 'reliefDays'> | null): DayCode[] {
  if (!job) return [];
  const reliefSet = new Set(job.reliefDays ?? []);
  const workedSet = new Set<DayCode>();
  for (const rule of job.regularSchedules ?? []) {
    for (const day of rule.days) {
      if (!reliefSet.has(day)) {
        workedSet.add(day);
      }
    }
  }
  if (workedSet.size > 0) {
    return ALL_DAYS.filter((d) => workedSet.has(d));
  }
  if (job.reliefDays && job.reliefDays.length > 0 && job.reliefDays.length < ALL_DAYS.length) {
    return ALL_DAYS.filter((d) => !reliefSet.has(d));
  }
  return [];
}

export function hasFewerThanFiveWorkingDaysError(
  job?: Pick<CrewJob, 'category' | 'terminal' | 'regularSchedules' | 'reliefDays'> | null,
  options?: { usesFlagFallback?: boolean }
): boolean {
  if (!job || isExtraCrewJob(job)) return false;
  const effectiveDays = getEffectiveWorkingDays(job);
  if (options?.usesFlagFallback) {
    return effectiveDays.length > 0 && effectiveDays.length < MIN_REGULAR_WORKING_DAYS;
  }
  return effectiveDays.length < MIN_REGULAR_WORKING_DAYS;
}

export function isTotalHoursExceedingLimit(totalMinutes: number | null | undefined): boolean {
  return (
    typeof totalMinutes === 'number' &&
    Number.isFinite(totalMinutes) &&
    totalMinutes > MAX_VALID_TOTAL_HOURS_MINUTES
  );
}

export interface PendingEffectiveDateInfo {
  isPending: boolean;
  effectiveIsoDate: string | null;
  effectiveUsDate: string;
  warningMessage: string;
  shortLabel: string;
}

export function getPendingEffectiveDateInfo(
  job?: Pick<CrewJob, 'effectiveDate' | 'effectiveIsoDate' | 'existsInCrewBoard'> | null,
  referenceIsoDate?: string,
  now: Date = new Date()
): PendingEffectiveDateInfo {
  if (!job) {
    return {
      isPending: false,
      effectiveIsoDate: null,
      effectiveUsDate: '',
      warningMessage: '',
      shortLabel: '',
    };
  }
  // Only add an effective warning date for jobs that do not exist in the Crew Board
  if (job.existsInCrewBoard !== false) {
    return {
      isPending: false,
      effectiveIsoDate: job.effectiveIsoDate || effectiveDateToIso(job.effectiveDate) || null,
      effectiveUsDate: '',
      warningMessage: '',
      shortLabel: '',
    };
  }
  const effIso = job.effectiveIsoDate || effectiveDateToIso(job.effectiveDate) || null;
  if (!effIso) {
    return {
      isPending: false,
      effectiveIsoDate: null,
      effectiveUsDate: '',
      warningMessage: '',
      shortLabel: '',
    };
  }
  const targetIso = referenceIsoDate || toISODate(now);
  const inEffect = isBulletinInEffectOnDate(effIso, targetIso, now);
  if (inEffect) {
    return {
      isPending: false,
      effectiveIsoDate: effIso,
      effectiveUsDate: isoDateToUs(effIso),
      warningMessage: '',
      shortLabel: '',
    };
  }
  const effectiveUsDate = isoDateToUs(effIso);
  const readable = formatReadableDate(effIso);
  return {
    isPending: true,
    effectiveIsoDate: effIso,
    effectiveUsDate,
    warningMessage: `NOT YET IN EFFECT — THIS JOB IS IN EFFECT ${effectiveUsDate} (${readable})`,
    shortLabel: `In effect ${effectiveUsDate}`,
  };
}

/**
 * Calculates the elapsed duty duration in minutes between On Duty and Off Duty times,
 * handling overnight shifts that cross midnight.
 */
export function calculateDurationMinutes(
  onDuty?: string | null,
  offDuty?: string | null
): number | null {
  const startMin = parseDutyClockMinutes(onDuty);
  const endMin = parseDutyClockMinutes(offDuty);
  if (startMin === null || endMin === null) return null;

  let diff = endMin - startMin;
  if (diff < 0) diff += 1440;
  return diff;
}

export function formatDurationMinutes(totalMinutes: number | null): string {
  if (totalMinutes === null || !Number.isFinite(totalMinutes) || totalMinutes < 0) return '—';
  const rounded = Math.round(totalMinutes);
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  return `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

export function formatDecimalHours(totalMinutes: number | null): string | null {
  if (totalMinutes === null || !Number.isFinite(totalMinutes) || totalMinutes < 0) return null;
  return `${(totalMinutes / 60).toFixed(2)} hrs`;
}

/**
 * Calculates the elapsed duty duration (hours and minutes) between On Duty and Off Duty times,
 * handling overnight shifts that cross midnight.
 */
export function calculateTotalHours(
  onDuty?: string | null,
  offDuty?: string | null
): string {
  if (offDuty?.trim().toLowerCase() === 'drill') return 'Drill';
  return formatDurationMinutes(calculateDurationMinutes(onDuty, offDuty));
}

export interface ScheduledTrainBreakLeg {
  code: string;
  departTime?: string | null;
  arriveTime?: string | null;
}

export interface LongestTrainBreakResult {
  minutes: number;
  fromCode: string;
  toCode: string;
  fromArriveTime: string;
  toDepartTime: string;
}

/**
 * Computes the longest break (in minutes) between consecutive scheduled Train Numbers
 * in an ordered daily train sequence. Passing `null` for any non-train leg (e.g. DHNY,
 * yard move, or unresolved leg) breaks adjacency so travel/work time is never counted as a break.
 */
export function calculateLongestTrainBreak(
  legs: Array<ScheduledTrainBreakLeg | null>
): LongestTrainBreakResult | null {
  let best: LongestTrainBreakResult | null = null;

  for (let i = 0; i < legs.length - 1; i++) {
    const prev = legs[i];
    const next = legs[i + 1];
    if (!prev || !next) continue;

    const prevArr = parseDutyClockMinutes(prev.arriveTime);
    const nextDep = parseDutyClockMinutes(next.departTime);
    if (prevArr === null || nextDep === null) continue;

    let diff = nextDep - prevArr;
    if (diff < 0) {
      const wrapped = diff + 1440;
      if (wrapped <= 720) {
        diff = wrapped;
      } else {
        continue;
      }
    } else if (diff > 960) {
      continue;
    }

    if (!best || diff > best.minutes) {
      best = {
        minutes: diff,
        fromCode: prev.code,
        toCode: next.code,
        fromArriveTime: prev.arriveTime || '',
        toDepartTime: next.departTime || '',
      };
    }
  }

  return best;
}

export const HOLIDAY_OFF_MINUTES = 480;

export interface DailyOvertimeInput {
  durationMinutes: number | null;
  isHoliday?: boolean;
  isWorking?: boolean;
}

/**
 * Calculates daily overtime minutes:
 * - Working on a holiday: Total Hours = overtime (entire worked duration counts as OT).
 * - Not working on a holiday (8h straight holiday pay): 0 overtime minutes.
 * - Regular working day: time worked over 8 hours (480 minutes).
 */
export function calculateDailyOvertimeMinutes(
  durationMinutes: number | null,
  options?: { isHoliday?: boolean; isWorking?: boolean }
): number | null {
  if (durationMinutes === null || !Number.isFinite(durationMinutes)) return null;
  const isWorking = options?.isWorking ?? true;
  if (!isWorking) return 0;
  if (options?.isHoliday) {
    return Math.max(0, durationMinutes);
  }
  return durationMinutes > 480 ? durationMinutes - 480 : 0;
}

/**
 * Calculates normalized paid minutes for a single day:
 * (Daily Overtime × 1.5) + 8 hours (480 minutes).
 */
export function calculatePaidHoursMinutes(
  durationMinutes: number | null,
  options?: { isHoliday?: boolean; isWorking?: boolean }
): number | null {
  const dailyOt = calculateDailyOvertimeMinutes(durationMinutes, options);
  if (dailyOt === null) return null;
  return dailyOt * 1.5 + 480;
}

export function calculateWeeklyOvertimeMinutes(
  dailyInputs: Array<number | null | DailyOvertimeInput>
): number | null {
  let overtimeMinutes = 0;
  let countedDays = 0;
  for (const entry of dailyInputs) {
    if (entry === null) continue;
    if (typeof entry === 'number') {
      if (Number.isFinite(entry)) {
        countedDays += 1;
        if (entry > 480) {
          overtimeMinutes += entry - 480;
        }
      }
    } else {
      const dayOt = calculateDailyOvertimeMinutes(entry.durationMinutes, {
        isHoliday: entry.isHoliday,
        isWorking: entry.isWorking,
      });
      if (dayOt !== null) {
        countedDays += 1;
        overtimeMinutes += dayOt;
      }
    }
  }
  return countedDays > 0 ? overtimeMinutes : null;
}

const SPELLED_SHIFT_HOURS: Record<string, number> = {
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

function parseFractionMinutes(frac: string): number {
  const compact = frac.replace(/\s+/g, '');
  if (compact === '½' || compact === '1/2') return 30;
  if (compact === '¼' || compact === '1/4') return 15;
  if (compact === '¾' || compact === '3/4') return 45;
  return 0;
}

const STANDARD_LUNCH_CLAUSE_RE =
  /(?:0?\.\d{1,2}|½|1\s*\/\s*2|¼|1\s*\/\s*4|¾|3\s*\/\s*4|\d{1,2})\s*-?\s*(hours?|hrs?|hr|h|minutes?|mins?|min|m)\.?\s*(?:lunch|meal|break)\b/gi;

const STANDALONE_NO_LUNCH_BONUS_RE =
  /(0?\.\d{1,2}|½|1\s*\/\s*2|¼|1\s*\/\s*4|¾|3\s*\/\s*4|\d{1,2})\s*-?\s*(hours?|hrs?|hr|h|minutes?|mins?|min|m)\.?\s*(?:no\s+(?:lunch|meal))\b/gi;

function parseDurationTokenMinutes(numToken: string, unitToken: string): number {
  const normalizedUnit = unitToken.toLowerCase();
  if (/^\d?\.\d+$/.test(numToken)) {
    return Math.round(parseFloat(numToken) * 60);
  }
  if (/[½¼¾/]/.test(numToken)) {
    return parseFractionMinutes(numToken);
  }
  const n = parseInt(numToken, 10);
  return normalizedUnit.startsWith('h') ? n * 60 : n;
}

function extractShiftAndNoLunchBonus(text: string): {
  baseMinutes: number | null;
  bonusMinutes: number;
} {
  if (!text) return { baseMinutes: null, bonusMinutes: 0 };

  const normalized = text.replace(/[\u2010-\u2015\u2212\uFFFD]/g, '-');

  // 1. Strip standard lunch/meal/break duration clauses (e.g. "1 hour lunch", "½ hr lunch", "30 min lunch")
  // so they are never mistaken for the total shift duration.
  let afterLunchStrip = '';
  let lunchLastIdx = 0;
  for (const m of normalized.matchAll(STANDARD_LUNCH_CLAUSE_RE)) {
    const idx = m.index ?? 0;
    const before = normalized.slice(0, idx);
    const numMatch = m[0].match(/^(0?\.\d{1,2}|½|1\s*\/\s*2|¼|1\s*\/\s*4|¾|3\s*\/\s*4|\d{1,2})/);
    const clauseMins = numMatch ? parseDurationTokenMinutes(numMatch[1], m[1]) : 0;
    const isMixedWithPrevDigit = /\d\s*-?\s*$/.test(before);
    const isInsideWord = /[A-Za-z0-9]$/.test(before);
    if (!isMixedWithPrevDigit && !isInsideWord && clauseMins > 0 && clauseMins <= 120) {
      afterLunchStrip += normalized.slice(lunchLastIdx, idx) + ' ';
      lunchLastIdx = idx + m[0].length;
    }
  }
  afterLunchStrip += normalized.slice(lunchLastIdx);

  // 2. Extract explicit "NO LUNCH" / "NO MEAL" add-on durations (e.g. "** 10 HR - ½ HR NO LUNCH" -> +30m)
  let bonusMinutes = 0;
  let cleaned = '';
  let noLunchLastIdx = 0;
  for (const m of afterLunchStrip.matchAll(STANDALONE_NO_LUNCH_BONUS_RE)) {
    const idx = m.index ?? 0;
    const before = afterLunchStrip.slice(0, idx);
    const clauseMins = parseDurationTokenMinutes(m[1], m[2]);
    const isMixedWithPrevDigit = /\d\s*-?\s*$/.test(before);
    const isInsideWord = /[A-Za-z0-9]$/.test(before);
    if (!isMixedWithPrevDigit && !isInsideWord && clauseMins > 0 && clauseMins <= 90) {
      bonusMinutes += clauseMins;
      cleaned += afterLunchStrip.slice(noLunchLastIdx, idx) + ' ';
      noLunchLastIdx = idx + m[0].length;
    }
  }
  cleaned += afterLunchStrip.slice(noLunchLastIdx);

  let baseMinutes: number | null = null;

  // e.g. "9 ½ hours", "11 1/2 hours", "10-1/2 hrs", "10¼ hrs", "8 3/4 hours"
  const mixedMatch = cleaned.match(
    /(?:^|[^\d])(\d{1,2})\s*-?\s*(½|1\s*\/\s*2|¼|1\s*\/\s*4|¾|3\s*\/\s*4)\s*-?\s*(?:hours?|hrs?)\b/i
  );
  if (mixedMatch) {
    const hrs = parseInt(mixedMatch[1], 10);
    const extraMin = parseFractionMinutes(mixedMatch[2]);
    const total = hrs * 60 + extraMin;
    if (total > 0 && total <= 1440) baseMinutes = total;
  }

  // e.g. "10 hours 30 minutes", "10 hrs 15 mins", "10h 30m"
  if (baseMinutes === null) {
    const hrsMinsMatch = cleaned.match(
      /(?:^|[^\d])(\d{1,2})\s*(?:hours?|hrs?|h)\s*(\d{1,2})\s*(?:minutes?|mins?|m)\b/i
    );
    if (hrsMinsMatch) {
      const hrs = parseInt(hrsMinsMatch[1], 10);
      const mins = parseInt(hrsMinsMatch[2], 10);
      const total = hrs * 60 + mins;
      if (total > 0 && total <= 1440 && mins < 60) baseMinutes = total;
    }
  }

  // e.g. "9.5 hours", "10.25 hrs", "10.0 hours"
  if (baseMinutes === null) {
    const decMatch = cleaned.match(/(?:^|[^\d])(\d{1,2})\.(\d{1,2})\s*-?\s*(?:hours?|hrs?)\b/i);
    if (decMatch) {
      const total = Math.round(parseFloat(`${decMatch[1]}.${decMatch[2]}`) * 60);
      if (total > 0 && total <= 1440) baseMinutes = total;
    }
  }

  // e.g. "9:30 hours", "10:00 hrs"
  if (baseMinutes === null) {
    const colonMatch = cleaned.match(/(?:^|[^\d])(\d{1,2}):(\d{2})\s*-?\s*(?:hours?|hrs?)\b/i);
    if (colonMatch) {
      const total = parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10);
      if (total > 0 && total <= 1440) baseMinutes = total;
    }
  }

  // e.g. "10 hours", "10 hrs", "10-hour", "(10) hours", "10HR/standard lunch"
  if (baseMinutes === null) {
    const intMatch = cleaned.match(/(?:^|[^\d:])\(?\s*(\d{1,2})\s*\)?\s*-?\s*(?:hours?|hrs?)\b/i);
    if (intMatch) {
      const total = parseInt(intMatch[1], 10) * 60;
      if (total > 0 && total <= 1440) baseMinutes = total;
    }
  }

  // e.g. "10h" standalone (e.g. "10h/NO lunch", "(10h)")
  if (baseMinutes === null) {
    const shortHMatch = cleaned.match(/(?:^|[\s(/])(\d{1,2})h(?=$|[\s)/,.;])/i);
    if (shortHMatch) {
      const total = parseInt(shortHMatch[1], 10) * 60;
      if (total >= 240 && total <= 1440) baseMinutes = total;
    }
  }

  // e.g. "ten hours", "eight hours"
  if (baseMinutes === null) {
    const spelledMatch = cleaned.match(
      /\b(four|five|six|seven|eight|nine|ten|eleven|twelve)\s*-?\s*(?:hours?|hrs?)\b/i
    );
    if (spelledMatch) {
      const hrs = SPELLED_SHIFT_HOURS[spelledMatch[1].toLowerCase()];
      if (hrs) baseMinutes = hrs * 60;
    }
  }

  return { baseMinutes, bonusMinutes };
}

export function extractHoursDurationMinutes(text: string): number | null {
  const { baseMinutes, bonusMinutes } = extractShiftAndNoLunchBonus(text);
  if (baseMinutes === null) return null;
  const total = baseMinutes + bonusMinutes;
  return total > 0 && total <= 1440 ? total : baseMinutes;
}

/**
 * Parses a fixed shift duration (in minutes) from job bulletin notes
 * (e.g., "9 ½ hours/standard lunch" -> 570, "11 1/2 hours/NO lunch" -> 690,
 * "** 10 HR - ½ HR NO LUNCH" -> 630, "8 hours" -> 480).
 * Respects holiday-specific clauses ("***ALL HOLIDAYS: (...)") when `isHoliday` is true.
 */
export function parseShiftDurationMinutesFromNotes(
  notes?: string[] | null,
  isHoliday?: boolean
): number | null {
  if (!notes || notes.length === 0) return null;

  const regularSegments: string[] = [];
  const holidaySegments: string[] = [];

  for (const rawNote of notes) {
    if (!rawNote) continue;
    const holidaySplit = rawNote.split(/\*{0,3}\s*(?:ALL\s+)?HOLIDAYS?\s*:/i);
    if (holidaySplit.length > 1) {
      if (holidaySplit[0].trim()) regularSegments.push(holidaySplit[0].trim());
      for (let i = 1; i < holidaySplit.length; i++) {
        if (holidaySplit[i].trim()) holidaySegments.push(holidaySplit[i].trim());
      }
    } else {
      regularSegments.push(rawNote.trim());
    }
  }

  const resolveFromGroup = (segments: string[]): number | null => {
    let foundBase: number | null = null;
    let foundBonus = 0;
    let standaloneBonus = 0;

    for (const seg of segments) {
      const { baseMinutes, bonusMinutes } = extractShiftAndNoLunchBonus(seg);
      if (baseMinutes !== null && foundBase === null) {
        foundBase = baseMinutes;
        foundBonus = bonusMinutes;
      } else if (baseMinutes === null && bonusMinutes > 0 && standaloneBonus === 0) {
        standaloneBonus = bonusMinutes;
      }
    }

    if (foundBase === null) return null;
    const total = foundBase + (foundBonus > 0 ? foundBonus : standaloneBonus);
    return total > 0 && total <= 1440 ? total : foundBase;
  };

  if (isHoliday) {
    return resolveFromGroup(holidaySegments) ?? resolveFromGroup(regularSegments);
  }
  return resolveFromGroup(regularSegments) ?? resolveFromGroup(holidaySegments);
}

export function isFraHosType1(fraHosType?: string | null): boolean {
  if (!fraHosType) return false;
  return /FRA\s*[-–]?\s*H\.?O\.?S\.?\s*["']?Type\s*1["']?/i.test(fraHosType.trim());
}

export function formatHosType(hos?: string | null, fraHosType?: string | null): string {
  if (!hos) return '';
  const cleaned = hos.trim().replace(/^\((.+)\)$/, '$1').trim();
  if (cleaned === '2' && isFraHosType1(fraHosType)) {
    return '2R1';
  }
  return cleaned;
}

export function resolveJobForDate(
  job: CrewJob,
  dateStr: string,
  overrides: DateOverride[] = [],
  simulatedHoliday?: string | null,
  options?: { ignoreHolidays?: boolean }
): ResolvedDailySchedule {
  const dayCode = getDayCodeFromDate(dateStr);
  const detectedHoliday = options?.ignoreHolidays
    ? null
    : simulatedHoliday || getHolidayNameForDate(dateStr);

  // 1. Check user personal date override first
  const override = overrides.find((o) => o.date === dateStr && o.jobId === job.id);
  if (override) {
    const rawAssign = override.assignment || (override.status === 'RELIEF' ? 'Personal Relief / Off' : '');
    const cleaned = extractLeadingHosFromAssignment(rawAssign, override.hos || '');
    return {
      date: dateStr,
      dayCode,
      holidayName: detectedHoliday,
      status: override.status === 'RELIEF' ? 'RELIEF' : 'OVERRIDE',
      onDuty: override.onDuty || (override.status === 'RELIEF' ? '—' : ''),
      hos: formatHosType(cleaned.hos, job.fraHosType),
      assignment: cleaned.assignment,
      matchedLabel: override.status === 'SWAPPED' ? 'Personal Swap' : 'Manual Override',
      note: override.note,
      override,
    };
  }

  // 2. Check Holiday override in job's holiday schedule
  if (detectedHoliday) {
    const canon = canonicalizeHolidayName(detectedHoliday).toLowerCase();
    const holRule = job.holidaySchedules.find(
      (h) => canonicalizeHolidayName(h.holiday).toLowerCase() === canon
    );
    if (holRule) {
      const cleaned = extractLeadingHosFromAssignment(holRule.assignment, holRule.hos);
      return {
        date: dateStr,
        dayCode,
        holidayName: detectedHoliday,
        usesHolidayTimetable: true,
        status: 'HOLIDAY',
        onDuty: holRule.onDuty,
        hos: formatHosType(cleaned.hos, job.fraHosType),
        assignment: cleaned.assignment,
        matchedLabel: holRule.holiday,
      };
    }

    // Regular-service contract holidays (e.g. Juneteenth, Veterans' Day, Christmas Eve, New Year's Eve):
    // Jobs run their regular schedule for that day of the week while Holiday Overtime rules are in effect.
    if (REGULAR_SERVICE_HOLIDAYS.has(canon) && !job.reliefDays.includes(dayCode)) {
      const regularMatch = job.regularSchedules.find((r) => r.days.includes(dayCode));
      if (regularMatch) {
        const cleaned = extractLeadingHosFromAssignment(regularMatch.assignment, regularMatch.hos);
        return {
          date: dateStr,
          dayCode,
          holidayName: detectedHoliday,
          usesHolidayTimetable: false,
          status: 'HOLIDAY',
          onDuty: regularMatch.onDuty,
          hos: formatHosType(cleaned.hos, job.fraHosType),
          assignment: cleaned.assignment,
          matchedLabel: detectedHoliday,
        };
      }
    }

    // Not scheduled to work this holiday -> Paid Holiday (8 hours, On Duty/Off Duty = Holiday)
    return {
      date: dateStr,
      dayCode,
      holidayName: detectedHoliday,
      usesHolidayTimetable: false,
      status: 'HOLIDAY_OFF',
      onDuty: 'Holiday',
      hos: '—',
      assignment: `Relief Day · Holiday (${detectedHoliday})`,
      matchedLabel: detectedHoliday,
    };
  }

  // 3. Check Relief Days
  if (job.reliefDays.includes(dayCode)) {
    return {
      date: dateStr,
      dayCode,
      holidayName: detectedHoliday,
      status: 'RELIEF',
      onDuty: '—',
      hos: '—',
      assignment: 'Relief Day',
      matchedLabel: job.reliefDaysLabel || dayCode,
    };
  }

  // 4. Match Regular Weekly Rule
  const regularMatch = job.regularSchedules.find((r) => r.days.includes(dayCode));
  if (regularMatch) {
    const cleaned = extractLeadingHosFromAssignment(regularMatch.assignment, regularMatch.hos);
    return {
      date: dateStr,
      dayCode,
      holidayName: detectedHoliday,
      status: 'SCHEDULED',
      onDuty: regularMatch.onDuty,
      hos: formatHosType(cleaned.hos, job.fraHosType),
      assignment: cleaned.assignment,
      matchedLabel: regularMatch.daysLabel,
      note: detectedHoliday
        ? `${detectedHoliday} has no separate holiday override listed for this job — verify bulletin.`
        : undefined,
    };
  }

  return {
    date: dateStr,
    dayCode,
    holidayName: detectedHoliday,
    status: 'UNSCHEDULED',
    onDuty: '—',
    hos: '—',
    assignment: 'Not Scheduled',
    matchedLabel: dayCode,
  };
}

export interface AssignmentTask {
  index: number;
  code: string;
  kind: 'TASK' | 'DEADHEAD' | 'EXTRA' | 'REPORT' | 'INSTRUCTION';
  label: string;
}

const DIRECTIVE_KEYWORD_RE =
  /\b(REPORT|PROTECT|STANDBY|W\.?A\.?D\.?|WORK\s+AS\s+DIRECTED|IN\s+UNIFORM|OFF\s+DUTY|YARDMASTER|YDMSTR|DIRECTED\s+BY|QUALIFIED)\b/i;

function isTrainOrMoveSegment(segment: string): boolean {
  const trimmed = segment.trim();
  if (!trimmed) return false;
  if (/\d{1,2}\s*:\s*\d{2}/.test(trimmed)) return false;
  if (DIRECTIVE_KEYWORD_RE.test(trimmed)) return false;
  const compact = trimmed.toUpperCase().replace(/\s+/g, '');
  if (/^(?:DH|DT)[A-Z0-9]{2,8}$/.test(compact)) return true;
  if (/^(?:[A-Z]{2}|SEC|M1)?(?:[XAS][A-Z]?)?\d{2,4}(?:[A-Z]{2,3}|[A-Z]\d)?$/.test(compact)) {
    return true;
  }
  return false;
}

export function isProseYardInstruction(assignment: string): boolean {
  const trimmed = assignment.trim();
  return (
    trimmed.length > 65 &&
    /\b(REPORT TO|YARDMASTER|YDMSTR|DIRECTED BY|MUST BE QUALIFIED)\b/i.test(trimmed)
  );
}

/**
 * Returns true when an assignment consists purely of report / uniform / W.A.D. / off-duty
 * duty instructions (even if hyphenated, e.g. "REPORT IN UNIFORM-W.A.D. OFF DUTY 9:15PM")
 * with no train numbers or yard/equipment moves, so it stays a single leg.
 */
export function isSingleReportDirective(assignment: string): boolean {
  const trimmed = assignment.trim();
  if (!trimmed) return false;
  if (isProseYardInstruction(trimmed)) return false;
  if (!DIRECTIVE_KEYWORD_RE.test(trimmed)) return false;
  const parts = trimmed
    .split('-')
    .map((p) => p.trim())
    .filter(Boolean);
  return !parts.some(isTrainOrMoveSegment);
}

export function isNonTrainDirectiveToken(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  if (isProseYardInstruction(trimmed) || isSingleReportDirective(trimmed)) return true;
  if (extractHoursDurationMinutes(trimmed) !== null) return true;
  if (/\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/.test(trimmed)) return true;
  if (/^[A-Za-z][A-Za-z0-9\s#/.]{1,24}:\s*/.test(trimmed)) return true;
  if (
    /\b(?:FLAG(?:MAN|GING)?|CONTRACTOR|SUBCONTRACTOR|CONT['’]?R|MILEPOST|MP\b|WORK\s*ORDER|WO#?\s*[A-Z0-9]|BRIDGE|ZONE|PROJECT|CROSSING|CATENARY|SUBSTATION|CONSTRUCTION|MAINT(?:ENANCE)?)\b/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return /^(?:REPORT|PROTECT|STANDBY|EXTRA|W\.?A\.?D\.?|WORK\s+AS\s+DIRECTED|OFF\s+DUTY|IN\s+UNIFORM|STANDARD\s+LUNCH|NO\s+LUNCH)(\b|\/|$)/i.test(
    trimmed
  );
}

export function splitAssignmentTasks(assignment: string): string[] {
  const trimmed = extractLeadingHosFromAssignment(assignment).assignment;
  if (!trimmed) return [];
  if (isProseYardInstruction(trimmed) || isSingleReportDirective(trimmed)) {
    return [trimmed];
  }
  const PHONE_HYPHEN_SENTINEL = '\uE000';
  const masked = trimmed.replace(
    /\b(\d{3})-(\d{3})-(\d{4})\b/g,
    `$1${PHONE_HYPHEN_SENTINEL}$2${PHONE_HYPHEN_SENTINEL}$3`
  );
  return masked
    .split('-')
    .map((p) => p.split(PHONE_HYPHEN_SENTINEL).join('-').trim())
    .filter(Boolean);
}

/**
 * Returns true when an assignment (Train Number column) consists solely of "DRILL"
 * (e.g. "DRILL", "Drill", "(DRILL)", or "(2) DRILL") with no other trains or directives.
 */
export function isDrillOnlyAssignment(assignment?: string | null): boolean {
  if (!assignment) return false;
  const cleaned = extractLeadingHosFromAssignment(assignment).assignment.trim();
  if (!cleaned) return false;
  const parts = cleaned
    .split('-')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every((part) => /^\(?\s*DRILL\s*\)?[.,;:]*$/i.test(part));
}

export function parseAssignmentLegs(assignment: string): AssignmentTask[] {
  const trimmed = extractLeadingHosFromAssignment(assignment).assignment;
  if (!trimmed) return [];

  if (isProseYardInstruction(trimmed)) {
    return [{ index: 1, code: trimmed, kind: 'INSTRUCTION', label: 'Yard / Bulletin Directive' }];
  }

  if (isSingleReportDirective(trimmed)) {
    return [{ index: 1, code: trimmed, kind: 'REPORT', label: 'Report / Duty' }];
  }

  const parts = trimmed.split('-').map((p) => p.trim()).filter(Boolean);

  return parts.map((code, idx) => {
    const upper = code.toUpperCase();
    if (isNonTrainDirectiveToken(code)) {
      return { index: idx + 1, code, kind: 'REPORT', label: 'Report / Duty' };
    }
    if (/^(DH|DT)/.test(upper)) {
      return { index: idx + 1, code, kind: 'DEADHEAD', label: 'Deadhead Move' };
    }
    if (/^X[A-Z0-9]+/.test(upper)) {
      return { index: idx + 1, code, kind: 'EXTRA', label: 'Equipment / Yard Move' };
    }
    return { index: idx + 1, code, kind: 'TASK', label: 'Passenger Train' };
  });
}

export function getPrimaryOnDutyTime(job: CrewJob): string {
  return job.regularSchedules[0]?.onDuty || '—';
}

export function getUniqueHosTags(job: CrewJob): string[] {
  const tags = new Set<string>();
  job.regularSchedules.forEach((r) => {
    const formatted = formatHosType(r.hos);
    if (formatted) tags.add(formatted);
  });
  job.holidaySchedules.forEach((h) => {
    const formatted = formatHosType(h.hos);
    if (formatted) tags.add(formatted);
  });
  return [...tags];
}

export function jobWorksOnDay(job: CrewJob, day: DayCode): boolean {
  return job.regularSchedules.some((r) => r.days.includes(day));
}

export function getWorkedDaysCount(job: CrewJob): number {
  const set = new Set<DayCode>();
  job.regularSchedules.forEach((r) => r.days.forEach((d) => set.add(d)));
  return ALL_DAYS.filter((d) => set.has(d)).length;
}

export interface TrainJobMatch {
  job: CrewJob;
  matchedToken: string;
  isDeadhead: boolean;
  scheduleType: 'REGULAR' | 'HOLIDAY';
  daysLabel: string;
  days: DayCode[];
  onDuty: string;
  hos: string;
  worksSelectedDay: boolean;
}

/**
 * Normalizes a train number or yard move code for matching across crewboard tokens
 * (e.g., "0408" -> "408", "6612NY" -> "6612", "DH6614" -> "6614", "XB02" -> "XB02").
 */
export function extractCoreTrainCode(rawToken: string): { core: string; isDeadhead: boolean } {
  if (isNonTrainDirectiveToken(rawToken)) {
    return { core: '', isDeadhead: false };
  }
  const u = rawToken.trim().toUpperCase().replace(/\s+/g, '');
  const isDeadhead = /^(DH|DT)/.test(u);
  const body = isDeadhead ? u.replace(/^(DH|DT)/, '') : u;

  // Yard / fuel moves like XB02, XT09, XF05, XD15
  const yardMatch = body.match(/(X[BDFHT]\d{2})/);
  if (yardMatch) return { core: yardMatch[1], isDeadhead };

  // Equipment trains like X113, X633, XG17 (anchored so MX6918 does not match X6918)
  const xTrainMatch = body.match(/^(X[A-Z]?\d{2,4})$/);
  if (xTrainMatch) {
    return { core: xTrainMatch[1].replace(/^(X[A-Z]?)0+/, '$1'), isDeadhead };
  }

  // Station-affixed numeric trains (e.g. M16216 -> 6216, M10262BR -> 262, 1006M1 -> 1006)
  const stationAffixedMatch = body.match(
    /^(?:[A-Z]{2}|SEC|M1)?(0*\d{2,4})(?:[A-Z]{2,3}|[A-Z]\d)?$/
  );
  if (stationAffixedMatch) {
    return { core: stationAffixedMatch[1].replace(/^0+/, ''), isDeadhead };
  }

  // Standard numeric trains (including padded 0408 -> 408, or station-affixed 6612NY -> 6612)
  const numMatch = body.match(/(\d{2,4})/);
  if (numMatch) {
    return { core: numMatch[1].replace(/^0+/, ''), isDeadhead };
  }

  return { core: body || u, isDeadhead };
}

/**
 * Finds all Crew Board jobs that include the given train number or yard/fuel move
 * in their regular weekly or holiday schedules.
 */
export function findJobsWorkingTrainCode(
  jobs: CrewJob[],
  targetCode: string,
  options?: {
    excludeJobId?: string;
    activeDayCode?: DayCode;
    activeHolidayName?: string | null;
  }
): TrainJobMatch[] {
  const { core: targetCore } = extractCoreTrainCode(targetCode);
  if (!targetCore || targetCore.length < 2) return [];

  const matches: TrainJobMatch[] = [];

  for (const job of jobs) {
    if (options?.excludeJobId && job.id === options.excludeJobId) continue;

    // Collect regular schedule hits for this job
    const jobHits: TrainJobMatch[] = [];
    for (const r of job.regularSchedules) {
      if (isProseYardInstruction(r.assignment)) continue;
      const tokens = splitAssignmentTasks(r.assignment);
      for (const tok of tokens) {
        const { core, isDeadhead } = extractCoreTrainCode(tok);
        if (core === targetCore) {
          jobHits.push({
            job,
            matchedToken: tok,
            isDeadhead,
            scheduleType: 'REGULAR',
            daysLabel: r.daysLabel,
            days: r.days,
            onDuty: r.onDuty,
            hos: formatHosType(r.hos),
            worksSelectedDay: options?.activeDayCode
              ? r.days.includes(options.activeDayCode)
              : false,
          });
          break;
        }
      }
    }

    // If no regular hits (or if viewing a holiday), also check holiday rules
    if (jobHits.length === 0 || options?.activeHolidayName) {
      for (const h of job.holidaySchedules) {
        if (isProseYardInstruction(h.assignment)) continue;
        const tokens = splitAssignmentTasks(h.assignment);
        for (const tok of tokens) {
          const { core, isDeadhead } = extractCoreTrainCode(tok);
          if (core === targetCore) {
            const matchesHoliday = Boolean(
              options?.activeHolidayName &&
                canonicalizeHolidayName(h.holiday).toLowerCase() ===
                  canonicalizeHolidayName(options.activeHolidayName).toLowerCase()
            );
            jobHits.push({
              job,
              matchedToken: tok,
              isDeadhead,
              scheduleType: 'HOLIDAY',
              daysLabel: h.holiday,
              days: [],
              onDuty: h.onDuty,
              hos: formatHosType(h.hos),
              worksSelectedDay: matchesHoliday,
            });
            break;
          }
        }
      }
    }

    if (jobHits.length > 0) {
      // Pick the best hit for this job (preferring active day/holiday match, then regular, then non-deadhead)
      jobHits.sort((a, b) => {
        if (a.worksSelectedDay !== b.worksSelectedDay) return a.worksSelectedDay ? -1 : 1;
        if (a.isDeadhead !== b.isDeadhead) return a.isDeadhead ? 1 : -1;
        if (a.scheduleType !== b.scheduleType) return a.scheduleType === 'REGULAR' ? -1 : 1;
        return 0;
      });
      matches.push(jobHits[0]);
    }
  }

  // Sort: works selected day first, active crew before deadhead, then CO -> AC -> TC, then symbol
  const roleRank = (role: string) => {
    const r = normalizeCrewRole(role);
    if (r === 'CO') return 1;
    if (r === 'AC') return 2;
    if (r === 'TC') return 3;
    return 4;
  };

  matches.sort((a, b) => {
    if (a.worksSelectedDay !== b.worksSelectedDay) return a.worksSelectedDay ? -1 : 1;
    if (a.isDeadhead !== b.isDeadhead) return a.isDeadhead ? 1 : -1;
    const symCmp = a.job.symbol.localeCompare(b.job.symbol, undefined, { numeric: true });
    if (symCmp !== 0) return symCmp;
    return roleRank(a.job.role) - roleRank(b.job.role);
  });

  return matches;
}

