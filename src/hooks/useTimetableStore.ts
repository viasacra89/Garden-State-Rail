import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DayCode,
  DIVISIONS,
  DivisionId,
  ImportDatedFileOutcome,
  InactiveTimetableEntry,
  ScheduledTimetableEntry,
  TimetableDataset,
  TimetableFileEntry,
  TimetableMeta,
  TrainLineGroup,
  TrainSchedule,
  TrainServiceType,
  YardFuelMove,
} from '../types/schedule';
import {
  hasValidDutyTime,
  isDrillOnlyAssignment,
  isNonTrainDirectiveToken,
  isProseYardInstruction,
  isSingleReportDirective,
  parseShiftDurationMinutesFromNotes,
  splitAssignmentTasks,
} from '../utils/scheduleResolver';
import { normalizeCrewRole } from '../utils/crewboardParser';
import {
  effectiveDateToIso,
  getBaseFileName,
  getLocalTodayIso,
  isoDateToUs,
  resolveEffectiveDate,
} from '../utils/effectiveDate';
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
  awaitPreloadedTimetable,
  clearPreloadedTimetable,
  getPreloadedTimetable,
} from '../utils/startupPreload';
import { extractUploadedTimetableFile } from '../utils/uploadedFileExtractor';
import { normalizeEquipmentMoveEndpoints } from '../utils/timetableParser';
import {
  extractTrainStationAffixes,
  getStationLabelForCode,
  isKnownStationAffix,
  sliceTrainByStationCodes,
  sliceTrainByTerminal,
  trimTrainToPassengerStations,
} from '../utils/stationStopSlice';
import {
  classifyDatedFileUpload,
  compareDatedFilesAscending,
  compareDatedFilesDescending,
  pickActiveFileForDate,
} from './useCrewBoardStore';

export const MAX_TIMETABLE_FILES_PER_DIVISION = 1;
export const MAX_INACTIVE_TIMETABLES_PER_DIVISION = 20;

export interface ImportTimetableResult {
  outcome: ImportDatedFileOutcome;
  id: string;
  effectiveDate: string;
  effectiveIsoDate: string | null;
  supersedingEffectiveDate?: string | null;
}

const LEGACY_STORAGE_KEY = 'njt_timetable_pooled_v2';
const IDB_STORAGE_KEY = 'njt_timetable_pooled_v3';
const EMPTY_FLAG_KEY = 'njt_timetable_empty_v3';
const TIMETABLE_PERSISTED_FLAG_KEY = 'njt_timetable_persisted_v3';
const TIMETABLE_CLEAN_RESET_KEY = 'njt_timetable_clean_reset_v1';
const SCHEDULED_TIMETABLES_KEY = 'njt_timetable_scheduled_v1';
const INACTIVE_TIMETABLES_KEY = 'njt_timetable_inactive_v1';
const TIMETABLE_SCHEMA_VERSION = 1;

const DEFAULT_TIMETABLE_META: TimetableMeta = {
  title: 'Employee Schedules',
  division: 'Hoboken & Newark Divisions',
  effectiveDate: '',
  sourceFile: '',
  totalPages: 0,
};

const HOBOKEN_LINE_GROUPS = new Set<TrainLineGroup>([
  'MORRISTOWN_GLADSTONE',
  'MONTCLAIR',
  'MAIN_BERGEN_ST',
  'PASCACK_VALLEY',
]);

export function getTrainDivision(train: TrainSchedule): DivisionId {
  if (train.division === 'hoboken' || train.division === 'newark') {
    return train.division;
  }
  return HOBOKEN_LINE_GROUPS.has(train.lineGroup) ? 'hoboken' : 'newark';
}

function getYardMoveDivision(move: YardFuelMove): DivisionId {
  if (move.division === 'hoboken' || move.division === 'newark') {
    return move.division;
  }
  return 'hoboken';
}

export interface DivisionTimetableMeta {
  effectiveDate: string;
  sourceFile: string;
  totalPages: number;
}

export interface TimetableSourceState {
  trains: TrainSchedule[];
  yardMoves: YardFuelMove[];
  meta: DivisionTimetableMeta;
  files: TimetableFileEntry[];
  activeFileId: string | null;
}

interface PersistedTimetableDatabase {
  schemaVersion?: number;
  files: Record<DivisionId, TimetableFileEntry[]>;
  meta: TimetableMeta;
}

interface LegacyPersistedTimetableState {
  schemaVersion?: number;
  files?: Record<DivisionId, TimetableFileEntry[]>;
  trains?: TrainSchedule[];
  yardMoves?: YardFuelMove[];
  meta?: TimetableMeta;
  divisionMeta?: Record<DivisionId, DivisionTimetableMeta>;
}

function tagTrainSource(train: TrainSchedule, forcedDivision?: DivisionId): TrainSchedule {
  const normalized = normalizeEquipmentMoveEndpoints(train);
  const division = forcedDivision || getTrainDivision(normalized);
  const rawId = normalized.id.replace(/^(hoboken|newark)__/, '');
  const scopedId = division === 'hoboken' ? rawId : `${division}__${rawId}`;
  return normalized.division === division && normalized.id === scopedId
    ? normalized
    : { ...normalized, division, id: scopedId };
}

function tagYardMoveSource(move: YardFuelMove, forcedDivision?: DivisionId): YardFuelMove {
  const division = forcedDivision || getYardMoveDivision(move);
  const rawId = move.id.replace(/^(hoboken|newark)__/, '');
  const scopedId = division === 'hoboken' ? rawId : `${division}__${rawId}`;
  return move.division === division && move.id === scopedId
    ? move
    : { ...move, division, id: scopedId };
}

function ensureUniqueById<T extends { id: string }>(items: T[]): T[] {
  const used = new Set<string>();
  let changed = false;
  const out = items.map((item) => {
    if (!used.has(item.id)) {
      used.add(item.id);
      return item;
    }
    changed = true;
    let suffix = 2;
    let candidate = `${item.id}__${suffix}`;
    while (used.has(candidate)) {
      suffix += 1;
      candidate = `${item.id}__${suffix}`;
    }
    used.add(candidate);
    return { ...item, id: candidate };
  });
  return changed ? out : items;
}

function normalizeTimetableFileEntry(
  entry: TimetableFileEntry,
  division: DivisionId
): TimetableFileEntry {
  const resolvedEff = entry.effectiveDate
    ? resolveEffectiveDate('', entry.effectiveDate) || entry.effectiveDate
    : resolveEffectiveDate(entry.sourceFile, '');
  const effectiveIsoDate =
    entry.effectiveIsoDate ||
    effectiveDateToIso(resolvedEff) ||
    effectiveDateToIso(entry.sourceFile);
  const effectiveDate = effectiveIsoDate ? isoDateToUs(effectiveIsoDate) : resolvedEff;

  return {
    ...entry,
    division,
    sourceFile: getBaseFileName(entry.sourceFile) || entry.sourceFile,
    effectiveDate,
    effectiveIsoDate,
    trains: ensureUniqueById((entry.trains || []).map((t) => tagTrainSource(t, division))),
    yardMoves: ensureUniqueById((entry.yardMoves || []).map((m) => tagYardMoveSource(m, division))),
  };
}

function safeReadTimetableStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toInactiveTimetableEntry(
  file: Pick<
    TimetableFileEntry,
    'id' | 'division' | 'sourceFile' | 'effectiveDate' | 'effectiveIsoDate' | 'totalPages' | 'uploadedAt'
  >,
  supersedingEffectiveDate?: string | null
): InactiveTimetableEntry {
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

function upsertInactiveTimetableList(
  existing: InactiveTimetableEntry[],
  incoming: InactiveTimetableEntry
): InactiveTimetableEntry[] {
  const filtered = existing.filter((f) => {
    if (f.id === incoming.id) return false;
    if (incoming.effectiveIsoDate && f.effectiveIsoDate === incoming.effectiveIsoDate) {
      return false;
    }
    return f.sourceFile.toLowerCase() !== incoming.sourceFile.toLowerCase();
  });
  return [incoming, ...filtered]
    .sort(compareDatedFilesDescending)
    .slice(0, MAX_INACTIVE_TIMETABLES_PER_DIVISION);
}

function upsertScheduledTimetableList(
  existing: ScheduledTimetableEntry[],
  incoming: ScheduledTimetableEntry,
  replaceFileId?: string
): ScheduledTimetableEntry[] {
  const filtered = existing.filter((f) => {
    if (replaceFileId && f.id === replaceFileId) return false;
    if (f.id === incoming.id) return false;
    if (f.effectiveIsoDate === incoming.effectiveIsoDate) return false;
    return f.sourceFile.toLowerCase() !== incoming.sourceFile.toLowerCase();
  });
  return [...filtered, incoming].sort(compareDatedFilesAscending);
}

const EMPTY_SCHEDULED_TIMETABLES: Record<DivisionId, ScheduledTimetableEntry[]> = {
  hoboken: [],
  newark: [],
};

const EMPTY_INACTIVE_TIMETABLES: Record<DivisionId, InactiveTimetableEntry[]> = {
  hoboken: [],
  newark: [],
};

function sanitizeScheduledTimetables(
  raw: unknown
): Record<DivisionId, ScheduledTimetableEntry[]> {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_SCHEDULED_TIMETABLES };
  const record = raw as Partial<Record<DivisionId, ScheduledTimetableEntry[]>>;
  const cleanDiv = (div: DivisionId): ScheduledTimetableEntry[] => {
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
        trainCount: typeof f.trainCount === 'number' ? f.trainCount : 0,
        yardMoveCount: typeof f.yardMoveCount === 'number' ? f.yardMoveCount : 0,
        uploadedAt: f.uploadedAt || '',
      }))
      .sort(compareDatedFilesAscending);
  };
  return {
    hoboken: cleanDiv('hoboken'),
    newark: cleanDiv('newark'),
  };
}

function sanitizeInactiveTimetables(
  raw: unknown
): Record<DivisionId, InactiveTimetableEntry[]> {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_INACTIVE_TIMETABLES };
  const record = raw as Partial<Record<DivisionId, InactiveTimetableEntry[]>>;
  const cleanDiv = (div: DivisionId): InactiveTimetableEntry[] => {
    const arr = Array.isArray(record[div]) ? record[div] : [];
    return arr
      .filter((f) => f && typeof f.sourceFile === 'string')
      .map((f) =>
        toInactiveTimetableEntry({ ...f, division: div }, f.supersedingEffectiveDate)
      )
      .sort(compareDatedFilesDescending)
      .slice(0, MAX_INACTIVE_TIMETABLES_PER_DIVISION);
  };
  return {
    hoboken: cleanDiv('hoboken'),
    newark: cleanDiv('newark'),
  };
}

