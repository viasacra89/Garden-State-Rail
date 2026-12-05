import { CrewJob, DivisionId, TimetableDataset } from '../types/schedule';
import { RosterEntry } from '../types/roster';
import {
  extractBulletinExpirationIso,
  extractBulletinNumber,
  isRevisedBulletinFilename,
  resolveBulletinEffectiveFromFilename,
} from './bulletinNumber';
import { detectCrewBoardDivision } from './crewboardParser';
import {
  effectiveDateToIso,
  isoDateToUs,
  resolveEffectiveDate,
} from './effectiveDate';
import { detectTimetableDivision } from './timetableParser';
import { isWordFile } from './uploadFileTypes';

export interface ExtractedCrewBoardUpload {
  jobs: CrewJob[];
  effectiveDate: string;
  division: string;
  totalPages: number;
  detectedDivision: DivisionId | null;
}

export interface ExtractedTimetableUpload {
  dataset: TimetableDataset;
  effectiveDisplay: string;
  detectedDivision: DivisionId | null;
}

export interface ExtractedBulletinUpload {
  sourceFile: string;
  bulletinCode: string | null;
  bulletinNumber: number | null;
  isRevised: boolean;
  bulletinCodeInput: string;
  effectiveDate: string;
  effectiveIsoDate: string | null;
  expiresDateIso: string;
  divisionHint: DivisionId | null;
  jobs: CrewJob[];
  assignmentChangeCount: number;
  newAssignmentCount: number;
  abolishedCount: number;
  skippedCount: number;
  totalPages: number;
}

export interface ExtractedRosterUpload {
  sourceFile: string;
  title: string;
  totalPages: number;
  entries: RosterEntry[];
}

export async function extractUploadedCrewBoardFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedCrewBoardUpload> {
  const result = isWordFile(file)
    ? await (await import('./wordBrowserExtractor')).extractCrewBoardFromWordFile(file, onProgress)
    : await (await import('./pdfBrowserExtractor')).extractCrewBoardFromPdfFile(file, onProgress);

  const detectedDivision = detectCrewBoardDivision({
    parsedDivision: result.division,
    jobs: result.jobs,
    fileName: file.name,
  });

  const rawEff = resolveEffectiveDate(file.name, result.effectiveDate);
  const effIso = effectiveDateToIso(rawEff);
  const effectiveDisplay = effIso ? isoDateToUs(effIso) : rawEff;

  return {
    jobs: result.jobs,
    effectiveDate: effectiveDisplay,
    division: result.division,
    totalPages: result.totalPages || 0,
    detectedDivision,
  };
}

export async function extractUploadedTimetableFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedTimetableUpload> {
  const result = isWordFile(file)
    ? await (await import('./wordBrowserExtractor')).extractEmployeeScheduleFromWordFile(
        file,
        onProgress
      )
    : await (await import('./pdfBrowserExtractor')).extractEmployeeScheduleFromPdfFile(
        file,
        onProgress
      );

  const detectedDivision = detectTimetableDivision({
    dataset: result,
    fileName: file.name,
  });

  const rawEff = resolveEffectiveDate(file.name, result.meta.effectiveDate);
  const effIso = effectiveDateToIso(rawEff);
  const effectiveDisplay = effIso ? isoDateToUs(effIso) : rawEff;

  const dataset: TimetableDataset = {
    ...result,
    meta: {
      ...result.meta,
      effectiveDate: effectiveDisplay || result.meta.effectiveDate,
      sourceFile: file.name,
    },
  };

  return {
    dataset,
    effectiveDisplay: effectiveDisplay || result.meta.effectiveDate,
    detectedDivision,
  };
}

export async function extractUploadedBulletinFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedBulletinUpload | null> {
  const result = isWordFile(file)
    ? await (await import('./wordBrowserExtractor')).extractBulletinFromWordFile(file, onProgress)
    : await (await import('./pdfBrowserExtractor')).extractBulletinFromPdfFile(file, onProgress);

  if (result.jobs.length === 0) {
    return null;
  }

  const {
    parsedCode: parsedABT,
    effectiveDate,
    effectiveIsoDate,
  } = resolveBulletinEffectiveFromFilename(file.name);
  const fallbackNum = parsedABT ? null : extractBulletinNumber(file.name);
  const expiresDateIso = extractBulletinExpirationIso(file.name) || '';

  const divUpper = (result.division || '').toUpperCase();
  const fileUpper = file.name.toUpperCase();
  const divisionHint: DivisionId | null =
    divUpper.includes('NEWARK') || /\b(NWK|NEWARK)\b/.test(fileUpper)
      ? 'newark'
      : divUpper.includes('HOBOKEN') || /\b(HOB|HOBOKEN)\b/.test(fileUpper)
        ? 'hoboken'
        : null;

  const jobEffectiveDate =
    effectiveDate || (effectiveIsoDate ? isoDateToUs(effectiveIsoDate) : '');
  const jobsWithEffectiveDate = result.jobs.map((j) => ({
    ...j,
    effectiveDate: jobEffectiveDate,
    effectiveIsoDate,
  }));

  return {
    sourceFile: file.name,
    bulletinCode: parsedABT ? parsedABT.code : null,
    bulletinNumber: parsedABT ? parsedABT.sortNumber : fallbackNum,
    isRevised: isRevisedBulletinFilename(file.name),
    bulletinCodeInput: parsedABT
      ? parsedABT.code
      : fallbackNum !== null
        ? String(fallbackNum)
        : '',
    effectiveDate,
    effectiveIsoDate,
    expiresDateIso,
    divisionHint,
    jobs: jobsWithEffectiveDate,
    assignmentChangeCount: result.assignmentChangeCount,
    newAssignmentCount: result.newAssignmentCount,
    abolishedCount: result.abolishedCount,
    skippedCount: result.skippedCount,
    totalPages: result.totalPages,
  };
}

export async function extractUploadedRosterFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedRosterUpload> {
  const result = isWordFile(file)
    ? await (await import('./wordBrowserExtractor')).extractRosterFromWordFile(file, onProgress)
    : await (await import('./pdfBrowserExtractor')).extractRosterFromPdfFile(file, onProgress);

  return {
    sourceFile: file.name,
    title: result.title || '',
    totalPages: result.totalPages,
    entries: result.entries,
  };
}
