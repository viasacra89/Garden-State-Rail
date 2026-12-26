import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_DAYS,
  CrewBoardFileEntry,
  CrewBoardMeta,
  CrewBulletinEntry,
  CrewJob,
  DayCode,
  DIVISIONS,
  DivisionId,
  ImportDatedFileOutcome,
  InactiveBulletinEntry,
  InactiveBulletinReason,
  InactiveCrewBoardEntry,
  ScheduledCrewBoardEntry,
} from '../types/schedule';
import {
  extractBulletinExpirationIso,
  isBulletinInEffectAt,
  isBulletinInEffectOnDate,
  isBulletinNoLongerInEffect,
  isRevisedBulletinFilename,
  parseBulletinCode,
  resolveBulletinEffectiveFromFilename,
} from '../utils/bulletinNumber';
import {
  detectCrewBoardDivision,
  extractLeadingHosFromAssignment,
  formatDaysLabel,
  isFlagmanRole,
  normalizeCrewRole,
  normalizeJobTerminal,
} from '../utils/crewboardParser';
import {
  effectiveDateToIso,
  getBaseFileName,
  getLocalTodayIso,
  isoDateToUs,
  resolveEffectiveDate,
} from '../utils/effectiveDate';
import { parseShiftDurationMinutesFromNotes } from '../utils/scheduleResolver';
import { idbDelete, idbSet } from '../utils/idbStorage';
import {
  deleteRawSourceFile,
  deleteRawSourceFilesByPrefix,
  getRawSourceFile,
  makeRawFileKey,
  pruneRawSourceFilesByCategories,
  saveRawSourceFile,
  storedRecordHasBytes,
  storedRecordToFile,
} from '../utils/rawFileStorage';
import {
  awaitPreloadedCrewBoard,
  clearPreloadedCrewBoard,
  getPreloadedCrewBoard,
} from '../utils/startupPreload';
import { extractUploadedCrewBoardFile } from '../utils/uploadedFileExtractor';

export const MAX_CREWBOARD_FILES_PER_DIVISION = 1;
export const MAX_INACTIVE_CREWBOARDS_PER_DIVISION = 20;
export const MAX_BULLETINS = 20;
export const MAX_INACTIVE_BULLETINS = 20;

export interface CrewBoardSourceState {
  jobs: CrewJob[];
  meta: CrewBoardMeta;
  files: CrewBoardFileEntry[];
  activeFileId: string | null;
}

export interface ImportCrewBoardResult {
  outcome: ImportDatedFileOutcome;
  id: string;
  effectiveDate: string;
  effectiveIsoDate: string | null;
  supersedingEffectiveDate?: string | null;
}

interface PooledCrewBoardDatabase {
  schemaVersion?: number;
  files: Record<DivisionId, CrewBoardFileEntry[]>;
  bulletins: CrewBulletinEntry[];
}

interface LegacyPooledCrewBoardDatabase {
  schemaVersion?: number;
  jobs?: CrewJob[];
  sourceMeta?: Record<DivisionId, CrewBoardMeta>;
  bulletins?: CrewBulletinEntry[];
  files?: Record<DivisionId, CrewBoardFileEntry[]>;
}

const POOLED_DB_STORAGE_KEY = 'njt_crewboard_pooled_db_v1';
const POOLED_DB_IDB_KEY = 'njt_crewboard_pooled_db_v2';
const POOLED_DB_EMPTY_FLAG_KEY = 'njt_crewboard_empty_v2';
const POOLED_DB_PERSISTED_FLAG_KEY = 'njt_crewboard_persisted_v2';
const CREWBOARD_CLEAN_RESET_KEY = 'njt_crewboard_clean_reset_v1';
const CREWBOARD_SCHEMA_VERSION = 2;

// Legacy split storage keys (migrated automatically into the single pooled database)
const LEGACY_SOURCE_KEYS: Record<DivisionId, { JOBS: string; META: string }> = {
  hoboken: {
    JOBS: 'hoboken_crewboard_jobs_v1',
    META: 'hoboken_crewboard_meta_v1',
  },
  newark: {
    JOBS: 'newark_crewboard_jobs_v1',
    META: 'newark_crewboard_meta_v1',
  },
};

const VIEWED_JOB_KEYS: Record<DivisionId, string> = {
  hoboken: 'hoboken_crewboard_viewed_job_v2',
  newark: 'newark_crewboard_viewed_job_v2',
};

const PINNED_MY_JOB_KEY = 'hoboken_crewboard_pinned_my_job_v2';
const INACTIVE_BULLETINS_KEY = 'njt_crewboard_inactive_bulletins_v1';
const SCHEDULED_CREWBOARDS_KEY = 'njt_crewboard_scheduled_v1';
const INACTIVE_CREWBOARDS_KEY = 'njt_crewboard_inactive_v1';

const NEWARK_TERMINAL_HINTS = new Set([
  'NY',
  'PSNY',
  'NEW YORK',
  'NEW YORK PENN',
  'TR',
  'TRENTON',
  'TRENTON YARD',
  'LB',
  'LONG BRANCH',
  'LONG BRANCH YARD',
  'RA',
  'RARITAN',
  'RARITAN YARD',
  'AC',
  'ATLANTIC CITY',
  'ATLANTIC CITY YARD',
  'NW',
  'NK',
  'NEWARK',
  'NEWARK PENN',
  'NEWARK YARD',
  'SA',
  'SOUTH AMBOY',
  'SOUTH AMBOY YARD',
  'BH',
  'BAY HEAD',
  'BAY HEAD YARD',
  'MV',
  'MY',
  'MORRISVILLE',
  'MORRISVILLE YARD',
  'SS',
  'SUNNYSIDE',
  'SUNNYSIDE YARD',
  'PH',
  'PHILADELPHIA',
  'PJ',
  'PRINCETON JCT',
  'PR',
  'PRINCETON',
  'JA',
  'JERSEY AVE',
  'JERSEY AVE YARD',
  'COUNTY',
  'COUNTY YARD',
  'HIGH BRIDGE',
  'MMC',
  'MMC YARD',
  'METROPARK',
  'METUCHEN',
  'NEW BRUNSWICK',
  'RAHWAY',
  'RED BANK',
  'PERTH AMBOY',
  'PLAINFIELD',
  'BOUND BROOK',
  'CRANFORD',
  'CAMDEN',
  'UNION',
  'WOODBRIDGE',
]);

function getJobSource(job: CrewJob): DivisionId {
  return job.division === 'newark' ? 'newark' : 'hoboken';
}

function inferDivisionFromTerminal(terminal?: string): DivisionId | null {
  if (!terminal) return null;
  const upper = terminal.trim().toUpperCase();
  if (NEWARK_TERMINAL_HINTS.has(upper)) return 'newark';
  for (const hint of NEWARK_TERMINAL_HINTS) {
    if (hint.length >= 4 && upper.includes(hint)) return 'newark';
  }
  return null;
}

function makeSymbolRoleKey(symbol: string, role: string): string {
  const normalizedRole = normalizeCrewRole(role) || role.trim().toUpperCase();
  return `${symbol.trim().toUpperCase()}__${normalizedRole}`;
}

function tagJobsWithDivision(jobs: CrewJob[], division: DivisionId): CrewJob[] {
  return jobs.map((j) => ({
    ...j,
    division,
    // Prefix non-Hoboken job IDs so two sources can never collide in the single pooled database
    id:
      division === 'hoboken'
        ? j.id.replace(/^newark__/, '')
        : j.id.startsWith(`${division}__`)
          ? j.id
          : `${division}__${j.id}`,
  }));
}

export function isSameBulletinWeek(
  a: Pick<CrewBulletinEntry, 'bulletinNumber' | 'bulletinCode' | 'sourceFile'>,
  b: Pick<CrewBulletinEntry, 'bulletinNumber' | 'bulletinCode' | 'sourceFile'>
): boolean {
  if (a.bulletinNumber !== null && b.bulletinNumber !== null) {
    return a.bulletinNumber === b.bulletinNumber;
  }
  if (a.bulletinCode && b.bulletinCode) {
    return a.bulletinCode.toUpperCase() === b.bulletinCode.toUpperCase();
  }
  return (a.sourceFile || '').toLowerCase() === (b.sourceFile || '').toLowerCase();
}

