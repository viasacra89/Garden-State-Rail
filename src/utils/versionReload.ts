import {
  CrewBoardMeta,
  CrewBulletinEntry,
  CrewJob,
  DIVISIONS,
  DivisionId,
  TimetableDataset,
} from '../types/schedule';
import {
  compareBulletinsAscending,
  ImportCrewBoardResult,
  MergeBulletinOutcome,
} from '../hooks/useCrewBoardStore';
import { ImportTimetableResult } from '../hooks/useTimetableStore';
import { SaveRosterPayload } from '../hooks/useRosterStore';
import { isoDateToUs } from './effectiveDate';
import {
  deleteRawSourceFile,
  getAllRawSourceFiles,
  saveRawSourceFile,
  storedRecordHasBytes,
  storedRecordToFile,
  StoredRawFileRecord,
} from './rawFileStorage';
import {
  ExtractedBulletinUpload,
  extractUploadedBulletinFile,
  extractUploadedCrewBoardFile,
  extractUploadedRosterFile,
  extractUploadedTimetableFile,
} from './uploadedFileExtractor';

export const APP_VERSION_STORAGE_KEY = 'gs_rail_app_version_v1';
export const APP_BUILD_STORAGE_KEY = 'gs_rail_app_build_v1';
export const PARSER_VERSION_STORAGE_KEY = 'gs_rail_parser_version_v1';

export const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.6a';

export const CURRENT_APP_BUILD_ID =
  typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : `${CURRENT_APP_VERSION}+dev`;

/**
 * Increment this value ONLY when Crew Board, Bulletin, Timetable, or Roster
 * file-parsing logic changes so existing users' saved source files are
 * automatically re-parsed once on startup. UI, filter, sort, and runtime
 * calculation updates do not require bumping this version.
 */
export const CURRENT_PARSER_VERSION = '1';

const LEGACY_PARSER_V1_APP_VERSIONS = new Set(['1.2.4', '1.2.5']);

function safeGetLs(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetLs(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage access errors
  }
}

let inMemoryCompletedBuildId: string | null = null;
let inMemoryCompletedParserVersion: string | null = null;

export function getStoredAppBuildId(): string | null {
  return safeGetLs(APP_BUILD_STORAGE_KEY) || inMemoryCompletedBuildId;
}

export function getStoredParserVersion(): string | null {
  return safeGetLs(PARSER_VERSION_STORAGE_KEY) || inMemoryCompletedParserVersion;
}

export function markCurrentAppBuildId(): void {
  inMemoryCompletedBuildId = CURRENT_APP_BUILD_ID;
  inMemoryCompletedParserVersion = CURRENT_PARSER_VERSION;
  safeSetLs(APP_VERSION_STORAGE_KEY, CURRENT_APP_VERSION);
  safeSetLs(APP_BUILD_STORAGE_KEY, CURRENT_APP_BUILD_ID);
  safeSetLs(PARSER_VERSION_STORAGE_KEY, CURRENT_PARSER_VERSION);
}

export interface VersionCheckResult {
  needsReload: boolean;
  previousBuildId: string | null;
  previousVersion: string | null;
  previousParserVersion: string | null;
}

export function checkNeedsVersionFileReload(hasLoadedFiles: boolean): VersionCheckResult {
  const previousBuildId = getStoredAppBuildId();
  const previousVersion = safeGetLs(APP_VERSION_STORAGE_KEY);
  const previousParserVersion = getStoredParserVersion();

  if (previousParserVersion === CURRENT_PARSER_VERSION) {
    if (previousBuildId !== CURRENT_APP_BUILD_ID || previousVersion !== CURRENT_APP_VERSION) {
      markCurrentAppBuildId();
    }
    return {
      needsReload: false,
      previousBuildId,
      previousVersion,
      previousParserVersion,
    };
  }

  // Seamless migration for existing 1.2.4/1.2.5 installs whose parsed data already matches parser v1.
  if (
    previousParserVersion === null &&
    CURRENT_PARSER_VERSION === '1' &&
    previousVersion !== null &&
    LEGACY_PARSER_V1_APP_VERSIONS.has(previousVersion)
  ) {
    markCurrentAppBuildId();
    return {
      needsReload: false,
      previousBuildId,
      previousVersion,
      previousParserVersion,
    };
  }

  // Brand-new installation or empty Config (all files deleted): simply stamp the current versions.
  if (!hasLoadedFiles) {
    markCurrentAppBuildId();
    return {
      needsReload: false,
      previousBuildId,
      previousVersion,
      previousParserVersion,
    };
  }

  return {
    needsReload: true,
    previousBuildId,
    previousVersion,
    previousParserVersion,
  };
}

export interface VersionReloadProgress {
  current: number;
  total: number;
  fileName: string;
}

