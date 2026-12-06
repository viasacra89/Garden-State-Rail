import {
  ALL_DAYS,
  BulletinActionType,
  CrewJob,
  DayCode,
  HolidayRule,
  JobCategory,
  ScheduleRule,
} from '../types/schedule';
import {
  canonicalizeHolidayName,
  extractInlineFraHos,
  extractLeadingCrewRole,
  extractLeadingHosFromAssignment,
  formatDaysLabel,
  hasShiftDurationNoteLine,
  HOLIDAY_EXPR_SRC,
  inferTerminalFromSymbol,
  isFlagmanRole,
  isHolidayLabel,
  matchTerminalHeading,
  normalizeColumnarFields,
  normalizeCrewRole,
  normalizeTime,
  parseDaysExpression,
  PdfPageInput,
  PdfTextItem,
  ROLE_RE,
  ROLE_TOKEN_SRC,
  stripLeadingCrewRole,
} from './crewboardParser';
import {
  effectiveDateToIso,
  extractDatePreferringEffectiveMarker,
  isoDateToUs,
} from './effectiveDate';

export interface BulletinLineMarker {
  action: BulletinActionType;
  effectiveDate: string;
  effectiveIsoDate: string | null;
  rawLine: string;
}

export interface BulletinParseResult {
  jobs: CrewJob[];
  assignmentChangeCount: number;
  newAssignmentCount: number;
  abolishedCount: number;
  skippedCount: number;
  effectiveDate: string;
  division: string;
  documentHints: string[];
}

const ROAD_SYMBOL_RE = /^[A-Z]{2}-\d{2,3}$/;
const EXTRA_SYMBOL_RE = /^O[A-Z]{3,5}\d+$/;
const YARD_SYMBOL_RE = /^(Y[A-Z]-\d{2,3}|UM-81)$/;
const TIME_RE = /^\d{1,2}\s*:\s*\d{2}\s*(A\.?M\.?|P\.?M\.?)$/i;
const INLINE_TIME_RE = /\b\d{1,2}\s*:\s*\d{2}\s*(?:A\.?M\.?|P\.?M\.?)\b/i;
const HOS_RE = /^\([0-9A-Za-z]+\)$/;

const ASSIGNMENT_CHANGE_RE =
  /\b(?:assignment(?:\s*\(s\))?\s+chang(?:e|ed|es)|chang(?:e|ed|es)\s+(?:in|of|to)?\s*assignments?|assignments?\s+(?:are|is|has\s+been|have\s+been)?\s*(?:chang(?:ed|ing)|modifi(?:ed|es)|revis(?:ed|es))|(?:schedule|time|on[- ]?duty|relief\s+day)\s+chang(?:e|ed|es)|(?:chang(?:ed|ing)|modifi(?:ed|es)|revis(?:ed|es))\s+assignments?)\b/i;
const NEW_ASSIGNMENT_RE =
  /\b(?:(?:new|newly|re-?established|established|added)\s+(?:assignments?|jobs?|positions?|runs?)|(?:assignments?|jobs?|positions?|runs?)\s+(?:re-?established|established|added)|establishment\s+of\s+(?:new\s+)?(?:assignments?|jobs?|positions?))\b/i;
const ABOLISHED_RE = /\babolish(?:ed|es|ing|ment|ments)?\b/i;

function normalizeBulletinTypography(input: string): string {
  return input
    .replace(/[\u2010-\u2015\u2212\uFFFD]/g, '-')
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u00A0\u2007\u202F]/g, ' ');
}



// Non-change Bulletin section/reason headers that terminate a prior Assignment Change / New Assignment / Abolished section
const NON_CHANGE_SECTION_RE =
  /\b(?:regular\s+vacanc(?:y|ies)|temporary\s+vacanc(?:y|ies)|vacanc(?:y|ies)|open\s+for\s+bid|re-?advertis(?:ed|ement)|advertis(?:ed|ement)|awards?|awarded\s+to|annul(?:led|ment)|displace(?:d|ment)|cancel(?:led|lation)?|hold\s*downs?|prior\s+incumbent|bid\s+sheet|general\s+notice)\b/i;

// Sections whose entries are award/disposition notices rather than open job advertisements
const AWARD_OR_CANCEL_SECTION_RE =
  /\b(?:awards?|awarded\s+to|successful\s+bidder|annul(?:led|ment)|displace(?:d|ment)|cancel(?:led|lation)?)\b/i;