export function compareBulletinsAscending(
  a: Pick<
    CrewBulletinEntry,
    'bulletinNumber' | 'effectiveIsoDate' | 'sourceFile' | 'uploadedAt' | 'isRevised'
  >,
  b: Pick<
    CrewBulletinEntry,
    'bulletinNumber' | 'effectiveIsoDate' | 'sourceFile' | 'uploadedAt' | 'isRevised'
  >
): number {
  const aNum = a.bulletinNumber;
  const bNum = b.bulletinNumber;
  if (aNum !== null && bNum !== null && aNum !== bNum) {
    return aNum - bNum;
  }
  const aEff = a.effectiveIsoDate || '';
  const bEff = b.effectiveIsoDate || '';
  if (aEff && bEff && aEff !== bEff) {
    return aEff.localeCompare(bEff);
  }
  if (aNum === null && bNum !== null) return -1;
  if (aNum !== null && bNum === null) return 1;

  // For the same Bulletin week/date, non-revised precedes revised so revised always supersedes it.
  const aRev = (a.isRevised ?? isRevisedBulletinFilename(a.sourceFile)) ? 1 : 0;
  const bRev = (b.isRevised ?? isRevisedBulletinFilename(b.sourceFile)) ? 1 : 0;
  if (aRev !== bRev) {
    return aRev - bRev;
  }

  const fileCmp = (a.sourceFile || '').localeCompare(b.sourceFile || '', undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  if (fileCmp !== 0) return fileCmp;
  return (a.uploadedAt || '').localeCompare(b.uploadedAt || '');
}

export function compareDatedFilesAscending<
  T extends { effectiveIsoDate: string | null; uploadedAt: string },
>(a: T, b: T): number {
  const aDate = a.effectiveIsoDate || '';
  const bDate = b.effectiveIsoDate || '';
  if (aDate !== bDate) return aDate.localeCompare(bDate);
  return a.uploadedAt.localeCompare(b.uploadedAt);
}

export function compareDatedFilesDescending<
  T extends { effectiveIsoDate: string | null; uploadedAt: string },
>(a: T, b: T): number {
  return compareDatedFilesAscending(b, a);
}

/**
 * Selects the active file for a division on a given calendar date (YYYY-MM-DD):
 * - Prefers the latest file whose effectiveIsoDate <= targetIsoDate.
 * - If all files are future-dated, returns null so scheduled future files never enter the active pool.
 */
export function pickActiveFileForDate<
  T extends { id: string; effectiveIsoDate: string | null; uploadedAt: string },
>(files: T[], targetIsoDate: string): T | null {
  if (files.length === 0) return null;
  const sortedAsc = [...files].sort(compareDatedFilesAscending);
  const eligible = sortedAsc.filter(
    (f) => !f.effectiveIsoDate || f.effectiveIsoDate <= targetIsoDate
  );
  if (eligible.length > 0) {
    return eligible[eligible.length - 1];
  }
  return null;
}

export function classifyDatedFileUpload(
  incomingIsoDate: string | null,
  activeFile: { effectiveDate: string; effectiveIsoDate: string | null } | null,
  todayIso: string
): { outcome: ImportDatedFileOutcome; supersedingEffectiveDate?: string | null } {
  if (incomingIsoDate && incomingIsoDate > todayIso) {
    return { outcome: 'scheduled' };
  }
  const activeIsInEffect =
    Boolean(activeFile) &&
    (!activeFile?.effectiveIsoDate || activeFile.effectiveIsoDate <= todayIso);
  if (
    activeIsInEffect &&
    activeFile?.effectiveIsoDate &&
    incomingIsoDate &&
    incomingIsoDate < activeFile.effectiveIsoDate
  ) {
    return {
      outcome: 'inactive',
      supersedingEffectiveDate: activeFile.effectiveDate || isoDateToUs(activeFile.effectiveIsoDate),
    };
  }
  return { outcome: 'active' };
}

function sanitizeJobReliefDays(job: CrewJob): CrewJob {
  if (job.category !== 'EXTRA' || !job.regularSchedules || job.regularSchedules.length === 0) {
    return job;
  }
  const worked = new Set<DayCode>();
  job.regularSchedules.forEach((r) => (r.days || []).forEach((d) => worked.add(d)));
  if (worked.size === 0) return job;

  const currentRelief = job.reliefDays || [];
  if (currentRelief.length === 0) {
    const implied = ALL_DAYS.filter((d) => !worked.has(d));
    return {
      ...job,
      reliefDays: implied,
      reliefDaysLabel: formatDaysLabel(implied),
    };
  }

  const cleanedRelief = currentRelief.filter((d) => !worked.has(d));
  if (cleanedRelief.length !== currentRelief.length) {
    return {
      ...job,
      reliefDays: cleanedRelief,
      reliefDaysLabel: formatDaysLabel(cleanedRelief),
    };
  }
  return job;
}

function sanitizeJobSchedules(job: CrewJob): CrewJob {
  const base = sanitizeJobReliefDays(job);
  const normalizedRole = normalizeCrewRole(base.role) || base.role;
  const normalizedIsFlagman = Boolean(base.isFlagman || isFlagmanRole(base.role));
  let changed =
    base !== job ||
    normalizedRole !== base.role ||
    Boolean(base.isFlagman) !== normalizedIsFlagman;

  const regularSchedules = (base.regularSchedules || []).map((r) => {
    const cleaned = extractLeadingHosFromAssignment(r.assignment, r.hos);
    if (cleaned.assignment !== r.assignment || cleaned.hos !== r.hos) {
      changed = true;
      return { ...r, hos: cleaned.hos, assignment: cleaned.assignment };
    }
    return r;
  });

  const holidaySchedules = (base.holidaySchedules || []).map((h) => {
    const cleaned = extractLeadingHosFromAssignment(h.assignment, h.hos);
    if (cleaned.assignment !== h.assignment || cleaned.hos !== h.hos) {
      changed = true;
      return { ...h, hos: cleaned.hos, assignment: cleaned.assignment };
    }
    return h;
  });

  if (!changed) return base;
  const nextJob: CrewJob = {
    ...base,
    role: normalizedRole,
    regularSchedules,
    holidaySchedules,
  };
  if (normalizedIsFlagman) {
    nextJob.isFlagman = true;
  } else {
    delete nextJob.isFlagman;
  }
  return nextJob;
}

function normalizeCrewBoardFileEntry(
  entry: CrewBoardFileEntry,
  division: DivisionId
): CrewBoardFileEntry {
  const resolvedEff =
    entry.effectiveDate
      ? resolveEffectiveDate('', entry.effectiveDate) || entry.effectiveDate
      : resolveEffectiveDate(entry.sourceFile, '');
  const effectiveIsoDate =
    entry.effectiveIsoDate || effectiveDateToIso(resolvedEff) || effectiveDateToIso(entry.sourceFile);
  const effectiveDate = effectiveIsoDate ? isoDateToUs(effectiveIsoDate) : resolvedEff;

  return {
    ...entry,
    division,
    sourceFile: getBaseFileName(entry.sourceFile) || entry.sourceFile,
    effectiveDate,
    effectiveIsoDate,
    jobs: tagJobsWithDivision(entry.jobs || [], division).map((j) =>
      sanitizeJobSchedules({
        ...j,
        terminal: normalizeJobTerminal(j.symbol, j.terminal, j.category, division),
        effectiveDate: effectiveDate || j.effectiveDate,
        effectiveIsoDate: effectiveIsoDate || j.effectiveIsoDate || null,
        existsInCrewBoard: true,
      })
    ),
  };
}

function normalizeBulletinEntry(entry: CrewBulletinEntry): CrewBulletinEntry {
  const isRevised = entry.isRevised ?? isRevisedBulletinFilename(entry.sourceFile);
  const fromFilename = resolveBulletinEffectiveFromFilename(entry.sourceFile);
  const parsedCode =
    fromFilename.parsedCode ||
    (entry.bulletinCode ? parseBulletinCode(entry.bulletinCode) : null);

  const expiresIsoDate =
    extractBulletinExpirationIso(entry.sourceFile) ||
    entry.expiresIsoDate ||
    effectiveDateToIso(entry.expiresDate) ||
    null;
  const expiresDate = expiresIsoDate ? isoDateToUs(expiresIsoDate) : entry.expiresDate || null;

  const canonicalIso =
    fromFilename.effectiveIsoDate ||
    parsedCode?.effectiveIsoDate ||
    entry.effectiveIsoDate ||
    null;
  const canonicalDisplay =
    fromFilename.effectiveDate ||
    parsedCode?.effectiveDisplay ||
    (canonicalIso ? isoDateToUs(canonicalIso) : entry.effectiveDate || '');

  const normalizedJobs = (entry.jobs || []).map((j) =>
    sanitizeJobSchedules({
      ...j,
      terminal: normalizeJobTerminal(
        j.symbol,
        j.terminal,
        j.category,
        j.division || entry.divisionHint || undefined
      ),
      effectiveIsoDate: canonicalIso,
      effectiveDate: canonicalDisplay,
    })
  );

  if (parsedCode) {
    return {
      ...entry,
      isRevised,
      jobs: normalizedJobs,
      bulletinCode: parsedCode.code,
      bulletinNumber: parsedCode.sortNumber,
      effectiveIsoDate: canonicalIso,
      effectiveDate: canonicalDisplay,
      expiresIsoDate,
      expiresDate,
    };
  }

  return {
    ...entry,
    isRevised,
    jobs: normalizedJobs,
    effectiveIsoDate: canonicalIso,
    effectiveDate: canonicalDisplay,
    expiresIsoDate,
    expiresDate,
  };
}

/**
 * Resolves the effective ISO date for an individual Bulletin job strictly from
 * the Bulletin's filename (falling back to the Bulletin entry's effectiveIsoDate).
 */
export function getBulletinJobEffectiveIso(
  _job: CrewJob,
  bulletin: CrewBulletinEntry
): string | null {
  const fromFilename = resolveBulletinEffectiveFromFilename(bulletin.sourceFile);
  if (fromFilename.effectiveIsoDate) {
    return fromFilename.effectiveIsoDate;
  }
  return bulletin.effectiveIsoDate || null;
}

/**
 * Returns true if at least one Assignment Change / New Assignment in a Bulletin
 * is currently in effect at `now` (and the Bulletin has not explicitly expired).
 */
export function isBulletinAnyJobActiveAt(
  bulletin: CrewBulletinEntry,
  now: Date = new Date()
): boolean {
  const todayIso = getLocalTodayIso(now);
  if (bulletin.expiresIsoDate && todayIso > bulletin.expiresIsoDate) {
    return false;
  }
  if (!bulletin.jobs || bulletin.jobs.length === 0) {
    return isBulletinInEffectAt(bulletin.effectiveIsoDate, now);
  }
  return bulletin.jobs.some((job) =>
    isBulletinInEffectAt(getBulletinJobEffectiveIso(job, bulletin), now)
  );
}

function getBulletinTargetDivisions(bulletin: CrewBulletinEntry): DivisionId[] {
  if (bulletin.divisionHint === 'hoboken' || bulletin.divisionHint === 'newark') {
    return [bulletin.divisionHint];
  }
  const inferred = new Set<DivisionId>();
  for (const j of bulletin.jobs || []) {
    if (j.division === 'hoboken' || j.division === 'newark') {
      inferred.add(j.division);
    } else {
      const fromTerm =
        inferDivisionFromTerminal(j.terminal) ||
        detectCrewBoardDivision({ jobs: [j] });
      if (fromTerm) inferred.add(fromTerm);
    }
  }
  if (inferred.size > 0) {
    return Array.from(inferred);
  }
  return ['hoboken', 'newark'];
}

/**
 * Returns the earliest in-effect Crew Board effective date across the Bulletin's target divisions
 * on `referenceIsoDate`, or null if any applicable division has no currently in-effect Crew Board.
 */
export function getSupersedingCrewBoardIsoForBulletin(
  bulletin: CrewBulletinEntry,
  filesByDivision: Record<DivisionId, CrewBoardFileEntry[]>,
  referenceIsoDate: string
): string | null {
  const targetDivisions = getBulletinTargetDivisions(bulletin);
  const activeDates: string[] = [];

  for (const div of targetDivisions) {
    const divFiles = filesByDivision[div] || [];
    if (divFiles.length === 0) continue;
    const activeFile = pickActiveFileForDate(divFiles, referenceIsoDate);
    if (
      activeFile &&
      activeFile.effectiveIsoDate &&
      activeFile.effectiveIsoDate <= referenceIsoDate
    ) {
      activeDates.push(activeFile.effectiveIsoDate);
    } else {
      // Division has files loaded, but none are in effect yet on referenceIsoDate
      return null;
    }
  }

  if (activeDates.length === 0) return null;
  activeDates.sort();
  return activeDates[0];
}

export function buildBulletinId(
  bulletin: Pick<
    CrewBulletinEntry,
    'bulletinCode' | 'bulletinNumber' | 'isRevised' | 'sourceFile'
  >
): string {
  const revTag = (bulletin.isRevised ?? isRevisedBulletinFilename(bulletin.sourceFile))
    ? '_REVISED'
    : '';
  if (bulletin.bulletinCode) {
    return `bulletin_${bulletin.bulletinCode.toUpperCase()}${revTag}`;
  }
  if (bulletin.bulletinNumber !== null && bulletin.bulletinNumber !== undefined) {
    return `bulletin_${bulletin.bulletinNumber}${revTag}`;
  }
  return `bulletin_file_${(bulletin.sourceFile || 'bulletin').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
}

export function getBulletinInactiveDetails(
  bulletin: CrewBulletinEntry,
  filesByDivision: Record<DivisionId, CrewBoardFileEntry[]>,
  referenceIsoDate: string
): { reason: InactiveBulletinReason; supersedingCrewBoardIsoDate: string | null } | null {
  if (bulletin.expiresIsoDate && referenceIsoDate > bulletin.expiresIsoDate) {
    return { reason: 'expired', supersedingCrewBoardIsoDate: null };
  }

  const supersedingCrewBoardIsoDate = getSupersedingCrewBoardIsoForBulletin(
    bulletin,
    filesByDivision,
    referenceIsoDate
  );

  if (bulletin.jobs && bulletin.jobs.length > 0) {
    const jobEffDates = bulletin.jobs
      .map((j) => getBulletinJobEffectiveIso(j, bulletin))
      .filter((d): d is string => Boolean(d));

    if (jobEffDates.length > 0) {
      if (
        supersedingCrewBoardIsoDate &&
        supersedingCrewBoardIsoDate <= referenceIsoDate &&
        jobEffDates.every((d) => d < supersedingCrewBoardIsoDate)
      ) {
        return { reason: 'before_active_crew_board', supersedingCrewBoardIsoDate };
      }
      return null;
    }
  }

  const noLongerInEffect = isBulletinNoLongerInEffect({
    effectiveIsoDate: bulletin.effectiveIsoDate,
    expiresIsoDate: bulletin.expiresIsoDate,
    referenceIsoDate,
    supersedingCrewBoardIsoDate,
  });
  if (!noLongerInEffect) return null;

  return {
    reason: supersedingCrewBoardIsoDate ? 'before_active_crew_board' : 'expired',
    supersedingCrewBoardIsoDate,
  };
}

/**
 * Returns true if a Bulletin's date is no longer in effect on `referenceIsoDate`
 * (either its explicit expiration date has passed, or a newer Crew Board is now
 * in effect that supersedes every Assignment Change / New Assignment in the Bulletin).
 */
export function isBulletinExpiredForCrewBoard(
  bulletin: CrewBulletinEntry,
  filesByDivision: Record<DivisionId, CrewBoardFileEntry[]>,
  referenceIsoDate: string
): boolean {
  return Boolean(getBulletinInactiveDetails(bulletin, filesByDivision, referenceIsoDate));
}

export function toInactiveBulletinEntry(
  bulletin: Pick<
    CrewBulletinEntry,
    | 'id'
    | 'bulletinCode'
    | 'bulletinNumber'
    | 'isRevised'
    | 'sourceFile'
    | 'effectiveDate'
    | 'effectiveIsoDate'
    | 'expiresDate'
    | 'expiresIsoDate'
    | 'divisionHint'
    | 'uploadedAt'
  >,
  reason: InactiveBulletinReason,
  supersedingCrewBoardIsoDate?: string | null
): InactiveBulletinEntry {
  return {
    id: bulletin.id || buildBulletinId(bulletin),
    bulletinCode: bulletin.bulletinCode ?? null,
    bulletinNumber: bulletin.bulletinNumber ?? null,
    isRevised: bulletin.isRevised,
    sourceFile: getBaseFileName(bulletin.sourceFile) || bulletin.sourceFile,
    effectiveDate: bulletin.effectiveDate || '',
    effectiveIsoDate: bulletin.effectiveIsoDate ?? null,
    expiresDate: bulletin.expiresDate ?? null,
    expiresIsoDate: bulletin.expiresIsoDate ?? null,
    divisionHint: bulletin.divisionHint ?? null,
    reason,
    supersedingCrewBoardDate: supersedingCrewBoardIsoDate
      ? isoDateToUs(supersedingCrewBoardIsoDate)
      : null,
    uploadedAt: bulletin.uploadedAt || new Date().toISOString(),
  };
}

function upsertInactiveBulletinList(
  existing: InactiveBulletinEntry[],
  incoming: InactiveBulletinEntry
): InactiveBulletinEntry[] {
  const filtered = existing.filter((b) => {
    if (b.id === incoming.id) return false;
    const sameRev =
      Boolean(b.isRevised ?? isRevisedBulletinFilename(b.sourceFile)) ===
      Boolean(incoming.isRevised ?? isRevisedBulletinFilename(incoming.sourceFile));
    if (sameRev && isSameBulletinWeek(b, incoming)) return false;
    return (b.sourceFile || '').toLowerCase() !== (incoming.sourceFile || '').toLowerCase();
  });
  return [incoming, ...filtered]
    .sort((a, b) => compareBulletinsAscending(b, a))
    .slice(0, MAX_INACTIVE_BULLETINS);
}

export type MergeBulletinOutcome = 'merged' | 'expired' | 'superseded';

/**
 * Applies a single Bulletin merge into an existing Bulletin list:
 * - Rejects expired bulletins.
 * - A revised Bulletin supersedes any non-revised (or older revised) Bulletin ONLY for that week.
 * - A non-revised Bulletin cannot overwrite an existing revised Bulletin for that same week.
 */
export function applyBulletinMerge(
  existingBulletins: CrewBulletinEntry[],
  filesByDivision: Record<DivisionId, CrewBoardFileEntry[]>,
  entry: Omit<CrewBulletinEntry, 'id' | 'uploadedAt'>,
  todayIso: string,
  options?: { replaceBulletinId?: string }
): { outcome: MergeBulletinOutcome; bulletins: CrewBulletinEntry[]; bulletinId?: string } {
  const now = new Date().toISOString();
  const draft: CrewBulletinEntry = normalizeBulletinEntry({
    ...entry,
    id: '',
    uploadedAt: now,
  });
  const id = buildBulletinId(draft);
  const normalizedEntry: CrewBulletinEntry = {
    ...draft,
    id,
  };

  if (isBulletinExpiredForCrewBoard(normalizedEntry, filesByDivision, todayIso)) {
    return { outcome: 'expired', bulletins: existingBulletins, bulletinId: normalizedEntry.id };
  }

  const activePrev = pruneExpiredBulletins(existingBulletins, filesByDivision, todayIso);

  // If a revised Bulletin already exists for this same week, a non-revised upload cannot supersede it.
  const supersededByExistingRevised =
    !normalizedEntry.isRevised &&
    activePrev.some(
      (b) =>
        b.id !== options?.replaceBulletinId &&
        Boolean(b.isRevised ?? isRevisedBulletinFilename(b.sourceFile)) &&
        isSameBulletinWeek(b, normalizedEntry)
    );
  if (supersededByExistingRevised) {
    return { outcome: 'superseded', bulletins: activePrev };
  }

  const remaining = activePrev.filter((b) => {
    if (options?.replaceBulletinId && b.id === options.replaceBulletinId) {
      return false;
    }
    return !isSameBulletinWeek(b, normalizedEntry);
  });

  let nextBulletins = [...remaining, normalizedEntry].sort(compareBulletinsAscending);
  if (nextBulletins.length > MAX_BULLETINS) {
    // Retain the highest MAX_BULLETINS bulletins, stored in ascending (lowest -> highest) merge order
    nextBulletins = nextBulletins.slice(-MAX_BULLETINS);
  }

  return { outcome: 'merged', bulletins: nextBulletins, bulletinId: normalizedEntry.id };
}

/**
 * Removes any Bulletins whose date is no longer in effect and enforces MAX_BULLETINS (20).
 */
export function pruneExpiredBulletins(
  bulletins: CrewBulletinEntry[],
  filesByDivision: Record<DivisionId, CrewBoardFileEntry[]>,
  referenceIsoDate: string
): CrewBulletinEntry[] {
  const valid = bulletins
    .filter((b) => !isBulletinExpiredForCrewBoard(b, filesByDivision, referenceIsoDate))
    .sort(compareBulletinsAscending);
  if (valid.length <= MAX_BULLETINS) return valid;
  // Keep the MAX_BULLETINS highest-precedence Bulletins in ascending (lowest -> highest) merge order
  return valid.slice(-MAX_BULLETINS);
}

/**
 * Computes the effective pooled Crew Board job list by starting with the base
 * Hoboken + Newark Crew Board jobs and layering Bulletin entries in ascending
 * Bulletin order so higher-number Bulletins override lower ones:
 * - Non-abolished jobs that do not currently exist in the pool are added immediately
 *   when the Bulletin is added (unless superseded by a newer in-effect Crew Board).
 * - Existing jobs are updated once their Bulletin effective date/time arrives.
 * - Abolished jobs are never added to the pool and are removed on/after their effective date.
 * Removing any Bulletin automatically falls back to the next highest Bulletin.
 */
export function computeEffectivePooledJobs(
  baseJobs: CrewJob[],
  bulletins: CrewBulletinEntry[],
  options?: {
    targetIsoDate?: string;
    now?: Date;
    includePending?: boolean;
    activeCrewBoardIsoByDivision?: Record<DivisionId, string | null>;
    allCrewBoardJobKeys?: Set<string>;
  }
): CrewJob[] {
  const byId = new Map<string, CrewJob>();
  const idBySymbolRole = new Map<string, string>();
  const crewBoardJobKeys = options?.allCrewBoardJobKeys || new Set<string>();

  if (!options?.allCrewBoardJobKeys) {
    for (const j of baseJobs) {
      crewBoardJobKeys.add(makeSymbolRoleKey(j.symbol, j.role));
      crewBoardJobKeys.add(j.symbol.trim().toUpperCase());
    }
  }

  for (const j of baseJobs) {
    const sanitized = sanitizeJobSchedules(j);
    byId.set(sanitized.id, {
      ...sanitized,
      existsInCrewBoard: true,
    });
    idBySymbolRole.set(makeSymbolRoleKey(sanitized.symbol, sanitized.role), sanitized.id);
  }

  if (bulletins.length === 0) {
    return Array.from(byId.values());
  }

  const now = options?.now ?? new Date();
  const todayIso = getLocalTodayIso(now);
  const checkRefIso = options?.targetIsoDate || todayIso;

  const orderedBulletins = [...bulletins].sort(compareBulletinsAscending);

  for (const bulletin of orderedBulletins) {
    if (
      !options?.includePending &&
      bulletin.expiresIsoDate &&
      checkRefIso > bulletin.expiresIsoDate
    ) {
      continue;
    }

    for (const rawJob of bulletin.jobs) {
      const jobEffIso = getBulletinJobEffectiveIso(rawJob, bulletin);
      const isAbolished = rawJob.bulletinAction === 'ABOLISHED';

      const isJobInEffect = options?.includePending
        ? true
        : options?.targetIsoDate
          ? isBulletinInEffectOnDate(
              jobEffIso,
              options.targetIsoDate,
              now,
              bulletin.expiresIsoDate
            )
          : isBulletinInEffectAt(jobEffIso, now);

      const targetSymbol = rawJob.symbol.trim().toUpperCase();
      const targetRole = normalizeCrewRole(rawJob.role) || (rawJob.role || '').trim().toUpperCase();
      const symRoleKey = makeSymbolRoleKey(rawJob.symbol, targetRole || 'CO');
      const matchedId = targetRole ? idBySymbolRole.get(symRoleKey) : undefined;
      const matchedExisting = matchedId ? byId.get(matchedId) : undefined;

      const jobExistsInCrewBoard =
        Boolean(matchedExisting && matchedExisting.existsInCrewBoard !== false) ||
        crewBoardJobKeys.has(symRoleKey) ||
        crewBoardJobKeys.has(targetSymbol);

      const resolvedDivision: DivisionId = matchedExisting
        ? getJobSource(matchedExisting)
        : rawJob.division ||
          detectCrewBoardDivision({ jobs: [rawJob] }) ||
          inferDivisionFromTerminal(rawJob.terminal) ||
          bulletin.divisionHint ||
          'hoboken';

      // Skip individual jobs from a Bulletin if a newer Crew Board for that division supersedes them
      if (!options?.includePending && jobEffIso && options?.activeCrewBoardIsoByDivision) {
        const activeBoardIso = options.activeCrewBoardIsoByDivision[resolvedDivision];
        if (activeBoardIso && activeBoardIso <= checkRefIso && jobEffIso < activeBoardIso) {
          continue;
        }
      }

      if (isAbolished) {
        if (!isJobInEffect) {
          continue;
        }
        const inferredDiv =
          rawJob.division ||
          detectCrewBoardDivision({ jobs: [rawJob] }) ||
          inferDivisionFromTerminal(rawJob.terminal) ||
          bulletin.divisionHint ||
          null;
        for (const [existingId, existingJob] of Array.from(byId.entries())) {
          if (existingJob.symbol.trim().toUpperCase() !== targetSymbol) continue;
          const existingRole =
            normalizeCrewRole(existingJob.role) || existingJob.role.trim().toUpperCase();
          if (targetRole && existingRole !== targetRole) continue;
          if (inferredDiv && getJobSource(existingJob) !== inferredDiv) continue;
          byId.delete(existingId);
          const existingKey = makeSymbolRoleKey(existingJob.symbol, existingJob.role);
          if (idBySymbolRole.get(existingKey) === existingId) {
            idBySymbolRole.delete(existingKey);
          }
        }
        continue;
      }

      const resolvedJobEffDate =
        (jobEffIso ? isoDateToUs(jobEffIso) : '') ||
        bulletin.effectiveDate ||
        rawJob.effectiveDate ||
        matchedExisting?.effectiveDate ||
        '';

      if (matchedExisting) {
        // Advertised Vacancy/Bid entries without an Assignment Change or New Assignment marker
        // should not overwrite an existing Crew Board job in the pool.
        if (rawJob.bulletinAction === 'ADVERTISED') {
          continue;
        }
        if (!isJobInEffect) {
          continue;
        }
        const rawTermClean = (rawJob.terminal || '').trim().toUpperCase();
        const mergedTerminal = normalizeJobTerminal(
          rawJob.symbol,
          rawTermClean && rawTermClean !== 'TERMINAL' && rawTermClean !== 'YARD' && rawTermClean !== 'CUSTOM'
            ? rawJob.terminal
            : matchedExisting.terminal,
          rawJob.category,
          resolvedDivision
        );
        const hasIncomingSchedules =
          (rawJob.regularSchedules && rawJob.regularSchedules.length > 0) ||
          (rawJob.holidaySchedules && rawJob.holidaySchedules.length > 0);
        const incomingNotes = rawJob.notes || [];
        const existingNotes = matchedExisting.notes || [];
        const mergedNotes =
          incomingNotes.length === 0
            ? existingNotes
            : parseShiftDurationMinutesFromNotes(incomingNotes) === null &&
                parseShiftDurationMinutesFromNotes(existingNotes) !== null
              ? [
                  ...incomingNotes,
                  ...existingNotes.filter((n) => !incomingNotes.includes(n)),
                ]
              : incomingNotes;
        const mergedIsFlagman = Boolean(
          rawJob.isFlagman ||
            isFlagmanRole(rawJob.role) ||
            (matchedExisting.isFlagman &&
              (!rawJob.role || normalizeCrewRole(rawJob.role) === 'CO'))
        );
        const merged: CrewJob = sanitizeJobSchedules({
          ...rawJob,
          id: matchedExisting.id,
          isFlagman: mergedIsFlagman || undefined,
          division: resolvedDivision,
          terminal: mergedTerminal,
          regularSchedules: hasIncomingSchedules
            ? rawJob.regularSchedules
            : matchedExisting.regularSchedules,
          reliefDays: hasIncomingSchedules ? rawJob.reliefDays : matchedExisting.reliefDays,
          reliefDaysLabel: hasIncomingSchedules
            ? rawJob.reliefDaysLabel
            : matchedExisting.reliefDaysLabel,
          holidaySchedules: hasIncomingSchedules
            ? rawJob.holidaySchedules
            : matchedExisting.holidaySchedules,
          notes: mergedNotes,
          effectiveDate: resolvedJobEffDate,
          effectiveIsoDate: jobEffIso,
          updatedAt: bulletin.uploadedAt,
          existsInCrewBoard: jobExistsInCrewBoard,
        });
        byId.set(matchedExisting.id, merged);
      } else {
        const tagged = tagJobsWithDivision(
          [
            {
              ...rawJob,
              role: normalizeCrewRole(rawJob.role) || rawJob.role || 'CO',
              ...(rawJob.isFlagman || isFlagmanRole(rawJob.role) ? { isFlagman: true } : {}),
              terminal: normalizeJobTerminal(
                rawJob.symbol,
                rawJob.terminal,
                rawJob.category,
                resolvedDivision
              ),
              effectiveDate: resolvedJobEffDate,
              effectiveIsoDate: jobEffIso,
              updatedAt: bulletin.uploadedAt,
              existsInCrewBoard: jobExistsInCrewBoard,
            },
          ],
          resolvedDivision
        )[0];
        byId.set(tagged.id, tagged);
        idBySymbolRole.set(symRoleKey, tagged.id);
      }
    }
  }

  return Array.from(byId.values());
}

/**
 * Resolves the active Hoboken + Newark Crew Board files for a given calendar date
 * (or today) and layers all in-effect Bulletin Assignment Changes & New Assignments on top.
 */
export function computeEffectivePooledJobsFromFiles(
  filesByDivision: Record<DivisionId, CrewBoardFileEntry[]>,
  bulletins: CrewBulletinEntry[],
  options?: { targetIsoDate?: string; now?: Date; includePending?: boolean }
): CrewJob[] {
  const now = options?.now ?? new Date();
  const targetIsoDate = options?.targetIsoDate || getLocalTodayIso(now);

  const activeHob = pickActiveFileForDate(filesByDivision.hoboken, targetIsoDate);
  const activeNwk = pickActiveFileForDate(filesByDivision.newark, targetIsoDate);

  const baseJobs: CrewJob[] = [
    ...(activeHob ? activeHob.jobs : []),
    ...(activeNwk ? activeNwk.jobs : []),
  ];

  const allCrewBoardJobKeys = new Set<string>();
  for (const j of baseJobs) {
    allCrewBoardJobKeys.add(makeSymbolRoleKey(j.symbol, j.role));
    allCrewBoardJobKeys.add(j.symbol.trim().toUpperCase());
  }

  // Exclude bulletins whose date is no longer in effect on targetIsoDate
  const validBulletins = bulletins.filter(
    (b) => !isBulletinExpiredForCrewBoard(b, filesByDivision, targetIsoDate)
  );

  return computeEffectivePooledJobs(baseJobs, validBulletins, {
    ...options,
    allCrewBoardJobKeys,
    activeCrewBoardIsoByDivision: {
      hoboken: activeHob?.effectiveIsoDate || null,
      newark: activeNwk?.effectiveIsoDate || null,
    },
  });
}

function makeEmptyMeta(division: DivisionId): CrewBoardMeta {
  return {
    title: `${DIVISIONS[division].label} Trainmen Crew Board`,
    division: DIVISIONS[division].label,
    effectiveDate: '',
    sourceFile: '',
    totalPages: 0,
  };
}

function fileToMeta(file: CrewBoardFileEntry | null, division: DivisionId): CrewBoardMeta {
  if (!file) return makeEmptyMeta(division);
  return {
    title: `${DIVISIONS[division].label} Trainmen Crew Board`,
    division: DIVISIONS[division].label,
    effectiveDate: file.effectiveDate,
    sourceFile: file.sourceFile,
    totalPages: file.totalPages,
  };
}

function toInactiveCrewBoardEntry(
  file: Pick<
    CrewBoardFileEntry,
    'id' | 'division' | 'sourceFile' | 'effectiveDate' | 'effectiveIsoDate' | 'totalPages' | 'uploadedAt'
  >,
  supersedingEffectiveDate?: string | null
): InactiveCrewBoardEntry {
  return {
    id: file.id,
    division: file.division,
    sourceFile: getBaseFileName(file.sourceFile) || file.sourceFile,
    effectiveDate: file.effectiveDate || '',
    effectiveIsoDate: file.effectiveIsoDate ?? null,
    totalPages: file.totalPages || 0,
    supersedingEffectiveDate: supersedingEffectiveDate ?? null,
    uploadedAt: file.uploadedAt || new Date().toISOString(),
  };
}

function upsertInactiveCrewBoardList(
  existing: InactiveCrewBoardEntry[],
  incoming: InactiveCrewBoardEntry
): InactiveCrewBoardEntry[] {
  const filtered = existing.filter((f) => {
    if (f.id === incoming.id) return false;
    if (incoming.effectiveIsoDate && f.effectiveIsoDate === incoming.effectiveIsoDate) {
      return false;
    }
    return f.sourceFile.toLowerCase() !== incoming.sourceFile.toLowerCase();
  });
  return [incoming, ...filtered]
    .sort(compareDatedFilesDescending)
    .slice(0, MAX_INACTIVE_CREWBOARDS_PER_DIVISION);
}

function upsertScheduledCrewBoardList(
  existing: ScheduledCrewBoardEntry[],
  incoming: ScheduledCrewBoardEntry,
  replaceFileId?: string
): ScheduledCrewBoardEntry[] {
  const filtered = existing.filter((f) => {
    if (replaceFileId && f.id === replaceFileId) return false;
    if (f.id === incoming.id) return false;
    if (f.effectiveIsoDate === incoming.effectiveIsoDate) return false;
    return f.sourceFile.toLowerCase() !== incoming.sourceFile.toLowerCase();
  });
  return [...filtered, incoming].sort(compareDatedFilesAscending);
}

const EMPTY_SCHEDULED_CREWBOARDS: Record<DivisionId, ScheduledCrewBoardEntry[]> = {
  hoboken: [],
  newark: [],
};

const EMPTY_INACTIVE_CREWBOARDS: Record<DivisionId, InactiveCrewBoardEntry[]> = {
  hoboken: [],
  newark: [],
};

function sanitizeScheduledCrewBoards(
  raw: unknown
): Record<DivisionId, ScheduledCrewBoardEntry[]> {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_SCHEDULED_CREWBOARDS };
  const record = raw as Partial<Record<DivisionId, ScheduledCrewBoardEntry[]>>;
  const cleanDiv = (div: DivisionId): ScheduledCrewBoardEntry[] => {
    const arr = Array.isArray(record[div]) ? record[div] : [];
    return arr
      .filter((f) => f && typeof f.id === 'string' && typeof f.effectiveIsoDate === 'string')
      .map((f) => ({
        id: f.id,
        division: div,
        sourceFile: getBaseFileName(f.sourceFile) || f.sourceFile,
        effectiveDate: f.effectiveDate || isoDateToUs(f.effectiveIsoDate),
        effectiveIsoDate: f.effectiveIsoDate,
        totalPages: f.totalPages || 0,
        jobCount: typeof f.jobCount === 'number' ? f.jobCount : 0,
        uploadedAt: f.uploadedAt || '',
      }))
      .sort(compareDatedFilesAscending);
  };
  return {
    hoboken: cleanDiv('hoboken'),
    newark: cleanDiv('newark'),
  };
}

function sanitizeInactiveCrewBoards(
  raw: unknown
): Record<DivisionId, InactiveCrewBoardEntry[]> {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_INACTIVE_CREWBOARDS };
  const record = raw as Partial<Record<DivisionId, InactiveCrewBoardEntry[]>>;
  const cleanDiv = (div: DivisionId): InactiveCrewBoardEntry[] => {
    const arr = Array.isArray(record[div]) ? record[div] : [];
    return arr
      .filter((f) => f && typeof f.sourceFile === 'string')
      .map((f) =>
        toInactiveCrewBoardEntry({ ...f, division: div }, f.supersedingEffectiveDate)
      )
      .sort(compareDatedFilesDescending)
      .slice(0, MAX_INACTIVE_CREWBOARDS_PER_DIVISION);
  };
  return {
    hoboken: cleanDiv('hoboken'),
    newark: cleanDiv('newark'),
  };
}

const EMPTY_POOLED_DB: PooledCrewBoardDatabase = {
  schemaVersion: CREWBOARD_SCHEMA_VERSION,
  files: {
    hoboken: [],
    newark: [],
  },
  bulletins: [],
};

function loadDefaultCrewBoardDatabase(): Promise<PooledCrewBoardDatabase> {
  return Promise.resolve(EMPTY_POOLED_DB);
}

function normalizePooledDb(
  raw: LegacyPooledCrewBoardDatabase
): PooledCrewBoardDatabase | null {
  const todayIso = getLocalTodayIso();

  // Modern multi-file format (non-active files are migrated into Scheduled/Inactive in the hook effect)
  if (raw.files && Array.isArray(raw.files.hoboken) && Array.isArray(raw.files.newark)) {
    if (raw.schemaVersion === CREWBOARD_SCHEMA_VERSION) {
      const files: Record<DivisionId, CrewBoardFileEntry[]> = {
        hoboken: [...raw.files.hoboken].sort(compareDatedFilesDescending),
        newark: [...raw.files.newark].sort(compareDatedFilesDescending),
      };
      const bulletins = Array.isArray(raw.bulletins)
        ? raw.bulletins.map((b) => normalizeBulletinEntry(b))
        : [];
      return {
        schemaVersion: CREWBOARD_SCHEMA_VERSION,
        files,
        bulletins:
          bulletins.length > 0 ? pruneExpiredBulletins(bulletins, files, todayIso) : [],
      };
    }

    const files: Record<DivisionId, CrewBoardFileEntry[]> = {
      hoboken: raw.files.hoboken
        .map((f) => normalizeCrewBoardFileEntry(f, 'hoboken'))
        .sort(compareDatedFilesDescending),
      newark: raw.files.newark
        .map((f) => normalizeCrewBoardFileEntry(f, 'newark'))
        .sort(compareDatedFilesDescending),
    };
    const normalizedBulletins = Array.isArray(raw.bulletins)
      ? raw.bulletins.map((b) => normalizeBulletinEntry(b))
      : [];
    return {
      schemaVersion: CREWBOARD_SCHEMA_VERSION,
      files,
      bulletins: pruneExpiredBulletins(normalizedBulletins, files, todayIso),
    };
  }

  // Migrate from v1 pooled database (flat jobs[] + sourceMeta)
  if (Array.isArray(raw.jobs)) {
    const hobJobs = tagJobsWithDivision(
      raw.jobs.filter((j) => getJobSource(j) === 'hoboken'),
      'hoboken'
    );
    const nwkJobs = tagJobsWithDivision(
      raw.jobs.filter((j) => getJobSource(j) === 'newark'),
      'newark'
    );
    const hobMeta = raw.sourceMeta?.hoboken;
    const nwkMeta = raw.sourceMeta?.newark;

    const hobFiles: CrewBoardFileEntry[] =
      hobJobs.length > 0
        ? [
            normalizeCrewBoardFileEntry(
              {
                id: `cb_hoboken_migrated_${effectiveDateToIso(resolveEffectiveDate(hobMeta?.sourceFile, hobMeta?.effectiveDate)) || 'base'}`,
                division: 'hoboken',
                sourceFile: getBaseFileName(hobMeta?.sourceFile) || 'Hoboken Crew Board',
                effectiveDate: resolveEffectiveDate(hobMeta?.sourceFile, hobMeta?.effectiveDate),
                effectiveIsoDate: effectiveDateToIso(
                  resolveEffectiveDate(hobMeta?.sourceFile, hobMeta?.effectiveDate)
                ),
                totalPages: hobMeta?.totalPages || 0,
                jobs: hobJobs,
                uploadedAt: new Date().toISOString(),
              },
              'hoboken'
            ),
          ]
        : [];

    const nwkFiles: CrewBoardFileEntry[] =
      nwkJobs.length > 0
        ? [
            normalizeCrewBoardFileEntry(
              {
                id: `cb_newark_migrated_${effectiveDateToIso(resolveEffectiveDate(nwkMeta?.sourceFile, nwkMeta?.effectiveDate)) || 'base'}`,
                division: 'newark',
                sourceFile: getBaseFileName(nwkMeta?.sourceFile) || 'Newark Crew Board',
                effectiveDate: resolveEffectiveDate(nwkMeta?.sourceFile, nwkMeta?.effectiveDate),
                effectiveIsoDate: effectiveDateToIso(
                  resolveEffectiveDate(nwkMeta?.sourceFile, nwkMeta?.effectiveDate)
                ),
                totalPages: nwkMeta?.totalPages || 0,
                jobs: nwkJobs,
                uploadedAt: new Date().toISOString(),
              },
              'newark'
            ),
          ]
        : [];

    return {
      schemaVersion: CREWBOARD_SCHEMA_VERSION,
      files: {
        hoboken: hobFiles,
        newark: nwkFiles,
      },
      bulletins: Array.isArray(raw.bulletins)
        ? raw.bulletins.map((b) => normalizeBulletinEntry(b))
        : [],
    };
  }

  return null;
}

function safeReadStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isPooledDbEmpty(db: PooledCrewBoardDatabase): boolean {
  return (
    db.files.hoboken.length === 0 &&
    db.files.newark.length === 0 &&
    db.bulletins.length === 0
  );
}

function persistPooledDbSnapshot(nextDb: PooledCrewBoardDatabase): void {
  clearPreloadedCrewBoard();
  const stampedDb: PooledCrewBoardDatabase =
    nextDb.schemaVersion === CREWBOARD_SCHEMA_VERSION
      ? nextDb
      : { ...nextDb, schemaVersion: CREWBOARD_SCHEMA_VERSION };
  const isEmpty = isPooledDbEmpty(stampedDb);
  try {
    localStorage.setItem(POOLED_DB_PERSISTED_FLAG_KEY, '1');
    localStorage.setItem(POOLED_DB_EMPTY_FLAG_KEY, isEmpty ? '1' : '0');
    if (isEmpty) {
      localStorage.removeItem(POOLED_DB_STORAGE_KEY);
      localStorage.removeItem(PINNED_MY_JOB_KEY);
      localStorage.removeItem(VIEWED_JOB_KEYS.hoboken);
      localStorage.removeItem(VIEWED_JOB_KEYS.newark);
      localStorage.removeItem(LEGACY_SOURCE_KEYS.hoboken.JOBS);
      localStorage.removeItem(LEGACY_SOURCE_KEYS.hoboken.META);
      localStorage.removeItem(LEGACY_SOURCE_KEYS.newark.JOBS);
      localStorage.removeItem(LEGACY_SOURCE_KEYS.newark.META);
    }
  } catch {
    // ignore
  }
  if (isEmpty) {
    void idbDelete(POOLED_DB_IDB_KEY);
    return;
  }
  try {
    localStorage.setItem(POOLED_DB_STORAGE_KEY, JSON.stringify(stampedDb));
  } catch {
    // Quota exceeded with multi-file Crew Boards — remove any stale snapshot so IndexedDB stays authoritative
    try {
      localStorage.removeItem(POOLED_DB_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  void idbSet(POOLED_DB_IDB_KEY, stampedDb);
}

function loadInitialPooledDatabase(): {
  db: PooledCrewBoardDatabase;
  needsAsyncLoad: boolean;
  wasAlreadyStamped: boolean;
} {
  try {
    if (localStorage.getItem(CREWBOARD_CLEAN_RESET_KEY) !== '1') {
      localStorage.setItem(CREWBOARD_CLEAN_RESET_KEY, '1');
      localStorage.removeItem(PINNED_MY_JOB_KEY);
      localStorage.removeItem(INACTIVE_BULLETINS_KEY);
      localStorage.removeItem(SCHEDULED_CREWBOARDS_KEY);
      localStorage.removeItem(INACTIVE_CREWBOARDS_KEY);
      localStorage.removeItem(VIEWED_JOB_KEYS.hoboken);
      localStorage.removeItem(VIEWED_JOB_KEYS.newark);
      persistPooledDbSnapshot(EMPTY_POOLED_DB);
      return { db: EMPTY_POOLED_DB, needsAsyncLoad: false, wasAlreadyStamped: true };
    }
    if (localStorage.getItem(POOLED_DB_EMPTY_FLAG_KEY) === '1') {
      return { db: EMPTY_POOLED_DB, needsAsyncLoad: false, wasAlreadyStamped: true };
    }
    const raw = localStorage.getItem(POOLED_DB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LegacyPooledCrewBoardDatabase;
      const normalized = normalizePooledDb(parsed);
      if (normalized) {
        return {
          db: normalized,
          needsAsyncLoad: false,
          wasAlreadyStamped: parsed.schemaVersion === CREWBOARD_SCHEMA_VERSION,
        };
      }
    }
    // If IndexedDB already holds the user's persisted state (e.g. exceeded localStorage quota),
    // consume the startup preloader synchronously if it finished within the startup budget.
    if (localStorage.getItem(POOLED_DB_PERSISTED_FLAG_KEY) === '1') {
      const preloaded = getPreloadedCrewBoard();
      if (preloaded.resolved) {
        if (preloaded.data) {
          const rawPreloaded = preloaded.data as LegacyPooledCrewBoardDatabase;
          const normalized = normalizePooledDb(rawPreloaded);
          if (normalized) {
            return {
              db: normalized,
              needsAsyncLoad: false,
              wasAlreadyStamped: rawPreloaded.schemaVersion === CREWBOARD_SCHEMA_VERSION,
            };
          }
        }
        try {
          localStorage.removeItem(POOLED_DB_PERSISTED_FLAG_KEY);
        } catch {
          // ignore
        }
        persistPooledDbSnapshot(EMPTY_POOLED_DB);
        return { db: EMPTY_POOLED_DB, needsAsyncLoad: false, wasAlreadyStamped: true };
      }
      return { db: EMPTY_POOLED_DB, needsAsyncLoad: true, wasAlreadyStamped: false };
    }
  } catch {
    // ignore corrupted storage and fall back
  }

  // Migrate from legacy split keys if present
  try {
    const hasLegacy =
      localStorage.getItem(LEGACY_SOURCE_KEYS.hoboken.JOBS) !== null ||
      localStorage.getItem(LEGACY_SOURCE_KEYS.newark.JOBS) !== null;
    if (hasLegacy) {
      const hobJobs = safeReadStorage<CrewJob[]>(LEGACY_SOURCE_KEYS.hoboken.JOBS, []);
      const nwkJobs = safeReadStorage<CrewJob[]>(LEGACY_SOURCE_KEYS.newark.JOBS, []);
      const hobMeta = safeReadStorage<CrewBoardMeta>(
        LEGACY_SOURCE_KEYS.hoboken.META,
        makeEmptyMeta('hoboken')
      );
      const nwkMeta = safeReadStorage<CrewBoardMeta>(
        LEGACY_SOURCE_KEYS.newark.META,
        makeEmptyMeta('newark')
      );
      const normalized = normalizePooledDb({
        jobs: [
          ...tagJobsWithDivision(hobJobs, 'hoboken'),
          ...tagJobsWithDivision(nwkJobs, 'newark'),
        ],
        sourceMeta: {
          hoboken: hobMeta,
          newark: nwkMeta,
        },
        bulletins: [],
      });
      if (normalized) {
        return { db: normalized, needsAsyncLoad: false, wasAlreadyStamped: false };
      }
    }
  } catch {
    // ignore migration errors
  }

  return { db: EMPTY_POOLED_DB, needsAsyncLoad: false, wasAlreadyStamped: true };
}

export function useCrewBoardStore(activeDivision: DivisionId) {
  const initialRef = useRef<{
    db: PooledCrewBoardDatabase;
    needsAsyncLoad: boolean;
    wasAlreadyStamped: boolean;
  } | null>(null);
  if (!initialRef.current) {
    initialRef.current = loadInitialPooledDatabase();
  }
  // Single unified pooled database backing up to 2 files per division + layered Bulletins
  const [pooledDb, setPooledDb] = useState<PooledCrewBoardDatabase>(() => initialRef.current!.db);
  const pooledDbRef = useRef<PooledCrewBoardDatabase>(pooledDb);
  pooledDbRef.current = pooledDb;
  const [isLoading, setIsLoading] = useState<boolean>(() => initialRef.current!.needsAsyncLoad);
  const hasHydratedIdbRef = useRef(!initialRef.current.needsAsyncLoad);
  const skipInitialPersistRef = useRef(initialRef.current.wasAlreadyStamped);
  const mutationSeqRef = useRef(0);
  const lastPersistedDbRef = useRef<PooledCrewBoardDatabase | null>(
    initialRef.current.wasAlreadyStamped ? initialRef.current.db : null
  );

  // Hydrate from IndexedDB on mount (or lazy-load default Crew Board JSON on first visit)
  useEffect(() => {
    const loadSeq = mutationSeqRef.current;
    const isMarkedEmpty = (() => {
      try {
        return localStorage.getItem(POOLED_DB_EMPTY_FLAG_KEY) === '1';
      } catch {
        return false;
      }
    })();

    if (isMarkedEmpty) {
      hasHydratedIdbRef.current = true;
      setIsLoading(false);
      if (mutationSeqRef.current === loadSeq) {
        void idbDelete(POOLED_DB_IDB_KEY);
      }
      return;
    }

    if (!initialRef.current!.needsAsyncLoad) return;

    let cancelled = false;

    (async () => {
      try {
        const stored = (await awaitPreloadedCrewBoard()) as LegacyPooledCrewBoardDatabase | null;
        if (cancelled) return;
        if (mutationSeqRef.current !== loadSeq) {
          setIsLoading(false);
          return;
        }
        if (hasHydratedIdbRef.current) {
          setIsLoading(false);
          return;
        }
        const normalizedStored = stored ? normalizePooledDb(stored) : null;
        if (normalizedStored) {
          hasHydratedIdbRef.current = true;
          if (stored?.schemaVersion === CREWBOARD_SCHEMA_VERSION) {
            skipInitialPersistRef.current = true;
            lastPersistedDbRef.current = normalizedStored;
          }
          setPooledDb(normalizedStored);
          setIsLoading(false);
          return;
        }

        // If persisted flag was set but IndexedDB was cleared by the browser, restore defaults safely
        try {
          if (localStorage.getItem(POOLED_DB_PERSISTED_FLAG_KEY) === '1') {
            localStorage.removeItem(POOLED_DB_PERSISTED_FLAG_KEY);
          }
        } catch {
          // ignore
        }

        const defaultDb = await loadDefaultCrewBoardDatabase();
        if (cancelled || hasHydratedIdbRef.current || mutationSeqRef.current !== loadSeq) {
          setIsLoading(false);
          return;
        }
        hasHydratedIdbRef.current = true;
        skipInitialPersistRef.current = true;
        lastPersistedDbRef.current = defaultDb;
        setPooledDb(defaultDb);
        persistPooledDbSnapshot(defaultDb);
        setIsLoading(false);
      } catch {
        if (!cancelled) {
          hasHydratedIdbRef.current = true;
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Minute tick so scheduled Crew Boards & Bulletins automatically activate on their effective date/time
  const [nowMinute, setNowMinute] = useState<number>(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMinute(Math.floor(Date.now() / 60000));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Single unified pinned "My Job" across the pooled database (never auto-pinned)
  const [pinnedMyJobId, setPinnedMyJobId] = useState<string | null>(() =>
    safeReadStorage<string | null>(PINNED_MY_JOB_KEY, null)
  );

  // Lightweight metadata-only list of Bulletins marked Inactive (never loaded into the Crew Board database)
  const [inactiveBulletins, setInactiveBulletins] = useState<InactiveBulletinEntry[]>(() => {
    const raw = safeReadStorage<InactiveBulletinEntry[]>(INACTIVE_BULLETINS_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((b) => b && typeof b.sourceFile === 'string')
      .map((b) => toInactiveBulletinEntry(b, b.reason || 'before_active_crew_board'))
      .sort((a, b) => compareBulletinsAscending(b, a))
      .slice(0, MAX_INACTIVE_BULLETINS);
  });

  // Metadata-only lists for Scheduled (future-dated) and Inactive (older) Crew Boards (never loaded into DB or pool)
  const [scheduledCrewBoards, setScheduledCrewBoards] = useState<
    Record<DivisionId, ScheduledCrewBoardEntry[]>
  >(() => sanitizeScheduledCrewBoards(safeReadStorage(SCHEDULED_CREWBOARDS_KEY, null)));
  const scheduledCrewBoardsRef = useRef<Record<DivisionId, ScheduledCrewBoardEntry[]>>(
    scheduledCrewBoards
  );
  scheduledCrewBoardsRef.current = scheduledCrewBoards;

  const [inactiveCrewBoards, setInactiveCrewBoards] = useState<
    Record<DivisionId, InactiveCrewBoardEntry[]>
  >(() => sanitizeInactiveCrewBoards(safeReadStorage(INACTIVE_CREWBOARDS_KEY, null)));
  const migratingFutureIdsRef = useRef<Set<string>>(new Set());
  const promotingScheduledIdsRef = useRef<Set<string>>(new Set());

  // Remember the currently viewed job per division tab
  const [selectedJobByDivision, setSelectedJobByDivision] = useState<Record<DivisionId, string>>(
    () => {
      const effectiveInitial = computeEffectivePooledJobsFromFiles(
        pooledDb.files,
        pooledDb.bulletins
      );
      const hobokenDefault = effectiveInitial.find((j) => getJobSource(j) === 'hoboken')?.id || '';
      const newarkDefault = effectiveInitial.find((j) => getJobSource(j) === 'newark')?.id || '';
      return {
        hoboken: safeReadStorage<string>(VIEWED_JOB_KEYS.hoboken, hobokenDefault),
        newark: safeReadStorage<string>(VIEWED_JOB_KEYS.newark, newarkDefault),
      };
    }
  );

  useEffect(() => {
    if (!hasHydratedIdbRef.current) return;
    if (skipInitialPersistRef.current) {
      skipInitialPersistRef.current = false;
      lastPersistedDbRef.current = pooledDb;
      return;
    }
    if (lastPersistedDbRef.current === pooledDb) return;
    lastPersistedDbRef.current = pooledDb;
    persistPooledDbSnapshot(pooledDb);
  }, [pooledDb]);

  // Keep raw source binary storage synchronized with Active Crew Boards, Scheduled Crew Boards, and Bulletins
  useEffect(() => {
    if (!hasHydratedIdbRef.current || isLoading) return;
    const activeKeys = new Set<string>();
    pooledDb.files.hoboken.forEach((f) =>
      activeKeys.add(makeRawFileKey('crewboard', f.id, 'hoboken'))
    );
    pooledDb.files.newark.forEach((f) =>
      activeKeys.add(makeRawFileKey('crewboard', f.id, 'newark'))
    );
    scheduledCrewBoards.hoboken.forEach((f) =>
      activeKeys.add(makeRawFileKey('scheduled_crewboard', f.id, 'hoboken'))
    );
    scheduledCrewBoards.newark.forEach((f) =>
      activeKeys.add(makeRawFileKey('scheduled_crewboard', f.id, 'newark'))
    );
    pooledDb.bulletins.forEach((b) =>
      activeKeys.add(makeRawFileKey('bulletin', b.id))
    );
    void pruneRawSourceFilesByCategories(
      ['crewboard', 'scheduled_crewboard', 'bulletin'],
      activeKeys
    );
  }, [isLoading, pooledDb.files, scheduledCrewBoards, pooledDb.bulletins]);

  useEffect(() => {
    try {
      if (pinnedMyJobId) {
        localStorage.setItem(PINNED_MY_JOB_KEY, JSON.stringify(pinnedMyJobId));
      } else {
        localStorage.removeItem(PINNED_MY_JOB_KEY);
      }
    } catch {
      // Ignore
    }
  }, [pinnedMyJobId]);

  useEffect(() => {
    try {
      if (inactiveBulletins.length > 0) {
        localStorage.setItem(INACTIVE_BULLETINS_KEY, JSON.stringify(inactiveBulletins));
      } else {
        localStorage.removeItem(INACTIVE_BULLETINS_KEY);
      }
    } catch {
      // Ignore
    }
  }, [inactiveBulletins]);

  useEffect(() => {
    try {
      if (
        scheduledCrewBoards.hoboken.length > 0 ||
        scheduledCrewBoards.newark.length > 0
      ) {
        localStorage.setItem(SCHEDULED_CREWBOARDS_KEY, JSON.stringify(scheduledCrewBoards));
      } else {
        localStorage.removeItem(SCHEDULED_CREWBOARDS_KEY);
      }
    } catch {
      // Ignore
    }
  }, [scheduledCrewBoards]);

  useEffect(() => {
    try {
      if (
        inactiveCrewBoards.hoboken.length > 0 ||
        inactiveCrewBoards.newark.length > 0
      ) {
        localStorage.setItem(INACTIVE_CREWBOARDS_KEY, JSON.stringify(inactiveCrewBoards));
      } else {
        localStorage.removeItem(INACTIVE_CREWBOARDS_KEY);
      }
    } catch {
      // Ignore
    }
  }, [inactiveCrewBoards]);

  useEffect(() => {
    try {
      if (selectedJobByDivision.hoboken) {
        localStorage.setItem(VIEWED_JOB_KEYS.hoboken, JSON.stringify(selectedJobByDivision.hoboken));
      } else {
        localStorage.removeItem(VIEWED_JOB_KEYS.hoboken);
      }
      if (selectedJobByDivision.newark) {
        localStorage.setItem(VIEWED_JOB_KEYS.newark, JSON.stringify(selectedJobByDivision.newark));
      } else {
        localStorage.removeItem(VIEWED_JOB_KEYS.newark);
      }
    } catch {
      // Ignore
    }
  }, [selectedJobByDivision]);

  const nowDate = useMemo(() => new Date(nowMinute * 60000), [nowMinute]);
  const todayIso = useMemo(() => getLocalTodayIso(nowDate), [nowDate]);

  // Migrate any legacy non-active Crew Boards (older or future-dated) out of pooledDb.files
  // so pooledDb.files holds strictly the single Active Crew Board per division.
  useEffect(() => {
    if (!hasHydratedIdbRef.current || isLoading) return;

    const divisions: DivisionId[] = ['hoboken', 'newark'];
    const olderDemotions: Record<DivisionId, InactiveCrewBoardEntry[]> = {
      hoboken: [],
      newark: [],
    };
    const futureFilesToMove: Array<{ division: DivisionId; file: CrewBoardFileEntry }> = [];
    let hasImmediateOlder = false;

    for (const div of divisions) {
      const divFiles = pooledDb.files[div];
      if (divFiles.length === 0) continue;
      const activeFile = pickActiveFileForDate(divFiles, todayIso);
      const activeEffectiveDisplay = activeFile?.effectiveDate || null;

      for (const f of divFiles) {
        if (activeFile && f.id === activeFile.id) continue;
        if (f.effectiveIsoDate && f.effectiveIsoDate > todayIso) {
          futureFilesToMove.push({ division: div, file: f });
        } else {
          hasImmediateOlder = true;
          olderDemotions[div].push(toInactiveCrewBoardEntry(f, activeEffectiveDisplay));
        }
      }
    }

    if (hasImmediateOlder) {
      mutationSeqRef.current += 1;
      setPooledDb((prev) => {
        const nextFiles: Record<DivisionId, CrewBoardFileEntry[]> = {
          hoboken: prev.files.hoboken.filter((f) => {
            const activeHob = pickActiveFileForDate(prev.files.hoboken, todayIso);
            return (
              (activeHob && f.id === activeHob.id) ||
              Boolean(f.effectiveIsoDate && f.effectiveIsoDate > todayIso)
            );
          }),
          newark: prev.files.newark.filter((f) => {
            const activeNwk = pickActiveFileForDate(prev.files.newark, todayIso);
            return (
              (activeNwk && f.id === activeNwk.id) ||
              Boolean(f.effectiveIsoDate && f.effectiveIsoDate > todayIso)
            );
          }),
        };
        const next = { ...prev, schemaVersion: CREWBOARD_SCHEMA_VERSION, files: nextFiles };
        pooledDbRef.current = next;
        return next;
      });
      setInactiveCrewBoards((prev) => ({
        hoboken: olderDemotions.hoboken.reduce(
          (acc, item) => upsertInactiveCrewBoardList(acc, item),
          prev.hoboken
        ),
        newark: olderDemotions.newark.reduce(
          (acc, item) => upsertInactiveCrewBoardList(acc, item),
          prev.newark
        ),
      }));
    }

    for (const { division, file } of futureFilesToMove) {
      if (migratingFutureIdsRef.current.has(file.id)) continue;
      migratingFutureIdsRef.current.add(file.id);
      void (async () => {
        try {
          const rawRec = await getRawSourceFile(makeRawFileKey('crewboard', file.id, division));
          if (rawRec) {
            await saveRawSourceFile({
              category: 'scheduled_crewboard',
              division,
              entryId: file.id,
              file: storedRecordToFile(rawRec),
              bytes: rawRec.data,
            });
          }
          const scheduledEntry: ScheduledCrewBoardEntry = {
            id: file.id,
            division,
            sourceFile: getBaseFileName(file.sourceFile) || file.sourceFile,
            effectiveDate: file.effectiveDate || isoDateToUs(file.effectiveIsoDate!),
            effectiveIsoDate: file.effectiveIsoDate!,
            totalPages: file.totalPages || 0,
            jobCount: file.jobs.length,
            uploadedAt: file.uploadedAt || new Date().toISOString(),
          };
          setScheduledCrewBoards((prev) => {
            const next = {
              ...prev,
              [division]: upsertScheduledCrewBoardList(prev[division], scheduledEntry),
            };
            scheduledCrewBoardsRef.current = next;
            return next;
          });
          mutationSeqRef.current += 1;
          setPooledDb((prev) => {
            const next = {
              ...prev,
              schemaVersion: CREWBOARD_SCHEMA_VERSION,
              files: {
                ...prev.files,
                [division]: prev.files[division].filter((f) => f.id !== file.id),
              },
            };
            pooledDbRef.current = next;
            return next;
          });
        } finally {
          migratingFutureIdsRef.current.delete(file.id);
        }
      })();
    }
  }, [isLoading, pooledDb.files, todayIso]);

  // Automatically remove any Bulletins whose date is no longer in effect and mark them Inactive
  useEffect(() => {
    if (!hasHydratedIdbRef.current || pooledDb.bulletins.length === 0) return;
    const newlyInactive: InactiveBulletinEntry[] = [];
    for (const b of pooledDb.bulletins) {
      const details = getBulletinInactiveDetails(b, pooledDb.files, todayIso);
      if (details) {
        newlyInactive.push(
          toInactiveBulletinEntry(b, details.reason, details.supersedingCrewBoardIsoDate)
        );
      }
    }
    const pruned = pruneExpiredBulletins(pooledDb.bulletins, pooledDb.files, todayIso);
    if (pruned.length !== pooledDb.bulletins.length) {
      mutationSeqRef.current += 1;
      setPooledDb((prev) => ({
        ...prev,
        bulletins: pruneExpiredBulletins(prev.bulletins, prev.files, todayIso),
      }));
      if (newlyInactive.length > 0) {
        setInactiveBulletins((prev) =>
          newlyInactive.reduce((acc, item) => upsertInactiveBulletinList(acc, item), prev)
        );
      }
    }
  }, [pooledDb.bulletins, pooledDb.files, todayIso]);

  // Bulletins sorted highest-first for UI display (highest number = highest precedence)
  const bulletins = useMemo(
    () => [...pooledDb.bulletins].sort((a, b) => compareBulletinsAscending(b, a)),
    [pooledDb.bulletins]
  );

  // Effective single pooled Crew Board database (active file per division + currently active Bulletins)
  const pooledJobs = useMemo(
    () =>
      computeEffectivePooledJobsFromFiles(pooledDb.files, pooledDb.bulletins, {
        now: nowDate,
      }),
    [pooledDb.files, pooledDb.bulletins, nowDate]
  );

  const jobForDateCache = useMemo(
    () =>
      new Map<
        string,
        { list: CrewJob[]; byId: Map<string, CrewJob>; bySymRole: Map<string, CrewJob> }
      >(),
    [pooledDb.files, pooledDb.bulletins, nowDate]
  );

  const getDateJobsCacheEntry = useCallback(
    (isoDate: string) => {
      let entry = jobForDateCache.get(isoDate);
      if (!entry) {
        const effectiveList = computeEffectivePooledJobsFromFiles(
          pooledDb.files,
          pooledDb.bulletins,
          {
            targetIsoDate: isoDate,
            now: nowDate,
          }
        );
        const byId = new Map<string, CrewJob>();
        const bySymRole = new Map<string, CrewJob>();
        for (const j of effectiveList) {
          byId.set(j.id, j);
          bySymRole.set(makeSymbolRoleKey(j.symbol, j.role), j);
        }
        entry = { list: effectiveList, byId, bySymRole };
        jobForDateCache.set(isoDate, entry);
      }
      return entry;
    },
    [pooledDb.files, pooledDb.bulletins, nowDate, jobForDateCache]
  );

  const getJobsForDate = useCallback(
    (isoDate: string): CrewJob[] => {
      const hasMultiDatedFiles =
        pooledDb.files.hoboken.length > 1 || pooledDb.files.newark.length > 1;
      if (!hasMultiDatedFiles && pooledDb.bulletins.length === 0) return pooledJobs;
      if (isoDate === todayIso) return pooledJobs;
      return getDateJobsCacheEntry(isoDate).list;
    },
    [pooledDb.files, pooledDb.bulletins, pooledJobs, todayIso, getDateJobsCacheEntry]
  );

  // Resolve any specific job on a target calendar date (activates scheduled Crew Board files & Bulletins on their effective date)
  const getJobForDate = useCallback(
    (job: CrewJob, isoDate: string): CrewJob => {
      const hasMultiDatedFiles =
        pooledDb.files.hoboken.length > 1 || pooledDb.files.newark.length > 1;
      if (!hasMultiDatedFiles && pooledDb.bulletins.length === 0) return job;

      const entry = getDateJobsCacheEntry(isoDate);

      return (
        entry.byId.get(job.id) ||
        entry.bySymRole.get(makeSymbolRoleKey(job.symbol, job.role)) ||
        job
      );
    },
    [pooledDb.files, pooledDb.bulletins, getDateJobsCacheEntry]
  );

  // Derived per-source views for the two Crew Board sources (each holding up to 2 effective-dated files)
  const sources = useMemo<Record<DivisionId, CrewBoardSourceState>>(() => {
    const activeHobFile = pickActiveFileForDate(pooledDb.files.hoboken, todayIso);
    const activeNwkFile = pickActiveFileForDate(pooledDb.files.newark, todayIso);
    return {
      hoboken: {
        jobs: pooledJobs.filter((j) => getJobSource(j) === 'hoboken'),
        meta: fileToMeta(activeHobFile, 'hoboken'),
        files: pooledDb.files.hoboken,
        activeFileId: activeHobFile?.id || null,
      },
      newark: {
        jobs: pooledJobs.filter((j) => getJobSource(j) === 'newark'),
        meta: fileToMeta(activeNwkFile, 'newark'),
        files: pooledDb.files.newark,
        activeFileId: activeNwkFile?.id || null,
      },
    };
  }, [pooledJobs, pooledDb.files, todayIso]);

  // Active division's slice of the effective pooled database
  const divisionJobs = sources[activeDivision].jobs;
  const divisionMeta = sources[activeDivision].meta;

  const pinnedMyJob = useMemo(
    () => (pinnedMyJobId ? pooledJobs.find((j) => j.id === pinnedMyJobId) || null : null),
    [pooledJobs, pinnedMyJobId]
  );

  const selectedJobId = selectedJobByDivision[activeDivision];

  const activeJob = useMemo(() => {
    const exact =
      divisionJobs.find((j) => j.id === selectedJobId) ||
      pooledJobs.find((j) => j.id === selectedJobId);
    if (exact) return exact;
    if (pinnedMyJob) {
      return pinnedMyJob;
    }
    return divisionJobs[0] || pooledJobs[0] || null;
  }, [divisionJobs, pooledJobs, selectedJobId, pinnedMyJob]);

  // Keep pinned and selected job IDs consistent after file/bulletin removals or replacements
  useEffect(() => {
    if (!hasHydratedIdbRef.current) return;
    if (pinnedMyJobId && !pooledJobs.some((j) => j.id === pinnedMyJobId)) {
      setPinnedMyJobId(null);
    }
    setSelectedJobByDivision((prev) => {
      const nextHob = sources.hoboken.jobs.some((j) => j.id === prev.hoboken)
        ? prev.hoboken
        : sources.hoboken.jobs[0]?.id || '';
      const nextNwk = sources.newark.jobs.some((j) => j.id === prev.newark)
        ? prev.newark
        : sources.newark.jobs[0]?.id || '';
      if (nextHob === prev.hoboken && nextNwk === prev.newark) return prev;
      return { hoboken: nextHob, newark: nextNwk };
    });
  }, [pooledJobs, sources.hoboken.jobs, sources.newark.jobs, pinnedMyJobId]);

  const setSelectedJobId = useCallback(
    (id: string, targetDivision?: DivisionId) => {
      const div = targetDivision || activeDivision;
      setSelectedJobByDivision((prev) => ({ ...prev, [div]: id }));
    },
    [activeDivision]
  );

  // Only one job can be pinned as My Job across the pooled database
  const togglePinMyJob = useCallback((id: string) => {
    setPinnedMyJobId((prev) => (prev === id ? null : id));
  }, []);

  const importSourceJobs = useCallback(
    (
      source: DivisionId,
      incoming: CrewJob[],
      _mode: 'merge' | 'replace',
      newMeta?: Partial<CrewBoardMeta>,
      options?: { replaceFileId?: string; fileId?: string }
    ): ImportCrewBoardResult => {
      const nowIso = new Date().toISOString();
      const sourceFile =
        getBaseFileName(newMeta?.sourceFile) || `${DIVISIONS[source].shortLabel} Crew Board`;
      const resolvedEff = newMeta?.effectiveDate
        ? resolveEffectiveDate('', newMeta.effectiveDate) || newMeta.effectiveDate
        : resolveEffectiveDate(sourceFile, '');
      const effectiveIsoDate = effectiveDateToIso(resolvedEff);
      const effectiveDate = effectiveIsoDate ? isoDateToUs(effectiveIsoDate) : resolvedEff;
      const entryId =
        options?.fileId ||
        `cb_${source}_${effectiveIsoDate || 'undated'}_${Date.now()}`;

      const currentDb = pooledDbRef.current;
      const refToday = getLocalTodayIso();
      const currentActive = pickActiveFileForDate(currentDb.files[source], refToday);
      const activeForComparison =
        currentActive && currentActive.id !== options?.replaceFileId ? currentActive : null;

      const classification = classifyDatedFileUpload(
        effectiveIsoDate,
        activeForComparison,
        refToday
      );

      if (classification.outcome === 'scheduled' && effectiveIsoDate) {
        const scheduledEntry: ScheduledCrewBoardEntry = {
          id: entryId,
          division: source,
          sourceFile,
          effectiveDate: effectiveDate || isoDateToUs(effectiveIsoDate),
          effectiveIsoDate,
          totalPages: newMeta?.totalPages || 0,
          jobCount: incoming.length,
          uploadedAt: nowIso,
        };
        const nextScheduled: Record<DivisionId, ScheduledCrewBoardEntry[]> = {
          ...scheduledCrewBoardsRef.current,
          [source]: upsertScheduledCrewBoardList(
            scheduledCrewBoardsRef.current[source],
            scheduledEntry,
            options?.replaceFileId
          ),
        };
        scheduledCrewBoardsRef.current = nextScheduled;
        setScheduledCrewBoards(nextScheduled);
        return {
          outcome: 'scheduled',
          id: entryId,
          effectiveDate: scheduledEntry.effectiveDate,
          effectiveIsoDate,
        };
      }

      if (classification.outcome === 'inactive') {
        const inactiveEntry = toInactiveCrewBoardEntry(
          {
            id: entryId,
            division: source,
            sourceFile,
            effectiveDate,
            effectiveIsoDate,
            totalPages: newMeta?.totalPages || 0,
            uploadedAt: nowIso,
          },
          classification.supersedingEffectiveDate
        );
        setInactiveCrewBoards((prev) => ({
          ...prev,
          [source]: upsertInactiveCrewBoardList(prev[source], inactiveEntry),
        }));
        return {
          outcome: 'inactive',
          id: entryId,
          effectiveDate,
          effectiveIsoDate,
          supersedingEffectiveDate: classification.supersedingEffectiveDate,
        };
      }

      const tagged = tagJobsWithDivision(incoming, source).map((j) => ({
        ...j,
        effectiveDate: effectiveDate || j.effectiveDate,
        updatedAt: nowIso,
      }));

      const entry: CrewBoardFileEntry = normalizeCrewBoardFileEntry(
        {
          id: entryId,
          division: source,
          sourceFile,
          effectiveDate,
          effectiveIsoDate,
          totalPages: newMeta?.totalPages || 0,
          jobs: tagged,
          uploadedAt: nowIso,
        },
        source
      );

      const supersededFiles = currentDb.files[source].filter((f) => {
        if (options?.replaceFileId && f.id === options.replaceFileId) return false;
        if (f.id === entry.id) return false;
        if (entry.effectiveIsoDate && f.effectiveIsoDate === entry.effectiveIsoDate) return false;
        return !f.effectiveIsoDate || f.effectiveIsoDate <= refToday;
      });

      mutationSeqRef.current += 1;
      hasHydratedIdbRef.current = true;
      const syncNextDb: PooledCrewBoardDatabase = {
        ...currentDb,
        schemaVersion: CREWBOARD_SCHEMA_VERSION,
        files: {
          ...currentDb.files,
          [source]: [entry],
        },
      };
      pooledDbRef.current = syncNextDb;

      setPooledDb((prev) => {
        const next: PooledCrewBoardDatabase = {
          ...prev,
          schemaVersion: CREWBOARD_SCHEMA_VERSION,
          files: {
            ...prev.files,
            [source]: [entry],
          },
        };
        pooledDbRef.current = next;
        return next;
      });

      if (supersededFiles.length > 0) {
        setInactiveCrewBoards((prev) => ({
          ...prev,
          [source]: supersededFiles.reduce(
            (acc, f) =>
              upsertInactiveCrewBoardList(
                acc,
                toInactiveCrewBoardEntry(f, effectiveDate || null)
              ),
            prev[source]
          ),
        }));
      }

      const filteredScheduled = scheduledCrewBoardsRef.current[source].filter(
        (f) =>
          f.id !== entry.id &&
          !(entry.effectiveIsoDate && f.effectiveIsoDate === entry.effectiveIsoDate) &&
          f.sourceFile.toLowerCase() !== entry.sourceFile.toLowerCase()
      );
      if (filteredScheduled.length !== scheduledCrewBoardsRef.current[source].length) {
        const nextSched = {
          ...scheduledCrewBoardsRef.current,
          [source]: filteredScheduled,
        };
        scheduledCrewBoardsRef.current = nextSched;
        setScheduledCrewBoards(nextSched);
      }

      setInactiveCrewBoards((prev) => {
        const filtered = prev[source].filter(
          (f) =>
            !(entry.effectiveIsoDate && f.effectiveIsoDate === entry.effectiveIsoDate) &&
            f.sourceFile.toLowerCase() !== entry.sourceFile.toLowerCase()
        );
        return filtered.length === prev[source].length
          ? prev
          : { ...prev, [source]: filtered };
      });

      if (tagged.length > 0) {
        setSelectedJobByDivision((prev) => ({
          ...prev,
          [source]: prev[source] || tagged[0].id,
        }));
      }

      return {
        outcome: 'active',
        id: entryId,
        effectiveDate,
        effectiveIsoDate,
      };
    },
    []
  );

  // Automatically promote any Scheduled Crew Board whose effective date has arrived
  useEffect(() => {
    if (!hasHydratedIdbRef.current || isLoading) return;
    const divisions: DivisionId[] = ['hoboken', 'newark'];
    for (const div of divisions) {
      const due = scheduledCrewBoards[div]
        .filter((f) => f.effectiveIsoDate <= todayIso)
        .sort(compareDatedFilesAscending);
      for (const scheduled of due) {
        if (promotingScheduledIdsRef.current.has(scheduled.id)) continue;
        promotingScheduledIdsRef.current.add(scheduled.id);
        const seqAtStart = mutationSeqRef.current;
        const isStillScheduled = () =>
          mutationSeqRef.current === seqAtStart &&
          scheduledCrewBoardsRef.current[div].some((f) => f.id === scheduled.id);
        void (async () => {
          try {
            const record = await getRawSourceFile(
              makeRawFileKey('scheduled_crewboard', scheduled.id, div)
            );
            if (!isStillScheduled()) return;
            if (!record || !storedRecordHasBytes(record)) {
              setScheduledCrewBoards((prev) => ({
                ...prev,
                [div]: prev[div].filter((f) => f.id !== scheduled.id),
              }));
              return;
            }
            const file = storedRecordToFile(record);
            const extracted = await extractUploadedCrewBoardFile(file);
            if (!isStillScheduled()) return;
            if (extracted.jobs.length > 0) {
              const res = importSourceJobs(
                div,
                extracted.jobs,
                'merge',
                {
                  effectiveDate: extracted.effectiveDate || scheduled.effectiveDate,
                  division: DIVISIONS[div].label,
                  sourceFile: scheduled.sourceFile,
                  totalPages: extracted.totalPages || scheduled.totalPages,
                },
                { fileId: scheduled.id }
              );
              if (res.outcome === 'active') {
                await saveRawSourceFile({
                  category: 'crewboard',
                  division: div,
                  entryId: res.id,
                  file,
                  bytes: record.data,
                });
              }
            }
            await deleteRawSourceFile(
              makeRawFileKey('scheduled_crewboard', scheduled.id, div)
            );
            setScheduledCrewBoards((prev) => ({
              ...prev,
              [div]: prev[div].filter((f) => f.id !== scheduled.id),
            }));
          } finally {
            promotingScheduledIdsRef.current.delete(scheduled.id);
          }
        })();
      }
    }
  }, [isLoading, scheduledCrewBoards, todayIso, importSourceJobs]);

  const removeSourceFile = useCallback((source: DivisionId, fileId: string) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setIsLoading(false);
    void deleteRawSourceFile(makeRawFileKey('crewboard', fileId, source));
    const current = pooledDbRef.current;
    const remainingSourceFiles = current.files[source].filter((f) => f.id !== fileId);
    const divisionNowEmpty = remainingSourceFiles.length === 0;
    const nextDb: PooledCrewBoardDatabase = {
      ...current,
      schemaVersion: CREWBOARD_SCHEMA_VERSION,
      files: {
        ...current.files,
        [source]: remainingSourceFiles,
      },
    };
    pooledDbRef.current = nextDb;
    lastPersistedDbRef.current = nextDb;
    persistPooledDbSnapshot(nextDb);
    setPooledDb(nextDb);
    if (divisionNowEmpty) {
      setSelectedJobByDivision((prev) => ({
        ...prev,
        [source]: '',
      }));
      setPinnedMyJobId((prev) => {
        if (!prev) return null;
        const belongsToSource =
          source === 'hoboken' ? !prev.startsWith('newark__') : prev.startsWith('newark__');
        return belongsToSource ? null : prev;
      });
    }
  }, []);

  const removeScheduledSourceFile = useCallback((source: DivisionId, fileId: string) => {
    mutationSeqRef.current += 1;
    void deleteRawSourceFile(makeRawFileKey('scheduled_crewboard', fileId, source));
    const next = {
      ...scheduledCrewBoardsRef.current,
      [source]: scheduledCrewBoardsRef.current[source].filter((f) => f.id !== fileId),
    };
    scheduledCrewBoardsRef.current = next;
    setScheduledCrewBoards(next);
  }, []);

  const removeInactiveSourceFile = useCallback((source: DivisionId, fileId: string) => {
    setInactiveCrewBoards((prev) => ({
      ...prev,
      [source]: prev[source].filter((f) => f.id !== fileId),
    }));
  }, []);

  const isBulletinOutOfEffect = useCallback(
    (entry: Omit<CrewBulletinEntry, 'id' | 'uploadedAt'>): boolean => {
      const normalized = normalizeBulletinEntry({
        ...entry,
        id: '',
        uploadedAt: new Date().toISOString(),
      });
      return isBulletinExpiredForCrewBoard(normalized, pooledDb.files, todayIso);
    },
    [pooledDb.files, todayIso]
  );

  const mergeBulletin = useCallback(
    (
      entry: Omit<CrewBulletinEntry, 'id' | 'uploadedAt'>,
      options?: { replaceBulletinId?: string }
    ): {
      outcome: MergeBulletinOutcome;
      bulletinId?: string;
      inactiveEntry?: InactiveBulletinEntry;
    } => {
      const currentDb = pooledDbRef.current;
      const now = new Date().toISOString();
      const draft: CrewBulletinEntry = normalizeBulletinEntry({
        ...entry,
        id: '',
        uploadedAt: now,
      });
      const id = buildBulletinId(draft);
      const normalizedEntry: CrewBulletinEntry = {
        ...draft,
        id,
      };
      const inactiveDetails = getBulletinInactiveDetails(
        normalizedEntry,
        currentDb.files,
        todayIso
      );
      if (inactiveDetails) {
        const inactiveEntry = toInactiveBulletinEntry(
          normalizedEntry,
          inactiveDetails.reason,
          inactiveDetails.supersedingCrewBoardIsoDate
        );
        setInactiveBulletins((prev) => upsertInactiveBulletinList(prev, inactiveEntry));
        return { outcome: 'expired', bulletinId: inactiveEntry.id, inactiveEntry };
      }

      const checkResult = applyBulletinMerge(
        currentDb.bulletins,
        currentDb.files,
        entry,
        todayIso,
        options
      );
      if (checkResult.outcome === 'expired' || checkResult.outcome === 'superseded') {
        return { outcome: checkResult.outcome };
      }

      mutationSeqRef.current += 1;
      hasHydratedIdbRef.current = true;
      setPooledDb((prev) => {
        const applied = applyBulletinMerge(prev.bulletins, prev.files, entry, todayIso, options);
        if (applied.outcome !== 'merged') {
          return prev;
        }
        const next: PooledCrewBoardDatabase = {
          ...prev,
          schemaVersion: CREWBOARD_SCHEMA_VERSION,
          bulletins: applied.bulletins,
        };
        pooledDbRef.current = next;
        return next;
      });
      setInactiveBulletins((prev) => {
        const filtered = prev.filter((b) => !isSameBulletinWeek(b, normalizedEntry));
        return filtered.length === prev.length ? prev : filtered;
      });

      return { outcome: 'merged', bulletinId: checkResult.bulletinId };
    },
    [todayIso]
  );

  const removeBulletin = useCallback((bulletinId: string) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setIsLoading(false);
    void deleteRawSourceFile(makeRawFileKey('bulletin', bulletinId));
    const current = pooledDbRef.current;
    const nextDb: PooledCrewBoardDatabase = {
      ...current,
      schemaVersion: CREWBOARD_SCHEMA_VERSION,
      bulletins: current.bulletins.filter((b) => b.id !== bulletinId),
    };
    pooledDbRef.current = nextDb;
    lastPersistedDbRef.current = nextDb;
    persistPooledDbSnapshot(nextDb);
    setPooledDb(nextDb);
  }, []);

  const markBulletinFilenameIfInactive = useCallback(
    (fileName: string): InactiveBulletinEntry | null => {
      const currentDb = pooledDbRef.current;
      const fromFilename = resolveBulletinEffectiveFromFilename(fileName);
      const parsedCode = fromFilename.parsedCode || parseBulletinCode(fileName);
      const expiresIsoDate = extractBulletinExpirationIso(fileName);
      const isRevised = isRevisedBulletinFilename(fileName);

      const activeBoardDates = (['hoboken', 'newark'] as DivisionId[])
        .map((div) => pickActiveFileForDate(currentDb.files[div] || [], todayIso))
        .filter(
          (f): f is CrewBoardFileEntry =>
            Boolean(f && f.effectiveIsoDate && f.effectiveIsoDate <= todayIso)
        )
        .map((f) => f.effectiveIsoDate!)
        .sort();

      const minActiveBoardIso = activeBoardDates[0] || null;
      const isExpiredByEnd = Boolean(expiresIsoDate && todayIso > expiresIsoDate);
      const isBeforeBoard = Boolean(
        fromFilename.effectiveIsoDate &&
          minActiveBoardIso &&
          fromFilename.effectiveIsoDate < minActiveBoardIso
      );

      if (!isExpiredByEnd && !isBeforeBoard) {
        return null;
      }

      const inactiveEntry = toInactiveBulletinEntry(
        {
          id: '',
          bulletinCode: parsedCode?.code ?? null,
          bulletinNumber: parsedCode?.sortNumber ?? null,
          isRevised,
          sourceFile: fileName,
          effectiveDate: fromFilename.effectiveDate || '',
          effectiveIsoDate: fromFilename.effectiveIsoDate,
          expiresDate: expiresIsoDate ? isoDateToUs(expiresIsoDate) : null,
          expiresIsoDate,
          divisionHint: null,
          uploadedAt: new Date().toISOString(),
        },
        isBeforeBoard ? 'before_active_crew_board' : 'expired',
        isBeforeBoard ? minActiveBoardIso : null
      );

      setInactiveBulletins((prev) => upsertInactiveBulletinList(prev, inactiveEntry));
      return inactiveEntry;
    },
    [todayIso]
  );

  const removeInactiveBulletin = useCallback((bulletinId: string) => {
    setInactiveBulletins((prev) => prev.filter((b) => b.id !== bulletinId));
  }, []);

  const clearAllBulletins = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setIsLoading(false);
    void deleteRawSourceFilesByPrefix('bulletin:');
    const current = pooledDbRef.current;
    const nextDb: PooledCrewBoardDatabase = {
      ...current,
      schemaVersion: CREWBOARD_SCHEMA_VERSION,
      bulletins: [],
    };
    pooledDbRef.current = nextDb;
    lastPersistedDbRef.current = nextDb;
    persistPooledDbSnapshot(nextDb);
    setPooledDb(nextDb);
    setInactiveBulletins([]);
  }, []);

  const reprocessAllEntries = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    const refToday = getLocalTodayIso();
    const newlyInactive: InactiveBulletinEntry[] = [];
    setPooledDb((prev) => {
      const hobNorm = prev.files.hoboken.map((f) => normalizeCrewBoardFileEntry(f, 'hoboken'));
      const nwkNorm = prev.files.newark.map((f) => normalizeCrewBoardFileEntry(f, 'newark'));
      const activeHob = pickActiveFileForDate(hobNorm, refToday);
      const activeNwk = pickActiveFileForDate(nwkNorm, refToday);
      const files: Record<DivisionId, CrewBoardFileEntry[]> = {
        hoboken: activeHob ? [activeHob] : [],
        newark: activeNwk ? [activeNwk] : [],
      };
      const normalizedBulletins = prev.bulletins.map((b) => normalizeBulletinEntry(b));
      for (const b of normalizedBulletins) {
        const details = getBulletinInactiveDetails(b, files, refToday);
        if (details) {
          newlyInactive.push(
            toInactiveBulletinEntry(b, details.reason, details.supersedingCrewBoardIsoDate)
          );
        }
      }
      const next = {
        schemaVersion: CREWBOARD_SCHEMA_VERSION,
        files,
        bulletins: pruneExpiredBulletins(normalizedBulletins, files, refToday),
      };
      pooledDbRef.current = next;
      return next;
    });
    if (newlyInactive.length > 0) {
      setInactiveBulletins((prev) =>
        newlyInactive.reduce((acc, item) => upsertInactiveBulletinList(acc, item), prev)
      );
    }
  }, []);

  const clearSource = useCallback((source: DivisionId) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setIsLoading(false);
    void deleteRawSourceFilesByPrefix(`crewboard:${source}:`);
    void deleteRawSourceFilesByPrefix(`scheduled_crewboard:${source}:`);
    const current = pooledDbRef.current;
    const nextDb: PooledCrewBoardDatabase = {
      ...current,
      schemaVersion: CREWBOARD_SCHEMA_VERSION,
      files: {
        ...current.files,
        [source]: [],
      },
    };
    pooledDbRef.current = nextDb;
    lastPersistedDbRef.current = nextDb;
    persistPooledDbSnapshot(nextDb);
    setPooledDb(nextDb);
    const nextSched = {
      ...scheduledCrewBoardsRef.current,
      [source]: [],
    };
    scheduledCrewBoardsRef.current = nextSched;
    setScheduledCrewBoards(nextSched);
    setInactiveCrewBoards((prev) => ({
      ...prev,
      [source]: [],
    }));
    setSelectedJobByDivision((prev) => ({
      ...prev,
      [source]: '',
    }));
    setPinnedMyJobId((prev) => {
      if (!prev) return null;
      const belongsToSource =
        source === 'hoboken' ? !prev.startsWith('newark__') : prev.startsWith('newark__');
      return belongsToSource ? null : prev;
    });
  }, []);

  const clearAllSources = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setIsLoading(false);
    lastPersistedDbRef.current = EMPTY_POOLED_DB;
    persistPooledDbSnapshot(EMPTY_POOLED_DB);
    void deleteRawSourceFilesByPrefix('crewboard:');
    void deleteRawSourceFilesByPrefix('scheduled_crewboard:');
    void deleteRawSourceFilesByPrefix('bulletin:');
    pooledDbRef.current = EMPTY_POOLED_DB;
    setPooledDb(EMPTY_POOLED_DB);
    scheduledCrewBoardsRef.current = { ...EMPTY_SCHEDULED_CREWBOARDS };
    setScheduledCrewBoards({ ...EMPTY_SCHEDULED_CREWBOARDS });
    setInactiveCrewBoards({ ...EMPTY_INACTIVE_CREWBOARDS });
    setInactiveBulletins([]);
    setSelectedJobByDivision({ hoboken: '', newark: '' });
    setPinnedMyJobId(null);
  }, []);

  const resetSource = useCallback((source: DivisionId) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    const reqSeq = mutationSeqRef.current;
    setIsLoading(true);
    void loadDefaultCrewBoardDatabase()
      .then((defaultDb) => {
        if (mutationSeqRef.current !== reqSeq) return;
        const baseFiles = defaultDb.files[source];
        setPooledDb((prev) => ({
          ...prev,
          files: {
            ...prev.files,
            [source]: baseFiles,
          },
        }));
        setSelectedJobByDivision((prev) => ({
          ...prev,
          [source]: baseFiles[0]?.jobs[0]?.id || '',
        }));
        setPinnedMyJobId((prev) => {
          if (!prev) return null;
          const belongsToSource =
            source === 'hoboken' ? !prev.startsWith('newark__') : prev.startsWith('newark__');
          return belongsToSource ? null : prev;
        });
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  const resetAllSources = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    const reqSeq = mutationSeqRef.current;
    setIsLoading(true);
    void loadDefaultCrewBoardDatabase()
      .then((defaultDb) => {
        if (mutationSeqRef.current !== reqSeq) return;
        lastPersistedDbRef.current = defaultDb;
        persistPooledDbSnapshot(defaultDb);
        setPooledDb(defaultDb);
        setPinnedMyJobId(null);
        setSelectedJobByDivision({
          hoboken: defaultDb.files.hoboken[0]?.jobs[0]?.id || '',
          newark: '',
        });
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  return {
    sources,
    scheduledCrewBoards,
    inactiveCrewBoards,
    bulletins,
    inactiveBulletins,
    pooledJobs,
    jobs: divisionJobs,
    meta: divisionMeta,
    activeJob,
    selectedJobId,
    pinnedMyJob,
    pinnedMyJobId,
    isLoading,
    todayIso,
    getJobForDate,
    getJobsForDate,
    setSelectedJobId,
    togglePinMyJob,
    importSourceJobs,
    removeSourceFile,
    removeScheduledSourceFile,
    removeInactiveSourceFile,
    isBulletinOutOfEffect,
    mergeBulletin,
    removeBulletin,
    markBulletinFilenameIfInactive,
    removeInactiveBulletin,
    clearAllBulletins,
    reprocessAllEntries,
    clearSource,
    clearAllSources,
    resetSource,
    resetAllSources,
  };
}
