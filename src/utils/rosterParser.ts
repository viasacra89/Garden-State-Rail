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
}

const RANK_TOKEN_RE = /^\d{1,5}$/;
const EMP_NO_TOKEN_RE = /^\d{4,7}$/;
const DATE_TOKEN_RE = /^\d{1,2}\/\d{1,2}\/\d{2,4}$/;
const STATUS_CODE_RE = /^(?:[DFRNL*]|\([DFRNL*]\))$/i;

const LINE_FALLBACK_RE =
  /^\s*(\d{1,5})\s+(.+?)\s+(\d{4,7})(?:\s+(?:[DFRNL*]|\([DFRNL*]\)))?(?:\s+\d{1,2}\/\d{1,2}\/\d{2,4})?\s*$/i;

function normalizeSpaces(input: string): string {
  return input.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanEmployeeName(raw: string): string {
  return normalizeSpaces(raw);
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
    } else if (
      empNoX !== null &&
      afterEmpNoX === null &&
      /\b(CODE|SENIORITY|DATE|STATUS)\b/.test(up)
    ) {
      afterEmpNoX = item.x;
    }
  }

  return { positionX, nameX, empNoX, afterEmpNoX };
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

  if (!Number.isFinite(rank) || rank <= 0) return null;
  if (!name || !/[A-Za-z]/.test(name)) return null;
  if (!EMP_NO_TOKEN_RE.test(employeeNumber)) return null;

  return { rank, name, employeeNumber };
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

  return { rank, name, employeeNumber };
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
          entries.push({ rank, name: nameCell, employeeNumber: empCell });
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
