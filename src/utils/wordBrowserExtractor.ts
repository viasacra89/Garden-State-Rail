import JSZip from 'jszip';
import { CrewJob, TimetableDataset } from '../types/schedule';
import {
  BulletinParseResult,
  parseBulletinPages,
  parsePlainTextBulletin,
} from './bulletinParser';
import {
  extractLeadingHosFromAssignment,
  hasShiftDurationNoteLine,
  HOLIDAY_EXPR_SRC,
  isHolidayLabel,
  matchTerminalHeading,
  parseCrewBoardPages,
  parsePlainTextCrewBoard,
  PdfPageInput,
  ROLE_RE,
  ROLE_TOKEN_SRC,
} from './crewboardParser';
import { parseRosterWordRows, RosterParseResult } from './rosterParser';
import { parseEmployeeSchedulePages, PdfPageItems } from './timetableParser';

interface WordRow {
  cells: string[];
  rawText: string;
  isTableRow: boolean;
}

interface WordPage {
  pageNumber: number;
  rows: WordRow[];
}

export { isPdfFile, isSupportedUploadFile, isWordFile } from './uploadFileTypes';

/**
 * Normalize Microsoft Word typographic characters (smart quotes, en/em dashes,
 * non-breaking spaces, smart ellipses) to match standard PDF ASCII text so all
 * NJ TRANSIT regexes (FRA H.O.S "Type 1", WED-THU, 6612-DHNY-6627, etc.) match identically.
 */
function normalizeWordTypography(input: string): string {
  return input
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u00A0\u2007\u202F]/g, ' ');
}

function getLocalName(node: Node): string {
  const el = node as Element;
  return (el.localName || node.nodeName.replace(/^.*:/, '')).toLowerCase();
}

function getAttr(el: Element, localAttrName: string): string | null {
  return (
    el.getAttribute(`w:${localAttrName}`) ||
    el.getAttribute(localAttrName) ||
    null
  );
}

/**
 * Extract paragraph text from a Word XML <w:p> element while preserving
 * tabs (\t), line breaks (\n), explicit page breaks, and embedded textboxes
 * (<w:txbxContent>) while skipping duplicate <mc:Fallback> VML copies.
 */
function extractParagraphData(pEl: Element): {
  lines: string[];
  hasPageBreak: boolean;
  embeddedRows: WordRow[];
} {
  let hasPageBreak = false;
  const parts: string[] = [];
  const embeddedRows: WordRow[] = [];

  const walk = (node: Node) => {
    const name = getLocalName(node);

    // Skip deleted revisions, field instructions, and duplicate VML fallbacks
    if (name === 'del' || name === 'instrtext' || name === 'fallback') {
      return;
    }

    // Handle PDF-to-Word floating text boxes cleanly
    if (name === 'txbxcontent') {
      for (const child of Array.from(node.childNodes)) {
        const tag = getLocalName(child);
        if (tag === 'p') {
          const inner = extractParagraphData(child as Element);
          for (const ln of inner.lines) {
            const norm = normalizeWordTypography(ln);
            const hasTabs = norm.includes('\t');
            const cells = hasTabs
              ? norm.split('\t').map((c) => c.trim())
              : [norm.replace(/\s+/g, ' ').trim()];
            const rawText = norm.replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim();
            if (rawText) {
              embeddedRows.push({ cells, rawText, isTableRow: hasTabs });
            }
          }
          if (inner.embeddedRows.length > 0) {
            embeddedRows.push(...inner.embeddedRows);
          }
        } else if (tag === 'tbl') {
          embeddedRows.push(...extractTableRows(child as Element));
        }
      }
      return;
    }

    if (name === 't') {
      parts.push(node.textContent || '');
      return;
    }
    if (name === 'tab') {
      parts.push('\t');
      return;
    }
    if (name === 'br') {
      const brType = getAttr(node as Element, 'type') || '';
      if (brType.toLowerCase() === 'page') {
        hasPageBreak = true;
      } else {
        parts.push('\n');
      }
      return;
    }
    if (name === 'cr') {
      parts.push('\n');
      return;
    }
    if (name === 'lastrenderedpagebreak') {
      hasPageBreak = true;
      return;
    }

    for (let i = 0; i < node.childNodes.length; i++) {
      walk(node.childNodes[i]);
    }
  };

  walk(pEl);
  const full = normalizeWordTypography(parts.join(''));
  const lines = full
    .split('\n')
    .filter((l) => l.trim().length > 0);

  return { lines, hasPageBreak, embeddedRows };
}

/**
 * Extract rows from a Word XML <w:tbl> element.
 * Honors <w:gridSpan> merged columns so every cell lands in its true column index,
 * and expands multi-line stacked cells cleanly into aligned vertical rows.
 */
