import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { CrewJob, TimetableDataset } from '../types/schedule';
import { BulletinParseResult, parseBulletinPages } from './bulletinParser';
import { parseCrewBoardPages, PdfPageInput } from './crewboardParser';
import { parseRosterPdfPages, RosterParseResult } from './rosterParser';
import { parseEmployeeSchedulePages, PdfPageItems } from './timetableParser';

function resolvePdfWorkerSrc(): string {
  if (typeof window !== 'undefined' && window.location?.href) {
    try {
      return new URL(pdfWorkerUrl, window.location.href).href;
    } catch {
      return pdfWorkerUrl;
    }
  }
  return pdfWorkerUrl;
}

pdfjsLib.GlobalWorkerOptions.workerSrc = resolvePdfWorkerSrc();

function createOfflinePdfLoadingTask(arrayBuffer: ArrayBuffer) {
  // Always copy the buffer before passing to pdf.js so worker transfer never detaches caller bytes.
  const dataCopy = new Uint8Array(arrayBuffer.slice(0));
  return pdfjsLib.getDocument({
    data: dataCopy,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    enableXfa: false,
  });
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

export async function extractCrewBoardFromPdfFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<{
  jobs: CrewJob[];
  effectiveDate: string;
  division: string;
  totalPages: number;
}> {
  const arrayBuffer = await readFileAsArrayBuffer(file);
  const loadingTask = createOfflinePdfLoadingTask(arrayBuffer);
  let doc: pdfjsLib.PDFDocumentProxy | null = null;
  try {
    doc = await loadingTask.promise;
    const pages: PdfPageInput[] = [];

    for (let p = 1; p <= doc.numPages; p++) {
      onProgress?.(p, doc.numPages);
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const items: PdfPageInput['items'] = [];
      for (const item of textContent.items) {
        if ('str' in item && 'transform' in item && item.str.trim()) {
          items.push({
            x: item.transform[4],
            y: item.transform[5],
            str: item.str,
          });
        }
      }
      pages.push({ pageNumber: p, items });
    }

    const parsed = parseCrewBoardPages(pages);
    return {
      ...parsed,
      totalPages: doc.numPages,
    };
  } finally {
    doc?.cleanup();
    await loadingTask.destroy().catch(() => {});
  }
}

export async function extractBulletinFromPdfFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<BulletinParseResult & { totalPages: number }> {
  const arrayBuffer = await readFileAsArrayBuffer(file);
  const loadingTask = createOfflinePdfLoadingTask(arrayBuffer);
  let doc: pdfjsLib.PDFDocumentProxy | null = null;
  try {
    doc = await loadingTask.promise;
    const pages: PdfPageInput[] = [];

    for (let p = 1; p <= doc.numPages; p++) {
      onProgress?.(p, doc.numPages);
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const items: PdfPageInput['items'] = [];
      for (const item of textContent.items) {
        if ('str' in item && 'transform' in item && item.str.trim()) {
          items.push({
            x: item.transform[4],
            y: item.transform[5],
            str: item.str,
          });
        }
      }
      pages.push({ pageNumber: p, items });
    }

    const parsed = parseBulletinPages(pages);
    return {
      ...parsed,
      totalPages: doc.numPages,
    };
  } finally {
    doc?.cleanup();
    await loadingTask.destroy().catch(() => {});
  }
}

export async function extractEmployeeScheduleFromPdfFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<TimetableDataset> {
  const arrayBuffer = await readFileAsArrayBuffer(file);
  const loadingTask = createOfflinePdfLoadingTask(arrayBuffer);
  let doc: pdfjsLib.PDFDocumentProxy | null = null;
  try {
    doc = await loadingTask.promise;
    const pages: PdfPageItems[] = [];

    for (let p = 1; p <= doc.numPages; p++) {
      onProgress?.(p, doc.numPages);
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const items: PdfPageItems['items'] = [];
      for (const item of textContent.items) {
        if ('str' in item && 'transform' in item && item.str.trim()) {
          items.push({
            str: item.str.trim(),
            x: item.transform[4],
            y: vp.height - item.transform[5],
            width: 'width' in item ? item.width : undefined,
          });
        }
      }
      pages.push({ pageNumber: p, items });
    }

    return parseEmployeeSchedulePages(pages, file.name);
  } finally {
    doc?.cleanup();
    await loadingTask.destroy().catch(() => {});
  }
}

export async function extractRosterFromPdfFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<RosterParseResult & { totalPages: number }> {
  const arrayBuffer = await readFileAsArrayBuffer(file);
  const loadingTask = createOfflinePdfLoadingTask(arrayBuffer);
  let doc: pdfjsLib.PDFDocumentProxy | null = null;
  try {
    doc = await loadingTask.promise;
    const pages: PdfPageInput[] = [];

    for (let p = 1; p <= doc.numPages; p++) {
      onProgress?.(p, doc.numPages);
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const items: PdfPageInput['items'] = [];
      for (const item of textContent.items) {
        if ('str' in item && 'transform' in item && item.str.trim()) {
          items.push({
            x: item.transform[4],
            y: item.transform[5],
            str: item.str,
          });
        }
      }
      pages.push({ pageNumber: p, items });
    }

    const parsed = parseRosterPdfPages(pages);
    return {
      ...parsed,
      totalPages: doc.numPages,
    };
  } finally {
    doc?.cleanup();
    await loadingTask.destroy().catch(() => {});
  }
}
