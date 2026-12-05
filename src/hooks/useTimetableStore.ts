import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DayCode,
  DIVISIONS,
  DivisionId,
  TimetableDataset,
  TimetableFileEntry,
  TimetableMeta,
  TrainLineGroup,
  TrainSchedule,
  TrainServiceType,
  YardFuelMove,
} from '../types/schedule';
import {
  isNonTrainDirectiveToken,
  isProseYardInstruction,
  parseShiftDurationMinutesFromNotes,
  splitAssignmentTasks,
} from '../utils/scheduleResolver';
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
  makeRawFileKey,
  pruneRawSourceFilesByCategories,
} from '../utils/rawFileStorage';
import {
  awaitPreloadedTimetable,
  clearPreloadedTimetable,
  getPreloadedTimetable,
} from '../utils/startupPreload';
import { normalizeEquipmentMoveEndpoints } from '../utils/timetableParser';
import {
  extractTrainStationAffixes,
  getStationLabelForCode,
  isKnownStationAffix,
  sliceTrainByStationCodes,
  trimTrainToPassengerStations,
} from '../utils/stationStopSlice';
import {
  compareDatedFilesAscending,
  compareDatedFilesDescending,
  pickActiveFileForDate,
} from './useCrewBoardStore';

export const MAX_TIMETABLE_FILES_PER_DIVISION = 2;

const LEGACY_STORAGE_KEY = 'njt_timetable_pooled_v2';
const IDB_STORAGE_KEY = 'njt_timetable_pooled_v3';
const EMPTY_FLAG_KEY = 'njt_timetable_empty_v3';
const TIMETABLE_PERSISTED_FLAG_KEY = 'njt_timetable_persisted_v3';
const TIMETABLE_CLEAN_RESET_KEY = 'njt_timetable_clean_reset_v1';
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