function extractTableRows(tblEl: Element): WordRow[] {
  const out: WordRow[] = [];

  for (const child of Array.from(tblEl.childNodes)) {
    if (getLocalName(child) !== 'tr') continue;
    const trEl = child as Element;
    const cellLineLists: string[][] = [];

    for (const trChild of Array.from(trEl.childNodes)) {
      if (getLocalName(trChild) !== 'tc') continue;
      const tcEl = trChild as Element;

      // Read horizontal column span (<w:gridSpan w:val="N"/>)
      let gridSpan = 1;
      for (const tcChild of Array.from(tcEl.childNodes)) {
        if (getLocalName(tcChild) === 'tcpr') {
          for (const prChild of Array.from(tcChild.childNodes)) {
            if (getLocalName(prChild) === 'gridspan') {
              const val = parseInt(getAttr(prChild as Element, 'val') || '1', 10);
              if (!isNaN(val) && val > 1) gridSpan = val;
            }
          }
        }
      }

      const cellLines: string[] = [];
      for (const tcChild of Array.from(tcEl.childNodes)) {
        const tag = getLocalName(tcChild);
        if (tag === 'p') {
          const { lines, embeddedRows } = extractParagraphData(tcChild as Element);
          for (const ln of lines) {
            const cleaned = normalizeWordTypography(ln)
              .replace(/\t+/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (cleaned) cellLines.push(cleaned);
          }
          for (const er of embeddedRows) {
            if (er.rawText) cellLines.push(er.rawText);
          }
        } else if (tag === 'tbl') {
          const nested = extractTableRows(tcChild as Element);
          for (const nr of nested) {
            if (nr.rawText) cellLines.push(nr.rawText);
          }
        }
      }

      cellLineLists.push(cellLines);
      // Preserve column alignment after horizontally merged cells
      for (let s = 1; s < gridSpan; s++) {
        cellLineLists.push([]);
      }
    }

    if (cellLineLists.length === 0) continue;
    const maxLines = Math.max(1, ...cellLineLists.map((list) => list.length));

    for (let lineIdx = 0; lineIdx < maxLines; lineIdx++) {
      const cells = cellLineLists.map((list) => list[lineIdx] || '');
      const rawText = cells.filter(Boolean).join(' ').trim();
      if (rawText) {
        out.push({ cells, rawText, isTableRow: true });
      }
    }
  }

  return out;
}

/**
 * Parse an OOXML .docx buffer into logical pages of rows and tables.
 */
async function extractPagesFromDocx(
  arrayBuffer: ArrayBuffer,
  onProgress?: (current: number, total: number) => void
): Promise<{ pages: WordPage[]; headerRows: WordRow[] }> {
  onProgress?.(1, 3);
  const zip = await JSZip.loadAsync(arrayBuffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid Word (.docx) file: missing word/document.xml.');
  }

  const parser = new DOMParser();

  // Extract document headers (effective date, division name, rail line header)
  const headerRows: WordRow[] = [];
  const headerNames = Object.keys(zip.files)
    .filter((name) => /^word\/header\d*\.xml$/i.test(name))
    .sort();

  for (const hName of headerNames) {
    const hXml = await zip.file(hName)?.async('string');
    if (!hXml) continue;
    const hDoc = parser.parseFromString(hXml, 'application/xml');
    const hdrEl = hDoc.documentElement;
    if (!hdrEl) continue;

    for (const child of Array.from(hdrEl.childNodes)) {
      const tag = getLocalName(child);
      if (tag === 'p') {
        const { lines, embeddedRows } = extractParagraphData(child as Element);
        for (const line of lines) {
          const cleaned = normalizeWordTypography(line)
            .replace(/\t+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (cleaned) headerRows.push({ cells: [cleaned], rawText: cleaned, isTableRow: false });
        }
        headerRows.push(...embeddedRows);
      } else if (tag === 'tbl') {
        headerRows.push(...extractTableRows(child as Element));
      }
    }
  }

  onProgress?.(2, 3);
  const docXml = await docFile.async('string');
  const xmlDoc = parser.parseFromString(docXml, 'application/xml');
  if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Could not parse Word (.docx) XML content.');
  }
  const bodyEl = Array.from(xmlDoc.getElementsByTagName('*')).find(
    (el) => getLocalName(el) === 'body'
  );

  if (!bodyEl) {
    throw new Error('Could not locate document body in Word (.docx) file.');
  }

  const pages: WordPage[] = [];
  let currentRows: WordRow[] = [];

  const pushPage = () => {
    if (currentRows.length > 0) {
      pages.push({ pageNumber: pages.length + 1, rows: currentRows });
      currentRows = [];
    }
  };

  for (const child of Array.from(bodyEl.childNodes)) {
    const tag = getLocalName(child);
    if (tag === 'p') {
      const { lines, hasPageBreak, embeddedRows } = extractParagraphData(child as Element);
      for (const line of lines) {
        const hasTabs = line.includes('\t');
        const cells = hasTabs
          ? line.split('\t').map((c) => c.trim())
          : [line.replace(/\s+/g, ' ').trim()];
        const rawText = line.replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim();
        if (rawText) {
          currentRows.push({ cells, rawText, isTableRow: hasTabs });
        }
      }
      if (embeddedRows.length > 0) {
        currentRows.push(...embeddedRows);
      }
      if (hasPageBreak) {
        pushPage();
      }
    } else if (tag === 'tbl') {
      const tblRows = extractTableRows(child as Element);
      if (tblRows.length > 0) {
        currentRows.push(...tblRows);
      }
    }
  }

  pushPage();
  onProgress?.(3, 3);

  return {
    pages: pages.length > 0 ? pages : [{ pageNumber: 1, rows: [] }],
    headerRows,
  };
}

/**
 * Strip basic RTF formatting (for .doc files saved as RTF) into logical WordRows.
 */
function extractPagesFromRtf(raw: string): WordPage[] {
  const normalized = normalizeWordTypography(
    raw
      .replace(/\\page\b/g, '\f')
      .replace(/\\par[d]?\b/g, '\n')
      .replace(/\\line\b/g, '\n')
      .replace(/\\row\b/g, '\n')
      .replace(/\\cell\b/g, '\t')
      .replace(/\\tab\b/g, '\t')
      .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u(-?\d+)\??/g, (_, code) => {
        const n = parseInt(code, 10);
        return String.fromCharCode(n < 0 ? n + 65536 : n);
      })
      .replace(/\{\\\*?[^{}]*\}/g, ' ')
      .replace(/\\[a-z]+-?\d*\s?/gi, '')
      .replace(/[{}]/g, '')
  );

  const pageChunks = normalized.split('\f');
  const pages: WordPage[] = [];

  for (const chunk of pageChunks) {
    const rows: WordRow[] = [];
    for (const line of chunk.split(/\r?\n/)) {
      const hasTabs = line.includes('\t');
      const cells = hasTabs
        ? line.split('\t').map((c) => c.replace(/\s+/g, ' ').trim())
        : [line.replace(/\s+/g, ' ').trim()];
      const rawText = cells.filter(Boolean).join(' ').trim();
      if (rawText) {
        rows.push({ cells, rawText, isTableRow: hasTabs });
      }
    }
    if (rows.length > 0) {
      pages.push({ pageNumber: pages.length + 1, rows });
    }
  }

  return pages.length > 0 ? pages : [{ pageNumber: 1, rows: [] }];
}

/**
 * Best-effort readable text extractor for legacy binary Word 97-2003 (.doc) OLE2 files.
 */
function extractPagesFromLegacyDocBinary(arrayBuffer: ArrayBuffer): WordPage[] {
  const bytes = new Uint8Array(arrayBuffer);
  const chunks: string[] = [];
  let buf = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13) {
      buf += String.fromCharCode(b);
    } else {
      if (buf.trim().length >= 4) {
        chunks.push(buf);
      }
      buf = '';
    }
  }
  if (buf.trim().length >= 4) chunks.push(buf);

  const rawText = normalizeWordTypography(chunks.join('\n').replace(/\r/g, '\n'));
  const rows: WordRow[] = [];
  for (const line of rawText.split('\n')) {
    const hasTabs = line.includes('\t');
    const cells = hasTabs
      ? line.split('\t').map((c) => c.replace(/\s+/g, ' ').trim())
      : [line.replace(/\s+/g, ' ').trim()];
    const cleaned = cells.filter(Boolean).join(' ').trim();
    if (cleaned.length < 2) continue;
    if (/^(Root Entry|WordDocument|1Table|0Table|SummaryInformation|CompObj|Microsoft)/i.test(cleaned)) {
      continue;
    }
    rows.push({ cells, rawText: cleaned, isTableRow: hasTabs });
  }
  return [{ pageNumber: 1, rows }];
}

function decodeBufferText(buffer: ArrayBuffer | Uint8Array, encoding: 'utf-8' | 'latin1'): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (typeof TextDecoder === 'function') {
    try {
      return new TextDecoder(encoding).decode(bytes);
    } catch {
      if (encoding === 'latin1') {
        try {
          return new TextDecoder('windows-1252').decode(bytes);
        } catch {
          // fall through to manual decode
        }
      }
    }
  }
  let out = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    out += String.fromCharCode(...Array.from(slice));
  }
  return out;
}

async function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    try {
      return await file.arrayBuffer();
    } catch {
      // Fall through to FileReader for older mobile WebViews / content URIs
    }
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('Failed to read file.'));
    reader.readAsArrayBuffer(file);
  });
}

