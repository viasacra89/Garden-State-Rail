import { RosterEntry } from '../types/roster';
import { PdfPageInput } from './crewboardParser';

export interface RosterParseResult {
  entries: RosterEntry[];
  title: string;
}

export interface RosterWordRow {
  cells: string[];
  rawText: string;
  isTableRow: boolean;
}

interface PositionedItem {
  x: number;
  y: number;
  str: string;
}

interface DetectedColumns {
  positionX: number | null;
  nameX: number | null;
  empNoX: number | null;
  afterEmpNoX: number | null;
  seniorityX: number | null;
  seniorityIsExplicit: boolean;
}

const RANK_TOKEN_RE = /^\d{1,5}$/;
const EMP_NO_TOKEN_RE = /^\d{4,7}$/;
const MONTH_NAME_TO_NUM: Record<string, number> = {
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

const DATE_TOKEN_RE =
  /^(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{2,4}|\d{1,2}[-\s](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?[-\s]\d{2,4})$/i;
const DATE_EXTRACT_RE =
  /\b(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{2,4}|\d{1,2}[-\s](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?[-\s]\d{2,4})\b/i;
const STATUS_CODE_RE = /^(?:[DFRNL*]|\([DFRNL*]\))$/i;

const LINE_FALLBACK_RE =
  /^\s*(\d{1,5})\s+(.+?)\s+(\d{4,7})(?:\s+(.*))?$/i;

function normalizeSpaces(input: string): string {
  return input.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanEmployeeName(raw: string): string {
  return normalizeSpaces(raw);
}

function expandTwoDigitYear(rawYear: string): number {
  const num = parseInt(rawYear, 10);
  if (rawYear.length === 2) {
    return num >= 40 ? 1900 + num : 2000 + num;
  }
  return num;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function parseSeniorityDateParts(
  raw?: string
): { year: number; month: number; day: number } | null {
  if (!raw) return null;
  const trimmed = normalizeSpaces(raw).replace(/\s*([/-])\s*/g, '$1');
  if (!trimmed) return null;

  // YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  const isoMatch = trimmed.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (isValidCalendarDate(year, month, day)) return { year, month, day };
  }

  // MM/DD/YYYY, M/D/YY, MM-DD-YYYY, MM.DD.YYYY
  const mdyMatch = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (mdyMatch) {
    let month = parseInt(mdyMatch[1], 10);
    let day = parseInt(mdyMatch[2], 10);
    const year = expandTwoDigitYear(mdyMatch[3]);
    if (month > 12 && day >= 1 && day <= 12) {
      const swap = month;
      month = day;
      day = swap;
    }
    if (isValidCalendarDate(year, month, day)) return { year, month, day };
  }

  // Month DD, YYYY (e.g. "May 14, 2018", "Sept. 4, 05")
  const namedMdy = trimmed.match(
    /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{2,4})$/
  );
  if (namedMdy) {
    const month = MONTH_NAME_TO_NUM[namedMdy[1].toLowerCase()];
    const day = parseInt(namedMdy[2], 10);
    const year = expandTwoDigitYear(namedMdy[3]);
    if (month && isValidCalendarDate(year, month, day)) return { year, month, day };
  }

  // DD-Mon-YY / DD Mon YYYY (e.g. "14-May-18", "4 Jun 1998")
  const namedDmy = trimmed.match(
    /^(\d{1,2})[-\s]([A-Za-z]+)\.?(?:[-\s])(\d{2,4})$/
  );
  if (namedDmy) {
    const day = parseInt(namedDmy[1], 10);
    const month = MONTH_NAME_TO_NUM[namedDmy[2].toLowerCase()];
    const year = expandTwoDigitYear(namedDmy[3]);
    if (month && isValidCalendarDate(year, month, day)) return { year, month, day };
  }

  return null;
}

export function formatSeniorityDate(raw?: string): string {
  if (!raw) return '';
  const parts = parseSeniorityDateParts(raw);
  if (!parts) return raw.trim();
  const mm = String(parts.month).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');
  return `${mm}/${dd}/${parts.year}`;
}

function extractDateFromText(raw: string): string | undefined {
  const cleaned = normalizeSpaces(raw);
  if (!cleaned) return undefined;
  const direct = cleaned.match(DATE_EXTRACT_RE);
  if (direct) return formatSeniorityDate(direct[1]);
  // Handle spaces around slashes/hyphens from split PDF runs (e.g. "05 / 14 / 2018")
  const compactDelims = cleaned.replace(/\s*([/-])\s*/g, '$1');
  const compactMatch = compactDelims.match(DATE_EXTRACT_RE);
  return compactMatch ? formatSeniorityDate(compactMatch[1]) : undefined;
}

function looksLikeHeaderRow(rowTextUpper: string): boolean {
  const hasPos = /\b(POSITION\s*#?|POS\.?\s*#?|RANK)\b/.test(rowTextUpper);
  const hasName = /\b(EMPLOYEE\s+NAMES?|NAMES?)\b/.test(rowTextUpper);
  const hasEmp = /\b(EMP\.?\s*NO\.?|EMP\.?\s*#|EMPLOYEE\s+NO\.?|EMPLOYEE\s+NUMBER)\b/.test(
    rowTextUpper
  );
  return (hasPos && hasName) || (hasName && hasEmp) || (hasPos && hasEmp);
}

function detectColumnsFromHeaderRow(rowItems: PositionedItem[]): DetectedColumns {
  let positionX: number | null = null;
  let nameX: number | null = null;
  let empNoX: number | null = null;
  let afterEmpNoX: number | null = null;
  let seniorityX: number | null = null;
  let seniorityIsExplicit = false;

  for (const item of rowItems) {
    const up = normalizeSpaces(item.str).toUpperCase();
    if (positionX === null && /\b(POSITION\s*#?|POS\.?\s*#?|RANK)\b/.test(up)) {
      positionX = item.x;
    } else if (nameX === null && /\b(EMPLOYEE\s+NAMES?|NAMES?)\b/.test(up)) {
      nameX = item.x;
    } else if (
      empNoX === null &&
      /\b(EMP\.?\s*NO\.?|EMP\.?\s*#|EMPLOYEE\s+NO\.?|EMPLOYEE\s+NUMBER)\b/.test(up)
    ) {
      empNoX = item.x;
    } else if (empNoX !== null && /\b(CODE|SENIORITY|DATE|STATUS)\b/.test(up)) {
      if (afterEmpNoX === null) {
        afterEmpNoX = item.x;
      }
      if (/\bSENIORITY\b/.test(up)) {
        seniorityX = item.x;
        seniorityIsExplicit = true;
      } else if (!seniorityIsExplicit && /\bDATE\b/.test(up)) {
        seniorityX = item.x;
      }
    }
  }

  return { positionX, nameX, empNoX, afterEmpNoX, seniorityX, seniorityIsExplicit };
}

function detectSeniorityXInRow(rowItems: PositionedItem[], empNoX: number | null): number | null {
  for (const item of rowItems) {
    const up = normalizeSpaces(item.str).toUpperCase();
    if (empNoX !== null && item.x <= empNoX) continue;
    if (/\bSENIORITY\b/.test(up)) {
      return item.x;
    }
  }
  return null;
}

function isNonEmployeeLine(text: string): boolean {
  const up = text.toUpperCase();
  if (!up) return true;
  if (looksLikeHeaderRow(up)) return true;
  if (
    /^(NEW JERSEY TRANSIT|NJ TRANSIT|SMART-TD|UTU|LOCAL\s+\d+|\d{4}\s+SENIORITY\s+ROSTER|POSTED|TIME LIMIT|ROSTER PROTESTS?|PAGE\s+\d+)/i.test(
      up
    )
  ) {
    return true;
  }
  if (/^\([DFRNL*]\)/.test(up)) return true;
  return false;
}

function parseEntryFromSingleLine(line: string): RosterEntry | null {
  const cleaned = normalizeSpaces(line);
  if (!cleaned || isNonEmployeeLine(cleaned)) return null;

  const match = cleaned.match(LINE_FALLBACK_RE);
  if (!match) return null;

  const rank = parseInt(match[1], 10);
  const name = cleanEmployeeName(match[2]);
  const employeeNumber = match[3].trim();
  const tail = match[4] ? normalizeSpaces(match[4]) : '';

  if (!Number.isFinite(rank) || rank <= 0) return null;
  if (!name || !/[A-Za-z]/.test(name)) return null;
  if (!EMP_NO_TOKEN_RE.test(employeeNumber)) return null;

  // Guard against prose lines accidentally matching (tail should only contain status codes/dates)
  const seniorityDate = tail ? extractDateFromText(tail) : undefined;
  if (tail && !seniorityDate) {
    const tailTokens = tail.split(' ').filter(Boolean);
    const allStatusCodes = tailTokens.every((t) => STATUS_CODE_RE.test(t));
    if (!allStatusCodes) return null;
  }

  return seniorityDate
    ? { rank, name, employeeNumber, seniorityDate }
    : { rank, name, employeeNumber };
}

function parseEntryFromRowItems(
  rowItems: PositionedItem[],
  columns: DetectedColumns
): RosterEntry | null {
  const sorted = [...rowItems].sort((a, b) => a.x - b.x);
  const joined = normalizeSpaces(sorted.map((i) => i.str).join(' '));
  if (!joined || isNonEmployeeLine(joined)) return null;

  // If the entire row is a single text item, parse via line regex
  if (sorted.length === 1) {
    return parseEntryFromSingleLine(sorted[0].str);
  }

  // Locate Rank (Position #): leftmost integer token
  let rankIdx = -1;
  for (let i = 0; i < sorted.length; i++) {
    const token = normalizeSpaces(sorted[i].str);
    if (!RANK_TOKEN_RE.test(token)) continue;
    // If we know where EMP.NO. starts, Rank must be well to its left
    if (columns.empNoX !== null && sorted[i].x >= columns.empNoX - 30) {
      continue;
    }
    const parsedRank = parseInt(token, 10);
    if (parsedRank > 0) {
      rankIdx = i;
      break;
    }
  }

  if (rankIdx === -1) {
    return parseEntryFromSingleLine(joined);
  }

  // Locate Employee Number: integer token to the right of rank, aligned with EMP.NO. column when known
  let empIdx = -1;
  if (columns.empNoX !== null) {
    let bestDist = Infinity;
    for (let i = rankIdx + 1; i < sorted.length; i++) {
      const token = normalizeSpaces(sorted[i].str);
      if (!EMP_NO_TOKEN_RE.test(token) || DATE_TOKEN_RE.test(token)) continue;
      if (columns.afterEmpNoX !== null && sorted[i].x >= columns.afterEmpNoX - 5) {
        continue;
      }
      const dist = Math.abs(sorted[i].x - columns.empNoX);
      if (dist <= 75 && dist < bestDist) {
        bestDist = dist;
        empIdx = i;
      }
    }
  }

  // Fallback: scan right-to-left (ignoring trailing date & status code) for a 4-7 digit employee number
  if (empIdx === -1) {
    for (let i = sorted.length - 1; i > rankIdx; i--) {
      const token = normalizeSpaces(sorted[i].str);
      if (DATE_TOKEN_RE.test(token) || STATUS_CODE_RE.test(token)) continue;
      if (EMP_NO_TOKEN_RE.test(token)) {
        empIdx = i;
        break;
      }
    }
  }

  if (empIdx === -1 || empIdx <= rankIdx + 1) {
    return parseEntryFromSingleLine(joined);
  }

  const rank = parseInt(normalizeSpaces(sorted[rankIdx].str), 10);
  const employeeNumber = normalizeSpaces(sorted[empIdx].str);
  const nameParts = sorted
    .slice(rankIdx + 1, empIdx)
    .map((item) => normalizeSpaces(item.str))
    .filter(Boolean);
  const name = cleanEmployeeName(nameParts.join(' '));

  if (!Number.isFinite(rank) || rank <= 0 || !name || !/[A-Za-z]/.test(name)) {
    return parseEntryFromSingleLine(joined);
  }

  // Extract Seniority Date from items to the right of Employee Number
  const trailingItems = sorted.slice(empIdx + 1);
  let seniorityDate: string | undefined;

  if (trailingItems.length > 0) {
    const dateCandidates: Array<{ x: number; value: string }> = [];
    for (const item of trailingItems) {
      const token = normalizeSpaces(item.str);
      if (!token || STATUS_CODE_RE.test(token)) continue;
      if (DATE_TOKEN_RE.test(token)) {
        dateCandidates.push({ x: item.x, value: formatSeniorityDate(token) });
      } else {
        const extracted = extractDateFromText(token);
        if (extracted) {
          dateCandidates.push({ x: item.x, value: extracted });
        }
      }
    }

    if (dateCandidates.length === 1) {
      seniorityDate = dateCandidates[0].value;
    } else if (dateCandidates.length > 1) {
      if (columns.seniorityX !== null) {
        let best = dateCandidates[0];
        let bestDist = Math.abs(best.x - columns.seniorityX);
        for (let i = 1; i < dateCandidates.length; i++) {
          const dist = Math.abs(dateCandidates[i].x - columns.seniorityX);
          if (dist < bestDist) {
            best = dateCandidates[i];
            bestDist = dist;
          }
        }
        seniorityDate = best.value;
      } else {
        seniorityDate = dateCandidates[0].value;
      }
    } else {
      // Fallback for dates split across adjacent PDF text items (e.g. "05/" + "14/2018")
      const joinedTail = trailingItems
        .map((item) => normalizeSpaces(item.str))
        .filter((token) => token && !STATUS_CODE_RE.test(token))
        .join(' ');
      seniorityDate = extractDateFromText(joinedTail);
    }
  }

  return seniorityDate
    ? { rank, name, employeeNumber, seniorityDate }
    : { rank, name, employeeNumber };
}

function groupPageItemsIntoRows(items: PositionedItem[]): PositionedItem[][] {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: PositionedItem[][] = [];
  let currentRow: PositionedItem[] = [];
  let currentY: number | null = null;

  for (const item of sorted) {
    if (currentY === null || Math.abs(item.y - currentY) <= 3.5) {
      currentRow.push(item);
      if (currentY === null) currentY = item.y;
    } else {
      rows.push(currentRow.sort((a, b) => a.x - b.x));
      currentRow = [item];
      currentY = item.y;
    }
  }
  if (currentRow.length > 0) {
    rows.push(currentRow.sort((a, b) => a.x - b.x));
  }
  return rows;
}

function detectRosterTitle(lines: string[]): string {
  for (const raw of lines) {
    const line = normalizeSpaces(raw);
    if (/\b\d{4}\s+SENIORITY\s+ROSTER\b/i.test(line)) {
      return line;
    }
  }
  for (const raw of lines) {
    const line = normalizeSpaces(raw);
    if (/\bSENIORITY\s+ROSTER\b/i.test(line) && line.length <= 80) {
      return line;
    }
  }
  return '';
}

function finalizeEntries(rawEntries: RosterEntry[]): RosterEntry[] {
  const byKey = new Map<string, RosterEntry>();
  for (const entry of rawEntries) {
    const key = `${entry.rank}|${entry.employeeNumber}`;
    if (!byKey.has(key)) {
      byKey.set(key, entry);
    }
  }
  return Array.from(byKey.values()).sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

export function parseRosterPdfPages(pages: PdfPageInput[]): RosterParseResult {
  const entries: RosterEntry[] = [];
  const headerCandidates: string[] = [];
  let carriedColumns: DetectedColumns = {
    positionX: null,
    nameX: null,
    empNoX: null,
    afterEmpNoX: null,
    seniorityX: null,
    seniorityIsExplicit: false,
  };

  for (const page of pages) {
    const rows = groupPageItemsIntoRows(page.items);
    let pageColumns: DetectedColumns = carriedColumns;
    let seenHeaderOnPage = false;

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      const rowText = normalizeSpaces(row.map((i) => i.str).join(' '));
      if (!rowText) continue;

      if (rIdx < 8 && headerCandidates.length < 25) {
        headerCandidates.push(rowText);
      }

      if (looksLikeHeaderRow(rowText.toUpperCase())) {
        const detected = detectColumnsFromHeaderRow(row);
        // Handle 2-line PDF table headers where "SENIORITY" sits on the row directly above or below "DATE"
        if (!detected.seniorityIsExplicit) {
          const prevSeniorityX =
            rIdx > 0 ? detectSeniorityXInRow(rows[rIdx - 1], detected.empNoX) : null;
          const nextSeniorityX =
            rIdx + 1 < rows.length
              ? detectSeniorityXInRow(rows[rIdx + 1], detected.empNoX)
              : null;
          const adjacentSeniorityX = prevSeniorityX ?? nextSeniorityX;
          if (adjacentSeniorityX !== null) {
            detected.seniorityX = adjacentSeniorityX;
            detected.seniorityIsExplicit = true;
          }
        }
        if (detected.empNoX !== null || detected.positionX !== null) {
          pageColumns = detected;
          carriedColumns = detected;
        }
        seenHeaderOnPage = true;
        continue;
      }

      // Skip cover-page prose before any roster table header has ever been seen,
      // unless the line strictly matches a roster row with a 4-7 digit employee number
      if (!seenHeaderOnPage && carriedColumns.empNoX === null && page.pageNumber === 1) {
        const entry = parseEntryFromSingleLine(rowText);
        if (entry) entries.push(entry);
        continue;
      }

      const entry = parseEntryFromRowItems(row, pageColumns);
      if (entry) {
        entries.push(entry);
      }
    }
  }

  return {
    entries: finalizeEntries(entries),
    title: detectRosterTitle(headerCandidates),
  };
}

export function parseRosterWordRows(rows: RosterWordRow[]): RosterParseResult {
  const entries: RosterEntry[] = [];
  const headerCandidates: string[] = [];

  let rankColIdx: number | null = null;
  let nameColIdx: number | null = null;
  let empColIdx: number | null = null;
  let seniorityColIdx: number | null = null;
  let seniorityColIsExplicit = false;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const raw = normalizeSpaces(row.rawText);
    if (!raw) continue;

    if (headerCandidates.length < 25) {
      headerCandidates.push(raw);
    }

    if (looksLikeHeaderRow(raw.toUpperCase())) {
      row.cells.forEach((cell, idx) => {
        const up = normalizeSpaces(cell).toUpperCase();
        if (rankColIdx === null && /\b(POSITION\s*#?|POS\.?\s*#?|RANK)\b/.test(up)) {
          rankColIdx = idx;
        } else if (nameColIdx === null && /\b(EMPLOYEE\s+NAMES?|NAMES?)\b/.test(up)) {
          nameColIdx = idx;
        } else if (
          empColIdx === null &&
          /\b(EMP\.?\s*NO\.?|EMP\.?\s*#|EMPLOYEE\s+NO\.?|EMPLOYEE\s+NUMBER)\b/.test(up)
        ) {
          empColIdx = idx;
        } else if (/\bSENIORITY\b/.test(up)) {
          seniorityColIdx = idx;
          seniorityColIsExplicit = true;
        } else if (!seniorityColIsExplicit && /\bDATE\b/.test(up)) {
          seniorityColIdx = idx;
        }
      });
      continue;
    }

    if (row.isTableRow && row.cells.length >= 3) {
      const rIdx = rankColIdx ?? 0;
      const nIdx = nameColIdx ?? 1;
      const eIdx = empColIdx ?? 2;
      const rankCell = normalizeSpaces(row.cells[rIdx] || '');
      const nameCell = cleanEmployeeName(row.cells[nIdx] || '');
      const empCell = normalizeSpaces(row.cells[eIdx] || '');

      if (
        RANK_TOKEN_RE.test(rankCell) &&
        EMP_NO_TOKEN_RE.test(empCell) &&
        nameCell &&
        /[A-Za-z]/.test(nameCell)
      ) {
        const rank = parseInt(rankCell, 10);
        if (rank > 0) {
          let seniorityDate: string | undefined;
          if (seniorityColIdx !== null && row.cells[seniorityColIdx]) {
            seniorityDate = extractDateFromText(row.cells[seniorityColIdx]);
          }
          if (!seniorityDate) {
            for (let c = eIdx + 1; c < row.cells.length; c++) {
              const extracted = extractDateFromText(row.cells[c] || '');
              if (extracted) {
                seniorityDate = extracted;
                break;
              }
            }
          }
          entries.push(
            seniorityDate
              ? { rank, name: nameCell, employeeNumber: empCell, seniorityDate }
              : { rank, name: nameCell, employeeNumber: empCell }
          );
          continue;
        }
      }
    }

    const fallback = parseEntryFromSingleLine(raw);
    if (fallback) {
      entries.push(fallback);
    }
  }

  return {
    entries: finalizeEntries(entries),
    title: detectRosterTitle(headerCandidates),
  };
}