const EMPTY_TIMETABLE_DB: PersistedTimetableDatabase = {
  schemaVersion: TIMETABLE_SCHEMA_VERSION,
  meta: {
    ...DEFAULT_TIMETABLE_META,
    effectiveDate: '',
    sourceFile: '',
    totalPages: 0,
  },
  files: {
    hoboken: [],
    newark: [],
  },
};

function loadDefaultTimetableDatabase(): Promise<PersistedTimetableDatabase> {
  return Promise.resolve(EMPTY_TIMETABLE_DB);
}

function normalizeTimetableDb(
  raw: LegacyPersistedTimetableState
): PersistedTimetableDatabase | null {
  if (raw.files && Array.isArray(raw.files.hoboken) && Array.isArray(raw.files.newark)) {
    if (raw.schemaVersion === TIMETABLE_SCHEMA_VERSION) {
      return {
        schemaVersion: TIMETABLE_SCHEMA_VERSION,
        meta: raw.meta || DEFAULT_TIMETABLE_META,
        files: {
          hoboken: [...raw.files.hoboken].sort(compareDatedFilesDescending),
          newark: [...raw.files.newark].sort(compareDatedFilesDescending),
        },
      };
    }

    return {
      schemaVersion: TIMETABLE_SCHEMA_VERSION,
      meta: raw.meta || DEFAULT_TIMETABLE_META,
      files: {
        hoboken: raw.files.hoboken
          .map((f) => normalizeTimetableFileEntry(f, 'hoboken'))
          .sort(compareDatedFilesDescending),
        newark: raw.files.newark
          .map((f) => normalizeTimetableFileEntry(f, 'newark'))
          .sort(compareDatedFilesDescending),
      },
    };
  }

  // Migrate legacy v2 flat state
  if (Array.isArray(raw.trains)) {
    const hobTrains = raw.trains
      .filter((t) => getTrainDivision(t) === 'hoboken')
      .map((t) => tagTrainSource(t, 'hoboken'));
    const nwkTrains = raw.trains
      .filter((t) => getTrainDivision(t) === 'newark')
      .map((t) => tagTrainSource(t, 'newark'));
    const allMoves = Array.isArray(raw.yardMoves) ? raw.yardMoves : [];
    const hobMoves = allMoves
      .filter((m) => getYardMoveDivision(m) === 'hoboken')
      .map((m) => tagYardMoveSource(m, 'hoboken'));
    const nwkMoves = allMoves
      .filter((m) => getYardMoveDivision(m) === 'newark')
      .map((m) => tagYardMoveSource(m, 'newark'));

    const hobMeta = raw.divisionMeta?.hoboken;
    const nwkMeta = raw.divisionMeta?.newark;

    const hobEff = resolveEffectiveDate(hobMeta?.sourceFile, hobMeta?.effectiveDate);
    const nwkEff = resolveEffectiveDate(nwkMeta?.sourceFile, nwkMeta?.effectiveDate);

    return {
      schemaVersion: TIMETABLE_SCHEMA_VERSION,
      meta: raw.meta || DEFAULT_TIMETABLE_META,
      files: {
        hoboken:
          hobTrains.length > 0 || hobMoves.length > 0
            ? [
                normalizeTimetableFileEntry(
                  {
                    id: `tt_hoboken_migrated_${effectiveDateToIso(hobEff) || 'base'}`,
                    division: 'hoboken',
                    sourceFile: getBaseFileName(hobMeta?.sourceFile) || 'Hoboken Employee Schedule',
                    effectiveDate: hobEff,
                    effectiveIsoDate: effectiveDateToIso(hobEff),
                    totalPages: hobMeta?.totalPages || 0,
                    trains: hobTrains,
                    yardMoves: hobMoves,
                    uploadedAt: new Date().toISOString(),
                  },
                  'hoboken'
                ),
              ]
            : [],
        newark:
          nwkTrains.length > 0 || nwkMoves.length > 0
            ? [
                normalizeTimetableFileEntry(
                  {
                    id: `tt_newark_migrated_${effectiveDateToIso(nwkEff) || 'base'}`,
                    division: 'newark',
                    sourceFile: getBaseFileName(nwkMeta?.sourceFile) || 'Newark Employee Schedule',
                    effectiveDate: nwkEff,
                    effectiveIsoDate: effectiveDateToIso(nwkEff),
                    totalPages: nwkMeta?.totalPages || 0,
                    trains: nwkTrains,
                    yardMoves: nwkMoves,
                    uploadedAt: new Date().toISOString(),
                  },
                  'newark'
                ),
              ]
            : [],
      },
    };
  }

  return null;
}

function loadInitialTimetableState(): {
  db: PersistedTimetableDatabase;
  needsAsyncLoad: boolean;
  wasAlreadyStamped: boolean;
} {
  try {
    if (localStorage.getItem(TIMETABLE_CLEAN_RESET_KEY) !== '1') {
      localStorage.setItem(TIMETABLE_CLEAN_RESET_KEY, '1');
      localStorage.removeItem(SCHEDULED_TIMETABLES_KEY);
      localStorage.removeItem(INACTIVE_TIMETABLES_KEY);
      persistTimetableSnapshot(EMPTY_TIMETABLE_DB);
      return { db: EMPTY_TIMETABLE_DB, needsAsyncLoad: false, wasAlreadyStamped: true };
    }
    if (localStorage.getItem(EMPTY_FLAG_KEY) === '1') {
      return { db: EMPTY_TIMETABLE_DB, needsAsyncLoad: false, wasAlreadyStamped: true };
    }
    // If IndexedDB already holds the authoritative persisted timetable state,
    // consume the startup preloader synchronously if it finished within the startup budget.
    if (localStorage.getItem(TIMETABLE_PERSISTED_FLAG_KEY) === '1') {
      const preloaded = getPreloadedTimetable();
      if (preloaded.resolved) {
        if (preloaded.data) {
          const rawPreloaded = preloaded.data as LegacyPersistedTimetableState;
          const normalized = normalizeTimetableDb(rawPreloaded);
          if (normalized) {
            return {
              db: normalized,
              needsAsyncLoad: false,
              wasAlreadyStamped: rawPreloaded.schemaVersion === TIMETABLE_SCHEMA_VERSION,
            };
          }
        }
        try {
          localStorage.removeItem(TIMETABLE_PERSISTED_FLAG_KEY);
        } catch {
          // ignore
        }
        persistTimetableSnapshot(EMPTY_TIMETABLE_DB);
        return { db: EMPTY_TIMETABLE_DB, needsAsyncLoad: false, wasAlreadyStamped: true };
      }
      return { db: EMPTY_TIMETABLE_DB, needsAsyncLoad: true, wasAlreadyStamped: false };
    }
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as LegacyPersistedTimetableState;
      const normalized = normalizeTimetableDb(parsed);
      if (normalized) {
        return { db: normalized, needsAsyncLoad: true, wasAlreadyStamped: false };
      }
    }
  } catch {
    // ignore corrupted localStorage
  }
  return { db: EMPTY_TIMETABLE_DB, needsAsyncLoad: false, wasAlreadyStamped: true };
}

const STATION_AFFIX_NAMES: Record<string, string> = {
  NY: 'Penn Station NY',
  SS: 'Sunnyside Yard',
  SU: 'Summit',
  DO: 'Dover',
  SO: 'South Orange',
  BR: 'Newark Broad St',
  SEC: 'Secaucus',
  MN: 'Montclair State Univ.',
  M1: 'Montclair State Univ.',
  MO: 'Montclair',
  MW: 'Maplewood',
  HB: 'Hoboken',
  GL: 'Gladstone',
  SF: 'Suffern',
  PO: 'Port Jervis',
  SV: 'Spring Valley',
  MSU: 'Montclair State Univ.',
  GN: 'Great Notch',
  HK: 'Hackettstown',
  LO: 'Lake Hopatcong',
  BO: 'Boonton',
  TR: 'Trenton',
  LB: 'Long Branch',
  BH: 'Bay Head',
  RA: 'Raritan',
  YR: 'Raritan Yard',
  NW: 'Newark Penn Station',
  NI: "Newark Int'l Airport",
  EL: 'Elizabeth',
  SA: 'South Amboy',
  JA: 'Jersey Ave',
  AC: 'Atlantic City',
  PH: 'Philadelphia 30th St.',
  MMC: 'Meadows Maintenance Complex',
  MM: 'MMC Yard (NJT - HL)',
  HU: 'Hudson Yard',
  HY: 'Hudson Yard',
  HF: 'Hamilton',
  HL: 'Hamilton',
  RP: 'Roselle Park',
  CR: 'Cranford',
  UN: 'Union Station',
  DU: 'Dunellen',
  BB: 'Bound Brook',
  MY: 'Morrisville Yard',
  PJ: 'Princeton Junction',
  PR: 'Princeton',
  NB: 'New Brunswick',
  RW: 'Rahway',
  MP: 'Metropark',
  MX: 'Modified / Split Equipment',
};

export interface ResolvedTrainLookup {
  rawCode: string;
  normalizedCode: string;
  isDeadhead: boolean;
  modifierNote: string | null;
  fixedDurationMinutes?: number | null;
  startStationCode?: string | null;
  startStationName?: string | null;
  endStationCode?: string | null;
  endStationName?: string | null;
  train: TrainSchedule | null;
  alternateVariants: TrainSchedule[];
  yardMove: YardFuelMove | null;
}

function getFixedDeadheadDurationMinutes(rawCode: string): number | null {
  const upper = rawCode.trim().toUpperCase();
  if (upper === 'DHNY' || upper === 'DHSS') {
    return 25;
  }
  return null;
}

export type OffDutyLookupFn = (
  assignment: string,
  options?: {
    service?: TrainServiceType;
    dayCode?: DayCode;
    days?: DayCode[];
    isHoliday?: boolean;
    role?: string;
    terminal?: string;
    targetDate?: string;
    onDuty?: string;
    notes?: string[];
  }
) => string;

export type AssignmentCodeLookupFn = (
  rawCode: string,
  options?: {
    service?: TrainServiceType;
    dayCode?: DayCode;
    isHoliday?: boolean;
    targetDate?: string;
    role?: string;
    terminal?: string;
    isFirstTrain?: boolean;
    isLastTrain?: boolean;
  }
) => ResolvedTrainLookup;