async function extractWordPages(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<{ pages: WordPage[]; headerRows: WordRow[]; isLegacyBinaryDoc: boolean }> {
  const arrayBuffer = await readFileAsArrayBuffer(file);
  const header = new Uint8Array(arrayBuffer.slice(0, 8));

  // ZIP / OOXML (.docx) magic bytes: 50 4B
  if (header[0] === 0x50 && header[1] === 0x4b) {
    const { pages, headerRows } = await extractPagesFromDocx(arrayBuffer, onProgress);
    return { pages, headerRows, isLegacyBinaryDoc: false };
  }

  // RTF file saved with .doc extension
  const headText = decodeBufferText(header, 'latin1');
  if (headText.startsWith('{\\rtf')) {
    onProgress?.(1, 2);
    const fullStr = decodeBufferText(arrayBuffer, 'latin1');
    const pages = extractPagesFromRtf(fullStr);
    onProgress?.(2, 2);
    return { pages, headerRows: [], isLegacyBinaryDoc: false };
  }

  // Legacy OLE2 binary .doc magic bytes: D0 CF 11 E0
  if (header[0] === 0xd0 && header[1] === 0xcf && header[2] === 0x11 && header[3] === 0xe0) {
    onProgress?.(1, 2);
    const pages = extractPagesFromLegacyDocBinary(arrayBuffer);
    onProgress?.(2, 2);
    return { pages, headerRows: [], isLegacyBinaryDoc: true };
  }

  // Fallback: plain UTF-8 text saved as .doc
  onProgress?.(1, 2);
  const plainText = normalizeWordTypography(decodeBufferText(arrayBuffer, 'utf-8'));
  const rows: WordRow[] = plainText
    .split(/\r?\n/)
    .map((line) => {
      const hasTabs = line.includes('\t');
      const cells = hasTabs
        ? line.split('\t').map((c) => c.trim())
        : [line.replace(/\s+/g, ' ').trim()];
      return { cells, rawText: cells.filter(Boolean).join(' ').trim(), isTableRow: hasTabs };
    })
    .filter((r) => r.rawText.length > 0);
  onProgress?.(2, 2);
  return { pages: [{ pageNumber: 1, rows }], headerRows: [], isLegacyBinaryDoc: false };
}

// ---------------------------------------------------------------------------
// CREW BOARD TEMPLATE MAPPING (matches Hoboken & Newark Crew Board PDFs)
// ---------------------------------------------------------------------------

const CREW_TIME_RE = /^\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?$/i;
const CREW_INLINE_TIME_RE = /\b\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?\b/i;
const CREW_HOS_PARENS_RE = /^\([0-9A-Za-z]{1,4}\)$/;
const CREW_HOS_BARE_RE = /^(1|2|2R1|R1|R2)$/i;
const CREW_ROAD_SYM_RE = /^[A-Z]{2}-\d{2,3}$/;
const CREW_EXTRA_SYM_RE = /^O[A-Z]{3,5}\d+$/;
const CREW_ROLE_RE = ROLE_RE;
const CREW_YARD_SYM_RE = /^(Y[A-Z]-\d{2,3}|UM-81)$/;

/**
 * Split continuous Word rows into discrete logical Crew Board sections (Road, Yard, Extra)
 * mirroring how Hoboken/Newark Crew Board PDFs separate Road pages, Yard/Drill pages,
 * and Extra Assignment pages so parseCrewBoardPages routes every section properly.
 */
function segmentCrewBoardWordPages(pages: WordPage[], headerRows: WordRow[]): WordPage[] {
  const segmented: WordPage[] = [];

  // Pull effective date & division metadata from headers so every section inherits it
  const metaRows: WordRow[] = headerRows.filter(
    (r) =>
      /EFFECTIVE\s+\d{1,2}\/\d{1,2}\/\d{4}/i.test(r.rawText) ||
      /^(HOBOKEN|NEWARK)\s+DIVISION$/i.test(r.rawText)
  );

  for (const page of pages) {
    let bucket: WordRow[] = [];
    let mode: 'ROAD' | 'YARD' | 'EXTRA' = 'ROAD';

    const flushBucket = () => {
      if (bucket.length === 0) return;
      const rowsWithMeta =
        segmented.length === 0 && metaRows.length > 0 ? [...metaRows, ...bucket] : bucket;
      segmented.push({ pageNumber: segmented.length + 1, rows: rowsWithMeta });
      bucket = [];
    };

    for (const row of page.rows) {
      const upper = row.rawText.trim().toUpperCase();
      const firstCell = (row.cells[0] || '').trim().toUpperCase();

      // Detect transition to Extra Assignments section
      if (/^EXTRA (YARD )?ASSIGNMENTS/i.test(upper) || (mode !== 'EXTRA' && CREW_EXTRA_SYM_RE.test(firstCell))) {
        if (mode !== 'EXTRA' && bucket.length > 0) {
          flushBucket();
        }
        mode = 'EXTRA';
        // Ensure Extra Assignments header is present for parseCrewBoardPages routing
        if (!/^EXTRA (YARD )?ASSIGNMENTS/i.test(upper) && !bucket.some((r) => /EXTRA ASSIGNMENTS/i.test(r.rawText))) {
          bucket.push({ cells: ['EXTRA ASSIGNMENTS'], rawText: 'EXTRA ASSIGNMENTS', isTableRow: false });
        }
        bucket.push(row);
        continue;
      }

      // Detect transition to Yard / Drill / Relay section (YD-, YH-, UM-81)
      if (
        (mode !== 'YARD' && CREW_YARD_SYM_RE.test(firstCell)) ||
        (mode === 'ROAD' && /^SYM NO\./i.test(upper))
      ) {
        if (bucket.length > 0) {
          flushBucket();
        }
        mode = 'YARD';
        bucket.push(row);
        continue;
      }

      // Detect transition back to Road section (e.g., SYMBOL ON DUTY header or non-yard road symbol)
      if (
        mode !== 'ROAD' &&
        (/^SYMBOL\s+ON DUTY/i.test(upper) ||
          (CREW_ROAD_SYM_RE.test(firstCell) && !CREW_YARD_SYM_RE.test(firstCell)))
      ) {
        if (bucket.length > 0) {
          flushBucket();
        }
        mode = 'ROAD';
        bucket.push(row);
        continue;
      }

      bucket.push(row);
    }

    flushBucket();
  }

  return segmented.length > 0 ? segmented : [{ pageNumber: 1, rows: [] }];
}

function normalizeHosToken(val: string): string {
  const trimmed = val.trim();
  if (CREW_HOS_PARENS_RE.test(trimmed)) return trimmed;
  if (CREW_HOS_BARE_RE.test(trimmed)) return `(${trimmed.toUpperCase()})`;
  return trimmed;
}

function cleanRawRoleToken(val: string): string {
  return val.trim().toUpperCase().replace(/\s+/g, ' ');
}

/**
 * Convert segmented Word Crew Board pages into virtual PDF coordinate items
 * matching crewboardParser.ts exact column bands:
 *   x < 110        -> Symbol / Role (Road: <110, Yard/Extra: <94)
 *   110 <= x < 170 -> On Duty time
 *   170 <= x < 275 -> Days / Holiday / RELIEF DAYS
 *   275 <= x < 320 -> HOS
 *   x >= 320       -> Assignment / continuation lines
 */
function wordPagesToCrewBoardPdfPages(pages: WordPage[]): PdfPageInput[] {
  const colPositions5 = [40, 120, 180, 285, 340];

  return pages.map((page) => {
    const items: PdfPageInput['items'] = [];
    const totalRows = page.rows.length;
    let insideJob = false;

    const fullPageUpper = page.rows.map((r) => r.rawText).join('\n').toUpperCase();
    const isYardOrExtra =
      /EXTRA ASSIGNMENTS/i.test(fullPageUpper) ||
      (/\b(Y[A-Z]-\d{2,3}|UM-81)\b/.test(fullPageUpper) &&
        /REPORT TO|YDMSTR|YARDMASTER|S\/U\s+|YARD\s+ASSIGNMENTS?/i.test(fullPageUpper));

    page.rows.forEach((row, idx) => {
      // crewboardParser sorts Y descending (top of page = higher Y)
      const y = (totalRows - idx + 20) * 18;
      const line = row.rawText
        .replace(/[\u2010-\u2015\u2212\uFFFD]/g, '-')
        .replace(/[\u00A0\u2007\u202F]/g, ' ')
        .replace(/\b([A-Za-z]{2}|[Yy][A-Za-z]|[Uu][Mm])\s*-\s*(\d{2,3})\b/g, '$1-$2')
        .replace(/\s+/g, ' ')
        .trim();
      if (!line) return;

      const normalizeWordSymCell = (val: string) =>
        val
          .replace(/[\u2010-\u2015\u2212\uFFFD]/g, '-')
          .replace(/[\u00A0\u2007\u202F]/g, ' ')
          .trim()
          .toUpperCase()
          .replace(/^([A-Z]{2}|Y[A-Z]|UM)\s*-\s*(\d{2,3})$/, '$1-$2');

      const firstCellUpper = normalizeWordSymCell(row.cells[0] || '');
      const secondCellUpper = normalizeWordSymCell(row.cells[1] || '');
      const hasRowSymbolOrTime =
        CREW_ROAD_SYM_RE.test(firstCellUpper) ||
        CREW_EXTRA_SYM_RE.test(firstCellUpper) ||
        CREW_YARD_SYM_RE.test(firstCellUpper) ||
        CREW_ROAD_SYM_RE.test(secondCellUpper) ||
        CREW_EXTRA_SYM_RE.test(secondCellUpper) ||
        CREW_YARD_SYM_RE.test(secondCellUpper) ||
        CREW_ROLE_RE.test(firstCellUpper) ||
        CREW_INLINE_TIME_RE.test(line) ||
        /\b(?:Y[A-Z]\s*-\s*\d{2,3}|UM\s*-\s*81|[A-Z]{2}\s*-\s*\d{2,3}|O[A-Z]{3,5}\d+)\b/.test(
          line.replace(/[\u2010-\u2015\u2212\uFFFD]/g, '-')
        );

      // Global headers / dividers / terminal headings / standalone Bulletin marker lines always live at left margin
      if (
        /^TRAINMEN CREW BOARD/i.test(line) ||
        /^(HOBOKEN|NEWARK)\s+DIVISION$/i.test(line) ||
        /^EFFECTIVE\s+\d{1,2}\/\d{1,2}\/\d{4}/i.test(line) ||
        /^(SYMBOL\s+ON DUTY|SYM NO\.|EXTRA (YARD )?ASSIGNMENTS)/i.test(line) ||
        /^\*{0,3}\s*(?:WORKING\s+)?HOLIDAYS?\s*:?\s*\*{0,3}$/i.test(line) ||
        /^[_=\-—–]{4,}$/.test(line) ||
        (!hasRowSymbolOrTime &&
          (/\bassignment(?:\s*\(s\))?\s+chang(?:e|ed|es)\b/i.test(line) ||
            /\b(?:new|newly|re-?established|established|added)\s+(?:assignments?|jobs?|positions?|runs?)\b|\b(?:assignments?|jobs?|positions?)\s+(?:re-?established|established|added)\b/i.test(
              line
            ) ||
            /\b(?:regular\s+vacanc(?:y|ies)|temporary\s+vacanc(?:y|ies)|vacanc(?:y|ies)|open\s+for\s+bid|re-?advertis(?:ed|ement)|advertis(?:ed|ement)|awards?|abolish(?:ed|es|ing|ment|ments)?|annul(?:led|ment)|displace(?:d|ment)|cancel(?:led|lation)?|prior\s+incumbent|hold\s*downs?)\b/i.test(
              line
            ))) ||
        Boolean(matchTerminalHeading(line))
      ) {
        items.push({ x: 40, y, str: line });
        return;
      }

      // Standalone FRA HOS and ** special notes (ONLY when NOT combined on the same line as a symbol/role/schedule time)
      const hasScheduleOrIdentity = hasRowSymbolOrTime;

      if (
        (!hasScheduleOrIdentity &&
          (/FRA\s*-?\s*H\.?O\.?S/i.test(line) ||
            (/\*\*\*ALL HOLIDAYS/i.test(line) && !CREW_INLINE_TIME_RE.test(line)) ||
            (hasShiftDurationNoteLine(line) &&
              !/REPORT TO|YARDMASTER|YDMSTR|DIRECTED BY/i.test(line)))) ||
        (line.startsWith('**') && !CREW_INLINE_TIME_RE.test(line))
      ) {
        const cleaned = line.startsWith('**') || !/FRA\s*-?\s*H\.?O\.?S/i.test(line)
          ? line
          : `** ${line}`;
        items.push({ x: 40, y, str: cleaned });
        return;
      }

      // Table or tab-separated multi-cell rows
      if (row.isTableRow && row.cells.length >= 2) {
        let cells = row.cells.map((c) =>
          c
            .replace(/[\u2010-\u2015\u2212\uFFFD]/g, '-')
            .replace(/[\u00A0\u2007\u202F]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        );

        // Handle leading index/bullet/tag cell before a Symbol cell (e.g. ["1.", "DO-45", "CO", ...])
        if (
          cells.length >= 3 &&
          !CREW_ROAD_SYM_RE.test(normalizeWordSymCell(cells[0])) &&
          !CREW_EXTRA_SYM_RE.test(normalizeWordSymCell(cells[0])) &&
          !CREW_YARD_SYM_RE.test(normalizeWordSymCell(cells[0])) &&
          !CREW_ROLE_RE.test(cells[0].toUpperCase()) &&
          (CREW_ROAD_SYM_RE.test(normalizeWordSymCell(cells[1])) ||
            CREW_EXTRA_SYM_RE.test(normalizeWordSymCell(cells[1])) ||
            CREW_YARD_SYM_RE.test(normalizeWordSymCell(cells[1]))) &&
          /^(?:[*•\-]|#?\d{1,3}[.):]?|NEW|CHG|ADD|REV|BID|ITEM)$/i.test(cells[0])
        ) {
          cells = cells.slice(1);
        }

        // Handle combined "DO-01 CO" or "DO-01 CO/FL" in cell 0 by splitting symbol onto y+6 and role onto y
        if (cells[0]) {
          const normCell0 = normalizeWordSymCell(cells[0]);
          const symRole = normCell0.match(
            new RegExp(`^([A-Z]{2}\\s*-\\s*\\d{2,3}|O[A-Z]{3,5}\\d+)\\s+(${ROLE_TOKEN_SRC})$`, 'i')
          );
          if (symRole) {
            items.push({ x: 40, y: y + 6, str: symRole[1].replace(/\s+/g, '').toUpperCase() });
            cells[0] = cleanRawRoleToken(symRole[2]);
            insideJob = true;
          } else if (
            CREW_ROAD_SYM_RE.test(normCell0) ||
            CREW_EXTRA_SYM_RE.test(normCell0) ||
            CREW_YARD_SYM_RE.test(normCell0)
          ) {
            cells[0] = normCell0;
            insideJob = true;
          }
        }

        // Handle separate [Symbol | Role | ...] columns when Role is in cells[1]
        if (
          cells.length >= 3 &&
          (CREW_ROAD_SYM_RE.test(cells[0]) ||
            CREW_EXTRA_SYM_RE.test(cells[0]) ||
            CREW_YARD_SYM_RE.test(cells[0])) &&
          CREW_ROLE_RE.test(cells[1].trim().toUpperCase())
        ) {
          items.push({ x: 40, y: y + 6, str: cells[0] });
          cells = [cleanRawRoleToken(cells[1]), ...cells.slice(2)];
          insideJob = true;
        }

        // Extract trailing standalone Bulletin marker/reason cell if present after Assignment
        let trailingReasonCell = '';
        if (cells.length >= 5) {
          const lastCell = cells[cells.length - 1];
          if (
            lastCell &&
            !CREW_INLINE_TIME_RE.test(lastCell) &&
            /\b(?:assignment(?:\s*\(s\))?\s+chang(?:e|ed|es)|(?:new|re-?established|established|added)\s+(?:assignments?|jobs?|positions?)|abolish(?:ed|es|ing|ment|ments)?|regular\s+vacanc(?:y|ies)|temporary\s+vacanc(?:y|ies)|vacanc(?:y|ies)|open\s+for\s+bid|re-?advertis(?:ed|ement)|awards?)\b/i.test(
              lastCell
            )
          ) {
            trailingReasonCell = lastCell;
            cells = cells.slice(0, -1);
          }
        }

        // Standard 5+ column Road table layout: [Symbol/Role | On Duty | Days/Holiday | HOS | Assignment]
        if (!isYardOrExtra && cells.length >= 5) {
          if (cells[0]) items.push({ x: colPositions5[0], y, str: cells[0] });
          if (cells[1]) items.push({ x: colPositions5[1], y, str: cells[1] });
          if (cells[2]) items.push({ x: colPositions5[2], y, str: cells[2] });
          const rawHosCell = cells[3] || '';
          const rawAssign = cells.slice(4).filter(Boolean).join(' ').trim();
          if (CREW_HOS_PARENS_RE.test(rawHosCell) || CREW_HOS_BARE_RE.test(rawHosCell)) {
            items.push({ x: colPositions5[3], y, str: normalizeHosToken(rawHosCell) });
            if (rawAssign) items.push({ x: colPositions5[4], y, str: rawAssign });
          } else {
            const cleaned = extractLeadingHosFromAssignment(rawAssign, rawHosCell);
            if (cleaned.hos) {
              items.push({ x: colPositions5[3], y, str: normalizeHosToken(cleaned.hos) });
            }
            if (cleaned.assignment) {
              items.push({ x: colPositions5[4], y, str: cleaned.assignment });
            }
          }
          if (trailingReasonCell) {
            items.push({ x: 40, y: y - 6, str: trailingReasonCell });
          }
          return;
        }

        if (trailingReasonCell) {
          items.push({ x: 40, y: y - 6, str: trailingReasonCell });
        }

        // Adaptive column placement for 2–4 column table rows (or Yard/Extra tables)
        const placed = new Set<number>();
        let nextRightX = 340;
        for (let c = 0; c < cells.length; c++) {
          const val = cells[c];
          if (!val) continue;
          const up = val.toUpperCase();

          if (
            c === 0 &&
            (CREW_ROAD_SYM_RE.test(up) || CREW_EXTRA_SYM_RE.test(up) || CREW_ROLE_RE.test(up)) &&
            !placed.has(0)
          ) {
            const isSym = CREW_ROAD_SYM_RE.test(up) || CREW_EXTRA_SYM_RE.test(up);
            items.push({ x: 40, y, str: isSym ? up : cleanRawRoleToken(up) });
            placed.add(0);
            if (isSym) insideJob = true;
          } else if (c === 1 && !placed.has(0) && CREW_ROLE_RE.test(up)) {
            items.push({ x: 40, y, str: cleanRawRoleToken(up) });
            placed.add(0);
          } else if (c === 1 && placed.has(0) && !placed.has(1) && CREW_ROLE_RE.test(up)) {
            items.push({ x: 80, y, str: cleanRawRoleToken(up) });
          } else if (CREW_TIME_RE.test(val) && !placed.has(1)) {
            items.push({ x: 120, y, str: val });
            placed.add(1);
          } else if (/^RELIEF DAYS$/i.test(val) && !placed.has(2)) {
            items.push({ x: 180, y, str: 'RELIEF DAYS' });
            placed.add(2);
          } else if (
            placed.has(1) &&
            !placed.has(2) &&
            (c < cells.length - 1 ||
              isHolidayLabel(val) ||
              /^(?:MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY|M-F)\b/i.test(
                val
              ))
          ) {
            items.push({ x: 180, y, str: val });
            placed.add(2);
          } else if (
            !isYardOrExtra &&
            placed.has(2) &&
            !placed.has(3) &&
            (CREW_HOS_PARENS_RE.test(val) || CREW_HOS_BARE_RE.test(val)) &&
            c < cells.length - 1
          ) {
            items.push({ x: 285, y, str: normalizeHosToken(val) });
            placed.add(3);
          } else if (placed.has(2) || placed.has(1)) {
            if (!placed.has(3) && !placed.has(4)) {
              const cleaned = extractLeadingHosFromAssignment(val);
              if (cleaned.hos) {
                items.push({ x: 285, y, str: normalizeHosToken(cleaned.hos) });
                placed.add(3);
              }
              if (cleaned.assignment) {
                items.push({ x: nextRightX, y, str: cleaned.assignment });
                nextRightX += 140;
                placed.add(4);
              }
            } else {
              items.push({ x: nextRightX, y, str: val });
              nextRightX += 140;
              placed.add(4);
            }
          } else if (insideJob && c >= 1) {
            items.push({ x: nextRightX, y, str: val });
            nextRightX += 140;
            placed.add(4);
          } else {
            const fallbackX = colPositions5[Math.min(c, colPositions5.length - 1)];
            items.push({ x: fallbackX, y, str: val });
          }
        }
        return;
      }

      // Single-column paragraph parsing (covers PDF-exported prose, copied text, and plain Word docs)

      // Case 1: Combined symbol + role + schedule row e.g. "DO-01 CO 05:28 AM WED-THU (1) 6612-DHNY-6627"
      const combinedSymRole = line.match(
        new RegExp(`^([A-Z]{2}-\\d{2,3}|O[A-Z]{3,5}\\d+)\\s+(${ROLE_TOKEN_SRC})(?:\\s+(.*))?$`, 'i')
      );
      if (combinedSymRole) {
        items.push({ x: 40, y: y + 6, str: combinedSymRole[1].toUpperCase() });
        insideJob = true;
        const roleTok = cleanRawRoleToken(combinedSymRole[2]);
        const rest = (combinedSymRole[3] || '').trim();
        if (!rest) {
          items.push({ x: 40, y, str: roleTok });
          return;
        }
        // Re-parse role + rest on row y
        const mRoad = rest.match(
          /^(\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?)\s+(.+?)(?:\s*(\([0-9A-Za-z]+\))|\s+(1|2|2R1))\s+(.+)$/i
        );
        if (mRoad && !isYardOrExtra) {
          const cleaned = extractLeadingHosFromAssignment(mRoad[5], mRoad[3] || mRoad[4] || '');
          items.push({ x: 40, y, str: roleTok });
          items.push({ x: 120, y, str: mRoad[1].trim() });
          items.push({ x: 180, y, str: mRoad[2].trim() });
          items.push({ x: 285, y, str: normalizeHosToken(cleaned.hos) });
          if (cleaned.assignment) items.push({ x: 340, y, str: cleaned.assignment });
          return;
        }
        items.push({ x: 40, y, str: roleTok });
        items.push({ x: 120, y, str: rest });
        return;
      }

      // Case 2: Standard Road schedule line (with optional leading Symbol or Role, with or without HOS parens)
      const roadInline = line.match(
        new RegExp(
          `^(?:([A-Z]{2}-\\d{2,3}|O[A-Z]{3,5}\\d+|${ROLE_TOKEN_SRC})\\s+)?(\\d{1,2}\\s*:\\s*\\d{2}\\s*[AP]\\.?M\\.?)\\s+(.+?)(?:\\s*(\\([0-9A-Za-z]+\\))|\\s+(1|2|2R1))\\s+(.+)$`,
          'i'
        )
      );
      if (roadInline && !isYardOrExtra) {
        if (roadInline[1]) {
          const lead = roadInline[1].trim().toUpperCase();
          const isSym = CREW_ROAD_SYM_RE.test(lead) || CREW_EXTRA_SYM_RE.test(lead);
          items.push({ x: 40, y, str: isSym ? lead : cleanRawRoleToken(lead) });
          if (isSym) insideJob = true;
        }
        const cleaned = extractLeadingHosFromAssignment(roadInline[6], roadInline[4] || roadInline[5] || '');
        items.push({ x: 120, y, str: roadInline[2].trim() });
        items.push({ x: 180, y, str: roadInline[3].trim() });
        items.push({ x: 285, y, str: normalizeHosToken(cleaned.hos) });
        if (cleaned.assignment) items.push({ x: 340, y, str: cleaned.assignment });
        return;
      }

      // Case 3: Yard / Extra / HOS-less schedule line: "[SYM/ROLE] 06:00 AM MON-FRI REPORT TO YDMSTR"
      const yardOrExtraInline = line.match(
        new RegExp(
          `^(?:([A-Z]{2}-\\d{2,3}|O[A-Z]{3,5}\\d+|${ROLE_TOKEN_SRC})\\s+)?(\\d{1,2}\\s*:\\s*\\d{2}\\s*[AP]\\.?M\\.?)\\s+((?:MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY|M-F)\\.?(?:[\\s,/-]+(?:&\\s*)?(?:MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY|M-F)\\.?)*|${HOLIDAY_EXPR_SRC})(?:\\s+(.*))?$`,
          'i'
        )
      );
      if (yardOrExtraInline) {
        if (yardOrExtraInline[1]) {
          const lead = yardOrExtraInline[1].trim().toUpperCase();
          const isSym = CREW_ROAD_SYM_RE.test(lead) || CREW_EXTRA_SYM_RE.test(lead);
          items.push({ x: 40, y, str: isSym ? lead : cleanRawRoleToken(lead) });
          if (isSym) insideJob = true;
        }
        items.push({ x: 120, y, str: yardOrExtraInline[2].trim() });
        items.push({ x: 180, y, str: yardOrExtraInline[3].trim() });
        if (yardOrExtraInline[4]?.trim()) {
          const cleaned = extractLeadingHosFromAssignment(yardOrExtraInline[4].trim());
          if (cleaned.hos) items.push({ x: 285, y, str: normalizeHosToken(cleaned.hos) });
          if (cleaned.assignment) items.push({ x: 340, y, str: cleaned.assignment });
        }
        return;
      }

      // Case 4: RELIEF DAYS line (with optional leading Role e.g. "AC RELIEF DAYS SAT SUN")
      const reliefInline = line.match(
        new RegExp(`^(?:(${ROLE_TOKEN_SRC})\\s+)?RELIEF DAYS[:\\s]+(.+)$`, 'i')
      );
      if (reliefInline) {
        if (reliefInline[1]) {
          items.push({
            x: 40,
            y,
            str: cleanRawRoleToken(reliefInline[1]),
          });
        }
        items.push({ x: 180, y, str: 'RELIEF DAYS' });
        items.push({ x: 340, y, str: reliefInline[2].trim() });
        return;
      }

      // Case 5: Standalone symbol or role line
      const upperLine = line.toUpperCase();
      if (CREW_ROAD_SYM_RE.test(upperLine) || CREW_EXTRA_SYM_RE.test(upperLine)) {
        insideJob = true;
        items.push({ x: 40, y, str: upperLine });
        return;
      }
      if (CREW_ROLE_RE.test(upperLine)) {
        items.push({ x: 40, y, str: cleanRawRoleToken(upperLine) });
        return;
      }
      const roleWithTrailMatch = line.match(
        new RegExp(`^(${ROLE_TOKEN_SRC})\\s+(.+)$`, 'i')
      );
      if (
        roleWithTrailMatch &&
        insideJob &&
        roleWithTrailMatch[1] === roleWithTrailMatch[1].toUpperCase()
      ) {
        items.push({ x: 40, y, str: cleanRawRoleToken(roleWithTrailMatch[1]) });
        items.push({ x: 340, y, str: roleWithTrailMatch[2].trim() });
        return;
      }

      // Case 6: Wrapped continuation line inside an active job (e.g. "SU6627", "REPORT TO YDMSTR", "(DRILL)")
      if (insideJob) {
        items.push({ x: 340, y, str: line });
        return;
      }

      items.push({ x: 40, y, str: line });
    });

    return {
      pageNumber: page.pageNumber,
      items,
    };
  });
}

// ---------------------------------------------------------------------------
// EMPLOYEE SCHEDULE TEMPLATE MAPPING (matches Hoboken & Newark Schedule PDFs)
// ---------------------------------------------------------------------------

const TIMETABLE_LINE_HEADER_RE =
  /NORTHEAST CORRIDOR|NORTH JERSEY COAST|PRINCETON BRANCH|RARITAN VALLEY|ATLANTIC CITY|MONTCLAIR|PASCACK VALLEY|SOUTHERN TIER|MAIN LINE|BERGEN COUNTY|MORRISTOWN|GLADSTONE|MOVEMENTS TO\/FROM YARD|FUELING/i;

const TIMETABLE_TRAIN_NUM_RE = /^([XAS][A-Z]?\d{1,4}[A-Z]?|\d{2,4}[A-Z]?)$/;
const TIMETABLE_AMPM_RE = /^[AP]\.?M\.?$/i;
const MILEPOST_RE = /^([A-Z]{1,2}\s*)?\d{1,3}(\.\d{1,2})?$/;

/**
 * Segment continuous Word Employee Schedule rows into clean logical timetable pages
 * so each page has its own line/direction/service header at y < 68.
 */
function segmentTimetableWordPages(pages: WordPage[], headerRows: WordRow[]): WordPage[] {
  const segmented: WordPage[] = [];

  for (const page of pages) {
    let bucket: WordRow[] = [];

    const flush = () => {
      if (bucket.length === 0) return;
      const hasHeader = bucket
        .slice(0, 6)
        .some((r) => TIMETABLE_LINE_HEADER_RE.test(r.rawText));
      const rows = !hasHeader && headerRows.length > 0 ? [...headerRows, ...bucket] : bucket;
      segmented.push({ pageNumber: segmented.length + 1, rows });
      bucket = [];
    };

    for (const row of page.rows) {
      const upper = row.rawText.trim().toUpperCase();
      // Start a fresh logical page when a new line/yard/fuel header appears after timetable rows
      const isNewSectionHeader =
        !row.isTableRow &&
        TIMETABLE_LINE_HEADER_RE.test(upper) &&
        bucket.length > 6;

      if (isNewSectionHeader) {
        flush();
      }
      bucket.push(row);
    }

    flush();
  }

  return segmented.length > 0 ? segmented : [{ pageNumber: 1, rows: [] }];
}

/**
 * Detect whether a timetable page's rows include a leading Milepost column before Station names.
 */
function detectHasMilepostColumn(rows: WordRow[]): boolean {
  let col0MilepostCount = 0;
  let col1StationCount = 0;

  for (const r of rows) {
    if (r.cells.length < 3) continue;
    const c0 = r.cells[0].trim();
    const c1 = r.cells[1].trim();
    if (MILEPOST_RE.test(c0) && /[A-Z]{3,}/i.test(c1) && !TIMETABLE_AMPM_RE.test(c1)) {
      col0MilepostCount++;
      col1StationCount++;
    }
  }

  return col0MilepostCount >= 2 && col1StationCount >= 2;
}

/**
 * Convert segmented Word Employee Schedule pages into exact PdfPageItems coordinates
 * required by timetableParser.ts:
 *   - Top header metadata: y < 68
 *   - Milepost column: x = 35 (< 63)
 *   - Station name column: x = 75 (>= 62 && < 150)
 *   - Train columns: x >= 165, spaced by 34px (width = 24)
 *   - Footnotes: placed between lastBottomY + 20 and y < 726, with number at x = 30 (<= 42)
 */
function wordPagesToTimetablePdfPages(pages: WordPage[]): PdfPageItems[] {
  return pages.map((page) => {
    const items: PdfPageItems['items'] = [];
    const fullTopUpper = page.rows
      .slice(0, 6)
      .map((r) => r.rawText)
      .join(' ')
      .toUpperCase();

    // Yard / Fuel Move table mapping (matches Hoboken Employee Schedule pp. 83-85)
    if (/MOVEMENTS TO\/FROM YARD/i.test(fullTopUpper)) {
      const isWeekend = /WEEKEND/i.test(fullTopUpper);
      const weekdayColX = [45, 88, 128, 175, 225, 275, 322, 368, 412, 455, 494, 536];
      const weekendColX = [55, 104, 138, 172, 214, 258, 300, 342, 384, 424, 464, 502, 540];
      const colX = isWeekend ? weekendColX : weekdayColX;

      let headerY = 16;
      let bodyY = 88;
      for (const row of page.rows) {
        if (!row.isTableRow && headerY < 46) {
          items.push({ str: row.rawText, x: 40, y: headerY, width: 320 });
          headerY += 12;
          continue;
        }
        const cells =
          row.cells.length > 1 ? row.cells : row.rawText.split(/\s{2,}/).filter(Boolean);
        if (cells.length >= 6) {
          cells.forEach((cell, cIdx) => {
            const val = cell.trim();
            if (!val || cIdx >= colX.length) return;
            items.push({ str: val, x: colX[cIdx], y: bodyY, width: 30 });
          });
          bodyY += 10;
        } else if (headerY < 46) {
          items.push({ str: row.rawText, x: 40, y: headerY, width: 320 });
          headerY += 12;
        }
      }
      return { pageNumber: page.pageNumber, items };
    }

    // Standard Train Timetable Page (Hoboken & Newark Divisions)
    // Separate top header rows, table body rows, and bottom footnote rows
    const headerLines: WordRow[] = [];
    const bodyRows: WordRow[] = [];
    const footnoteRows: WordRow[] = [];

    let seenTableContent = false;
    let inFootnotes = false;

    for (const row of page.rows) {
      const cells =
        row.cells.length > 1
          ? row.cells
          : row.rawText.split(/\s{2,}/).filter(Boolean);
      const looksLikeTrainOrAmPmOrStop =
        cells.length >= 2 &&
        (cells.some((c) => TIMETABLE_AMPM_RE.test(c.trim())) ||
          cells.filter((c) => TIMETABLE_TRAIN_NUM_RE.test(c.trim())).length >= 2 ||
          cells.some((c) => /^(LV|EA|SA|S\*|R\*|[SLADHERM])?\s*\d{1,2}\.\d{2}$/i.test(c.trim())));

      if (!seenTableContent && !looksLikeTrainOrAmPmOrStop && headerLines.length < 5) {
        headerLines.push(row);
        continue;
      }

      if (looksLikeTrainOrAmPmOrStop) {
        seenTableContent = true;
        inFootnotes = false;
        bodyRows.push({ ...row, cells, isTableRow: true });
        continue;
      }

      if (seenTableContent) {
        // Direction marker between stacked blocks (e.g., Princeton Branch / Atlantic City Line)
        if (/^(EASTWARD|WESTWARD|NORTHWARD|SOUTHWARD)$/i.test(row.rawText.trim())) {
          bodyRows.push({ cells: [row.rawText.trim()], rawText: row.rawText.trim(), isTableRow: false });
          continue;
        }
        // Footnote line at bottom of page (e.g., "1 - Operates Fridays only" or "12  Does not stop...")
        if (inFootnotes || /^\d{1,2}\b/.test(row.rawText.trim())) {
          inFootnotes = true;
          footnoteRows.push(row);
          continue;
        }
        bodyRows.push({ ...row, cells });
      } else {
        headerLines.push(row);
      }
    }

    // 1. Place top header rows strictly within y < 68 for detectPageMetadata
    headerLines.forEach((h, idx) => {
      const y = 14 + idx * 11;
      items.push({ str: h.rawText, x: 40, y: Math.min(y, 62), width: 420 });
    });

    // 2. Place body rows strictly between y = 76 and y < 685
    const hasMilepost = detectHasMilepostColumn(bodyRows);
    const firstTrainColIdx = hasMilepost ? 2 : 1;
    const bodyStep = Math.min(11, Math.max(5.5, 590 / Math.max(1, bodyRows.length)));

    let lastBodyY = 76;
    bodyRows.forEach((row, idx) => {
      const y = 76 + idx * bodyStep;
      lastBodyY = y;

      if (row.cells.length === 1) {
        items.push({ str: row.cells[0], x: 75, y, width: 120 });
        return;
      }

      // Check if this is a Train Number or AM/PM row where col 0..firstTrainColIdx-1 might be shifted
      const isAmPmRow =
        row.cells.filter((c) => TIMETABLE_AMPM_RE.test(c.trim())).length >= 2;

      row.cells.forEach((rawCell, cIdx) => {
        const val = rawCell.trim();
        if (!val) return;

        if (cIdx < firstTrainColIdx) {
          if (hasMilepost && cIdx === 0) {
            items.push({ str: val, x: 35, y, width: 24 });
          } else {
            items.push({ str: val, x: 75, y, width: 70 });
          }
        } else {
          const trainColOffset = cIdx - firstTrainColIdx;
          const x = 165 + trainColOffset * 34;
          const normVal = isAmPmRow
            ? val.toUpperCase().startsWith('P')
              ? 'P.M.'
              : 'A.M.'
            : val;
          items.push({ str: normVal, x, y, width: 24 });
        }
      });
    });

    // 3. Place footnotes cleanly in the bottom band (lastBottomY + 18 .. 724) with number at x = 30
    if (footnoteRows.length > 0) {
      const fnStart = Math.min(706, Math.max(lastBodyY + 18, 690));
      const fnStep = Math.min(8, Math.max(3, (725 - fnStart) / Math.max(1, footnoteRows.length)));
      footnoteRows.forEach((fn, idx) => {
        const y = fnStart + idx * fnStep;
        if (y >= 727) return;
        const m = fn.rawText.trim().match(/^(\d{1,2})\s*[-–:.]?\s+(.*)$/);
        if (m) {
          items.push({ str: m[1], x: 30, y, width: 10 });
          items.push({ str: m[2].trim(), x: 55, y, width: 420 });
        } else {
          items.push({ str: fn.rawText.trim(), x: 55, y, width: 420 });
        }
      });
    }

    return {
      pageNumber: page.pageNumber,
      items,
    };
  });
}

// ---------------------------------------------------------------------------
// PUBLIC EXTRACTORS
// ---------------------------------------------------------------------------

export async function extractCrewBoardFromWordFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<{
  jobs: CrewJob[];
  effectiveDate: string;
  division: string;
  totalPages: number;
}> {
  const { pages, headerRows, isLegacyBinaryDoc } = await extractWordPages(file, onProgress);

  // Strategy 1: Template-faithful segmented pages -> exact PDF parser (Road + Yard + Extra)
  const segmentedPages = segmentCrewBoardWordPages(pages, headerRows);
  const pdfPages = wordPagesToCrewBoardPdfPages(segmentedPages);
  const structuredResult = parseCrewBoardPages(pdfPages);

  // Strategy 2: Plain-text fallback parser for simplified paragraph-only Word docs
  const fullPlainText = [...headerRows, ...pages.flatMap((p) => p.rows)]
    .map((r) => r.rawText)
    .join('\n');
  const plainJobs = parsePlainTextCrewBoard(fullPlainText);

  const bestJobs =
    structuredResult.jobs.length >= plainJobs.length
      ? structuredResult.jobs
      : plainJobs;

  if (bestJobs.length === 0 && isLegacyBinaryDoc) {
    throw new Error(
      'Could not extract crewboard jobs from this legacy binary .doc file. Please save it in Microsoft Word as .docx or .pdf and upload again.'
    );
  }

  let detectedDivisionLabel = structuredResult.division;
  if (!detectedDivisionLabel) {
    const divMatches = fullPlainText.match(/\b(HOBOKEN|NEWARK)\s+DIVISION\b/gi);
    if (divMatches) {
      let hobHits = 0;
      let nwkHits = 0;
      for (const m of divMatches) {
        if (/HOBOKEN/i.test(m)) hobHits += 1;
        else if (/NEWARK/i.test(m)) nwkHits += 1;
      }
      if (hobHits > nwkHits) detectedDivisionLabel = 'HOBOKEN DIVISION';
      else if (nwkHits > hobHits) detectedDivisionLabel = 'NEWARK DIVISION';
    }
  }

  return {
    jobs: bestJobs,
    effectiveDate:
      structuredResult.effectiveDate ||
      plainJobs[0]?.effectiveDate ||
      new Date().toLocaleDateString('en-US'),
    division: detectedDivisionLabel,
    totalPages: pages.length,
  };
}

export async function extractBulletinFromWordFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<BulletinParseResult & { totalPages: number }> {
  const { pages, headerRows, isLegacyBinaryDoc } = await extractWordPages(file, onProgress);

  const segmentedPages = segmentCrewBoardWordPages(pages, headerRows);
  const pdfPages = wordPagesToCrewBoardPdfPages(segmentedPages);
  const structuredResult = parseBulletinPages(pdfPages);

  const fullPlainText = [...headerRows, ...pages.flatMap((p) => p.rows)]
    .map((r) => r.rawText)
    .join('\n');
  const plainResult = parsePlainTextBulletin(fullPlainText);

  const best =
    structuredResult.jobs.length >= plainResult.jobs.length ? structuredResult : plainResult;

  if (best.jobs.length === 0 && isLegacyBinaryDoc) {
    throw new Error(
      'Could not extract Bulletin assignments from this legacy binary .doc file. Please save it in Microsoft Word as .docx or .pdf and upload again.'
    );
  }

  return {
    ...best,
    division: best.division || structuredResult.division,
    documentHints:
      best.documentHints.length > 0 ? best.documentHints : structuredResult.documentHints,
    totalPages: pages.length,
  };
}

export async function extractEmployeeScheduleFromWordFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<TimetableDataset> {
  const { pages, headerRows, isLegacyBinaryDoc } = await extractWordPages(file, onProgress);
  const segmentedPages = segmentTimetableWordPages(pages, headerRows);
  const pdfPages = wordPagesToTimetablePdfPages(segmentedPages);
  const dataset = parseEmployeeSchedulePages(pdfPages, file.name);

  if (dataset.trains.length === 0 && dataset.yardMoves.length === 0 && isLegacyBinaryDoc) {
    throw new Error(
      'Could not extract train schedules from this legacy binary .doc file. Please save it in Microsoft Word as .docx or .pdf and upload again.'
    );
  }

  if (!dataset.meta.explicitDivision) {
    const rawAllText = [...headerRows, ...pages.flatMap((p) => p.rows)]
      .map((r) => r.rawText)
      .join('\n');
    if (!/HOBOKEN\s*(?:&|AND)\s*NEWARK/i.test(rawAllText)) {
      const divMatches = rawAllText.match(/\b(HOBOKEN|NEWARK)\s+DIVISION\b/gi);
      if (divMatches) {
        let hobHits = 0;
        let nwkHits = 0;
        for (const m of divMatches) {
          if (/HOBOKEN/i.test(m)) hobHits += 1;
          else if (/NEWARK/i.test(m)) nwkHits += 1;
        }
        const explicitDivision =
          hobHits > nwkHits
            ? 'HOBOKEN DIVISION'
            : nwkHits > hobHits
              ? 'NEWARK DIVISION'
              : '';
        if (explicitDivision) {
          return {
            ...dataset,
            meta: {
              ...dataset.meta,
              explicitDivision,
            },
          };
        }
      }
    }
  }

  return dataset;
}

export async function extractRosterFromWordFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<RosterParseResult & { totalPages: number }> {
  const { pages, headerRows, isLegacyBinaryDoc } = await extractWordPages(file, onProgress);
  const allRows = [...headerRows, ...pages.flatMap((p) => p.rows)];
  const parsed = parseRosterWordRows(allRows);

  if (parsed.entries.length === 0 && isLegacyBinaryDoc) {
    throw new Error(
      'Could not extract Roster entries from this legacy binary .doc file. Please save it in Microsoft Word as .docx or .pdf and upload again.'
    );
  }

  return {
    ...parsed,
    totalPages: pages.length,
  };
}