export interface VersionReloadParams {
  isAborted: () => boolean;
  importSourceJobs: (
    source: DivisionId,
    incoming: CrewJob[],
    mode: 'merge' | 'replace',
    newMeta?: Partial<CrewBoardMeta>,
    options?: { replaceFileId?: string; fileId?: string }
  ) => ImportCrewBoardResult;
  importTimetable: (
    incoming: TimetableDataset,
    mode: 'merge' | 'replace',
    division?: DivisionId,
    options?: { effectiveDate?: string; replaceFileId?: string; fileId?: string }
  ) => ImportTimetableResult;
  mergeBulletin: (
    entry: Omit<CrewBulletinEntry, 'id' | 'uploadedAt'>,
    options?: { replaceBulletinId?: string }
  ) => { outcome: MergeBulletinOutcome; bulletinId?: string };
  saveRoster: (payload: SaveRosterPayload) => void;
  reprocessCrewBoardEntries: () => void;
  reprocessTimetableEntries: () => void;
  onProgress?: (progress: VersionReloadProgress) => void;
}

export interface VersionReloadResult {
  aborted: boolean;
  reloadedCount: number;
  failedCount: number;
}

export async function reloadAllFilesForNewVersion(
  params: VersionReloadParams
): Promise<VersionReloadResult> {
  const allRecords = await getAllRawSourceFiles();
  if (params.isAborted()) {
    return { aborted: true, reloadedCount: 0, failedCount: 0 };
  }
  const records = allRecords.filter((r) => storedRecordHasBytes(r));

  const crewBoardRecords = records
    .filter((r) => r.category === 'crewboard' || r.category === 'scheduled_crewboard')
    .sort((a, b) => (a.category === b.category ? 0 : a.category === 'crewboard' ? -1 : 1));
  const timetableRecords = records
    .filter((r) => r.category === 'timetable' || r.category === 'scheduled_timetable')
    .sort((a, b) => (a.category === b.category ? 0 : a.category === 'timetable' ? -1 : 1));
  const bulletinRecords = records.filter((r) => r.category === 'bulletin');
  const rosterRecords = records.filter((r) => r.category === 'roster');

  const totalFiles = records.length;
  let processedIdx = 0;
  let reloadedCount = 0;
  let failedCount = 0;

  try {
    // 1. Reload Crew Board source files first so Bulletin effective checks see updated boards
    for (const record of crewBoardRecords) {
      if (params.isAborted()) {
        return { aborted: true, reloadedCount, failedCount };
      }
      processedIdx += 1;
      params.onProgress?.({ current: processedIdx, total: totalFiles, fileName: record.fileName });
      try {
        const file = storedRecordToFile(record);
        const extracted = await extractUploadedCrewBoardFile(file);
        if (params.isAborted()) {
          return { aborted: true, reloadedCount, failedCount };
        }
        if (extracted.jobs.length > 0) {
          const division: DivisionId =
            record.division || extracted.detectedDivision || 'hoboken';
          const result = params.importSourceJobs(
            division,
            extracted.jobs,
            'merge',
            {
              effectiveDate: extracted.effectiveDate,
              division: DIVISIONS[division].label,
              sourceFile: record.fileName,
              totalPages: extracted.totalPages,
            },
            {
              replaceFileId: record.entryId,
              fileId: record.entryId,
            }
          );
          if (result.outcome === 'inactive') {
            await deleteRawSourceFile(record.id);
          } else {
            const targetCategory =
              result.outcome === 'scheduled' ? 'scheduled_crewboard' : 'crewboard';
            if (record.category !== targetCategory || result.id !== record.entryId) {
              await saveRawSourceFile({
                category: targetCategory,
                division,
                entryId: result.id,
                file,
                bytes: record.data,
              });
              await deleteRawSourceFile(record.id);
            }
          }
          reloadedCount += 1;
        }
      } catch (err) {
        failedCount += 1;
        console.warn(`Failed to reload Crew Board file "${record.fileName}" for new version:`, err);
      }
    }

    // 2. Reload Employee Schedule (Timetable) source files
    for (const record of timetableRecords) {
      if (params.isAborted()) {
        return { aborted: true, reloadedCount, failedCount };
      }
      processedIdx += 1;
      params.onProgress?.({ current: processedIdx, total: totalFiles, fileName: record.fileName });
      try {
        const file = storedRecordToFile(record);
        const extracted = await extractUploadedTimetableFile(file);
        if (params.isAborted()) {
          return { aborted: true, reloadedCount, failedCount };
        }
        if (extracted.dataset.trains.length > 0 || extracted.dataset.yardMoves.length > 0) {
          const division: DivisionId =
            record.division || extracted.detectedDivision || 'hoboken';
          const result = params.importTimetable(extracted.dataset, 'merge', division, {
            effectiveDate: extracted.effectiveDisplay,
            replaceFileId: record.entryId,
            fileId: record.entryId,
          });
          if (result.outcome === 'inactive') {
            await deleteRawSourceFile(record.id);
          } else {
            const targetCategory =
              result.outcome === 'scheduled' ? 'scheduled_timetable' : 'timetable';
            if (record.category !== targetCategory || result.id !== record.entryId) {
              await saveRawSourceFile({
                category: targetCategory,
                division,
                entryId: result.id,
                file,
                bytes: record.data,
              });
              await deleteRawSourceFile(record.id);
            }
          }
          reloadedCount += 1;
        }
      } catch (err) {
        failedCount += 1;
        console.warn(`Failed to reload Employee Schedule "${record.fileName}" for new version:`, err);
      }
    }

    // 3. Parse all Bulletin source files, sort ascending, and merge in precedence order
    const parsedBulletins: Array<{
      record: StoredRawFileRecord;
      file: File;
      parsed: ExtractedBulletinUpload;
    }> = [];

    for (const record of bulletinRecords) {
      if (params.isAborted()) {
        return { aborted: true, reloadedCount, failedCount };
      }
      processedIdx += 1;
      params.onProgress?.({ current: processedIdx, total: totalFiles, fileName: record.fileName });
      try {
        const file = storedRecordToFile(record);
        const parsed = await extractUploadedBulletinFile(file);
        if (params.isAborted()) {
          return { aborted: true, reloadedCount, failedCount };
        }
        if (parsed && parsed.jobs.length > 0) {
          parsedBulletins.push({ record, file, parsed });
        }
      } catch (err) {
        failedCount += 1;
        console.warn(`Failed to reload Bulletin "${record.fileName}" for new version:`, err);
      }
    }

    parsedBulletins.sort(({ parsed: a }, { parsed: b }) =>
      compareBulletinsAscending(
        {
          bulletinNumber: a.bulletinNumber,
          effectiveIsoDate: a.effectiveIsoDate,
          sourceFile: a.sourceFile,
          uploadedAt: '',
          isRevised: a.isRevised,
        },
        {
          bulletinNumber: b.bulletinNumber,
          effectiveIsoDate: b.effectiveIsoDate,
          sourceFile: b.sourceFile,
          uploadedAt: '',
          isRevised: b.isRevised,
        }
      )
    );

    for (const { record, file, parsed } of parsedBulletins) {
      if (params.isAborted()) {
        return { aborted: true, reloadedCount, failedCount };
      }
      const payload: Omit<CrewBulletinEntry, 'id' | 'uploadedAt'> = {
        bulletinCode: parsed.bulletinCode,
        bulletinNumber: parsed.bulletinNumber,
        isRevised: parsed.isRevised,
        sourceFile: parsed.sourceFile,
        effectiveDate: parsed.effectiveDate,
        effectiveIsoDate: parsed.effectiveIsoDate,
        expiresDate: parsed.expiresDateIso ? isoDateToUs(parsed.expiresDateIso) : null,
        expiresIsoDate: parsed.expiresDateIso || null,
        divisionHint: parsed.divisionHint,
        jobs: parsed.jobs,
      };

      const mergeResult = params.mergeBulletin(payload, {
        replaceBulletinId: record.entryId,
      });
      if (mergeResult.outcome === 'merged') {
        if (mergeResult.bulletinId && mergeResult.bulletinId !== record.entryId) {
          await saveRawSourceFile({
            category: 'bulletin',
            entryId: mergeResult.bulletinId,
            file,
            bytes: record.data,
          });
          await deleteRawSourceFile(record.id);
        }
        reloadedCount += 1;
      } else {
        await deleteRawSourceFile(record.id);
      }
    }

    // 4. Reload Roster source file
    for (const record of rosterRecords) {
      if (params.isAborted()) {
        return { aborted: true, reloadedCount, failedCount };
      }
      processedIdx += 1;
      params.onProgress?.({ current: processedIdx, total: totalFiles, fileName: record.fileName });
      try {
        const file = storedRecordToFile(record);
        const extracted = await extractUploadedRosterFile(file);
        if (params.isAborted()) {
          return { aborted: true, reloadedCount, failedCount };
        }
        if (extracted.entries.length > 0) {
          params.saveRoster({
            sourceFile: record.fileName,
            title: extracted.title,
            totalPages: extracted.totalPages,
            entries: extracted.entries,
          });
          reloadedCount += 1;
        }
      } catch (err) {
        failedCount += 1;
        console.warn(`Failed to reload Roster "${record.fileName}" for new version:`, err);
      }
    }

    if (params.isAborted()) {
      return { aborted: true, reloadedCount, failedCount };
    }

    // 5. Re-normalize all stored parsed entries (covers legacy files uploaded before raw file storage)
    params.reprocessCrewBoardEntries();
    params.reprocessTimetableEntries();

    return {
      aborted: false,
      reloadedCount,
      failedCount,
    };
  } finally {
    if (!params.isAborted()) {
      markCurrentAppBuildId();
    }
  }
}
