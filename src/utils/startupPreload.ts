import { RosterDocument } from '../types/roster';
import { idbGetMany } from './idbStorage';
import { isRosterMarkedEmpty, loadStoredRoster } from './rosterStorage';

const CREWBOARD_IDB_KEY = 'njt_crewboard_pooled_db_v2';
const CREWBOARD_LS_KEY = 'njt_crewboard_pooled_db_v1';
const CREWBOARD_EMPTY_FLAG_KEY = 'njt_crewboard_empty_v2';
const CREWBOARD_PERSISTED_FLAG_KEY = 'njt_crewboard_persisted_v2';
const CREWBOARD_CLEAN_RESET_KEY = 'njt_crewboard_clean_reset_v1';

const TIMETABLE_IDB_KEY = 'njt_timetable_pooled_v3';
const TIMETABLE_EMPTY_FLAG_KEY = 'njt_timetable_empty_v3';
const TIMETABLE_PERSISTED_FLAG_KEY = 'njt_timetable_persisted_v3';
const TIMETABLE_CLEAN_RESET_KEY = 'njt_timetable_clean_reset_v1';

interface StartupPreloadState {
  started: boolean;
  crewBoardResolved: boolean;
  crewBoardData: unknown;
  timetableResolved: boolean;
  timetableData: unknown;
  rosterResolved: boolean;
  rosterData: RosterDocument | null;
  mainIdbPromise: Promise<void> | null;
  rosterPromise: Promise<void> | null;
}

const state: StartupPreloadState = {
  started: false,
  crewBoardResolved: false,
  crewBoardData: null,
  timetableResolved: false,
  timetableData: null,
  rosterResolved: false,
  rosterData: null,
  mainIdbPromise: null,
  rosterPromise: null,
};

function safeGetLs(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Starts parallel IndexedDB reads for Crew Board, Employee Schedules, and Roster
 * as early as possible (before React renders). Crew Board + Timetable share a
 * single IndexedDB open + single readonly transaction.
 */
export function startStartupPreload(): Promise<void> {
  if (state.started) {
    return Promise.all([
      state.mainIdbPromise ?? Promise.resolve(),
      state.rosterPromise ?? Promise.resolve(),
    ]).then(() => {});
  }
  state.started = true;

  const keysToRead: string[] = [];

  // Only preload Crew Board from IndexedDB when it actually needs async IDB hydration
  const cbNeedsIdb =
    safeGetLs(CREWBOARD_CLEAN_RESET_KEY) === '1' &&
    safeGetLs(CREWBOARD_EMPTY_FLAG_KEY) !== '1' &&
    !safeGetLs(CREWBOARD_LS_KEY) &&
    safeGetLs(CREWBOARD_PERSISTED_FLAG_KEY) === '1';

  if (cbNeedsIdb) {
    keysToRead.push(CREWBOARD_IDB_KEY);
  } else {
    state.crewBoardResolved = true;
  }

  // Only preload Timetable from IndexedDB when it actually needs async IDB hydration
  const ttNeedsIdb =
    safeGetLs(TIMETABLE_CLEAN_RESET_KEY) === '1' &&
    safeGetLs(TIMETABLE_EMPTY_FLAG_KEY) !== '1' &&
    safeGetLs(TIMETABLE_PERSISTED_FLAG_KEY) === '1';

  if (ttNeedsIdb) {
    keysToRead.push(TIMETABLE_IDB_KEY);
  } else {
    state.timetableResolved = true;
  }

  if (keysToRead.length > 0) {
    state.mainIdbPromise = idbGetMany(keysToRead)
      .then((results) => {
        if (cbNeedsIdb) {
          state.crewBoardData = results[CREWBOARD_IDB_KEY] ?? null;
          state.crewBoardResolved = true;
        }
        if (ttNeedsIdb) {
          state.timetableData = results[TIMETABLE_IDB_KEY] ?? null;
          state.timetableResolved = true;
        }
      })
      .catch(() => {
        state.crewBoardResolved = true;
        state.timetableResolved = true;
      });
  } else {
    state.mainIdbPromise = Promise.resolve();
  }

  // Preload Roster in parallel from its own IndexedDB database
  if (isRosterMarkedEmpty()) {
    state.rosterData = null;
    state.rosterResolved = true;
    state.rosterPromise = Promise.resolve();
  } else {
    state.rosterPromise = loadStoredRoster()
      .then((doc) => {
        state.rosterData = doc;
        state.rosterResolved = true;
      })
      .catch(() => {
        state.rosterData = null;
        state.rosterResolved = true;
      });
  }

  return Promise.all([state.mainIdbPromise, state.rosterPromise]).then(() => {});
}

/**
 * Awaits the startup preload up to `maxWaitMs` so normal IndexedDB loads (5–30ms)
 * hydrate synchronously on Frame 1 without ever delaying initial render past `maxWaitMs`.
 */
export function awaitStartupPreloadWithBudget(maxWaitMs = 150): Promise<void> {
  const preload = startStartupPreload();
  if (state.crewBoardResolved && state.timetableResolved && state.rosterResolved) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve();
      }
    }, maxWaitMs);

    preload.finally(() => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

export function getPreloadedCrewBoard(): { resolved: boolean; data: unknown } {
  return { resolved: state.crewBoardResolved, data: state.crewBoardData };
}

export async function awaitPreloadedCrewBoard(): Promise<unknown> {
  if (!state.started) {
    startStartupPreload();
  }
  if (state.mainIdbPromise) {
    await state.mainIdbPromise;
  }
  return state.crewBoardData;
}

export function getPreloadedTimetable(): { resolved: boolean; data: unknown } {
  return { resolved: state.timetableResolved, data: state.timetableData };
}

export async function awaitPreloadedTimetable(): Promise<unknown> {
  if (!state.started) {
    startStartupPreload();
  }
  if (state.mainIdbPromise) {
    await state.mainIdbPromise;
  }
  return state.timetableData;
}

export function getPreloadedRoster(): { resolved: boolean; data: RosterDocument | null } {
  return { resolved: state.rosterResolved, data: state.rosterData };
}

export async function awaitPreloadedRoster(): Promise<RosterDocument | null> {
  if (!state.started) {
    startStartupPreload();
  }
  if (state.rosterPromise) {
    await state.rosterPromise;
  }
  return state.rosterData;
}

export function clearPreloadedCrewBoard(): void {
  state.crewBoardData = null;
}

export function clearPreloadedTimetable(): void {
  state.timetableData = null;
}

export function clearPreloadedRoster(): void {
  state.rosterData = null;
}