function formatDutyTime(raw: string | undefined | null, addMinutes = 0): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{1,2})(?:\s*:\s*(\d{2}))?\s*(A\.?M\.?|P\.?M\.?)$/i);
  if (m) {
    let h = parseInt(m[1], 10);
    const min = m[2] ? parseInt(m[2], 10) : 0;
    const ap = m[3].replace(/\./g, '').toUpperCase();
    if (ap === 'AM') {
      if (h === 12) h = 0;
    } else if (h !== 12) {
      h += 12;
    }
    const totalMinutes = (((h * 60 + min + addMinutes) % 1440) + 1440) % 1440;
    const outH24 = Math.floor(totalMinutes / 60);
    const outMin = totalMinutes % 60;
    const outAp = outH24 >= 12 ? 'PM' : 'AM';
    const outH12 = outH24 % 12 === 0 ? 12 : outH24 % 12;
    return `${String(outH12).padStart(2, '0')}:${String(outMin).padStart(2, '0')} ${outAp}`;
  }
  const m24 = trimmed.match(/^(\d{1,2})\s*:\s*(\d{2})$/);
  if (m24) {
    const h = parseInt(m24[1], 10);
    const min = parseInt(m24[2], 10);
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      const totalMinutes = (((h * 60 + min + addMinutes) % 1440) + 1440) % 1440;
      const outH24 = Math.floor(totalMinutes / 60);
      const outMin = totalMinutes % 60;
      const outAp = outH24 >= 12 ? 'PM' : 'AM';
      const outH12 = outH24 % 12 === 0 ? 12 : outH24 % 12;
      return `${String(outH12).padStart(2, '0')}:${String(outMin).padStart(2, '0')} ${outAp}`;
    }
  }
  return trimmed || '—';
}

