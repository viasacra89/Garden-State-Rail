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
  extractLeadingHosFromAssignment,
  formatDaysLabel,
  HOLIDAY_EXPR_SRC,
  inferTerminalFromSymbol,
  isHolidayLabel,
  matchTerminalHeading,
  normalizeColumnarFields,
  normalizeTime,
  parseDaysExpression,
  PdfPageInput,
  PdfTextItem,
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
const ROLE_RE = /^(CO|AC|TC|COND)$/;
const TIME_RE = /^\d{1,2}\s*:\s*\d{2}\s*(A\.?M\.?|P\.?M\.?)$/i;
const INLINE_TIME_RE = /\b\d{1,2}\s*:\s*\d{2}\s*(?:A\.?M\.?|P\.?M\.?)\b/i;
const HOS_RE = /^\([0-9A-Za-z]+\)$/;

const ASSIGNMENT_CHANGE_RE = /\bassignment\s+chang(?:e|ed|es)\b/i;
const NEW_ASSIGNMENT_RE =
  /\b(?:new|established|added)\s+(?:assignments?|jobs?|positions?)\b|\bassignment\s+(?:established|added)\b/i;
const ABOLISHED_RE = /\babolish(?:ed|es|ing|ment|ments)?\b/i;

function extractInlineFraHos(line: string): {
  hasFra: boolean;
  fraText: string;
  hosTag: string;
  withoutFra: string;
} {
  if (!/FRA\s*-?\s*H\.?O\.?S/i.test(line)) {
    return { hasFra: false, fraText: '', hosTag: '', withoutFra: line.trim() };
  }
  const fraM = line.match(/\*\*?\s*FRA\s*-?\s*H\.?O\.?S\.?\s*(?:["']([^"']+)["']|(Type\s*[12]))/i);
  const typeLabel = fraM ? (fraM[1] || fraM[2] || '').trim() : '';
  const fraText = typeLabel ? `FRA - H.O.S "${typeLabel}"` : line.replace(/^\*+\s*/, '').trim();
  const hosTag = typeLabel ? (/2/.test(typeLabel) ? '(2)' : '(1)') : '';
  const withoutFra = line.replace(/\*\*?\s*FRA\s*-?\s*H\.?O\.?S.*/i, '').trim();
  return { hasFra: true, fraText, hosTag, withoutFra };
}

// Non-change Bulletin section/reason headers that terminate a prior Assignment Change / New Assignment / Abolished section
const NON_CHANGE_SECTION_RE =
  /\b(?:regular\s+vacanc(?:y|ies)|temporary\s+vacanc(?:y|ies)|vacanc(?:y|ies)|open\s+for\s+bid|re-?advertis(?:ed|ement)|awards?|annul(?:led|ment)|displace(?:d|ment)|hold\s*down|prior\s+incumbent|bid\s+sheet|general\s+notice)\b/i;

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
  return out.replace(/\s+/g, ' ').trim();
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

function detectSymbolFromLeft(leftText: string): { symbol: string; category: JobCategory } | null {
  const clean = leftText.trim().toUpperCase();
  if (YARD_SYMBOL_RE.test(clean)) return { symbol: clean, category: 'YARD' };
  if (ROAD_SYMBOL_RE.test(clean)) return { symbol: clean, category: 'ROAD' };
  const compact = clean.replace(/\s+/g, '');
  if (EXTRA_SYMBOL_RE.test(compact)) return { symbol: compact, category: 'EXTRA' };
  return null;
}