function upsertDivisionTimetableFile(
  existing: TimetableFileEntry[],
  incoming: TimetableFileEntry,
  replaceFileId?: string
): TimetableFileEntry[] {
  let next: TimetableFileEntry[];

  if (replaceFileId && existing.some((f) => f.id === replaceFileId)) {
    next = existing.map((f) => (f.id === replaceFileId ? incoming : f));
  } else {
    const sameDateIdx = incoming.effectiveIsoDate
      ? existing.findIndex((f) => f.effectiveIsoDate === incoming.effectiveIsoDate)
      : existing.findIndex(
          (f) => f.sourceFile.toLowerCase() === incoming.sourceFile.toLowerCase()
        );

    if (sameDateIdx >= 0) {
      next = existing.map((f, idx) => (idx === sameDateIdx ? incoming : f));
    } else if (existing.length < MAX_TIMETABLE_FILES_PER_DIVISION) {
      next = [...existing, incoming];
    } else {
      const oldest = [...existing].sort(compareDatedFilesAscending)[0];
      next = existing.map((f) => (f.id === oldest.id ? incoming : f));
    }
  }

  return next.sort(compareDatedFilesDescending).slice(0, MAX_TIMETABLE_FILES_PER_DIVISION);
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
          hoboken:
            raw.files.hoboken.length > 1
              ? [...raw.files.hoboken]
                  .sort(compareDatedFilesDescending)
                  .slice(0, MAX_TIMETABLE_FILES_PER_DIVISION)
              : raw.files.hoboken,
          newark:
            raw.files.newark.length > 1
              ? [...raw.files.newark]
                  .sort(compareDatedFilesDescending)
                  .slice(0, MAX_TIMETABLE_FILES_PER_DIVISION)
              : raw.files.newark,
        },
      };
    }

    return {
      schemaVersion: TIMETABLE_SCHEMA_VERSION,
      meta: raw.meta || DEFAULT_TIMETABLE_META,
      files: {
        hoboken: raw.files.hoboken
          .map((f) => normalizeTimetableFileEntry(f, 'hoboken'))
          .sort(compareDatedFilesDescending)
          .slice(0, MAX_TIMETABLE_FILES_PER_DIVISION),
        newark: raw.files.newark
          .map((f) => normalizeTimetableFileEntry(f, 'newark'))
          .sort(compareDatedFilesDescending)
          .slice(0, MAX_TIMETABLE_FILES_PER_DIVISION),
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
  MN: 'Morristown',
  M1: 'Bay Street (Montclair)',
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
  startStationCode?: string | null;
  startStationName?: string | null;
  endStationCode?: string | null;
  endStationName?: string | null;
  train: TrainSchedule | null;
  alternateVariants: TrainSchedule[];
  yardMove: YardFuelMove | null;
}

export type OffDutyLookupFn = (
  assignment: string,
  options?: {
    service?: TrainServiceType;
    dayCode?: DayCode;
    days?: DayCode[];
    isHoliday?: boolean;
    role?: string;
    targetDate?: string;
    onDuty?: string;
    notes?: string[];
  }
) => string;

function formatDutyTime(raw: string | undefined | null, addMinutes = 0): string {
  if (!raw) return '—';
  const m = raw.trim().match(/^(\d{1,2})\s*:\s*(\d{2})\s*(A\.?M\.?|P\.?M\.?)$/i);
  if (!m) return raw.trim() || '—';
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ap = m[3].replace(/\./g, '').toUpperCase();
  if (ap === 'AM') {
    if (h === 12) h = 0;
  } else {
    if (h !== 12) h += 12;
  }
  const totalMinutes = (((h * 60 + min + addMinutes) % 1440) + 1440) % 1440;
  const outH24 = Math.floor(totalMinutes / 60);
  const outMin = totalMinutes % 60;
  const outAp = outH24 >= 12 ? 'PM' : 'AM';
  const outH12 = outH24 % 12 === 0 ? 12 : outH24 % 12;
  return `${String(outH12).padStart(2, '0')}:${String(outMin).padStart(2, '0')} ${outAp}`;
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
  const [isLoading, setIsLoading] = useState<boolean>(() => initialRef.current!.needsAsyncLoad);
  const hasHydratedIdbRef = useRef(!initialRef.current.needsAsyncLoad);
  const skipInitialPersistRef = useRef(initialRef.current.wasAlreadyStamped);
  const mutationSeqRef = useRef(0);
  const lastPersistedDbRef = useRef<PersistedTimetableDatabase | null>(
    initialRef.current.wasAlreadyStamped ? initialRef.current.db : null
  );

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
        if (cancelled || mutationSeqRef.current !== loadSeq) return;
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

  // Keep raw source binary storage synchronized with active Employee Schedule files
  useEffect(() => {
    if (!hasHydratedIdbRef.current || isLoading) return;
    const activeKeys = new Set<string>();
    db.files.hoboken.forEach((f) =>
      activeKeys.add(makeRawFileKey('timetable', f.id, 'hoboken'))
    );
    db.files.newark.forEach((f) =>
      activeKeys.add(makeRawFileKey('timetable', f.id, 'newark'))
    );
    void pruneRawSourceFilesByCategories(['timetable'], activeKeys);
  }, [isLoading, db.files]);

  const activeToday = useMemo(
    () => computeEffectivePooledTimetableForDate(db.files, todayIso),
    [db.files, todayIso]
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
        skipExtras?: boolean;
      }
    ): ResolvedTrainLookup => {
      const { trainsByNumber, movesByCode } = getIndexesForDate(options?.targetDate);
      const upper = rawCode.trim().toUpperCase().replace(/\s+/g, '');
      const isDeadhead = /^(DH|DT)/.test(upper);
      const isTicketCollector = options?.role?.trim().toUpperCase() === 'TC';
      const skipExtras = Boolean(options?.skipExtras);

      if (isNonTrainDirectiveToken(rawCode)) {
        return {
          rawCode,
          normalizedCode: upper,
          isDeadhead: false,
          modifierNote: null,
          train: null,
          alternateVariants: [],
          yardMove: null,
        };
      }

      // Helper: slices matched train & alternates when 2-letter (or SEC) starting/ending station
      // codes are present, and for TC role ensures first/last stops are passenger stations.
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
        const primaryFinal = isTicketCollector
          ? trimTrainToPassengerStations(primarySliced.train, {
              trimStart: !primarySliced.startMatched,
              trimEnd: !primarySliced.endMatched,
            })
          : primarySliced.train;

        const slicedAlternates = skipExtras
          ? []
          : alternates.map((alt) => {
              const altSliced = sliceTrainByStationCodes(alt, startCode, endCode);
              return isTicketCollector
                ? trimTrainToPassengerStations(altSliced.train, {
                    trimStart: !altSliced.startMatched,
                    trimEnd: !altSliced.endMatched,
                  })
                : altSliced.train;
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

      // 4e. General numeric fallback (skip X-prefixed equipment moves like X60/XG21 so they don't match passenger trains)
      if (!/^X[A-Z]?\d/.test(body)) {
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
      if (!assignment) return '—';
      if (/^(Relief Day|Not Scheduled|Personal Relief)/i.test(assignment.trim())) return '—';

      const explicitMatches = Array.from(
        assignment.matchAll(
          /OFF\s+DUTY\s*(?:@|AT|:|-)?\s*(\d{1,2}\s*:\s*\d{2}\s*(?:A\.?M\.?|P\.?M\.?))/gi
        )
      );
      if (explicitMatches.length > 0) {
        const lastExplicit = explicitMatches[explicitMatches.length - 1];
        return formatDutyTime(lastExplicit[1], 0);
      }

      const fallbackFromNotes = (): string => {
        const noteMins = parseShiftDurationMinutesFromNotes(options?.notes, options?.isHoliday);
        if (noteMins !== null && options?.onDuty) {
          return formatDutyTime(options.onDuty, noteMins);
        }
        return '—';
      };

      if (isProseYardInstruction(assignment)) {
        return fallbackFromNotes();
      }

      const normalizedRole = options?.role?.trim().toUpperCase() || '';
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
      const offDutyCacheKey = `${fileCacheKey}|${service}|${dayBucket}|${options?.isHoliday ? 1 : 0}|${normalizedRole}|${assignment}`;

      if (offDutyResolutionCache.has(offDutyCacheKey)) {
        const cached = offDutyResolutionCache.get(offDutyCacheKey);
        return cached ? cached : fallbackFromNotes();
      }

      const tokens = splitAssignmentTasks(assignment);
      if (tokens.length === 0) {
        offDutyResolutionCache.set(offDutyCacheKey, null);
        return fallbackFromNotes();
      }

      for (let i = tokens.length - 1; i >= 0; i--) {
        const tok = tokens[i].trim();
        if (!tok) continue;
        if (/^(REPORT|PROTECT|STANDBY|EXTRA)(\b|\/|$)/i.test(tok)) continue;

        const resolved = resolveAssignmentCodeInternal(tok, {
          service,
          dayCode,
          isHoliday: options?.isHoliday,
          targetDate: options?.targetDate,
          role: options?.role,
          skipExtras: true,
        });

        if (resolved.train) {
          const endTime =
            resolved.train.arriveTime ||
            resolved.train.stops[resolved.train.stops.length - 1]?.time;
          const formatted = formatDutyTime(endTime, extraMinutes);
          offDutyResolutionCache.set(offDutyCacheKey, formatted);
          return formatted;
        }
        if (resolved.yardMove) {
          const formatted = formatDutyTime(resolved.yardMove.arriveTime, extraMinutes);
          offDutyResolutionCache.set(offDutyCacheKey, formatted);
          return formatted;
        }
        offDutyResolutionCache.set(offDutyCacheKey, null);
        return fallbackFromNotes();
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
    ): string => {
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

      mutationSeqRef.current += 1;
      hasHydratedIdbRef.current = true;
      setDb((prev) => ({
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
          [targetDivision]: upsertDivisionTimetableFile(
            prev.files[targetDivision],
            entry,
            options?.replaceFileId
          ),
        },
      }));

      return entryId;
    },
    []
  );

  const removeTimetableFile = useCallback((division: DivisionId, fileId: string) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    void deleteRawSourceFile(makeRawFileKey('timetable', fileId, division));
    setDb((prev) => {
      const nextFiles: Record<DivisionId, TimetableFileEntry[]> = {
        ...prev.files,
        [division]: prev.files[division].filter((f) => f.id !== fileId),
      };
      const remainingAll = [...nextFiles.hoboken, ...nextFiles.newark];
      const latest = remainingAll.sort(compareDatedFilesDescending)[0] || null;
      return {
        schemaVersion: TIMETABLE_SCHEMA_VERSION,
        meta: latest
          ? {
              ...prev.meta,
              effectiveDate: latest.effectiveDate,
              sourceFile: latest.sourceFile,
              totalPages: latest.totalPages,
            }
          : EMPTY_TIMETABLE_DB.meta,
        files: nextFiles,
      };
    });
  }, []);

  const reprocessAllEntries = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    setDb((prev) => ({
      schemaVersion: TIMETABLE_SCHEMA_VERSION,
      meta: prev.meta,
      files: {
        hoboken: prev.files.hoboken
          .map((f) => normalizeTimetableFileEntry(f, 'hoboken'))
          .sort(compareDatedFilesDescending)
          .slice(0, MAX_TIMETABLE_FILES_PER_DIVISION),
        newark: prev.files.newark
          .map((f) => normalizeTimetableFileEntry(f, 'newark'))
          .sort(compareDatedFilesDescending)
          .slice(0, MAX_TIMETABLE_FILES_PER_DIVISION),
      },
    }));
  }, []);

  const clearTimetableDivision = useCallback((division: DivisionId) => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    void deleteRawSourceFilesByPrefix(`timetable:${division}:`);
    setDb((prev) => {
      const nextFiles: Record<DivisionId, TimetableFileEntry[]> = {
        ...prev.files,
        [division]: [],
      };
      const remainingAll = [...nextFiles.hoboken, ...nextFiles.newark];
      const latest = remainingAll.sort(compareDatedFilesDescending)[0] || null;
      return {
        schemaVersion: TIMETABLE_SCHEMA_VERSION,
        meta: latest
          ? {
              ...prev.meta,
              effectiveDate: latest.effectiveDate,
              sourceFile: latest.sourceFile,
              totalPages: latest.totalPages,
            }
          : EMPTY_TIMETABLE_DB.meta,
        files: nextFiles,
      };
    });
  }, []);

  const clearAllTimetable = useCallback(() => {
    mutationSeqRef.current += 1;
    hasHydratedIdbRef.current = true;
    lastPersistedDbRef.current = EMPTY_TIMETABLE_DB;
    persistTimetableSnapshot(EMPTY_TIMETABLE_DB);
    void deleteRawSourceFilesByPrefix('timetable:');
    setDb(EMPTY_TIMETABLE_DB);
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
        setDb(defaultDb);
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  return {
    sources,
    trains: activeToday.trains,
    yardMoves: activeToday.yardMoves,
    meta: db.meta,
    divisionMeta,
    divisionTrainCounts,
    modifiedTrainCount,
    isLoading,
    todayIso,
    resolveAssignmentCode,
    getOffDutyTime,
    upsertTrain,
    deleteTrain,
    resetTrainToBase,
    importTimetable,
    removeTimetableFile,
    reprocessAllEntries,
    clearTimetableDivision,
    clearAllTimetable,
    resetAllTimetable,
  };
}