function describeAffix(
  rawUpper: string,
  matchedCore: string,
  isDeadhead: boolean,
  affixMeta?: {
    startCode: string | null;
    startStationName: string | null;
    endCode: string | null;
    endStationName: string | null;
  }
): string | null {
  const withoutDH = isDeadhead ? rawUpper.replace(/^(DH|DT)/, '') : rawUpper;
  const parts: string[] = [];

  if (isDeadhead) {
    parts.push(`Deadhead on Train ${matchedCore}`);
  }

  if (affixMeta?.startCode) {
    const label =
      affixMeta.startStationName ||
      getStationLabelForCode(affixMeta.startCode) ||
      STATION_AFFIX_NAMES[affixMeta.startCode];
    parts.push(label ? `Start: ${label} (${affixMeta.startCode})` : `Start: ${affixMeta.startCode}`);
  }

  if (affixMeta?.endCode) {
    const label =
      affixMeta.endStationName ||
      getStationLabelForCode(affixMeta.endCode) ||
      STATION_AFFIX_NAMES[affixMeta.endCode];
    parts.push(label ? `End: ${label} (${affixMeta.endCode})` : `End: ${affixMeta.endCode}`);
  }

  const corePattern = new RegExp(`0*${matchedCore.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  const match = withoutDH.match(corePattern);
  if (match && match.index !== undefined) {
    const rawPrefix = withoutDH.slice(0, match.index);
    const rawSuffix = withoutDH.slice(match.index + match[0].length);
    const leftovers = [
      rawPrefix && rawPrefix !== affixMeta?.startCode ? rawPrefix : '',
      rawSuffix && rawSuffix !== affixMeta?.endCode ? rawSuffix : '',
    ].filter(Boolean);

    for (const tok of leftovers) {
      const stationLabel = getStationLabelForCode(tok) || STATION_AFFIX_NAMES[tok];
      if (stationLabel) {
        parts.push(`${tok} (${stationLabel})`);
      } else if (/^M\d$/.test(tok)) {
        parts.push(`Crew segment ${tok}`);
      } else {
        parts.push(`Code: ${tok}`);
      }
    }
  }

  return parts.length > 0 ? parts.join(' · ') : null;
}

interface TimetableLookupIndexes {
  cacheKey: string;
  trainsByNumber: Map<string, TrainSchedule[]>;
  movesByCode: Map<string, YardFuelMove[]>;
}

function buildLookupIndexes(
  cacheKey: string,
  trains: TrainSchedule[],
  yardMoves: YardFuelMove[]
): TimetableLookupIndexes {
  const trainsByNumber = new Map<string, TrainSchedule[]>();
  for (const t of trains) {
    const key = t.trainNumber.toUpperCase();
    const arr = trainsByNumber.get(key) || [];
    arr.push(t);
    trainsByNumber.set(key, arr);
  }

  const movesByCode = new Map<string, YardFuelMove[]>();
  for (const m of yardMoves) {
    const key = m.moveCode.toUpperCase();
    const arr = movesByCode.get(key) || [];
    arr.push(m);
    movesByCode.set(key, arr);
  }

  return { cacheKey, trainsByNumber, movesByCode };
}

/**
 * Pure helper: selects active Hoboken & Newark Employee Schedule files for a target ISO date
 * and pools their trains and yard moves into one unified lookup dataset.
 */
export function computeEffectivePooledTimetableForDate(
  filesByDivision: Record<DivisionId, TimetableFileEntry[]>,
  targetIsoDate: string
): {
  trains: TrainSchedule[];
  yardMoves: YardFuelMove[];
  activeHobokenFile: TimetableFileEntry | null;
  activeNewarkFile: TimetableFileEntry | null;
} {
  const activeHobokenFile = pickActiveFileForDate(filesByDivision.hoboken, targetIsoDate);
  const activeNewarkFile = pickActiveFileForDate(filesByDivision.newark, targetIsoDate);

  const hobTrainsRaw = activeHobokenFile ? activeHobokenFile.trains : [];
  const nwkTrainsRaw = activeNewarkFile ? activeNewarkFile.trains : [];
  const hobTrains = hobTrainsRaw.some((t) => t.division !== 'hoboken' || t.id.startsWith('newark__'))
    ? hobTrainsRaw.map((t) => tagTrainSource(t, 'hoboken'))
    : hobTrainsRaw;
  const nwkTrains = nwkTrainsRaw.some((t) => t.division !== 'newark' || !t.id.startsWith('newark__'))
    ? nwkTrainsRaw.map((t) => tagTrainSource(t, 'newark'))
    : nwkTrainsRaw;

  const hobMovesRaw = activeHobokenFile ? activeHobokenFile.yardMoves : [];
  const nwkMovesRaw = activeNewarkFile ? activeNewarkFile.yardMoves : [];
  const hobMoves = hobMovesRaw.some((m) => m.division !== 'hoboken' || m.id.startsWith('newark__'))
    ? hobMovesRaw.map((m) => tagYardMoveSource(m, 'hoboken'))
    : hobMovesRaw;
  const nwkMoves = nwkMovesRaw.some((m) => m.division !== 'newark' || !m.id.startsWith('newark__'))
    ? nwkMovesRaw.map((m) => tagYardMoveSource(m, 'newark'))
    : nwkMovesRaw;

  const trains: TrainSchedule[] = ensureUniqueById([...hobTrains, ...nwkTrains]);
  const yardMoves: YardFuelMove[] = ensureUniqueById([...hobMoves, ...nwkMoves]);

  return {
    trains,
    yardMoves,
    activeHobokenFile,
    activeNewarkFile,
  };
}

function fileToDivisionMeta(file: TimetableFileEntry | null): DivisionTimetableMeta {
  if (!file) {
    return { effectiveDate: '', sourceFile: '', totalPages: 0 };
  }
  return {
    effectiveDate: file.effectiveDate,
    sourceFile: file.sourceFile,
    totalPages: file.totalPages,
  };
}

function persistTimetableSnapshot(nextDb: PersistedTimetableDatabase): void {
  clearPreloadedTimetable();
  const stampedDb: PersistedTimetableDatabase =
    nextDb.schemaVersion === TIMETABLE_SCHEMA_VERSION
      ? nextDb
      : { ...nextDb, schemaVersion: TIMETABLE_SCHEMA_VERSION };
  const isEmpty = stampedDb.files.hoboken.length === 0 && stampedDb.files.newark.length === 0;
  try {
    localStorage.setItem(TIMETABLE_PERSISTED_FLAG_KEY, '1');
    localStorage.setItem(EMPTY_FLAG_KEY, isEmpty ? '1' : '0');
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // ignore
  }
  if (isEmpty) {
    void idbDelete(IDB_STORAGE_KEY);
    return;
  }
  void idbSet(IDB_STORAGE_KEY, stampedDb);
}

export function useTimetableStore() {
  const initialRef = useRef<{
    db: PersistedTimetableDatabase;
    needsAsyncLoad: boolean;
    wasAlreadyStamped: boolean;
  } | null>(null);
  if (!initialRef.current) {
    initialRef.current = loadInitialTimetableState();
  }
  const [db, setDb] = useState<PersistedTimetableDatabase>(() => initialRef.current!.db);
  const dbRef = useRef<PersistedTimetableDatabase>(db);
  dbRef.current = db;
  const [isLoading, setIsLoading] = useState<boolean>(() => initialRef.current!.needsAsyncLoad);
  const hasHydratedIdbRef = useRef(!initialRef.current.needsAsyncLoad);
  const skipInitialPersistRef = useRef(initialRef.current.wasAlreadyStamped);
  const mutationSeqRef = useRef(0);
  const lastPersistedDbRef = useRef<PersistedTimetableDatabase | null>(
    initialRef.current.wasAlreadyStamped ? initialRef.current.db : null
  );

  // Metadata-only lists for Scheduled (future-dated) and Inactive (older) Employee Schedules
  const [scheduledTimetables, setScheduledTimetables] = useState<
    Record<DivisionId, ScheduledTimetableEntry[]>
  >(() =>
    sanitizeScheduledTimetables(safeReadTimetableStorage(SCHEDULED_TIMETABLES_KEY, null))
  );
  const scheduledTimetablesRef = useRef<Record<DivisionId, ScheduledTimetableEntry[]>>(
    scheduledTimetables
  );
  scheduledTimetablesRef.current = scheduledTimetables;

  const [inactiveTimetables, setInactiveTimetables] = useState<
    Record<DivisionId, InactiveTimetableEntry[]>
  >(() => sanitizeInactiveTimetables(safeReadTimetableStorage(INACTIVE_TIMETABLES_KEY, null)));
  const migratingFutureIdsRef = useRef<Set<string>>(new Set());
  const promotingScheduledIdsRef = useRef<Set<string>>(new Set());

  // Hydrate full multi-file timetable database from IndexedDB (or lazy default chunk on first visit)
  useEffect(() => {
    let cancelled = false;
    const loadSeq = mutationSeqRef.current;
    const isMarkedEmpty = (() => {
      try {
        return localStorage.getItem(EMPTY_FLAG_KEY) === '1';
      } catch {
        return false;
      }
    })();

    if (isMarkedEmpty) {
      hasHydratedIdbRef.current = true;
      setIsLoading(false);
      if (mutationSeqRef.current === loadSeq) {
        void idbDelete(IDB_STORAGE_KEY);
      }
      return;
    }

    if (!initialRef.current!.needsAsyncLoad) return;

    (async () => {
      try {
        const stored = (await awaitPreloadedTimetable()) as LegacyPersistedTimetableState | null;
        if (cancelled) return;
        if (mutationSeqRef.current !== loadSeq) {
          setIsLoading(false);
          return;
        }
        if (hasHydratedIdbRef.current) {
          setIsLoading(false);
          return;
        }
        const normalizedStored = stored ? normalizeTimetableDb(stored) : null;
        if (normalizedStored) {
          hasHydratedIdbRef.current = true;
          if (stored?.schemaVersion === TIMETABLE_SCHEMA_VERSION) {
            skipInitialPersistRef.current = true;
            lastPersistedDbRef.current = normalizedStored;
          }
          setDb(normalizedStored);
          setIsLoading(false);
          return;
        }

        try {
          if (localStorage.getItem(TIMETABLE_PERSISTED_FLAG_KEY) === '1') {
            localStorage.removeItem(TIMETABLE_PERSISTED_FLAG_KEY);
          }
        } catch {
          // ignore
        }

        const hasLegacySync =
          initialRef.current!.db.files.hoboken.length > 0 ||
          initialRef.current!.db.files.newark.length > 0;
        if (!hasLegacySync) {
          const defaultDb = await loadDefaultTimetableDatabase();
          if (cancelled || hasHydratedIdbRef.current || mutationSeqRef.current !== loadSeq) {
            setIsLoading(false);
            return;
          }
          hasHydratedIdbRef.current = true;
          skipInitialPersistRef.current = true;
          lastPersistedDbRef.current = defaultDb;
          setDb(defaultDb);
          persistTimetableSnapshot(defaultDb);
        } else {
          hasHydratedIdbRef.current = true;
        }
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

  // Minute tick so scheduled Employee Schedules activate automatically at midnight on their effective date
  const [nowMinute, setNowMinute] = useState<number>(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMinute(Math.floor(Date.now() / 60000));
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const todayIso = useMemo(() => getLocalTodayIso(new Date(nowMinute * 60000)), [nowMinute]);

  // Persist to IndexedDB (and track empty/persisted flags synchronously in localStorage)
  useEffect(() => {
    if (!hasHydratedIdbRef.current) return;
    if (skipInitialPersistRef.current) {
      skipInitialPersistRef.current = false;
      lastPersistedDbRef.current = db;
      return;
    }
    if (lastPersistedDbRef.current === db) return;
    lastPersistedDbRef.current = db;
    persistTimetableSnapshot(db);
  }, [db]);

  // Keep raw source binary storage synchronized with Active & Scheduled Employee Schedules
  useEffect(() => {
    if (!hasHydratedIdbRef.current || isLoading) return;
    const activeKeys = new Set<string>();
    db.files.hoboken.forEach((f) =>
      activeKeys.add(makeRawFileKey('timetable', f.id, 'hoboken'))
    );
    db.files.newark.forEach((f) =>
      activeKeys.add(makeRawFileKey('timetable', f.id, 'newark'))
    );
    scheduledTimetables.hoboken.forEach((f) =>
      activeKeys.add(makeRawFileKey('scheduled_timetable', f.id, 'hoboken'))
    );
    scheduledTimetables.newark.forEach((f) =>
      activeKeys.add(makeRawFileKey('scheduled_timetable', f.id, 'newark'))
    );
    void pruneRawSourceFilesByCategories(['timetable', 'scheduled_timetable'], activeKeys);
  }, [isLoading, db.files, scheduledTimetables]);

  useEffect(() => {
    try {
      if (
        scheduledTimetables.hoboken.length > 0 ||
        scheduledTimetables.newark.length > 0
      ) {
        localStorage.setItem(SCHEDULED_TIMETABLES_KEY, JSON.stringify(scheduledTimetables));
      } else {
        localStorage.removeItem(SCHEDULED_TIMETABLES_KEY);
      }
    } catch {
      // Ignore
    }
  }, [scheduledTimetables]);

  useEffect(() => {
    try {
      if (
        inactiveTimetables.hoboken.length > 0 ||
        inactiveTimetables.newark.length > 0
      ) {
        localStorage.setItem(INACTIVE_TIMETABLES_KEY, JSON.stringify(inactiveTimetables));
      } else {
        localStorage.removeItem(INACTIVE_TIMETABLES_KEY);
      }
    } catch {
      // Ignore
    }
  }, [inactiveTimetables]);

  // Migrate any legacy non-active Employee Schedules (older or future-dated) out of db.files
  useEffect(() => {
    if (!hasHydratedIdbRef.current || isLoading) return;

    const divisions: DivisionId[] = ['hoboken', 'newark'];
    const olderDemotions: Record<DivisionId, InactiveTimetableEntry[]> = {
      hoboken: [],
      newark: [],
    };
    const futureFilesToMove: Array<{ division: DivisionId; file: TimetableFileEntry }> = [];
    let hasImmediateOlder = false;

    for (const div of divisions) {
      const divFiles = db.files[div];
      if (divFiles.length === 0) continue;
      const activeFile = pickActiveFileForDate(divFiles, todayIso);
      const activeEffectiveDisplay = activeFile?.effectiveDate || null;

      for (const f of divFiles) {
        if (activeFile && f.id === activeFile.id) continue;
        if (f.effectiveIsoDate && f.effectiveIsoDate > todayIso) {
          futureFilesToMove.push({ division: div, file: f });
        } else {
          hasImmediateOlder = true;
          olderDemotions[div].push(toInactiveTimetableEntry(f, activeEffectiveDisplay));
        }
      }
    }

    if (hasImmediateOlder) {
      mutationSeqRef.current += 1;
      setDb((prev) => {
        const nextFiles: Record<DivisionId, TimetableFileEntry[]> = {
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
        const next = { ...prev, schemaVersion: TIMETABLE_SCHEMA_VERSION, files: nextFiles };
        dbRef.current = next;
        return next;
      });
      setInactiveTimetables((prev) => ({
        hoboken: olderDemotions.hoboken.reduce(
          (acc, item) => upsertInactiveTimetableList(acc, item),
          prev.hoboken
        ),
        newark: olderDemotions.newark.reduce(
          (acc, item) => upsertInactiveTimetableList(acc, item),
          prev.newark
        ),
      }));
    }

    for (const { division, file } of futureFilesToMove) {
      if (migratingFutureIdsRef.current.has(file.id)) continue;
      migratingFutureIdsRef.current.add(file.id);
      void (async () => {
        try {
          const rawRec = await getRawSourceFile(makeRawFileKey('timetable', file.id, division));
          if (rawRec) {
            await saveRawSourceFile({
              category: 'scheduled_timetable',
              division,
              entryId: file.id,
              file: storedRecordToFile(rawRec),
              bytes: rawRec.data,
            });
          }
          const scheduledEntry: ScheduledTimetableEntry = {
            id: file.id,
            division,
            sourceFile: getBaseFileName(file.sourceFile) || file.sourceFile,
            effectiveDate: file.effectiveDate || isoDateToUs(file.effectiveIsoDate!),
            effectiveIsoDate: file.effectiveIsoDate!,
            totalPages: file.totalPages || 0,
            trainCount: file.trains.length,
            yardMoveCount: file.yardMoves.length,
            uploadedAt: file.uploadedAt || new Date().toISOString(),
          };
          setScheduledTimetables((prev) => {
            const next = {
              ...prev,
              [division]: upsertScheduledTimetableList(prev[division], scheduledEntry),
            };
            scheduledTimetablesRef.current = next;
            return next;
          });
          mutationSeqRef.current += 1;
          setDb((prev) => {
            const next = {
              ...prev,
              schemaVersion: TIMETABLE_SCHEMA_VERSION,
              files: {
                ...prev.files,
                [division]: prev.files[division].filter((f) => f.id !== file.id),
              },
            };
            dbRef.current = next;
            return next;
          });
        } finally {
          migratingFutureIdsRef.current.delete(file.id);
        }
      })();
    }
  }, [isLoading, db.files, todayIso]);

  const activeToday = useMemo(
    () => computeEffectivePooledTimetableForDate(db.files, todayIso),
    [db.files, todayIso]
  );

  const trainsForDateCache = useMemo(
    () => new Map<string, TrainSchedule[]>(),
    [db.files]
  );

  const getTrainsForDate = useCallback(
    (targetDate?: string): TrainSchedule[] => {
      const iso = targetDate || todayIso;
      if (iso === todayIso) return activeToday.trains;
      const hobFile = pickActiveFileForDate(db.files.hoboken, iso);
      const nwkFile = pickActiveFileForDate(db.files.newark, iso);
      const cacheKey = `${hobFile?.id || 'none'}__${nwkFile?.id || 'none'}`;
      const cached = trainsForDateCache.get(cacheKey);
      if (cached) return cached;
      const computed = computeEffectivePooledTimetableForDate(db.files, iso).trains;
      trainsForDateCache.set(cacheKey, computed);
      return computed;
    },
    [db.files, todayIso, activeToday.trains, trainsForDateCache]
  );

  // Cache lookup indexes by active (hobokenFileId, newarkFileId) pair; recreated synchronously
  // whenever db.files changes so deleted or replaced schedules never return stale trains.
  const indexCache = useMemo(
    () => new Map<string, TimetableLookupIndexes>(),
    [db.files]
  );

  const getIndexesForDate = useCallback(
    (targetDate?: string): TimetableLookupIndexes => {
      const iso = targetDate || todayIso;
      const hobFile = pickActiveFileForDate(db.files.hoboken, iso);
      const nwkFile = pickActiveFileForDate(db.files.newark, iso);
      const cacheKey = `${hobFile?.id || 'none'}__${nwkFile?.id || 'none'}`;
      const cached = indexCache.get(cacheKey);
      if (cached) return cached;

      const trains = [
        ...(hobFile ? hobFile.trains : []),
        ...(nwkFile ? nwkFile.trains : []),
      ];
      const yardMoves = [
        ...(hobFile ? hobFile.yardMoves : []),
        ...(nwkFile ? nwkFile.yardMoves : []),
      ];
      const built = buildLookupIndexes(cacheKey, trains, yardMoves);
      indexCache.set(cacheKey, built);
      return built;
    },
    [db.files, todayIso, indexCache]
  );

  const modifiedTrainCount = useMemo(
    () => activeToday.trains.filter((t) => t.isModified || t.isCustom).length,
    [activeToday.trains]
  );

  const pickBestTrainVariant = useCallback(
    (
      candidates: TrainSchedule[],
      preferredService?: TrainServiceType
    ): { primary: TrainSchedule; alternates: TrainSchedule[] } => {
      if (candidates.length === 1) return { primary: candidates[0], alternates: [] };
      const sorted = [...candidates].sort((a, b) => {
        if (preferredService) {
          const aMatch = a.service === preferredService ? 1 : 0;
          const bMatch = b.service === preferredService ? 1 : 0;
          if (aMatch !== bMatch) return bMatch - aMatch;
        }
        const aNew = a.footnotes.some((f) =>
          /STARTING\s+12\/[678]|EFFECTIVE\s+DEC(?:EMBER)?\s+6/i.test(f)
        )
          ? 1
          : 0;
        const bNew = b.footnotes.some((f) =>
          /STARTING\s+12\/[678]|EFFECTIVE\s+DEC(?:EMBER)?\s+6/i.test(f)
        )
          ? 1
          : 0;
        if (aNew !== bNew) return bNew - aNew;
        const aOld = a.footnotes.some((f) =>
          /THROUGH\s+12\/[45]|EFFECTIVE\s+NOV(?:EMBER)?\s+15\s*[-–]\s*DEC(?:EMBER)?\s+5/i.test(f)
        )
          ? 1
          : 0;
        const bOld = b.footnotes.some((f) =>
          /THROUGH\s+12\/[45]|EFFECTIVE\s+NOV(?:EMBER)?\s+15\s*[-–]\s*DEC(?:EMBER)?\s+5/i.test(f)
        )
          ? 1
          : 0;
        if (aOld !== bOld) return aOld - bOld;
        return b.stops.length - a.stops.length;
      });
      return { primary: sorted[0], alternates: sorted.slice(1) };
    },
    []
  );

  const pickBestYardMove = useCallback(
    (candidates: YardFuelMove[], dayCode?: DayCode, isHoliday?: boolean): YardFuelMove => {
      if (candidates.length === 1) return candidates[0];
      const wantSat = dayCode === 'SAT';
      const wantSun = dayCode === 'SUN' || Boolean(isHoliday);
      if (wantSat) {
        const sat = candidates.find((c) => c.dayType === 'SATURDAY' || c.dayType === 'WEEKEND');
        if (sat) return sat;
      }
      if (wantSun) {
        const sun = candidates.find((c) => c.dayType === 'SUNDAY' || c.dayType === 'WEEKEND');
        if (sun) return sun;
      }
      const wk = candidates.find((c) => c.dayType === 'WEEKDAY');
      return wk || candidates[0];
    },
    []
  );

  const resolveAssignmentCodeInternal = useCallback(
    (
      rawCode: string,
      options?: {
        service?: TrainServiceType;
        dayCode?: DayCode;
        isHoliday?: boolean;
        targetDate?: string;
        role?: string;
        terminal?: string;
        isFirstTrain?: boolean;
        isLastTrain?: boolean;
        skipExtras?: boolean;
      }
    ): ResolvedTrainLookup => {
      const { trainsByNumber, movesByCode } = getIndexesForDate(options?.targetDate);
      const upper = rawCode.trim().toUpperCase().replace(/\s+/g, '');
      const isDeadhead = /^(DH|DT)/.test(upper);
      const isTicketCollector = normalizeCrewRole(options?.role) === 'TC';
      const skipExtras = Boolean(options?.skipExtras);

      if (isNonTrainDirectiveToken(rawCode)) {
        return {
          rawCode,
          normalizedCode: upper,
          isDeadhead: false,
          modifierNote: null,
          fixedDurationMinutes: null,
          train: null,
          alternateVariants: [],
          yardMove: null,
        };
      }

      const fixedDurationMinutes = getFixedDeadheadDurationMinutes(upper);
      if (fixedDurationMinutes !== null) {
        const destCode = upper.replace(/^(DH|DT)/, '');
        const destName = getStationLabelForCode(destCode) || STATION_AFFIX_NAMES[destCode];
        const durationLabel =
          fixedDurationMinutes >= 60
            ? `${Math.floor(fixedDurationMinutes / 60)}h ${String(fixedDurationMinutes % 60).padStart(2, '0')}m`
            : `${fixedDurationMinutes}m`;
        return {
          rawCode,
          normalizedCode: upper,
          isDeadhead: true,
          modifierNote: skipExtras
            ? null
            : destName
              ? `Deadhead to ${destName} · ${durationLabel}`
              : `Deadhead · ${durationLabel}`,
          fixedDurationMinutes,
          train: null,
          alternateVariants: [],
          yardMove: null,
        };
      }

      // Helper: slices matched train & alternates when 2-letter (or SEC) starting/ending station
      // codes are present, and for TC role ensures passenger station endpoints plus first train
      // starting at the job's Terminal and last train ending at the job's Terminal.
      const applyTcStopRules = (
        train: TrainSchedule,
        startMatched: boolean,
        endMatched: boolean
      ): TrainSchedule => {
        if (!isTicketCollector) return train;
        const passengerTrimmed = trimTrainToPassengerStations(train, {
          trimStart: !startMatched,
          trimEnd: !endMatched,
        });
        if (!options?.terminal || (!options?.isFirstTrain && !options?.isLastTrain)) {
          return passengerTrimmed;
        }
        return sliceTrainByTerminal(passengerTrimmed, options.terminal, {
          startAtTerminal: Boolean(options.isFirstTrain),
          endAtTerminal: Boolean(options.isLastTrain),
        }).train;
      };

      const buildResolvedTrainResult = (
        primary: TrainSchedule,
        alternates: TrainSchedule[],
        deadhead: boolean
      ): ResolvedTrainLookup => {
        const { startCode, endCode } = extractTrainStationAffixes(
          rawCode,
          primary.trainNumber,
          deadhead
        );
        const primarySliced = sliceTrainByStationCodes(primary, startCode, endCode);
        const primaryFinal = applyTcStopRules(
          primarySliced.train,
          primarySliced.startMatched,
          primarySliced.endMatched
        );

        const slicedAlternates = skipExtras
          ? []
          : alternates.map((alt) => {
              const altSliced = sliceTrainByStationCodes(alt, startCode, endCode);
              return applyTcStopRules(
                altSliced.train,
                altSliced.startMatched,
                altSliced.endMatched
              );
            });

        const startStationName = skipExtras
          ? null
          : primarySliced.startStationName ||
            (startCode ? getStationLabelForCode(startCode) : null);
        const endStationName = skipExtras
          ? null
          : primarySliced.endStationName ||
            (endCode ? getStationLabelForCode(endCode) : null);

        return {
          rawCode,
          normalizedCode: primary.trainNumber,
          isDeadhead: deadhead,
          modifierNote: skipExtras
            ? null
            : describeAffix(upper, primary.trainNumber, deadhead, {
                startCode,
                startStationName,
                endCode,
                endStationName,
              }),
          startStationCode: startCode,
          startStationName,
          endStationCode: endCode,
          endStationName,
          train: primaryFinal,
          alternateVariants: slicedAlternates,
          yardMove: null,
        };
      };

      // 1. Direct yard/fuel move lookup
      const directMoves = movesByCode.get(upper);
      if (directMoves && directMoves.length > 0) {
        return {
          rawCode,
          normalizedCode: upper,
          isDeadhead: false,
          modifierNote: null,
          train: null,
          alternateVariants: [],
          yardMove: pickBestYardMove(directMoves, options?.dayCode, options?.isHoliday),
        };
      }

      // 2. Direct train number lookup
      const directTrains = trainsByNumber.get(upper);
      if (directTrains && directTrains.length > 0) {
        const { primary, alternates } = pickBestTrainVariant(directTrains, options?.service);
        return buildResolvedTrainResult(primary, alternates, false);
      }

      // 3. Leading-zero numeric train lookup
      if (/^0+\d+$/.test(upper)) {
        const stripped = upper.replace(/^0+/, '');
        const zeroMatch = trainsByNumber.get(stripped);
        if (zeroMatch && zeroMatch.length > 0) {
          const { primary, alternates } = pickBestTrainVariant(zeroMatch, options?.service);
          return buildResolvedTrainResult(primary, alternates, false);
        }
      }

      // 4. Deadhead or station-affixed train number lookup
      const body = isDeadhead ? upper.replace(/^(DH|DT)/, '') : upper;

      // 4a. Direct match on deadhead body (e.g. DH6614, DH0045, DHX205, DHXG21, DHXB02)
      if (isDeadhead && body) {
        const dhMoves = movesByCode.get(body);
        if (dhMoves && dhMoves.length > 0) {
          return {
            rawCode,
            normalizedCode: body,
            isDeadhead: true,
            modifierNote: skipExtras ? null : `Deadhead on yard move ${body}`,
            train: null,
            alternateVariants: [],
            yardMove: pickBestYardMove(dhMoves, options?.dayCode, options?.isHoliday),
          };
        }
        const dhDirect =
          trainsByNumber.get(body) ||
          (/^0+\d+$/.test(body) ? trainsByNumber.get(body.replace(/^0+/, '')) : undefined);
        if (dhDirect && dhDirect.length > 0) {
          const { primary, alternates } = pickBestTrainVariant(dhDirect, options?.service);
          return buildResolvedTrainResult(primary, alternates, true);
        }
      }

      // 4b. Embedded yard/fuel move (e.g. XB02, XT09, XF05, XD15)
      const embeddedMove = body.match(/(X[BDFHT]\d{2})/);
      if (embeddedMove) {
        const mList = movesByCode.get(embeddedMove[1]);
        if (mList && mList.length > 0) {
          return {
            rawCode,
            normalizedCode: embeddedMove[1],
            isDeadhead,
            modifierNote:
              skipExtras || !isDeadhead ? null : `Deadhead on yard move ${embeddedMove[1]}`,
            train: null,
            alternateVariants: [],
            yardMove: pickBestYardMove(mList, options?.dayCode, options?.isHoliday),
          };
        }
        // Unlisted yard/fuel move (e.g. XT61): do not falsely match passenger train 61
        return {
          rawCode,
          normalizedCode: embeddedMove[1],
          isDeadhead,
          modifierNote: skipExtras
            ? null
            : isDeadhead
              ? `Deadhead on yard move ${embeddedMove[1]}`
              : `Yard / equipment move ${embeddedMove[1]}`,
          train: null,
          alternateVariants: [],
          yardMove: null,
        };
      }

      // 4c. Station-affixed numeric train (e.g. BR0419, 6612NY, BR0419SU, MA3256, SU6670, SEC6636, DO1070M1, M16216)
      // Checked before [XAS] prefix matching so 2-letter station codes ending in A/S/X (e.g. MA, SA, TS, MX)
      // are never misread as Amtrak/SEPTA/Equipment prefixes.
      const stationAffixedNum = body.match(/^([A-Z]{2}|SEC|M1)?(0*\d{2,4})([A-Z]{2}|SEC|[A-Z]\d)?$/);
      if (stationAffixedNum) {
        const prefix = stationAffixedNum[1];
        const suffix = stationAffixedNum[3];
        const prefixValid = !prefix || isKnownStationAffix(prefix);
        const suffixValid =
          !suffix || /^[A-Z]\d$/.test(suffix) || isKnownStationAffix(suffix);
        if (prefixValid && suffixValid) {
          const cand = stationAffixedNum[2].replace(/^0+/, '');
          const list = trainsByNumber.get(cand);
          if (list && list.length > 0) {
            const { primary, alternates } = pickBestTrainVariant(list, options?.service);
            return buildResolvedTrainResult(primary, alternates, isDeadhead);
          }
        }
      }

      // 4d. Equipment / Amtrak / SEPTA prefixed trains (e.g. X113, XG17, A123, S123, optionally with station affixes)
      const prefMatch = body.match(/^([A-Z]{2}|SEC|M1)?([XAS][A-Z]?\d{1,4})([A-Z]{2}|SEC|M1)?$/);
      if (prefMatch) {
        const prefix = prefMatch[1];
        const suffix = prefMatch[3];
        if ((!prefix || isKnownStationAffix(prefix)) && (!suffix || isKnownStationAffix(suffix))) {
          const cand = prefMatch[2].replace(/^([XAS][A-Z]?)0+/, '$1');
          const list = trainsByNumber.get(cand);
          if (list && list.length > 0) {
            const { primary, alternates } = pickBestTrainVariant(list, options?.service);
            return buildResolvedTrainResult(primary, alternates, isDeadhead);
          }
        }
      }

      // 4e. General numeric fallback (skip X-prefixed equipment moves and yard/duration/flagging prose so numbers aren't misread as passenger trains)
      if (
        !/^X[A-Z]?\d/.test(body) &&
        !/(?:HOURS?|HRS?|MINS?|LUNCH|YARD|SHOP|DRILL|TRACK|TRK|MMC|BLDG|BUILDING|HOLIDAY|FLAG(?:MAN|GING)?|CONTRACTOR|MILEPOST|WORK\s*ORDER|BRIDGE|ZONE|PROJECT|CROSSING|CONSTRUCTION|MAINT)/i.test(
          body
        )
      ) {
        const numMatch = body.match(/(\d{2,4})/);
        if (numMatch) {
          const cand = numMatch[1].replace(/^0+/, '');
          const list = trainsByNumber.get(cand);
          if (list && list.length > 0) {
            const { primary, alternates } = pickBestTrainVariant(list, options?.service);
            return buildResolvedTrainResult(primary, alternates, isDeadhead);
          }
        }
      }

      // 5. No match in pooled timetable
      let fallbackNote: string | null = null;
      if (!skipExtras && isDeadhead) {
        const destCode = upper.replace(/^(DH|DT)/, '');
        const destName = getStationLabelForCode(destCode) || STATION_AFFIX_NAMES[destCode];
        if (destName) {
          fallbackNote = `Deadhead to ${destName}`;
        } else if (/^\d{4}/.test(destCode) || /^SEC\d{4}/.test(destCode)) {
          fallbackNote = 'Train not listed in loaded Employee Schedules';
        }
      }

      return {
        rawCode,
        normalizedCode: upper,
        isDeadhead,
        modifierNote: fallbackNote,
        train: null,
        alternateVariants: [],
        yardMove: null,
      };
    },
    [getIndexesForDate, pickBestTrainVariant, pickBestYardMove]
  );

  const resolveAssignmentCode = useCallback(
    (
      rawCode: string,
      options?: {
        service?: TrainServiceType;
        dayCode?: DayCode;
        isHoliday?: boolean;
        targetDate?: string;
        role?: string;
        terminal?: string;
        isFirstTrain?: boolean;
        isLastTrain?: boolean;
      }
    ): ResolvedTrainLookup => resolveAssignmentCodeInternal(rawCode, options),
    [resolveAssignmentCodeInternal]
  );

  // Cache train/yard-move off-duty resolution across repeated Mon-Fri / CO-AC lookups
  const offDutyResolutionCache = useMemo(
    () => new Map<string, string | null>(),
    [db.files, todayIso]
  );

  const getOffDutyTime: OffDutyLookupFn = useCallback(
    (assignment, options) => {
      const trimmedAssignment = (assignment || '').trim();
      if (/^(Relief Day|Not Scheduled|Personal Relief)/i.test(trimmedAssignment)) return '—';

      const explicitSources = [trimmedAssignment, ...(options?.notes || [])].filter(Boolean);
      for (const src of explicitSources) {
        const explicitMatches = Array.from(
          src.matchAll(
            /(?:OFF\s+DUTY|O\/D|O\.D\.)\s*(?:@|AT|:|-)?\s*(\d{1,2}(?:\s*:\s*\d{2})?\s*(?:A\.?M\.?|P\.?M\.?)|\d{1,2}\s*:\s*\d{2})/gi
          )
        );
        if (explicitMatches.length > 0) {
          const lastExplicit = explicitMatches[explicitMatches.length - 1];
          return formatDutyTime(lastExplicit[1], 0);
        }
      }

      const fallbackFromNotes = (): string => {
        const sources = [...(options?.notes || []), trimmedAssignment].filter(Boolean);
        const noteMins = parseShiftDurationMinutesFromNotes(sources, options?.isHoliday);
        if (noteMins !== null && hasValidDutyTime(options?.onDuty)) {
          return formatDutyTime(options?.onDuty, noteMins);
        }
        if (isDrillOnlyAssignment(trimmedAssignment)) {
          return 'Drill';
        }
        return '—';
      };

      if (!trimmedAssignment) {
        return fallbackFromNotes();
      }

      const isYardDirective =
        isProseYardInstruction(trimmedAssignment) ||
        isSingleReportDirective(trimmedAssignment) ||
        /\b(REPORT\s+TO|YARDMASTER|YDMSTR|DIRECTED\s+BY|MUST\s+BE\s+QUALIFIED|WORK\s+AS\s+DIRECTED|W\.?A\.?D\.?|MMC\s+DRILL|DRILL\s+MMC|YARD\s+DRILL|SHOP\s+DRILL|S\/U\s+&)\b/i.test(
          trimmedAssignment
        );
      if (isYardDirective) {
        const fromNotes = fallbackFromNotes();
        if (fromNotes !== '—') return fromNotes;
        if (isProseYardInstruction(trimmedAssignment)) return '—';
      }

      const normalizedRole = normalizeCrewRole(options?.role) || '';
      const extraMinutes =
        normalizedRole === 'CO' || normalizedRole === 'AC'
          ? 30
          : normalizedRole === 'TC'
            ? 10
            : 0;

      let service: TrainServiceType = options?.service || 'WEEKDAY';
      if (!options?.service) {
        if (options?.isHoliday) {
          service = 'WEEKEND_HOLIDAY';
        } else if (options?.dayCode) {
          service =
            options.dayCode === 'SAT' || options.dayCode === 'SUN'
              ? 'WEEKEND_HOLIDAY'
              : 'WEEKDAY';
        } else if (options?.days && options.days.length > 0) {
          service = options.days.every((d) => d === 'SAT' || d === 'SUN')
            ? 'WEEKEND_HOLIDAY'
            : 'WEEKDAY';
        }
      }

      const dayCode = options?.dayCode || options?.days?.[0];
      const dayBucket =
        dayCode === 'SAT'
          ? 'SAT'
          : dayCode === 'SUN' || Boolean(options?.isHoliday)
            ? 'SUN'
            : 'WK';
      const { cacheKey: fileCacheKey } = getIndexesForDate(options?.targetDate);
      const offDutyCacheKey = `${fileCacheKey}|${service}|${dayBucket}|${options?.isHoliday ? 1 : 0}|${normalizedRole}|${options?.terminal || ''}|${options?.onDuty || ''}|${assignment}`;

      if (offDutyResolutionCache.has(offDutyCacheKey)) {
        const cached = offDutyResolutionCache.get(offDutyCacheKey);
        return cached ? cached : fallbackFromNotes();
      }

      const tokens = splitAssignmentTasks(assignment);
      if (tokens.length === 0) {
        offDutyResolutionCache.set(offDutyCacheKey, null);
        return fallbackFromNotes();
      }

      let trailingFixedMinutes = 0;

      for (let i = tokens.length - 1; i >= 0; i--) {
        const tok = tokens[i].trim();
        if (!tok) continue;
        if (
          /^(REPORT|PROTECT|STANDBY|EXTRA|W\.?A\.?D\.?|WORK\s+AS\s+DIRECTED|IN\s+UNIFORM)(\b|\/|$)/i.test(
            tok
          )
        ) {
          continue;
        }

        const fixedDeadheadMinutes = getFixedDeadheadDurationMinutes(tok);
        if (fixedDeadheadMinutes !== null) {
          trailingFixedMinutes += fixedDeadheadMinutes;
          continue;
        }

        const resolved = resolveAssignmentCodeInternal(tok, {
          service,
          dayCode,
          isHoliday: options?.isHoliday,
          targetDate: options?.targetDate,
          role: options?.role,
          terminal: options?.terminal,
          isLastTrain: trailingFixedMinutes === 0,
          skipExtras: true,
        });

        if (resolved.train) {
          const endTime =
            resolved.train.arriveTime ||
            resolved.train.stops[resolved.train.stops.length - 1]?.time;
          const addMinutes = trailingFixedMinutes > 0 ? trailingFixedMinutes : extraMinutes;
          const formatted = formatDutyTime(endTime, addMinutes);
          offDutyResolutionCache.set(offDutyCacheKey, formatted);
          return formatted;
        }
        if (resolved.yardMove) {
          const addMinutes = trailingFixedMinutes > 0 ? trailingFixedMinutes : extraMinutes;
          const formatted = formatDutyTime(resolved.yardMove.arriveTime, addMinutes);
          offDutyResolutionCache.set(offDutyCacheKey, formatted);
          return formatted;
        }
        offDutyResolutionCache.set(offDutyCacheKey, null);
        return fallbackFromNotes();
      }

      if (trailingFixedMinutes > 0 && options?.onDuty && hasValidDutyTime(options.onDuty)) {
        const formatted = formatDutyTime(options.onDuty, trailingFixedMinutes);
        offDutyResolutionCache.set(offDutyCacheKey, formatted);
        return formatted;
      }

      offDutyResolutionCache.set(offDutyCacheKey, null);
      return fallbackFromNotes();
    },
    [getIndexesForDate, offDutyResolutionCache, resolveAssignmentCodeInternal]
  );

  const upsertTrain = useCallback(
    (train: TrainSchedule) => {
      const div = getTrainDivision(train);
      mutationSeqRef.current += 1;
      hasHydratedIdbRef.current = true;
      setDb((prev) => {
        const activeFile = pickActiveFileForDate(prev.files[div], todayIso);
        const stamped: TrainSchedule = {
          ...train,
          division: div,
          isModified: true,
          updatedAt: new Date().toISOString(),
        };
        if (!activeFile) {
          const created: TimetableFileEntry = normalizeTimetableFileEntry(
            {
              id: `tt_${div}_custom_${Date.now()}`,
              division: div,
              sourceFile: `${DIVISIONS[div].shortLabel} Employee Schedule`,
              effectiveDate: isoDateToUs(todayIso),
              effectiveIsoDate: todayIso,
              totalPages: 0,
              trains: [stamped],
              yardMoves: [],
              uploadedAt: new Date().toISOString(),
            },
            div
          );
          return {
            ...prev,
            files: { ...prev.files, [div]: [created] },
          };
        }
        const nextFiles = prev.files[div].map((f) => {
          if (f.id !== activeFile.id) return f;
          const idx = f.trains.findIndex((t) => t.id === stamped.id);
          const nextTrains =
            idx >= 0
              ? f.trains.map((t, i) => (i === idx ? stamped : t))
              : [stamped, ...f.trains];
          return { ...f, trains: nextTrains };
        });
        return {
          ...prev,
          files: { ...prev.files, [div]: nextFiles },
        };
      });
    },
    [todayIso]
  );

  const deleteTrain = useCallback((trainId: string) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setDb((prev) => ({
      ...prev,
      files: {
        hoboken: prev.files.hoboken.map((f) => ({
          ...f,
          trains: f.trains.filter((t) => t.id !== trainId),
        })),
        newark: prev.files.newark.map((f) => ({
          ...f,
          trains: f.trains.filter((t) => t.id !== trainId),
        })),
      },
    }));
  }, []);

  const resetTrainToBase = useCallback((trainId: string) => {
    mutationSeqRef.current += 1;
    const reqSeq = mutationSeqRef.current;
    void loadDefaultTimetableDatabase().then((defaultDb) => {
      if (mutationSeqRef.current !== reqSeq) return;
      const base =
        defaultDb.files.hoboken.flatMap((f) => f.trains).find((t) => t.id === trainId) ||
        defaultDb.files.newark.flatMap((f) => f.trains).find((t) => t.id === trainId);
      if (!base) return;
      hasHydratedIdbRef.current = true;
      setDb((prev) => ({
        ...prev,
        files: {
          hoboken: prev.files.hoboken.map((f) => ({
            ...f,
            trains: f.trains.map((t) => (t.id === trainId ? tagTrainSource(base, 'hoboken') : t)),
          })),
          newark: prev.files.newark.map((f) => ({
            ...f,
            trains: f.trains.map((t) => (t.id === trainId ? tagTrainSource(base, 'newark') : t)),
          })),
        },
      }));
    });
  }, []);

  // Derived per-source views backed by the single pooled timetable database (up to 2 files per division)
  const sources = useMemo<Record<DivisionId, TimetableSourceState>>(
    () => ({
      hoboken: {
        trains: activeToday.activeHobokenFile?.trains || [],
        yardMoves: activeToday.activeHobokenFile?.yardMoves || [],
        meta: fileToDivisionMeta(activeToday.activeHobokenFile),
        files: db.files.hoboken,
        activeFileId: activeToday.activeHobokenFile?.id || null,
      },
      newark: {
        trains: activeToday.activeNewarkFile?.trains || [],
        yardMoves: activeToday.activeNewarkFile?.yardMoves || [],
        meta: fileToDivisionMeta(activeToday.activeNewarkFile),
        files: db.files.newark,
        activeFileId: activeToday.activeNewarkFile?.id || null,
      },
    }),
    [activeToday, db.files]
  );

  const divisionMeta = useMemo<Record<DivisionId, DivisionTimetableMeta>>(
    () => ({
      hoboken: sources.hoboken.meta,
      newark: sources.newark.meta,
    }),
    [sources]
  );

  const divisionTrainCounts = useMemo<Record<DivisionId, number>>(
    () => ({
      hoboken: sources.hoboken.trains.length,
      newark: sources.newark.trains.length,
    }),
    [sources]
  );

  const importTimetable = useCallback(
    (
      incoming: TimetableDataset,
      _mode: 'merge' | 'replace',
      division?: DivisionId,
      options?: { effectiveDate?: string; replaceFileId?: string; fileId?: string }
    ): ImportTimetableResult => {
      const targetDivision: DivisionId = division || 'hoboken';
      const nowIso = new Date().toISOString();
      const sourceFile =
        getBaseFileName(incoming.meta.sourceFile) ||
        `${DIVISIONS[targetDivision].shortLabel} Employee Schedule`;
      const rawEff = options?.effectiveDate || incoming.meta.effectiveDate;
      const resolvedEff = rawEff
        ? resolveEffectiveDate('', rawEff) || rawEff
        : resolveEffectiveDate(sourceFile, '');
      const effectiveIsoDate = effectiveDateToIso(resolvedEff);
      const effectiveDate = effectiveIsoDate ? isoDateToUs(effectiveIsoDate) : resolvedEff;
      const entryId =
        options?.fileId ||
        `tt_${targetDivision}_${effectiveIsoDate || 'undated'}_${Date.now()}`;

      const currentDb = dbRef.current;
      const refToday = getLocalTodayIso();
      const currentActive = pickActiveFileForDate(currentDb.files[targetDivision], refToday);
      const activeForComparison =
        currentActive && currentActive.id !== options?.replaceFileId ? currentActive : null;

      const classification = classifyDatedFileUpload(
        effectiveIsoDate,
        activeForComparison,
        refToday
      );

      if (classification.outcome === 'scheduled' && effectiveIsoDate) {
        const scheduledEntry: ScheduledTimetableEntry = {
          id: entryId,
          division: targetDivision,
          sourceFile,
          effectiveDate: effectiveDate || isoDateToUs(effectiveIsoDate),
          effectiveIsoDate,
          totalPages: incoming.meta.totalPages || 0,
          trainCount: incoming.trains.length,
          yardMoveCount: incoming.yardMoves.length,
          uploadedAt: nowIso,
        };
        const nextScheduled: Record<DivisionId, ScheduledTimetableEntry[]> = {
          ...scheduledTimetablesRef.current,
          [targetDivision]: upsertScheduledTimetableList(
            scheduledTimetablesRef.current[targetDivision],
            scheduledEntry,
            options?.replaceFileId
          ),
        };
        scheduledTimetablesRef.current = nextScheduled;
        setScheduledTimetables(nextScheduled);
        return {
          outcome: 'scheduled',
          id: entryId,
          effectiveDate: scheduledEntry.effectiveDate,
          effectiveIsoDate,
        };
      }

      if (classification.outcome === 'inactive') {
        const inactiveEntry = toInactiveTimetableEntry(
          {
            id: entryId,
            division: targetDivision,
            sourceFile,
            effectiveDate,
            effectiveIsoDate,
            totalPages: incoming.meta.totalPages || 0,
            uploadedAt: nowIso,
          },
          classification.supersedingEffectiveDate
        );
        setInactiveTimetables((prev) => ({
          ...prev,
          [targetDivision]: upsertInactiveTimetableList(prev[targetDivision], inactiveEntry),
        }));
        return {
          outcome: 'inactive',
          id: entryId,
          effectiveDate,
          effectiveIsoDate,
          supersedingEffectiveDate: classification.supersedingEffectiveDate,
        };
      }

      const entry: TimetableFileEntry = normalizeTimetableFileEntry(
        {
          id: entryId,
          division: targetDivision,
          sourceFile,
          effectiveDate,
          effectiveIsoDate,
          totalPages: incoming.meta.totalPages || 0,
          trains: incoming.trains.map((t) => tagTrainSource(t, targetDivision)),
          yardMoves: incoming.yardMoves.map((m) => tagYardMoveSource(m, targetDivision)),
          uploadedAt: nowIso,
        },
        targetDivision
      );

      const supersededFiles = currentDb.files[targetDivision].filter((f) => {
        if (options?.replaceFileId && f.id === options.replaceFileId) return false;
        if (f.id === entry.id) return false;
        if (entry.effectiveIsoDate && f.effectiveIsoDate === entry.effectiveIsoDate) return false;
        return !f.effectiveIsoDate || f.effectiveIsoDate <= refToday;
      });

      mutationSeqRef.current += 1;
      hasHydratedIdbRef.current = true;

      const syncNextDb: PersistedTimetableDatabase = {
        ...currentDb,
        schemaVersion: TIMETABLE_SCHEMA_VERSION,
        meta: {
          ...currentDb.meta,
          effectiveDate: effectiveDate || currentDb.meta.effectiveDate,
          sourceFile: sourceFile || currentDb.meta.sourceFile,
          totalPages: entry.totalPages || currentDb.meta.totalPages,
        },
        files: {
          ...currentDb.files,
          [targetDivision]: [entry],
        },
      };
      dbRef.current = syncNextDb;

      setDb((prev) => {
        const next: PersistedTimetableDatabase = {
          ...prev,
          schemaVersion: TIMETABLE_SCHEMA_VERSION,
          meta: {
            ...prev.meta,
            effectiveDate: effectiveDate || prev.meta.effectiveDate,
            sourceFile: sourceFile || prev.meta.sourceFile,
            totalPages: entry.totalPages || prev.meta.totalPages,
          },
          files: {
            ...prev.files,
            [targetDivision]: [entry],
          },
        };
        dbRef.current = next;
        return next;
      });

      if (supersededFiles.length > 0) {
        setInactiveTimetables((prev) => ({
          ...prev,
          [targetDivision]: supersededFiles.reduce(
            (acc, f) =>
              upsertInactiveTimetableList(
                acc,
                toInactiveTimetableEntry(f, effectiveDate || null)
              ),
            prev[targetDivision]
          ),
        }));
      }

      const filteredScheduled = scheduledTimetablesRef.current[targetDivision].filter(
        (f) =>
          f.id !== entry.id &&
          !(entry.effectiveIsoDate && f.effectiveIsoDate === entry.effectiveIsoDate) &&
          f.sourceFile.toLowerCase() !== entry.sourceFile.toLowerCase()
      );
      if (filteredScheduled.length !== scheduledTimetablesRef.current[targetDivision].length) {
        const nextSched = {
          ...scheduledTimetablesRef.current,
          [targetDivision]: filteredScheduled,
        };
        scheduledTimetablesRef.current = nextSched;
        setScheduledTimetables(nextSched);
      }

      setInactiveTimetables((prev) => {
        const filtered = prev[targetDivision].filter(
          (f) =>
            !(entry.effectiveIsoDate && f.effectiveIsoDate === entry.effectiveIsoDate) &&
            f.sourceFile.toLowerCase() !== entry.sourceFile.toLowerCase()
        );
        return filtered.length === prev[targetDivision].length
          ? prev
          : { ...prev, [targetDivision]: filtered };
      });

      return {
        outcome: 'active',
        id: entryId,
        effectiveDate,
        effectiveIsoDate,
      };
    },
    []
  );

  // Automatically promote any Scheduled Employee Schedule whose effective date has arrived
  useEffect(() => {
    if (!hasHydratedIdbRef.current || isLoading) return;
    const divisions: DivisionId[] = ['hoboken', 'newark'];
    for (const div of divisions) {
      const due = scheduledTimetables[div]
        .filter((f) => f.effectiveIsoDate <= todayIso)
        .sort(compareDatedFilesAscending);
      for (const scheduled of due) {
        if (promotingScheduledIdsRef.current.has(scheduled.id)) continue;
        promotingScheduledIdsRef.current.add(scheduled.id);
        const seqAtStart = mutationSeqRef.current;
        const isStillScheduled = () =>
          mutationSeqRef.current === seqAtStart &&
          scheduledTimetablesRef.current[div].some((f) => f.id === scheduled.id);
        void (async () => {
          try {
            const record = await getRawSourceFile(
              makeRawFileKey('scheduled_timetable', scheduled.id, div)
            );
            if (!isStillScheduled()) return;
            if (!record || !storedRecordHasBytes(record)) {
              setScheduledTimetables((prev) => ({
                ...prev,
                [div]: prev[div].filter((f) => f.id !== scheduled.id),
              }));
              return;
            }
            const file = storedRecordToFile(record);
            const extracted = await extractUploadedTimetableFile(file);
            if (!isStillScheduled()) return;
            if (extracted.dataset.trains.length > 0 || extracted.dataset.yardMoves.length > 0) {
              const res = importTimetable(
                extracted.dataset,
                'merge',
                div,
                {
                  effectiveDate: extracted.effectiveDisplay || scheduled.effectiveDate,
                  fileId: scheduled.id,
                }
              );
              if (res.outcome === 'active') {
                await saveRawSourceFile({
                  category: 'timetable',
                  division: div,
                  entryId: res.id,
                  file,
                  bytes: record.data,
                });
              }
            }
            await deleteRawSourceFile(
              makeRawFileKey('scheduled_timetable', scheduled.id, div)
            );
            setScheduledTimetables((prev) => ({
              ...prev,
              [div]: prev[div].filter((f) => f.id !== scheduled.id),
            }));
          } finally {
            promotingScheduledIdsRef.current.delete(scheduled.id);
          }
        })();
      }
    }
  }, [isLoading, scheduledTimetables, todayIso, importTimetable]);

  const removeTimetableFile = useCallback((division: DivisionId, fileId: string) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setIsLoading(false);
    void deleteRawSourceFile(makeRawFileKey('timetable', fileId, division));
    const current = dbRef.current;
    const nextFiles: Record<DivisionId, TimetableFileEntry[]> = {
      ...current.files,
      [division]: current.files[division].filter((f) => f.id !== fileId),
    };
    const remainingAll = [...nextFiles.hoboken, ...nextFiles.newark];
    const latest = remainingAll.sort(compareDatedFilesDescending)[0] || null;
    const nextDb: PersistedTimetableDatabase = {
      schemaVersion: TIMETABLE_SCHEMA_VERSION,
      meta: latest
        ? {
            ...current.meta,
            effectiveDate: latest.effectiveDate,
            sourceFile: latest.sourceFile,
            totalPages: latest.totalPages,
          }
        : EMPTY_TIMETABLE_DB.meta,
      files: nextFiles,
    };
    dbRef.current = nextDb;
    lastPersistedDbRef.current = nextDb;
    persistTimetableSnapshot(nextDb);
    setDb(nextDb);
  }, []);

  const removeScheduledTimetableFile = useCallback((division: DivisionId, fileId: string) => {
    mutationSeqRef.current += 1;
    void deleteRawSourceFile(makeRawFileKey('scheduled_timetable', fileId, division));
    const next = {
      ...scheduledTimetablesRef.current,
      [division]: scheduledTimetablesRef.current[division].filter((f) => f.id !== fileId),
    };
    scheduledTimetablesRef.current = next;
    setScheduledTimetables(next);
  }, []);

  const removeInactiveTimetableFile = useCallback((division: DivisionId, fileId: string) => {
    setInactiveTimetables((prev) => ({
      ...prev,
      [division]: prev[division].filter((f) => f.id !== fileId),
    }));
  }, []);

  const reprocessAllEntries = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    const refToday = getLocalTodayIso();
    setDb((prev) => {
      const hobNorm = prev.files.hoboken.map((f) => normalizeTimetableFileEntry(f, 'hoboken'));
      const nwkNorm = prev.files.newark.map((f) => normalizeTimetableFileEntry(f, 'newark'));
      const activeHob = pickActiveFileForDate(hobNorm, refToday);
      const activeNwk = pickActiveFileForDate(nwkNorm, refToday);
      const next: PersistedTimetableDatabase = {
        schemaVersion: TIMETABLE_SCHEMA_VERSION,
        meta: prev.meta,
        files: {
          hoboken: activeHob ? [activeHob] : [],
          newark: activeNwk ? [activeNwk] : [],
        },
      };
      dbRef.current = next;
      return next;
    });
  }, []);

  const clearTimetableDivision = useCallback((division: DivisionId) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setIsLoading(false);
    void deleteRawSourceFilesByPrefix(`timetable:${division}:`);
    void deleteRawSourceFilesByPrefix(`scheduled_timetable:${division}:`);
    const current = dbRef.current;
    const nextFiles: Record<DivisionId, TimetableFileEntry[]> = {
      ...current.files,
      [division]: [],
    };
    const remainingAll = [...nextFiles.hoboken, ...nextFiles.newark];
    const latest = remainingAll.sort(compareDatedFilesDescending)[0] || null;
    const nextDb: PersistedTimetableDatabase = {
      schemaVersion: TIMETABLE_SCHEMA_VERSION,
      meta: latest
        ? {
            ...current.meta,
            effectiveDate: latest.effectiveDate,
            sourceFile: latest.sourceFile,
            totalPages: latest.totalPages,
          }
        : EMPTY_TIMETABLE_DB.meta,
      files: nextFiles,
    };
    dbRef.current = nextDb;
    lastPersistedDbRef.current = nextDb;
    persistTimetableSnapshot(nextDb);
    setDb(nextDb);
    const nextSched = {
      ...scheduledTimetablesRef.current,
      [division]: [],
    };
    scheduledTimetablesRef.current = nextSched;
    setScheduledTimetables(nextSched);
    setInactiveTimetables((prev) => ({
      ...prev,
      [division]: [],
    }));
  }, []);

  const clearAllTimetable = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setIsLoading(false);
    lastPersistedDbRef.current = EMPTY_TIMETABLE_DB;
    persistTimetableSnapshot(EMPTY_TIMETABLE_DB);
    void deleteRawSourceFilesByPrefix('timetable:');
    void deleteRawSourceFilesByPrefix('scheduled_timetable:');
    dbRef.current = EMPTY_TIMETABLE_DB;
    setDb(EMPTY_TIMETABLE_DB);
    scheduledTimetablesRef.current = { ...EMPTY_SCHEDULED_TIMETABLES };
    setScheduledTimetables({ ...EMPTY_SCHEDULED_TIMETABLES });
    setInactiveTimetables({ ...EMPTY_INACTIVE_TIMETABLES });
  }, []);

  const resetAllTimetable = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    const reqSeq = mutationSeqRef.current;
    setIsLoading(true);
    void loadDefaultTimetableDatabase()
      .then((defaultDb) => {
        if (mutationSeqRef.current !== reqSeq) return;
        lastPersistedDbRef.current = defaultDb;
        persistTimetableSnapshot(defaultDb);
        dbRef.current = defaultDb;
        setDb(defaultDb);
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  return {
    sources,
    scheduledTimetables,
    inactiveTimetables,
    trains: activeToday.trains,
    yardMoves: activeToday.yardMoves,
    meta: db.meta,
    divisionMeta,
    divisionTrainCounts,
    modifiedTrainCount,
    isLoading,
    todayIso,
    getTrainsForDate,
    resolveAssignmentCode,
    getOffDutyTime,
    upsertTrain,
    deleteTrain,
    resetTrainToBase,
    importTimetable,
    removeTimetableFile,
    removeScheduledTimetableFile,
    removeInactiveTimetableFile,
    reprocessAllEntries,
    clearTimetableDivision,
    clearAllTimetable,
    resetAllTimetable,
  };
}