function extractInlineAbolishedJobs(
  line: string,
  currentTerminal: string,
  pageNumber: number
): CrewJob[] {
  const results: CrewJob[] = [];
  const symRe = /\b(Y[A-Z]-\d{2,3}|UM-81|[A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)(?:[\s\-–/|(]+(CO|AC|TC|COND)\b)?/g;
  let match: RegExpExecArray | null;
  while ((match = symRe.exec(line)) !== null) {
    const rawSymbol = match[1];
    const hit = detectSymbolFromLeft(rawSymbol);
    if (!hit) continue;
    const rawRole = match[2] ? match[2].toUpperCase() : '';
    const role = rawRole === 'COND' ? 'CO' : rawRole;
    results.push({
      id: '',
      symbol: hit.symbol,
      role,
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
}

/**
 * Parses PDF / virtual-PDF Bulletin pages and extracts ONLY jobs associated with an
 * "Assignment Change" line or a "New Assignment" line (carrying the effective date on that same line).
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
    marker: BulletinLineMarker | null;
    isDivider: boolean;
    isNonChange: boolean;
  }

  const flatRows: FlatRow[] = [];

  for (const page of pages) {
    const rows = groupIntoRows(page.items, 3.5);
    for (const row of rows) {
      const fullLine = joinTokens(row.items);
      if (!fullLine) continue;

      if (documentHints.length < 40) {
        documentHints.push(fullLine);
      }

      const colSymbol = joinTokens(row.items.filter((i) => i.x < 110));
      const colOnDuty = joinTokens(row.items.filter((i) => i.x >= 110 && i.x < 170));
      const colDays = joinTokens(row.items.filter((i) => i.x >= 170 && i.x < 275));
      const colHos = joinTokens(row.items.filter((i) => i.x >= 275 && i.x < 320));
      const colAssign = joinTokens(row.items.filter((i) => i.x >= 320));

      // Also check combined symbol at start of fullLine (e.g. "DO-01 CO Assignment Change 12/06/2026")
      let symbolHit = detectSymbolFromLeft(colSymbol);
      if (!symbolHit) {
        const leadingSym = fullLine.match(/^([A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)\b/);
        if (leadingSym) {
          symbolHit = detectSymbolFromLeft(leadingSym[1]);
        }
      }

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
        marker: parseBulletinMarkerLine(fullLine),
        isDivider: isDividerLine(fullLine),
        isNonChange: isNonChangeSectionLine(fullLine),
      });
    }
  }

  // Determine whether section headers (Assignment Change / New Assignment / Vacancies / Awards)
  // generally precede jobs (section/prefix style) vs appear inside/after job blocks (per-job trailer style)
  const firstSymbolIdx = flatRows.findIndex((r) => r.symbolHit !== null);
  const firstHeaderIdx = flatRows.findIndex(
    (r) => (r.marker !== null || r.isNonChange) && r.symbolHit === null
  );
  const docStartsWithSectionHeader =
    firstHeaderIdx >= 0 && (firstSymbolIdx < 0 || firstHeaderIdx < firstSymbolIdx);

  const parsedEntries: ParsedBulletinJob[] = [];
  let activeSectionMarker: BulletinLineMarker | null = null;
  let inNonChangeSection = false;
  let currentJob: CrewJob | null = null;
  let currentJobMarker: BulletinLineMarker | null = null;
  let currentJobHasExplicitRole = false;
  let currentJobInNonChangeSection = false;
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
    parsedEntries.push({
      job: currentJob,
      marker: currentJobMarker,
    });
    currentJob = null;
    currentJobMarker = null;
    currentJobHasExplicitRole = false;
    currentJobInNonChangeSection = false;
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
      finalizeJob();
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

    // Handle standalone "Assignment Change" / "New Assignment" / "Abolished" line (no leading job symbol)
    if (r.marker && !r.symbolHit) {
      if (r.marker.action === 'ABOLISHED') {
        const inlineAbolished = extractInlineAbolishedJobs(fullLine, currentTerminal, r.pageNumber);
        if (inlineAbolished.length > 0) {
          finalizeJob();
          activeSectionMarker = r.marker;
          inNonChangeSection = false;
          for (const abJob of inlineAbolished) {
            parsedEntries.push({ job: abJob, marker: r.marker });
          }
          continue;
        }
      }

      // Decide whether this marker attaches to the currently open job OR starts a section for upcoming job(s)
      const nextRow = flatRows[idx + 1];
      const nextIsDivider = Boolean(nextRow?.isDivider);
      const nextIsSymbol = Boolean(nextRow?.symbolHit);
      const nextIsTerminal = Boolean(nextRow && matchTerminalHeading(nextRow.fullLine));

      let attachToCurrentJob = false;
      if (
        currentJob &&
        !currentJobMarker &&
        !activeSectionMarker &&
        !currentJobInNonChangeSection
      ) {
        if (nextIsDivider) {
          // Appeared right above a horizontal divider closing currentJob
          attachToCurrentJob = true;
        } else if (!nextIsTerminal && !nextIsSymbol) {
          // Followed by FRA footer, notes, schedule rows, or end-of-document -> belongs to currentJob
          attachToCurrentJob = true;
        } else if (!docStartsWithSectionHeader && nextIsSymbol) {
          // Marker appears between currentJob and nextRow (which is a symbol):
          // If the next job also has its own trailer marker or non-change reason line after it,
          // this marker is a trailer for currentJob; otherwise treat it as a prefix/section header for nextRow.
          let nextJobHasOwnFooterReason = false;
          for (let k = idx + 2; k < Math.min(flatRows.length, idx + 14); k++) {
            if (flatRows[k].symbolHit) break;
            if (flatRows[k].marker || flatRows[k].isNonChange) {
              nextJobHasOwnFooterReason = true;
              break;
            }
          }
          attachToCurrentJob = nextJobHasOwnFooterReason;
        }
      }

      if (attachToCurrentJob && currentJob) {
        currentJobMarker = r.marker;
        lastTarget = null;
      } else {
        finalizeJob();
        activeSectionMarker = r.marker;
        inNonChangeSection = false;
      }
      continue;
    }

    // Handle non-change Bulletin section/reason lines (e.g. "Vacancy", "Awards", "Open for Bid")
    if (r.isNonChange && !r.symbolHit) {
      if (
        currentJob &&
        !currentJobMarker &&
        !activeSectionMarker &&
        !currentJobInNonChangeSection &&
        !docStartsWithSectionHeader
      ) {
        // Per-job non-change reason line (e.g. "Vacancy - Prior Incumbent...")
        lastTarget = null;
      } else {
        // Section header switching away from Assignment Change / New Assignment / Abolished
        finalizeJob();
        activeSectionMarker = null;
        inNonChangeSection = true;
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
        role: 'CO',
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
      // Inline marker on the same line as the symbol overrides any section header
      currentJobMarker = r.marker || activeSectionMarker;
      currentJobHasExplicitRole = false;
      currentJobInNonChangeSection = !r.marker && !activeSectionMarker && inNonChangeSection;
      inReliefContinuation = false;

      // Check if role also appears on the same line (e.g. "DO-01 CO Assignment Change 12/06/2026")
      const symRoleM = fullLine.match(/^([A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)[\s\-–/|(]+(CO|AC|TC|COND)\b/i);
      if (symRoleM) {
        const roleTok = symRoleM[2].toUpperCase();
        currentJob.role = roleTok === 'COND' ? 'CO' : roleTok;
        currentJobHasExplicitRole = true;
      }

      // If this line ONLY had the symbol (+ role) + marker (no On Duty time), continue to next line
      if (r.marker && !TIME_RE.test(colOnDuty) && !/\d{1,2}\s*:\s*\d{2}\s*(?:AM|PM)/i.test(fullLine)) {
        continue;
      }
    }

    if (!currentJob) continue;

    // Role marker in first column (even if On Duty time shifted into x < 110, e.g. "TC 08:48 AM")
    const firstColTok = colSymbol.trim().split(/\s+/)[0]?.toUpperCase() || '';
    const leadingLineRoleM = fullLine.match(/^(CO|AC|TC|COND)\b/i);
    if (ROLE_RE.test(firstColTok)) {
      currentJob.role = firstColTok === 'COND' ? 'CO' : firstColTok;
      currentJobHasExplicitRole = true;
    } else if (leadingLineRoleM) {
      const roleTok = leadingLineRoleM[1].toUpperCase();
      currentJob.role = roleTok === 'COND' ? 'CO' : roleTok;
      currentJobHasExplicitRole = true;
    }

    // FRA HOS line (standalone footer OR inline suffix on an Extra Assignment schedule row)
    const fraInfo = extractInlineFraHos(fullLine);
    if (fraInfo.hasFra) {
      if (!INLINE_TIME_RE.test(fraInfo.withoutFra)) {
        currentJob.fraHosType = fraInfo.fraText;
        inReliefContinuation = false;
        lastTarget = null;
        continue;
      }
      if (!currentJob.fraHosType) {
        currentJob.fraHosType = fraInfo.fraText;
      }
    }

    const cleanFullLine = fraInfo.withoutFra;
    const cleanColAssign = colAssign.replace(/\*\*?\s*FRA\s*-?\s*H\.?O\.?S.*/i, '').trim();

    // Special note line
    if (cleanFullLine.startsWith('**') && !/FRA/i.test(cleanFullLine)) {
      currentJob.notes.push(cleanFullLine.trim());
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

    // Inline schedule line (for yard/extra or flat text Bulletin rows without strict column x-bands)
    const strippedLine = cleanFullLine
      .replace(/^(?:[A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)\b\s*/i, '')
      .replace(/^(?:CO|AC|TC|COND)\b\s*/i, '')
      .trim();

    const inlineWithHos = strippedLine.match(
      /^(\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?)\s+(.+?)\s*(\([0-9A-Za-z]+\))\s+(.+)$/i
    );
    if (inlineWithHos) {
      const onDuty = normalizeTime(inlineWithHos[1]);
      const dayOrHol = inlineWithHos[2].trim();
      const rawAssign = inlineWithHos[4]
        .replace(/\uFFFD/g, '-')
        .replace(ASSIGNMENT_CHANGE_RE, '')
        .replace(NEW_ASSIGNMENT_RE, '')
        .trim();
      const cleaned = extractLeadingHosFromAssignment(rawAssign, inlineWithHos[3].trim());
      if (isHolidayLabel(dayOrHol)) {
        currentJob.holidaySchedules.push({
          id: `${currentJob.symbol}-h-${currentJob.holidaySchedules.length + 1}`,
          holiday: canonicalizeHolidayName(dayOrHol),
          onDuty,
          hos: cleaned.hos,
          assignment: cleaned.assignment,
        });
        lastTarget = { type: 'holiday', index: currentJob.holidaySchedules.length - 1 };
      } else {
        currentJob.regularSchedules.push({
          id: `${currentJob.symbol}-r-${currentJob.regularSchedules.length + 1}`,
          onDuty,
          daysLabel: dayOrHol,
          days: parseDaysExpression(dayOrHol),
          hos: cleaned.hos,
          assignment: cleaned.assignment,
        });
        lastTarget = { type: 'regular', index: currentJob.regularSchedules.length - 1 };
      }
      continue;
    }

    const inlineNoHos = strippedLine.match(
      new RegExp(
        `^(\\d{1,2}\\s*:\\s*\\d{2}\\s*[AP]\\.?M\\.?)\\s+((?:MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY|M-F)\\.?(?:[\\s,/-]+(?:&\\s*)?(?:MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY|M-F)\\.?)*|${HOLIDAY_EXPR_SRC})(?:\\s+(.*))?$`,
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
      if (isHolidayLabel(dayOrHol)) {
        currentJob.holidaySchedules.push({
          id: `${currentJob.symbol}-h-${currentJob.holidaySchedules.length + 1}`,
          holiday: canonicalizeHolidayName(dayOrHol),
          onDuty,
          hos: cleaned.hos,
          assignment: cleaned.assignment,
        });
        lastTarget = { type: 'holiday', index: currentJob.holidaySchedules.length - 1 };
      } else {
        currentJob.regularSchedules.push({
          id: `${currentJob.symbol}-r-${currentJob.regularSchedules.length + 1}`,
          onDuty,
          daysLabel: dayOrHol,
          days: parseDaysExpression(dayOrHol),
          hos: cleaned.hos,
          assignment: cleaned.assignment,
        });
        lastTarget = { type: 'regular', index: currentJob.regularSchedules.length - 1 };
      }
      continue;
    }

    // Wrapped continuation of assignment string
    if (!colOnDuty && !colDays && !colHos && cleanColAssign && lastTarget && !r.marker && !r.isNonChange) {
      let cont = cleanColAssign.replace(/\uFFFD/g, '-').trim();
      if (cont && !/^Page\s+\d+/i.test(cont)) {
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

  // Keep ONLY jobs tagged with Assignment Change, New Assignment, or Abolished
  const existingIds = new Set<string>();
  const mergedJobs: CrewJob[] = [];
  let assignmentChangeCount = 0;
  let newAssignmentCount = 0;
  let abolishedCount = 0;
  let skippedCount = 0;

  for (const entry of parsedEntries) {
    if (!entry.marker) {
      skippedCount += 1;
      continue;
    }
    const job: CrewJob = {
      ...entry.job,
      id: makeUniqueJobId(entry.job.symbol, entry.job.role, existingIds),
      bulletinAction: entry.marker.action,
      effectiveDate: '',
      effectiveIsoDate: null,
    };
    mergedJobs.push(job);
    if (entry.marker.action === 'ASSIGNMENT_CHANGE') {
      assignmentChangeCount += 1;
    } else if (entry.marker.action === 'NEW_ASSIGNMENT') {
      newAssignmentCount += 1;
    } else {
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