// Terminal "AWARDS TO TRAINMEN’S BULLENTIN" (or BULLETIN) section: all data underneath is ignored (case-insensitive)
const AWARDS_TO_TRAINMENS_BULLETIN_RE =
  /\bAWARDS\s+TO\s+TRAINMEN['’`\u2018\u2019]?\s*S\s+BULLEN?TIN\b/i;

// Prose / general notice lines that appear in document preambles and should not start a non-change job section
const PREAMBLE_PROSE_RE =
  /\b(?:general\s+notice|notice\s+to\s+(?:all\s+)?trainmen|bids?\s+(?:must|will|should|close|closes|are\s+due)|bids?\b.*\b(?:must|will|should|close|closes|closing|due|accepted|received|submitted)|must\s+be\s+(?:submitted|received)|prior\s+to\s+the\s+closing|applications?|seniority\s+roster|governed\s+by|all\s+trainmen|bulletin\s+closes?|closing\s+date|effective\s+at\s+\d)\b/i;

/**
 * Extracts a calendar effective date from a single Bulletin marker line
 * (e.g. "Assignment Change Effective 12/06/2026", "New Assignment - Dec 13, 2026").
 * Strips A-BT codes first so they are not mistaken for dates.
 */
export function extractEffectiveDateFromMarkerLine(line: string): {
  effectiveDate: string;
  effectiveIsoDate: string | null;
} {
  const withoutCode = line.replace(/(?:^|[^0-9a-zA-Z])\d{1,2}-(?:\d{2}|\d{4})T(?=$|[^0-9a-zA-Z])/gi, ' ');
  const extracted = extractDatePreferringEffectiveMarker(withoutCode);
  const iso = effectiveDateToIso(extracted);
  return {
    effectiveDate: iso ? isoDateToUs(iso) : '',
    effectiveIsoDate: iso,
  };
}

/**
 * Checks whether a line contains an "Assignment Change" or "New Assignment" marker,
 * and extracts the effective date appearing on the same line.
 */
export function parseBulletinMarkerLine(line: string): BulletinLineMarker | null {
  if (!line) return null;
  let action: BulletinActionType | null = null;
  if (ASSIGNMENT_CHANGE_RE.test(line)) {
    action = 'ASSIGNMENT_CHANGE';
  } else if (NEW_ASSIGNMENT_RE.test(line)) {
    action = 'NEW_ASSIGNMENT';
  } else if (ABOLISHED_RE.test(line) && !/^\*{1,2}(?!\*)/.test(line.trim())) {
    action = 'ABOLISHED';
  }
  if (!action) return null;

  const { effectiveDate, effectiveIsoDate } = extractEffectiveDateFromMarkerLine(line);
  return {
    action,
    effectiveDate,
    effectiveIsoDate,
    rawLine: line.trim(),
  };
}

function isNonChangeSectionLine(line: string): boolean {
  if (!line) return false;
  if (
    ASSIGNMENT_CHANGE_RE.test(line) ||
    NEW_ASSIGNMENT_RE.test(line) ||
    (ABOLISHED_RE.test(line) && !/^\*{1,2}(?!\*)/.test(line.trim()))
  ) {
    return false;
  }
  return NON_CHANGE_SECTION_RE.test(line);
}

function isDividerLine(line: string): boolean {
  const trimmed = line.trim();
  return /^[_=\-—–]{4,}$/.test(trimmed);
}

interface GroupedRow {
  y: number;
  items: PdfTextItem[];
}

function groupIntoRows(items: PdfTextItem[], yTolerance = 3.5): GroupedRow[] {
  const sorted = [...items]
    .filter((i) => i.str && i.str.trim().length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: GroupedRow[] = [];
  for (const item of sorted) {
    const existing = rows.find((r) => Math.abs(r.y - item.y) <= yTolerance);
    if (existing) {
      existing.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
  }
  return rows;
}

function joinTokens(items: PdfTextItem[]): string {
  if (items.length === 0) return '';
  let out = items[0].str.trim();
  for (let i = 1; i < items.length; i++) {
    const cur = items[i].str.trim();
    if (!cur) continue;
    const prev = items[i - 1];
    const gap = items[i].x - prev.x;
    if ((prev.str.trim().length === 1 && gap < 12) || cur === ')' || prev.str.trim() === '(') {
      out += cur;
    } else {
      out += ' ' + cur;
    }
  }
  return normalizeBulletinTypography(out.replace(/\s+/g, ' ').trim());
}

function makeUniqueJobId(symbol: string, role: string, existingIds: Set<string>): string {
  const base = `${symbol}__${role || 'JOB'}`.replace(/\s+/g, '_');
  if (!existingIds.has(base)) {
    existingIds.add(base);
    return base;
  }
  let n = 2;
  while (existingIds.has(`${base}_${n}`)) n++;
  const finalId = `${base}_${n}`;
  existingIds.add(finalId);
  return finalId;
}

function normalizeCandidateSymbol(raw: string): string {
  return normalizeBulletinTypography(raw)
    .trim()
    .toUpperCase()
    .replace(/^([A-Z]{2})\s*-\s*(\d{2,3})$/, '$1-$2');
}

function detectSymbolFromLeft(leftText: string): { symbol: string; category: JobCategory } | null {
  const clean = normalizeCandidateSymbol(leftText);
  if (YARD_SYMBOL_RE.test(clean)) return { symbol: clean, category: 'YARD' };
  if (ROAD_SYMBOL_RE.test(clean)) return { symbol: clean, category: 'ROAD' };
  const compact = clean.replace(/\s+/g, '');
  if (EXTRA_SYMBOL_RE.test(compact)) return { symbol: compact, category: 'EXTRA' };
  return null;
}

const SYMBOL_TOKEN_SRC = '(?:Y[A-Z]\\s*-\\s*\\d{2,3}|UM\\s*-\\s*81|[A-Z]{2}\\s*-\\s*\\d{2,3}|O[A-Z]{3,5}\\d+)';
const LEADING_PREFIX_TOKENS_SRC =
  '(?:(?:[*•\\-]|\\(?\\d{1,3}[.):]?(?=\\s)|#\\d{1,3}|NEW|CHG|CHANGED|ADD|ADDED|REV|REVISED|BID|ITEM|JOB|SYM(?:BOL)?|REGULAR\\s+VACANCY|TEMPORARY\\s+VACANCY|VACANC(?:Y|IES)|OPEN\\s+FOR\\s+BID|RE-?ADVERTISED|HOLD\\s*DOWN|ASSIGNMENT\\s+CHANGE|NEW\\s+ASSIGNMENT|ABOLISHED)[\\s:/\\-]*)*';

function extractSymbolFromRow(
  items: PdfTextItem[],
  colSymbol: string,
  fullLine: string
): {
  symbolHit: { symbol: string; category: JobCategory } | null;
  inlineRole: string | null;
  inlineIsFlagman: boolean;
} {
  const trimmedFull = fullLine.trim();
  if (!trimmedFull || trimmedFull.startsWith('**')) {
    return { symbolHit: null, inlineRole: null, inlineIsFlagman: false };
  }

  // 1. Direct check on colSymbol (x < 110) with normalized dashes
  const direct = detectSymbolFromLeft(colSymbol);
  if (direct) {
    const roleM = trimmedFull.match(
      new RegExp(`${SYMBOL_TOKEN_SRC}[\\s\\-/(|]*(${ROLE_TOKEN_SRC})(?=\\s|$|:|\\)|,)`, 'i')
    );
    return {
      symbolHit: direct,
      inlineRole: roleM ? normalizeCrewRole(roleM[1]) || null : null,
      inlineIsFlagman: roleM ? isFlagmanRole(roleM[1]) : false,
    };
  }

  // 2. Check left region (x < 175) before any On Duty time token (supports shifted/indented symbol columns or item # prefixes)
  const preTimeItems = items.filter((i) => i.x < 175 && !INLINE_TIME_RE.test(i.str));
  const leftZoneText = joinTokens(preTimeItems);
  const preTimeLine = INLINE_TIME_RE.test(trimmedFull)
    ? trimmedFull.slice(0, trimmedFull.search(INLINE_TIME_RE)).trim()
    : trimmedFull;

  const tryMatchPrefixRegion = (
    text: string
  ): {
    symbolHit: { symbol: string; category: JobCategory };
    inlineRole: string | null;
    inlineIsFlagman: boolean;
  } | null => {
    if (!text) return null;
    if (/^(?:PRIOR\s+INCUMBENT|AWARDED\s+TO|REPLACES|SUPERSEDES|SEE\s+NOTE|TRAINMEN\s+CREW\s+BOARD)\b/i.test(text)) {
      return null;
    }
    const prefixRe = new RegExp(
      `^${LEADING_PREFIX_TOKENS_SRC}(${SYMBOL_TOKEN_SRC})(?=$|[\\s\\-/|:(,*•)]|(?:${ROLE_TOKEN_SRC})(?=\\s|$|:|\\)|,))(?:[\\s\\-/|(]*(${ROLE_TOKEN_SRC})(?=\\s|$|:|\\)|,))?`,
      'i'
    );
    const m = text.match(prefixRe);
    if (!m) return null;
    const hit = detectSymbolFromLeft(m[1]);
    if (!hit) return null;
    return {
      symbolHit: hit,
      inlineRole: m[2] ? normalizeCrewRole(m[2]) || null : null,
      inlineIsFlagman: m[2] ? isFlagmanRole(m[2]) : false,
    };
  };

  const fromColSym = tryMatchPrefixRegion(colSymbol);
  if (fromColSym) return fromColSym;

  const fromLeftZone = tryMatchPrefixRegion(leftZoneText);
  if (fromLeftZone) return fromLeftZone;

  const fromFullPrefix = tryMatchPrefixRegion(preTimeLine);
  if (fromFullPrefix) return fromFullPrefix;

  return { symbolHit: null, inlineRole: null, inlineIsFlagman: false };
}

function stripLeadingJobIdentity(line: string): string {
  const withoutSym = line
    .replace(
      new RegExp(
        `^${LEADING_PREFIX_TOKENS_SRC}${SYMBOL_TOKEN_SRC}(?:[*•\\s\\-/|(]*(?:${ROLE_TOKEN_SRC})(?=\\s|$|:|\\))\\)?[\\s:/\\-]*)?`,
        'i'
      ),
      ''
    )
    .replace(new RegExp(`^\\(${ROLE_TOKEN_SRC}\\)[\\s:/\\-]*`, 'i'), '')
    .trim();
  return stripLeadingCrewRole(withoutSym);
}

function extractInlineAbolishedJobs(
  line: string,
  currentTerminal: string,
  pageNumber: number
): CrewJob[] {
  const results: CrewJob[] = [];
  const symRe = new RegExp(
    `\\b(Y[A-Z]\\s*-\\s*\\d{2,3}|UM\\s*-\\s*81|[A-Z]{2}\\s*-\\s*\\d{2,3}|O[A-Z]{3,5}\\d+)(?:[\\s\\-/|(]+(${ROLE_TOKEN_SRC})(?=\\s|$|:|\\)|,))?`,
    'gi'
  );
  let match: RegExpExecArray | null;
  while ((match = symRe.exec(line)) !== null) {
    const rawSymbol = match[1];
    const hit = detectSymbolFromLeft(rawSymbol);
    if (!hit) continue;
    const role = match[2] ? normalizeCrewRole(match[2]) : '';
    const isFlagman = match[2] ? isFlagmanRole(match[2]) : false;
    results.push({
      id: '',
      symbol: hit.symbol,
      role,
      ...(isFlagman ? { isFlagman: true } : {}),
      terminal: inferTerminalFromSymbol(hit.symbol, currentTerminal, hit.category),
      category: hit.category,
      regularSchedules: [],
      reliefDaysLabel: '',
      reliefDays: [],
      holidaySchedules: [],
      fraHosType: '',
      notes: [],
      effectiveDate: '',
      sourcePage: pageNumber,
    });
  }
  return results;
}

interface ParsedBulletinJob {
  job: CrewJob;
  marker: BulletinLineMarker | null;
  isAwardOrCancel: boolean;
  hasExplicitRole: boolean;
  inVacancySection: boolean;
  rawTextCombined: string;
}

/**
 * Parses PDF / virtual-PDF Bulletin pages and extracts Bulletin jobs:
 * - Assignment Change, New Assignment, and Abolished entries
 * - Non-abolished advertised jobs with valid schedules (marked ADVERTISED so missing jobs can be added to the pool)
 */
export function parseBulletinPages(pages: PdfPageInput[]): BulletinParseResult {
  let division = '';
  let fallbackEffectiveDate = '';
  let currentTerminal = '';
  const documentHints: string[] = [];

  interface FlatRow {
    pageNumber: number;
    row: GroupedRow;
    fullLine: string;
    colSymbol: string;
    colOnDuty: string;
    colDays: string;
    colHos: string;
    colAssign: string;
    symbolHit: { symbol: string; category: JobCategory } | null;
    inlineRole: string | null;
    inlineIsFlagman: boolean;
    marker: BulletinLineMarker | null;
    isDivider: boolean;
    isNonChange: boolean;
    isAwardOrCancel: boolean;
  }

  const flatRows: FlatRow[] = [];
  let reachedAwardsSection = false;
  let prevFullLine = '';

  for (const page of pages) {
    if (reachedAwardsSection) break;
    const rows = groupIntoRows(page.items, 3.5);
    for (const row of rows) {
      const fullLine = joinTokens(row.items);
      if (!fullLine) continue;

      if (AWARDS_TO_TRAINMENS_BULLETIN_RE.test(fullLine)) {
        reachedAwardsSection = true;
        break;
      }
      if (prevFullLine && AWARDS_TO_TRAINMENS_BULLETIN_RE.test(`${prevFullLine} ${fullLine}`)) {
        flatRows.pop();
        reachedAwardsSection = true;
        break;
      }
      prevFullLine = fullLine;

      if (documentHints.length < 40) {
        documentHints.push(fullLine);
      }

      const colSymbol = joinTokens(row.items.filter((i) => i.x < 110));
      const colOnDuty = joinTokens(row.items.filter((i) => i.x >= 110 && i.x < 170));
      const colDays = joinTokens(row.items.filter((i) => i.x >= 170 && i.x < 275));
      const colHos = joinTokens(row.items.filter((i) => i.x >= 275 && i.x < 320));
      const colAssign = joinTokens(row.items.filter((i) => i.x >= 320));

      const { symbolHit, inlineRole, inlineIsFlagman } = extractSymbolFromRow(row.items, colSymbol, fullLine);
      const marker = parseBulletinMarkerLine(fullLine);
      const isNonChange = isNonChangeSectionLine(fullLine);

      flatRows.push({
        pageNumber: page.pageNumber,
        row,
        fullLine,
        colSymbol,
        colOnDuty,
        colDays,
        colHos,
        colAssign,
        symbolHit,
        inlineRole,
        inlineIsFlagman,
        marker,
        isDivider: isDividerLine(fullLine),
        isNonChange,
        isAwardOrCancel: Boolean(!marker && isNonChange && AWARD_OR_CANCEL_SECTION_RE.test(fullLine)),
      });
    }
  }

  // Determine whether concise section headers generally precede jobs (section/prefix style)
  // vs appear inside/after job blocks (per-job trailer style), ignoring Page 1 prose notices.
  const firstSymbolIdx = flatRows.findIndex((r) => r.symbolHit !== null);
  const firstHeaderIdx = flatRows.findIndex(
    (r) =>
      (r.marker !== null || r.isNonChange) &&
      r.symbolHit === null &&
      !PREAMBLE_PROSE_RE.test(r.fullLine) &&
      r.fullLine.length <= 80
  );
  const docStartsWithSectionHeader =
    firstHeaderIdx >= 0 && (firstSymbolIdx < 0 || firstHeaderIdx < firstSymbolIdx);

  const parsedEntries: ParsedBulletinJob[] = [];
  let activeSectionMarker: BulletinLineMarker | null = null;
  let inNonChangeSection = false;
  let inAwardOrCancelSection = false;
  let inVacancySection = false;
  let currentJob: CrewJob | null = null;
  let currentJobMarker: BulletinLineMarker | null = null;
  let currentJobHasExplicitRole = false;
  let currentJobInNonChangeSection = false;
  let currentJobInAwardOrCancelSection = false;
  let currentJobInVacancySection = false;
  let currentJobPendingOnDuty = '';
  let currentJobRawLines: string[] = [];
  let lastTarget: { type: 'regular' | 'holiday'; index: number } | null = null;
  let inReliefContinuation = false;

  const finalizeJob = () => {
    if (!currentJob) return;
    if (currentJobMarker?.action === 'ABOLISHED' && !currentJobHasExplicitRole) {
      currentJob.role = '';
    }
    if (currentJob.reliefDaysLabel.includes('The job listings')) {
      currentJob.reliefDaysLabel = currentJob.reliefDaysLabel
        .replace(/The job listings.*/i, '')
        .trim();
      currentJob.reliefDays = parseDaysExpression(currentJob.reliefDaysLabel);
    }
    if (currentJob.category === 'EXTRA' && currentJob.regularSchedules.length > 0) {
      const worked = new Set<DayCode>();
      currentJob.regularSchedules.forEach((r) => r.days.forEach((d) => worked.add(d)));
      if (currentJob.reliefDays.length === 0) {
        const relief = ALL_DAYS.filter((d) => !worked.has(d));
        currentJob.reliefDays = relief;
        currentJob.reliefDaysLabel = formatDaysLabel(relief);
      } else {
        const cleanedRelief = currentJob.reliefDays.filter((d) => !worked.has(d));
        if (cleanedRelief.length !== currentJob.reliefDays.length) {
          currentJob.reliefDays = cleanedRelief;
          currentJob.reliefDaysLabel = formatDaysLabel(cleanedRelief);
        }
      }
    }
    if (
      currentJob.regularSchedules.length === 0 &&
      currentJob.holidaySchedules.length === 0 &&
      currentJobPendingOnDuty
    ) {
      const inferredWorkDays =
        currentJob.reliefDays.length > 0 && currentJob.reliefDays.length < ALL_DAYS.length
          ? ALL_DAYS.filter((d) => !currentJob!.reliefDays.includes(d))
          : [];
      currentJob.regularSchedules.push({
        id: `${currentJob.symbol}-r-1`,
        onDuty: currentJobPendingOnDuty,
        daysLabel: inferredWorkDays.length > 0 ? formatDaysLabel(inferredWorkDays) : '',
        days: inferredWorkDays,
        hos: '',
        assignment: '',
      });
    }
    currentJob.regularSchedules.forEach((r) => {
      const cleaned = extractLeadingHosFromAssignment(r.assignment, r.hos);
      r.hos = cleaned.hos;
      r.assignment = cleaned.assignment;
    });
    currentJob.holidaySchedules.forEach((h) => {
      const cleaned = extractLeadingHosFromAssignment(h.assignment, h.hos);
      h.hos = cleaned.hos;
      h.assignment = cleaned.assignment;
    });
    if (currentJob.holidaySchedules.length > 0) {
      const fallbackAssign =
        currentJob.holidaySchedules.find((h) => h.assignment.trim())?.assignment.trim() ||
        currentJob.regularSchedules.find((r) => r.assignment.trim())?.assignment.trim() ||
        '';
      const hosFromFra = /Type\s*2/i.test(currentJob.fraHosType)
        ? '(2)'
        : /Type\s*1/i.test(currentJob.fraHosType)
          ? '(1)'
          : '';
      const fallbackHos =
        currentJob.holidaySchedules.find((h) => h.hos.trim())?.hos.trim() ||
        currentJob.regularSchedules.find((r) => r.hos.trim())?.hos.trim() ||
        hosFromFra;
      currentJob.holidaySchedules.forEach((h) => {
        if (!h.assignment.trim() && fallbackAssign) h.assignment = fallbackAssign;
        if (!h.hos.trim() && fallbackHos) h.hos = fallbackHos;
      });
    }
    const rawTextCombined = currentJobRawLines.join(' ');
    const rowHasAwardProse =
      AWARD_OR_CANCEL_SECTION_RE.test(rawTextCombined) ||
      /\b(?:prior\s+incumbent|no\s+bids?\s+received)\b/i.test(rawTextCombined);
    parsedEntries.push({
      job: currentJob,
      marker: currentJobMarker,
      isAwardOrCancel:
        currentJobInAwardOrCancelSection ||
        (rowHasAwardProse &&
          currentJob.regularSchedules.length === 0 &&
          currentJob.holidaySchedules.length === 0),
      hasExplicitRole: currentJobHasExplicitRole,
      inVacancySection: currentJobInVacancySection,
      rawTextCombined,
    });
    currentJob = null;
    currentJobMarker = null;
    currentJobHasExplicitRole = false;
    currentJobInNonChangeSection = false;
    currentJobInAwardOrCancelSection = false;
    currentJobInVacancySection = false;
    currentJobPendingOnDuty = '';
    currentJobRawLines = [];
    lastTarget = null;
    inReliefContinuation = false;
  };

  for (let idx = 0; idx < flatRows.length; idx++) {
    const r = flatRows[idx];
    const { fullLine, colSymbol, colOnDuty, colDays, colHos, colAssign } = r;

    if (/^(HOBOKEN|NEWARK)\s+DIVISION$/i.test(fullLine)) {
      division = fullLine.trim().toUpperCase();
      continue;
    }

    if (!r.marker && /^EFFECTIVE\s+\d{1,2}\/\d{1,2}\/\d{4}/i.test(fullLine)) {
      const effM = fullLine.match(/EFFECTIVE\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
      if (effM) fallbackEffectiveDate = effM[1];
      continue;
    }

    if (r.isDivider) {
      finalizeJob();
      continue;
    }

    if (/^(TRAINMEN CREW BOARD|SYMBOL\s+ON DUTY|SYM NO\.)/i.test(fullLine)) {
      if (!currentJob) {
        continue;
      }
      // Keep currentJob open across page-break repeated column headers only if not preceded by divider
      continue;
    }

    if (/^EXTRA YARD ASSIGNMENTS/i.test(fullLine)) {
      finalizeJob();
      currentTerminal = 'EXTRA YARD';
      continue;
    }
    if (/^EXTRA ASSIGNMENTS/i.test(fullLine)) {
      finalizeJob();
      currentTerminal = 'EXTRA ASSIGNMENTS';
      continue;
    }

    const matchedTerm = matchTerminalHeading(fullLine);
    if (matchedTerm) {
      finalizeJob();
      currentTerminal = matchedTerm;
      continue;
    }

    // Handle standalone "Assignment Change" / "New Assignment" / "Abolished" line (no leading job symbol, or multi-job inline Abolished list)
    const inlineAbolishedList =
      r.marker?.action === 'ABOLISHED'
        ? extractInlineAbolishedJobs(fullLine, currentTerminal, r.pageNumber)
        : [];
    if (r.marker && (!r.symbolHit || inlineAbolishedList.length > 1)) {
      if (r.marker.action === 'ABOLISHED') {
        if (inlineAbolishedList.length > 0) {
          finalizeJob();
          activeSectionMarker = r.marker;
          inNonChangeSection = false;
          inAwardOrCancelSection = false;
          inVacancySection = false;
          for (const abJob of inlineAbolishedList) {
            parsedEntries.push({
              job: abJob,
              marker: r.marker,
              isAwardOrCancel: false,
              hasExplicitRole: Boolean(abJob.role),
              inVacancySection: false,
              rawTextCombined: fullLine,
            });
          }
          continue;
        }
      }

      // Skip document-level prose preambles before any job appears
      if (!currentJob && (PREAMBLE_PROSE_RE.test(fullLine) || fullLine.length > 85)) {
        continue;
      }

      // Decide whether this marker attaches to the currently open job OR starts a section for upcoming job(s)
      const nextRow = flatRows[idx + 1];
      const nextIsDivider = Boolean(nextRow?.isDivider);
      const nextIsSymbol = Boolean(nextRow?.symbolHit);
      const nextIsTerminal = Boolean(nextRow && matchTerminalHeading(nextRow.fullLine));

      let attachToCurrentJob = false;
      if (currentJob && !currentJobMarker && !activeSectionMarker) {
        if (!nextRow || nextIsDivider || (nextRow && /FRA|^\*\*/i.test(nextRow.fullLine))) {
          // End of document, horizontal divider closing currentJob, or FRA/note footer
          attachToCurrentJob = true;
        } else if (!nextIsTerminal && !nextIsSymbol && !currentJobInNonChangeSection) {
          // Followed by non-symbol lines inside currentJob's block
          attachToCurrentJob = true;
        } else if (
          nextIsSymbol &&
          (!currentJobInNonChangeSection ||
            currentJob.regularSchedules.length > 0 ||
            currentJob.holidaySchedules.length > 0)
        ) {
          // Marker appears between currentJob and nextRow (which is a symbol):
          // Only treat it as a trailer for currentJob if nextRow has its own marker/footer INSIDE its block
          // (not another section header sitting right above a third job).
          let nextJobHasOwnFooterReason = false;
          for (let k = idx + 2; k < Math.min(flatRows.length, idx + 14); k++) {
            if (flatRows[k].symbolHit) break;
            if (flatRows[k].isDivider) break;
            const followedBySymbolOrTerminal =
              Boolean(flatRows[k + 1]?.symbolHit) ||
              Boolean(flatRows[k + 1] && matchTerminalHeading(flatRows[k + 1].fullLine));
            if (flatRows[k].marker && !followedBySymbolOrTerminal) {
              nextJobHasOwnFooterReason = true;
              break;
            }
            if (flatRows[k].isNonChange && !followedBySymbolOrTerminal) {
              nextJobHasOwnFooterReason = true;
              break;
            }
          }
          attachToCurrentJob = nextJobHasOwnFooterReason;
        }
      }

      if (attachToCurrentJob && currentJob) {
        currentJobMarker = r.marker;
        currentJobInNonChangeSection = false;
        currentJobInAwardOrCancelSection = false;
        inNonChangeSection = false;
        inAwardOrCancelSection = false;
        inVacancySection = false;
        lastTarget = null;
      } else {
        finalizeJob();
        activeSectionMarker = r.marker;
        inNonChangeSection = false;
        inAwardOrCancelSection = false;
        inVacancySection = false;
      }
      continue;
    }

    // Handle non-change Bulletin section/reason lines (e.g. "Vacancy", "Awards", "Open for Bid")
    if (r.isNonChange && !r.symbolHit) {
      // Ignore Page 1 prose instructions before any job symbol has appeared
      if (!currentJob && (PREAMBLE_PROSE_RE.test(fullLine) || fullLine.length > 80)) {
        continue;
      }
      const lineIsVacancy = !r.isAwardOrCancel && /\b(?:vacanc(?:y|ies)|open\s+for\s+bid|re-?advertis(?:ed|ement)|advertis(?:ed|ement)|hold\s*downs?|bid\s+sheet)\b/i.test(fullLine);
      if (
        currentJob &&
        !currentJobMarker &&
        !activeSectionMarker &&
        !currentJobInNonChangeSection &&
        !docStartsWithSectionHeader
      ) {
        // Per-job non-change reason line (e.g. "Vacancy - Prior Incumbent...")
        if (r.isAwardOrCancel) {
          currentJobInAwardOrCancelSection = true;
        } else if (lineIsVacancy) {
          currentJobInVacancySection = true;
        }
        lastTarget = null;
      } else {
        // Section header switching away from Assignment Change / New Assignment / Abolished
        finalizeJob();
        activeSectionMarker = null;
        inNonChangeSection = true;
        inAwardOrCancelSection = r.isAwardOrCancel;
        inVacancySection = lineIsVacancy;
      }
      continue;
    }

    // Handle wrapped FRA HOS line like `1"` or `2"`
    if (currentJob && /^[12]"$/.test(fullLine.trim())) {
      if (
        currentJob.fraHosType &&
        !currentJob.fraHosType.includes('"Type 1"') &&
        !currentJob.fraHosType.includes('"Type 2"')
      ) {
        currentJob.fraHosType = `${currentJob.fraHosType} ${fullLine.trim()}`.replace(/\s+/g, ' ');
      }
      continue;
    }

    // Start of a new job block
    if (r.symbolHit) {
      finalizeJob();
      const { symbol, category } = r.symbolHit;
      const terminal = inferTerminalFromSymbol(symbol, currentTerminal, category);
      currentJob = {
        id: '',
        symbol,
        role: r.inlineRole || 'CO',
        ...(r.inlineIsFlagman ? { isFlagman: true } : {}),
        terminal,
        category,
        regularSchedules: [],
        reliefDaysLabel: '',
        reliefDays: [],
        holidaySchedules: [],
        fraHosType: '',
        notes: [],
        effectiveDate: '',
        sourcePage: r.pageNumber,
      };
      if (r.marker) {
        inNonChangeSection = false;
        inAwardOrCancelSection = false;
        inVacancySection = false;
      }
      // Inline marker on the same line as the symbol overrides any section header
      currentJobMarker = r.marker || activeSectionMarker;
      currentJobHasExplicitRole = Boolean(r.inlineRole);
      currentJobInNonChangeSection = !r.marker && !activeSectionMarker && inNonChangeSection;
      currentJobInAwardOrCancelSection =
        !r.marker && !activeSectionMarker && inAwardOrCancelSection;
      currentJobInVacancySection =
        !r.marker &&
        !activeSectionMarker &&
        (inVacancySection ||
          /\b(?:vacanc(?:y|ies)|open\s+for\s+bid|re-?advertis(?:ed|ement)|hold\s*downs?)\b/i.test(
            fullLine
          ));
      currentJobRawLines.push(fullLine);
      inReliefContinuation = false;

      // If this line ONLY had the symbol (+ role) + marker (no On Duty time), continue to next line
      if (r.marker && !TIME_RE.test(colOnDuty) && !INLINE_TIME_RE.test(fullLine)) {
        continue;
      }
    }

    if (!currentJob) continue;
    if (!r.symbolHit) {
      currentJobRawLines.push(fullLine);
    }

    // Role marker in first column (or uppercase leading role anywhere on line regardless of trailing right-column text)
    const colRoleCandidate = colSymbol
      .replace(new RegExp(`^${SYMBOL_TOKEN_SRC}\\s*`, 'i'), '')
      .trim();
    const { role: colRole, isFlagman: colIsFlagman } = extractLeadingCrewRole(colRoleCandidate);
    const lineRoleCandidate = fullLine
      .replace(new RegExp(`^${SYMBOL_TOKEN_SRC}\\s*`, 'i'), '')
      .trim();
    const {
      role: lineRole,
      isFlagman: lineIsFlagman,
      rawToken: lineRawToken,
    } = extractLeadingCrewRole(lineRoleCandidate);
    const isUppercaseLineRole = Boolean(lineRawToken && lineRawToken === lineRawToken.toUpperCase());
    let strippedRoleFromLine = false;
    if (colRole) {
      currentJob.role = colRole;
      if (colIsFlagman) currentJob.isFlagman = true;
      currentJobHasExplicitRole = true;
      strippedRoleFromLine = true;
    } else if (
      lineRole &&
      (isUppercaseLineRole ||
        lineIsFlagman ||
        INLINE_TIME_RE.test(lineRoleCandidate) ||
        ROLE_RE.test(lineRoleCandidate) ||
        /FRA|RELIEF\s+DAYS|HOURS?|HRS?/i.test(lineRoleCandidate))
    ) {
      currentJob.role = lineRole;
      if (lineIsFlagman) currentJob.isFlagman = true;
      currentJobHasExplicitRole = true;
      strippedRoleFromLine = true;
    }

    // FRA HOS line (standalone footer OR inline suffix on an Extra/Yard Assignment schedule row)
    const fraInfo = extractInlineFraHos(fullLine);
    if (fraInfo.hasFra) {
      if (!INLINE_TIME_RE.test(fraInfo.withoutFra)) {
        currentJob.fraHosType = fraInfo.fraText;
        const noteRem = stripLeadingCrewRole(
          fraInfo.withoutFra.replace(/^(?:[A-Z]{2}\s*-\s*\d{2,3}|O[A-Z]{3,5}\d+)\b\s*/i, '')
        );
        if (noteRem && !currentJob.notes.includes(noteRem)) {
          currentJob.notes.push(noteRem);
        }
        inReliefContinuation = false;
        lastTarget = null;
        continue;
      }
      if (!currentJob.fraHosType) {
        currentJob.fraHosType = fraInfo.fraText;
      }
    }

    const cleanFullLine = strippedRoleFromLine
      ? stripLeadingCrewRole(fraInfo.withoutFra)
      : fraInfo.withoutFra;
    const rawCleanColAssign = extractInlineFraHos(colAssign).withoutFra;
    const cleanColAssign = strippedRoleFromLine
      ? stripLeadingCrewRole(rawCleanColAssign)
      : rawCleanColAssign;

    // Special note line (including shift duration notes like "10 hours/standard lunch" or "***ALL HOLIDAYS: ...")
    if (
      (cleanFullLine.startsWith('**') && !/FRA/i.test(cleanFullLine)) ||
      (!INLINE_TIME_RE.test(cleanFullLine) &&
        !colOnDuty &&
        (/\*\*\*ALL HOLIDAYS/i.test(cleanFullLine) ||
          hasShiftDurationNoteLine(cleanFullLine)))
    ) {
      const noteText = stripLeadingCrewRole(
        cleanFullLine.replace(/^(?:[A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)\b\s*/i, '')
      );
      if (noteText && !currentJob.notes.includes(noteText)) {
        currentJob.notes.push(noteText);
      }
      inReliefContinuation = false;
      continue;
    }

    // RELIEF DAYS row
    if (/^RELIEF DAYS$/i.test(colDays) || /RELIEF DAYS/i.test(cleanFullLine)) {
      const reliefRaw = (cleanColAssign || cleanFullLine.replace(/.*RELIEF DAYS[:\s]*/i, '')).trim();
      const cleanRelief = reliefRaw.replace(/The job listings.*/i, '').trim();
      currentJob.reliefDaysLabel = cleanRelief;
      currentJob.reliefDays = parseDaysExpression(cleanRelief);
      inReliefContinuation = reliefRaw.includes('The job listings');
      lastTarget = null;
      continue;
    }

    if (
      inReliefContinuation &&
      !colOnDuty &&
      !colDays &&
      !colHos &&
      /letters|numbers|different times|different days/i.test(cleanColAssign)
    ) {
      continue;
    }

    if (
      /^\*{0,3}\s*(?:WORKING\s+)?HOLIDAYS?\s*:?\s*\*{0,3}$/i.test(cleanFullLine.trim()) ||
      /^\*{0,3}\s*(?:WORKING\s+)?HOLIDAYS?\s*:?\s*\*{0,3}$/i.test(cleanColAssign)
    ) {
      lastTarget = null;
      inReliefContinuation = false;
      continue;
    }

    if (/^(?:VICE|PRIOR\s+INCUMBENT)\b[:\s]/i.test(cleanFullLine.trim())) {
      lastTarget = null;
      inReliefContinuation = false;
      continue;
    }

    // Regular or Holiday schedule line (columnar PDF layout)
    if (colOnDuty && TIME_RE.test(colOnDuty) && colDays.trim()) {
      inReliefContinuation = false;
      const onDuty = normalizeTime(colOnDuty);
      const rawAssignClean = cleanColAssign
        .replace(/\uFFFD/g, '-')
        .replace(ASSIGNMENT_CHANGE_RE, '')
        .replace(NEW_ASSIGNMENT_RE, '')
        .trim();
      const { daysText, hos, assignment } = normalizeColumnarFields({
        colDays,
        colHos,
        colAssign: rawAssignClean,
        fraHosTag: fraInfo.hosTag,
      });

      if (isHolidayLabel(daysText)) {
        const rule: HolidayRule = {
          id: `${currentJob.symbol}-h-${currentJob.holidaySchedules.length + 1}`,
          holiday: canonicalizeHolidayName(daysText),
          onDuty,
          hos,
          assignment,
        };
        currentJob.holidaySchedules.push(rule);
        lastTarget = { type: 'holiday', index: currentJob.holidaySchedules.length - 1 };
      } else {
        const days = parseDaysExpression(daysText);
        const rule: ScheduleRule = {
          id: `${currentJob.symbol}-r-${currentJob.regularSchedules.length + 1}`,
          onDuty,
          daysLabel: daysText,
          days,
          hos,
          assignment,
        };
        currentJob.regularSchedules.push(rule);
        lastTarget = { type: 'regular', index: currentJob.regularSchedules.length - 1 };
      }
      continue;
    }

    // Inline schedule line (for yard/extra, shifted columns, or flat text Bulletin rows)
    let strippedLine = stripLeadingJobIdentity(cleanFullLine);

    if (!/^\d{1,2}\s*:\s*\d{2}/.test(strippedLine) && INLINE_TIME_RE.test(strippedLine)) {
      const timeIdx = strippedLine.search(INLINE_TIME_RE);
      const beforeTime = strippedLine
        .slice(0, timeIdx)
        .replace(/[\s\-/|:,]+$/g, '')
        .trim();
      const isProsePreposition = /\b(?:at|@|in|on|for|from|until|till?|by|around|before|after)\s*$/i.test(
        beforeTime
      );
      const termHit = matchTerminalHeading(beforeTime);
      if (
        beforeTime.length > 0 &&
        beforeTime.length <= 40 &&
        !isProsePreposition &&
        !AWARD_OR_CANCEL_SECTION_RE.test(beforeTime) &&
        !/\b(?:prior\s+incumbent|reports?\s+to|effective)\b/i.test(beforeTime) &&
        (!lastTarget || Boolean(termHit) || /^[*•\-\d.)/\sA-Z]{1,12}$/.test(beforeTime))
      ) {
        if (termHit && (!currentJob.terminal || currentJob.terminal === 'TERMINAL')) {
          currentJob.terminal = termHit;
        }
        strippedLine = strippedLine.slice(timeIdx).trim();
      }
    }

    // Capture & strip optional "- HH:MM AM/PM" off-duty time right after on-duty time (e.g. "05:28 AM - 01:28 PM MON-FRI")
    const rangeMatch = strippedLine.match(
      /^(\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?)\s*[-–to]+\s*(\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?)/i
    );
    const rangeOffDutySuffix = rangeMatch ? `OFF DUTY ${normalizeTime(rangeMatch[2])}` : '';
    const rangeStrippedLine = rangeMatch
      ? `${rangeMatch[1]}${strippedLine.slice(rangeMatch[0].length)}`
      : strippedLine;

    const appendRangeOffDuty = (assignText: string): string => {
      if (!rangeOffDutySuffix || /OFF\s+DUTY|O\/D|O\.D\./i.test(assignText)) return assignText;
      return assignText ? `${assignText} ${rangeOffDutySuffix}` : rangeOffDutySuffix;
    };

    const inlineWithHos = rangeStrippedLine.match(
      /^(\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?)\s+(.+?)\s*(\([0-9A-Za-z]+\))(?:\s+(.*))?$/i
    );
    if (inlineWithHos) {
      const onDuty = normalizeTime(inlineWithHos[1]);
      const dayOrHol = inlineWithHos[2].trim();
      const rawAssign = (inlineWithHos[4] || '')
        .replace(/\uFFFD/g, '-')
        .replace(ASSIGNMENT_CHANGE_RE, '')
        .replace(NEW_ASSIGNMENT_RE, '')
        .trim();
      const cleaned = extractLeadingHosFromAssignment(rawAssign, inlineWithHos[3].trim());
      const finalAssignment = appendRangeOffDuty(cleaned.assignment);
      if (isHolidayLabel(dayOrHol)) {
        currentJob.holidaySchedules.push({
          id: `${currentJob.symbol}-h-${currentJob.holidaySchedules.length + 1}`,
          holiday: canonicalizeHolidayName(dayOrHol),
          onDuty,
          hos: cleaned.hos,
          assignment: finalAssignment,
        });
        lastTarget = { type: 'holiday', index: currentJob.holidaySchedules.length - 1 };
      } else {
        currentJob.regularSchedules.push({
          id: `${currentJob.symbol}-r-${currentJob.regularSchedules.length + 1}`,
          onDuty,
          daysLabel: dayOrHol,
          days: parseDaysExpression(dayOrHol),
          hos: cleaned.hos,
          assignment: finalAssignment,
        });
        lastTarget = { type: 'regular', index: currentJob.regularSchedules.length - 1 };
      }
      continue;
    }

    const DAY_WORDS_SRC =
      '(?:MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY|M-F)';
    const inlineNoHos = rangeStrippedLine.match(
      new RegExp(
        `^(\\d{1,2}\\s*:\\s*\\d{2}\\s*[AP]\\.?M\\.?)\\s+(${DAY_WORDS_SRC}\\.?(?:(?:[\\s,/-]+(?:&|THRU|THROUGH|TO)\\s*|\\s+|[,/-]+)${DAY_WORDS_SRC}\\.?)*|${HOLIDAY_EXPR_SRC})(?:\\s+(.*))?$`,
        'i'
      )
    );
    if (inlineNoHos) {
      const onDuty = normalizeTime(inlineNoHos[1]);
      const dayOrHol = inlineNoHos[2].trim();
      const rawAssign = (inlineNoHos[3] || '')
        .replace(/\uFFFD/g, '-')
        .replace(ASSIGNMENT_CHANGE_RE, '')
        .replace(NEW_ASSIGNMENT_RE, '')
        .trim();
      const cleaned = extractLeadingHosFromAssignment(rawAssign, fraInfo.hosTag);
      const finalAssignment = appendRangeOffDuty(cleaned.assignment);
      if (isHolidayLabel(dayOrHol)) {
        currentJob.holidaySchedules.push({
          id: `${currentJob.symbol}-h-${currentJob.holidaySchedules.length + 1}`,
          holiday: canonicalizeHolidayName(dayOrHol),
          onDuty,
          hos: cleaned.hos,
          assignment: finalAssignment,
        });
        lastTarget = { type: 'holiday', index: currentJob.holidaySchedules.length - 1 };
      } else {
        currentJob.regularSchedules.push({
          id: `${currentJob.symbol}-r-${currentJob.regularSchedules.length + 1}`,
          onDuty,
          daysLabel: dayOrHol,
          days: parseDaysExpression(dayOrHol),
          hos: cleaned.hos,
          assignment: finalAssignment,
        });
        lastTarget = { type: 'regular', index: currentJob.regularSchedules.length - 1 };
      }
      continue;
    }

    // Handle "05:28 AM [OFF/RELIEF/EX SAT-SUN]" or time-only Bulletin summary rows
    const bareTimeM = rangeStrippedLine.match(/^(\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?)(?:\s+(.*))?$/i);
    if (bareTimeM) {
      const fallbackOnDuty = normalizeTime(bareTimeM[1]);
      const tail = (bareTimeM[2] || '').trim();
      const offOrExM = tail.match(
        new RegExp(
          `^(?:DAILY\\s+)?(?:OFF|RELIEF(?:\\s+DAYS)?|EX\\.?|EXCEPT)[:\\s]+(${DAY_WORDS_SRC}\\.?(?:(?:[\\s,/-]+(?:&|THRU|THROUGH|TO)\\s*|\\s+|[,/-]+)${DAY_WORDS_SRC}\\.?)*)(?:\\s+(.*))?$`,
          'i'
        )
      );
      if (offOrExM) {
        const offDays = parseDaysExpression(offOrExM[1]);
        if (offDays.length > 0 && offDays.length < ALL_DAYS.length) {
          currentJob.reliefDays = offDays;
          currentJob.reliefDaysLabel = formatDaysLabel(offDays);
          const workDays = ALL_DAYS.filter((d) => !offDays.includes(d));
          const restAssign = (offOrExM[2] || '')
            .replace(ASSIGNMENT_CHANGE_RE, '')
            .replace(NEW_ASSIGNMENT_RE, '')
            .replace(NON_CHANGE_SECTION_RE, '')
            .trim();
          currentJob.regularSchedules.push({
            id: `${currentJob.symbol}-r-${currentJob.regularSchedules.length + 1}`,
            onDuty: fallbackOnDuty,
            daysLabel: formatDaysLabel(workDays),
            days: workDays,
            hos: fraInfo.hosTag,
            assignment: restAssign,
          });
          lastTarget = { type: 'regular', index: currentJob.regularSchedules.length - 1 };
          continue;
        }
      }
      if (!currentJobPendingOnDuty) {
        currentJobPendingOnDuty = fallbackOnDuty;
      }
      continue;
    }

    // Wrapped continuation of assignment string (includes single-margin plain-text fallback rows
    // and rows where a shifted role token like CO/FL landed in the On Duty column x=110..169)
    const effectiveColOnDuty =
      strippedRoleFromLine && ROLE_RE.test(colOnDuty.trim()) ? '' : colOnDuty;
    const isSingleMarginRow =
      !effectiveColOnDuty &&
      !colDays &&
      !colHos &&
      !cleanColAssign &&
      r.row.items.every((i) => i.x < 110);
    const continuationCandidate = cleanColAssign || (isSingleMarginRow ? cleanFullLine : '');
    if (
      !effectiveColOnDuty &&
      !colDays &&
      !colHos &&
      continuationCandidate &&
      lastTarget &&
      !r.marker &&
      !r.isNonChange
    ) {
      let cont = continuationCandidate.replace(/\uFFFD/g, '-').trim();
      if (cont && !/^Page\s+\d+/i.test(cont) && !matchTerminalHeading(cont)) {
        const targetRule =
          lastTarget.type === 'regular'
            ? currentJob.regularSchedules[lastTarget.index]
            : currentJob.holidaySchedules[lastTarget.index];
        const prev = targetRule.assignment;
        if (!prev.trim()) {
          const cleaned = extractLeadingHosFromAssignment(cont, targetRule.hos);
          if (cleaned.hos && !targetRule.hos) {
            targetRule.hos = cleaned.hos;
          }
          cont = cleaned.assignment;
        }
        if (cont) {
          const joiner = !prev || prev.endsWith('-') || cont.startsWith('-') ? '' : '-';
          targetRule.assignment = `${prev}${joiner}${cont}`;
        }
      }
    }
  }

  finalizeJob();

  // Keep Assignment Change, New Assignment, Abolished entries, plus any non-abolished advertised
  // jobs with valid schedules (not in Awards/Annulled/Cancelled) so missing jobs enter the pool.
  const existingIds = new Set<string>();
  const mergedJobs: CrewJob[] = [];
  let assignmentChangeCount = 0;
  let newAssignmentCount = 0;
  let abolishedCount = 0;
  let skippedCount = 0;

  for (const entry of parsedEntries) {
    const hasSchedules =
      entry.job.regularSchedules.length > 0 || entry.job.holidaySchedules.length > 0;
    const hasVacancySummaryMetadata =
      !entry.isAwardOrCancel &&
      (entry.job.reliefDays.length > 0 ||
        (entry.inVacancySection && entry.hasExplicitRole));
    let action: BulletinActionType | null = entry.marker ? entry.marker.action : null;

    if (!action && !entry.isAwardOrCancel && (hasSchedules || hasVacancySummaryMetadata)) {
      action = 'ADVERTISED';
    }

    if (!action) {
      skippedCount += 1;
      continue;
    }

    const job: CrewJob = {
      ...entry.job,
      id: makeUniqueJobId(entry.job.symbol, entry.job.role, existingIds),
      bulletinAction: action,
      effectiveDate: '',
      effectiveIsoDate: null,
    };
    mergedJobs.push(job);
    if (action === 'ASSIGNMENT_CHANGE') {
      assignmentChangeCount += 1;
    } else if (action === 'NEW_ASSIGNMENT') {
      newAssignmentCount += 1;
    } else if (action === 'ABOLISHED') {
      abolishedCount += 1;
    }
  }

  const firstEffectiveDate =
    mergedJobs.find((j) => j.effectiveDate)?.effectiveDate || fallbackEffectiveDate;

  return {
    jobs: mergedJobs,
    assignmentChangeCount,
    newAssignmentCount,
    abolishedCount,
    skippedCount,
    effectiveDate: firstEffectiveDate,
    division,
    documentHints,
  };
}

/**
 * Plain-text fallback Bulletin parser (converts plain text lines into virtual PDF items
 * so the exact same Assignment Change / New Assignment detection logic applies).
 */
export function parsePlainTextBulletin(text: string): BulletinParseResult {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: PdfTextItem[] = lines.map((line, idx) => ({
    x: 40,
    y: (lines.length - idx + 10) * 18,
    str: line,
  }));

  return parseBulletinPages([{ pageNumber: 1, items }]);
}
