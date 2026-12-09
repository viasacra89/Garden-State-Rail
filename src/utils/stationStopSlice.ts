import { NJ_TRANSIT_STATION_CODES } from '../data/stationCodes';
import { TrainSchedule, TrainStop } from '../types/schedule';

/**
 * Curated station-name candidates for 2-letter (and SEC) NJ TRANSIT station & crewboard codes.
 * Ordered by priority per code; disambiguated dynamically against each train's actual stop list
 * (e.g., BF -> Bloomfield on Montclair-Boonton vs Broadway on Bergen County;
 *  MD -> Madison on Morristown Line vs Middletown NY on Port Jervis;
 *  MA -> Aberdeen-Matawan on NJCL vs Madison on Morristown Line;
 *  RY -> Rahway on NEC/NJCL vs Ramsey on Main/Bergen;
 *  UM -> Upper Montclair on Montclair-Boonton vs Port Morris Yard on Morristown Line).
 */
const STATION_CODE_ALIASES: Record<string, string[]> = {
  // Major terminals & dual-name stations
  NY: ['PENN STATION NEW YORK', 'NEW YORK PENN STATION'],
  HB: ['HOBOKEN', 'HOBOKEN TERMINAL'],
  ND: ['NEWARK BROAD ST', 'NEWARK BROAD STREET'],
  BR: ['NEWARK BROAD ST', 'NEWARK BROAD STREET'],
  NP: ['NEWARK PENN STATION'],
  NW: ['NEWARK PENN STATION'],
  NA: ["NEWARK INT'L AIRPORT", 'NEWARK LIBERTY INTERNATIONAL AIRPORT'],
  NI: ["NEWARK INT'L AIRPORT", 'NEWARK LIBERTY INTERNATIONAL AIRPORT'],
  TR: ['TRENTON STATION', 'TRENTON TRANSIT CENTER'],
  PH: ['PHILADELPHIA 30TH ST', 'PHILADELPHIA 30TH STREET'],
  PN: ['PENNSAUKEN', 'PENNSAUKEN TRANSIT CENTER'],
  SC: ['SECAUCUS', 'SECAUCUS JUNCTION'],
  TS: ['SECAUCUS', 'SECAUCUS JUNCTION'],
  SEC: ['SECAUCUS', 'SECAUCUS JUNCTION'],

  // Abbreviations that differ between timetable, crewboard, and stationCodes.ts
  HI: ['HIGHLAND AVE', 'HIGHLAND AVENUE'],
  MT: ['MOUNTAIN STA', 'MOUNTAIN STATION'],
  UV: ['MONTCLAIR STATE UNIV', 'MONTCLAIR STATE UNIVERSITY'],
  GK: ['GLEN ROCK (BORO HALL)', 'GLEN ROCK BORO HALL'],
  RS: ['GLEN ROCK'],
  CW: ['SALISBURY MILLS', 'SALISBURY MILLS CORNWALL'],
  CN: ['CONVENT', 'CONVENT STATION'],
  ED: ['EDISON STATION', 'EDISON'],
  RM: ['HARRIMAN STATION', 'HARRIMAN'],
  M1: ['MONTCLAIR STATE UNIV', 'MONTCLAIR STATE UNIVERSITY'],
  MC: ['BAY STREET (MONTCLAIR)'],
  MX: ['MORRIS PLAINS'],
  DE: ['DENVILLE'],
  DV: ['DENVILLE'],
  UP: ['UPPER MONTCLAIR'],
  HK: ['HACKETTSTOWN'],
  HQ: ['HACKETTSTOWN'],
  LO: ['LAKE HOPATCONG'],
  HP: ['LAKE HOPATCONG'],
  BO: ['BOONTON'],
  BN: ['BOONTON'],
  MI: ['MIDDLETOWN'],
  HF: ['HAMILTON'],
  RP: ['ROSELLE PARK'],
  CR: ['CRANFORD (NJT - RV)', 'CRANFORD'],
  UN: ['UNION STATION', 'UNION'],
  DU: ['DUNELLEN'],

  // Dual-context codes disambiguated by the train's actual stops
  BB: ['BOUND BROOK', 'BRADLEY BEACH'],
  BF: ['BLOOMFIELD', 'BROADWAY', 'BROADWAY (FAIR LAWN)'],
  EL: ['ELIZABETH', 'ELBERON'],
  MD: ['MADISON', 'MIDDLETOWN, NY', 'MIDDLETOWN NY'],
  MA: ['ABERDEEN-MATAWAN', 'MADISON'],
  MN: ['BAY STREET (MONTCLAIR)', 'MONTCLAIR STATE UNIV', 'MORRISTOWN'],
  MO: ['MORRISTOWN', 'BAY STREET (MONTCLAIR)'],
  RY: ['RAHWAY', 'RAMSEY', 'RARITAN YARD'],
  RW: ['RIDGEWOOD', 'RAHWAY'],
  UM: ['UPPER MONTCLAIR', 'PORT MORRIS YARD'],

  // Yards & special terminals
  YD: ['DOVER YARD', 'ORCHARD STREET', 'DOVER'],
  GN: ['GREAT NOTCH YARD', 'GREAT NOTCH YARD STUB'],
  SS: ['SUNNYSIDE YARD'],
  YN: ['SUNNYSIDE YARD'],
  HU: ['HUDSON YARD'],
  HY: ['HUDSON YARD'],
  MM: ['MMC YARD (NJT - HL)', 'MMC YARD', 'SANFORDS (MMC)'],
  MY: ['MY (AMTRAK-MV)', 'MORRISVILLE YARD'],
  PM: ['PORT MORRIS YARD'],
  YR: ['RARITAN YARD'],
  SY: ['SUFFERN YARD'],
  WY: ['WALDWICK YARD'],
};

const STATION_CODES_BY_CODE: Map<string, string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const entry of NJ_TRANSIT_STATION_CODES) {
    const key = entry.code.toUpperCase();
    const list = map.get(key) || [];
    if (!list.includes(entry.station)) {
      list.push(entry.station);
    }
    map.set(key, list);
  }
  return map;
})();

function normalizeWords(value: string): string {
  return value
    .toUpperCase()
    .replace(/['’]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function stripGenericStationSuffix(words: string): string {
  return words
    .replace(/\b(TRANSIT CENTER|JUNCTION|TERMINAL|STATION|STA)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface NormalizedStopInfo {
  index: number;
  isStop: boolean;
  isArrive: boolean;
  isDepart: boolean;
  fullWords: string;
  baseWords: string;
  strippedWords: string;
}

function normalizeStop(stop: TrainStop, index: number): NormalizedStopInfo {
  const upper = stop.station.trim().toUpperCase();
  const isArrive = /\s*-\s*ARRIVE$/.test(upper);
  const isDepart = /\s*-\s*DEPART$/.test(upper);
  const withoutArrDep = upper.replace(/\s*-\s*(ARRIVE|DEPART)$/, '').trim();
  const withoutLineTag = withoutArrDep
    .replace(/\s*\((?:NJT\s*-\s*[A-Z]{2}|MC|ME|MB|HL|SL)\)\s*$/, '')
    .trim();

  const fullWords = normalizeWords(withoutArrDep);
  const baseWords = normalizeWords(withoutLineTag);
  const strippedWords = stripGenericStationSuffix(baseWords);

  return {
    index,
    isStop: stop.isStop,
    isArrive,
    isDepart,
    fullWords,
    baseWords,
    strippedWords,
  };
}

/**
 * Removes trailing " - ARRIVE" / " - DEPART" for clean route summary labels
 * (e.g., "NEWARK BROAD ST. - DEPART" -> "NEWARK BROAD ST.").
 */
export function cleanStationDisplayName(stationName: string): string {
  return stationName.trim().replace(/\s*-\s*(ARRIVE|DEPART)$/i, '').trim();
}

/**
 * Returns ordered candidate station names for a 2-letter (or SEC) station code.
 */
export function getStationCandidatesForCode(code: string): string[] {
  const upper = code.trim().toUpperCase();
  if (!upper) return [];

  const result: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const key = normalizeWords(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(name);
  };

  const aliases = STATION_CODE_ALIASES[upper];
  if (aliases) {
    aliases.forEach(add);
  }

  const official = STATION_CODES_BY_CODE.get(upper);
  if (official) {
    official.forEach(add);
  }

  return result;
}

/**
 * Returns true if the string is a valid 2-letter station affix (or SEC) recognized by our lookup.
 */
export function isKnownStationAffix(code: string): boolean {
  const upper = code.trim().toUpperCase();
  if (!/^(?:[A-Z]{2}|SEC|M1)$/.test(upper)) return false;
  return getStationCandidatesForCode(upper).length > 0;
}

/**
 * Returns a human-readable station label for a station code, preferring the matched timetable stop name.
 */
export function getStationLabelForCode(code: string, matchedStopName?: string | null): string | null {
  if (matchedStopName) {
    return cleanStationDisplayName(matchedStopName);
  }
  const upper = code.trim().toUpperCase();
  const official = STATION_CODES_BY_CODE.get(upper);
  if (official && official.length === 1) {
    return official[0];
  }
  const aliases = STATION_CODE_ALIASES[upper];
  if (aliases && aliases.length > 0) {
    return aliases[0];
  }
  return official?.[0] || null;
}

function stopMatchesCandidate(stopInfo: NormalizedStopInfo, candidateName: string): boolean {
  const candWords = normalizeWords(candidateName);
  if (!candWords) return false;

  // 1. Exact word match against base or full station name
  if (stopInfo.baseWords === candWords || stopInfo.fullWords === candWords) {
    return true;
  }

  // 2. Match after stripping generic station words ("STATION", "TERMINAL", "TRANSIT CENTER", "JUNCTION")
  const candStripped = stripGenericStationSuffix(candWords);
  if (candStripped.length >= 4 && stopInfo.strippedWords === candStripped) {
    return true;
  }

  return false;
}

/**
 * Finds the stop index in `stops` corresponding to a 2-letter (or SEC) station code.
 * - For `role === 'START'`, prefers `- DEPART` when a station has both ARRIVE and DEPART rows.
 * - For `role === 'END'`, prefers `- ARRIVE` when a station has both ARRIVE and DEPART rows.
 */
export function findStopIndexForStationCode(
  stops: TrainStop[],
  code: string,
  role: 'START' | 'END'
): number {
  const candidates = getStationCandidatesForCode(code);
  if (candidates.length === 0 || stops.length === 0) return -1;

  const normalizedStops = stops.map((s, idx) => normalizeStop(s, idx));

  for (const cand of candidates) {
    const matched = normalizedStops.filter((s) => stopMatchesCandidate(s, cand));
    if (matched.length === 0) continue;

    // Prefer scheduled passenger stops over pass-through timing points when available
    const passengerStops = matched.filter((s) => s.isStop);
    const pool = passengerStops.length > 0 ? passengerStops : matched;

    if (pool.length === 1) return pool[0].index;

    if (role === 'START') {
      const departRow = pool.find((s) => s.isDepart);
      return departRow ? departRow.index : pool[0].index;
    } else {
      const arriveRow = pool.find((s) => s.isArrive);
      return arriveRow ? arriveRow.index : pool[pool.length - 1].index;
    }
  }

  return -1;
}

export interface ParsedTrainStationAffixes {
  startCode: string | null;
  endCode: string | null;
}

/**
 * Extracts a 2-letter (or SEC) starting station prefix preceding the train number
 * and/or a 2-letter (or SEC) ending station suffix following the train number.
 *
 * Examples:
 * - "BR0419"    (train "419")  -> { startCode: "BR", endCode: null }
 * - "6612NY"    (train "6612") -> { startCode: null, endCode: "NY" }
 * - "BR0419SU"  (train "419")  -> { startCode: "BR", endCode: "SU" }
 * - "DHDO0854"  (train "854")  -> { startCode: "DO", endCode: null }
 * - "DH0880UM"  (train "880")  -> { startCode: null, endCode: "UM" }
 * - "DO1070M1"  (train "1070") -> { startCode: "DO", endCode: "M1" }
 * - "M16216"    (train "6216") -> { startCode: "M1", endCode: null }
 */
export function extractTrainStationAffixes(
  rawCode: string,
  matchedTrainNumber: string,
  isDeadhead: boolean
): ParsedTrainStationAffixes {
  const upper = rawCode.trim().toUpperCase().replace(/\s+/g, '');
  const body = isDeadhead ? upper.replace(/^(DH|DT)/, '') : upper;
  const core = matchedTrainNumber.trim().toUpperCase();
  if (!body || !core) return { startCode: null, endCode: null };

  const escapedCore = core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const coreRegex = /^\d+$/.test(core)
    ? new RegExp(`0*${escapedCore}`)
    : new RegExp(escapedCore);

  const match = body.match(coreRegex);
  if (!match || match.index === undefined) {
    return { startCode: null, endCode: null };
  }

  const prefix = body.slice(0, match.index);
  const suffix = body.slice(match.index + match[0].length);

  const startCode =
    /^(?:[A-Z]{2}|SEC|M1)$/.test(prefix) && isKnownStationAffix(prefix) ? prefix : null;
  const endCode =
    /^(?:[A-Z]{2}|SEC|M1)$/.test(suffix) && isKnownStationAffix(suffix) ? suffix : null;

  return { startCode, endCode };
}

export interface SlicedTrainResult {
  train: TrainSchedule;
  isSliced: boolean;
  startMatched: boolean;
  endMatched: boolean;
  startStationName: string | null;
  endStationName: string | null;
}

/**
 * Slices a TrainSchedule's stops, origin, destination, departTime, and arriveTime
 * based on optional starting and/or ending station codes.
 * Never mutates the original TrainSchedule object.
 */
export function sliceTrainByStationCodes(
  train: TrainSchedule,
  startCode: string | null,
  endCode: string | null
): SlicedTrainResult {
  if ((!startCode && !endCode) || train.stops.length === 0) {
    return {
      train,
      isSliced: false,
      startMatched: false,
      endMatched: false,
      startStationName: null,
      endStationName: null,
    };
  }

  const startIdx = startCode
    ? findStopIndexForStationCode(train.stops, startCode, 'START')
    : -1;
  const endIdx = endCode
    ? findStopIndexForStationCode(train.stops, endCode, 'END')
    : -1;

  const startMatched = startIdx >= 0;
  const endMatched = endIdx >= 0;

  if (!startMatched && !endMatched) {
    return {
      train,
      isSliced: false,
      startMatched: false,
      endMatched: false,
      startStationName: null,
      endStationName: null,
    };
  }

  const sliceStart = startMatched ? startIdx : 0;
  const sliceEnd = endMatched ? endIdx : train.stops.length - 1;

  // Guard against inverted range (e.g. an out-of-order code)
  if (sliceStart > sliceEnd) {
    return {
      train,
      isSliced: false,
      startMatched: false,
      endMatched: false,
      startStationName: null,
      endStationName: null,
    };
  }

  const slicedStops = train.stops.slice(sliceStart, sliceEnd + 1);
  const firstStop = slicedStops[0];
  const lastStop = slicedStops[slicedStops.length - 1];

  const isActuallySliced = sliceStart > 0 || sliceEnd < train.stops.length - 1;

  const slicedTrain: TrainSchedule = {
    ...train,
    origin: cleanStationDisplayName(firstStop.station),
    departTime: firstStop.time,
    destination: cleanStationDisplayName(lastStop.station),
    arriveTime: lastStop.time,
    stops: slicedStops,
  };

  return {
    train: slicedTrain,
    isSliced: isActuallySliced,
    startMatched,
    endMatched,
    startStationName: startMatched ? cleanStationDisplayName(firstStop.station) : null,
    endStationName: endMatched ? cleanStationDisplayName(lastStop.station) : null,
  };
}

const NON_STATION_EXACT = new Set([
  'ORCHARD STREET',
  'SANFORDS (MMC)',
  'MY (AMTRAK-MV)',
  'BEACH (MB)',
  'BRAD',
  'EAST COLE',
  'COUNTY',
  'RARE',
  'ROSEVILLE AVE. (MC)',
  'PENN STATION WEST',
  'WEST SECAUCUS',
  'TERMINAL',
]);

/**
 * Returns true if a timetable location name represents a yard, interlocking, or non-passenger
 * timing point rather than a passenger station.
 */
export function isNonStationLocation(stationName: string): boolean {
  const upper = stationName.trim().toUpperCase();
  if (!upper) return true;
  if (NON_STATION_EXACT.has(upper)) return true;
  if (/\bYARD\b|\bINTERLOCKING\b|\bJCT\.?\b|\(NJT\s*-\s*HL\)|\(AMTRAK-MV\)|\(MMC\)|\(MB\)/.test(upper)) {
    return true;
  }
  if (/^CP[\s-]/.test(upper)) return true;
  return false;
}

/**
 * Returns true if a TrainStop is an active passenger station stop (not a yard or interlocking).
 */
export function isPassengerStationStop(stop: TrainStop): boolean {
  return stop.isStop && !isNonStationLocation(stop.station);
}

/**
 * Trims leading and/or trailing yard/non-station stops off a train so that the first and/or last
 * stop is a passenger station (used for Ticket Collector / TC role schedules).
 * Leaves equipment moves and trains with fewer than two passenger stations unchanged.
 */
export function trimTrainToPassengerStations(
  train: TrainSchedule,
  options?: { trimStart?: boolean; trimEnd?: boolean }
): TrainSchedule {
  if (train.isEquipmentMove || train.stops.length < 2) return train;

  const trimStart = options?.trimStart ?? true;
  const trimEnd = options?.trimEnd ?? true;
  if (!trimStart && !trimEnd) return train;

  let startIdx = 0;
  if (trimStart) {
    startIdx = train.stops.findIndex(isPassengerStationStop);
    if (startIdx < 0) return train;
    // If the matched starting station has an ARRIVE row immediately followed by its DEPART row,
    // start on the DEPART row for an accurate departure time.
    if (
      startIdx + 1 < train.stops.length &&
      /\s*-\s*ARRIVE$/i.test(train.stops[startIdx].station) &&
      /\s*-\s*DEPART$/i.test(train.stops[startIdx + 1].station) &&
      cleanStationDisplayName(train.stops[startIdx].station).toUpperCase() ===
        cleanStationDisplayName(train.stops[startIdx + 1].station).toUpperCase()
    ) {
      startIdx += 1;
    }
  }

  let endIdx = train.stops.length - 1;
  if (trimEnd) {
    endIdx = -1;
    for (let i = train.stops.length - 1; i >= 0; i--) {
      if (isPassengerStationStop(train.stops[i])) {
        endIdx = i;
        break;
      }
    }
    if (endIdx < 0) return train;
    // If the matched ending station has a DEPART row immediately preceded by its ARRIVE row,
    // end on the ARRIVE row for an accurate arrival time.
    if (
      endIdx - 1 >= 0 &&
      /\s*-\s*DEPART$/i.test(train.stops[endIdx].station) &&
      /\s*-\s*ARRIVE$/i.test(train.stops[endIdx - 1].station) &&
      cleanStationDisplayName(train.stops[endIdx].station).toUpperCase() ===
        cleanStationDisplayName(train.stops[endIdx - 1].station).toUpperCase()
    ) {
      endIdx -= 1;
    }
  }

  if (startIdx >= endIdx) return train;
  if (startIdx === 0 && endIdx === train.stops.length - 1) return train;

  const trimmedStops = train.stops.slice(startIdx, endIdx + 1);
  const firstStop = trimmedStops[0];
  const lastStop = trimmedStops[trimmedStops.length - 1];

  return {
    ...train,
    origin: cleanStationDisplayName(firstStop.station),
    departTime: firstStop.time,
    destination: cleanStationDisplayName(lastStop.station),
    arriveTime: lastStop.time,
    stops: trimmedStops,
  };
}

const TERMINAL_STATION_CANDIDATES: Record<string, string[]> = {
  'NEW YORK': ['PENN STATION NEW YORK', 'NEW YORK PENN STATION'],
  SUNNYSIDE: ['PENN STATION NEW YORK', 'NEW YORK PENN STATION'],
  'SUNNYSIDE YARD': ['PENN STATION NEW YORK', 'NEW YORK PENN STATION'],
  NEWARK: ['NEWARK PENN STATION', 'NEWARK BROAD ST', 'NEWARK BROAD STREET'],
  'NEWARK YARD': ['NEWARK PENN STATION', 'NEWARK BROAD ST', 'NEWARK BROAD STREET'],
  HOBOKEN: ['HOBOKEN', 'HOBOKEN TERMINAL'],
  'HOBOKEN YARD': ['HOBOKEN', 'HOBOKEN TERMINAL'],
  TRENTON: ['TRENTON STATION', 'TRENTON TRANSIT CENTER', 'TRENTON'],
  'TRENTON YARD': ['TRENTON STATION', 'TRENTON TRANSIT CENTER', 'TRENTON'],
  MORRISVILLE: ['TRENTON STATION', 'TRENTON TRANSIT CENTER', 'TRENTON'],
  'MORRISVILLE YARD': ['TRENTON STATION', 'TRENTON TRANSIT CENTER', 'TRENTON'],
  DOVER: ['DOVER'],
  'DOVER YARD': ['DOVER'],
  'GREAT NOTCH': ['MONTCLAIR STATE UNIV', 'MONTCLAIR STATE UNIVERSITY', 'GREAT NOTCH'],
  'PORT MORRIS': ['PORT MORRIS', 'LAKE HOPATCONG', 'NETCONG'],
  'PORT MORRIS YARD': ['PORT MORRIS', 'LAKE HOPATCONG', 'NETCONG'],
  'JERSEY AVE': ['JERSEY AVENUE', 'JERSEY AVE'],
  'JERSEY AVE YARD': ['JERSEY AVENUE', 'JERSEY AVE'],
  'JERSEY AVENUE': ['JERSEY AVENUE', 'JERSEY AVE'],
  COUNTY: ['JERSEY AVENUE', 'JERSEY AVE', 'NEW BRUNSWICK'],
  'COUNTY YARD': ['JERSEY AVENUE', 'JERSEY AVE', 'NEW BRUNSWICK'],
  PHILADELPHIA: ['PHILADELPHIA 30TH ST', 'PHILADELPHIA 30TH STREET', '30TH STREET STATION'],
  'ATLANTIC CITY': ['ATLANTIC CITY', 'ATLANTIC CITY RAIL TERMINAL'],
  'ATLANTIC CITY YARD': ['ATLANTIC CITY', 'ATLANTIC CITY RAIL TERMINAL'],
  'PRINCETON JCT': ['PRINCETON JCT', 'PRINCETON JUNCTION'],
  SECAUCUS: ['SECAUCUS', 'SECAUCUS JUNCTION'],
  CRANFORD: ['CRANFORD (NJT - RV)', 'CRANFORD'],
  UNION: ['UNION STATION', 'UNION'],
  'BAY HEAD': ['BAY HEAD'],
  'BAY HEAD YARD': ['BAY HEAD'],
  'LONG BRANCH': ['LONG BRANCH'],
  'LONG BRANCH YARD': ['LONG BRANCH'],
  RARITAN: ['RARITAN'],
  'RARITAN YARD': ['RARITAN'],
  'SOUTH AMBOY': ['SOUTH AMBOY'],
  'SOUTH AMBOY YARD': ['SOUTH AMBOY'],
};

/**
 * Returns ordered candidate timetable station names for a CrewJob terminal label
 * (e.g. "DOVER" -> ["DOVER"], "NEWARK" -> ["NEWARK PENN STATION", "NEWARK BROAD ST", ...]).
 */
export function getStationCandidatesForTerminal(terminal: string): string[] {
  const upper = terminal.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!upper) return [];

  const result: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const key = normalizeWords(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(name);
  };

  const mapped = TERMINAL_STATION_CANDIDATES[upper];
  if (mapped) {
    mapped.forEach(add);
  }

  const withoutYard = upper.replace(/\s+YARD$/, '').trim();
  if (withoutYard && withoutYard !== upper) {
    const baseMapped = TERMINAL_STATION_CANDIDATES[withoutYard];
    if (baseMapped) {
      baseMapped.forEach(add);
    }
    add(withoutYard);
  }

  if (/^(?:[A-Z]{2}|SEC|M1)$/.test(upper)) {
    getStationCandidatesForCode(upper).forEach(add);
  }

  add(upper);
  return result;
}

/**
 * Finds the stop index in `stops` matching a CrewJob terminal name.
 * Prefers scheduled passenger stops (`isStop`) and `- DEPART` for START / `- ARRIVE` for END.
 */
export function findStopIndexForTerminal(
  stops: TrainStop[],
  terminal: string,
  role: 'START' | 'END'
): number {
  const candidates = getStationCandidatesForTerminal(terminal);
  if (candidates.length === 0 || stops.length === 0) return -1;

  const normalizedStops = stops.map((s, idx) => normalizeStop(s, idx));

  for (const cand of candidates) {
    const matched = normalizedStops.filter((s) => stopMatchesCandidate(s, cand));
    if (matched.length === 0) continue;

    const passengerStops = matched.filter((s) => s.isStop);
    const pool = passengerStops.length > 0 ? passengerStops : matched;

    if (pool.length === 1) return pool[0].index;

    if (role === 'START') {
      const departRow = pool.find((s) => s.isDepart);
      return departRow ? departRow.index : pool[0].index;
    } else {
      const arriveRow = pool.find((s) => s.isArrive);
      return arriveRow ? arriveRow.index : pool[pool.length - 1].index;
    }
  }

  return -1;
}

/**
 * Slices a TrainSchedule so that a TC job's first train starts at the job's Terminal
 * and/or last train ends at the job's Terminal (when that Terminal appears on the train's route).
 * Never mutates the original TrainSchedule object.
 */
export function sliceTrainByTerminal(
  train: TrainSchedule,
  terminal: string | undefined | null,
  options: { startAtTerminal?: boolean; endAtTerminal?: boolean }
): SlicedTrainResult {
  const startAtTerminal = Boolean(options.startAtTerminal);
  const endAtTerminal = Boolean(options.endAtTerminal);

  if (!terminal || (!startAtTerminal && !endAtTerminal) || train.stops.length < 2) {
    return {
      train,
      isSliced: false,
      startMatched: false,
      endMatched: false,
      startStationName: null,
      endStationName: null,
    };
  }

  const lastIdx = train.stops.length - 1;
  const termStartIdx = startAtTerminal
    ? findStopIndexForTerminal(train.stops, terminal, 'START')
    : -1;
  const termEndIdx = endAtTerminal
    ? findStopIndexForTerminal(train.stops, terminal, 'END')
    : -1;

  let sliceStart = 0;
  let sliceEnd = lastIdx;
  let startMatched = false;
  let endMatched = false;

  if (startAtTerminal && endAtTerminal) {
    // Single-movement-leg train: apply both only if terminal appears twice in valid order;
    // otherwise respect an endpoint that already sits at the terminal, or anchor the start.
    if (termStartIdx >= 0 && termEndIdx >= 0 && termStartIdx < termEndIdx) {
      sliceStart = termStartIdx;
      sliceEnd = termEndIdx;
      startMatched = true;
      endMatched = true;
    } else if (termStartIdx === 0) {
      startMatched = true;
    } else if (termEndIdx === lastIdx) {
      endMatched = true;
    } else if (termStartIdx > 0 && termStartIdx < lastIdx) {
      sliceStart = termStartIdx;
      startMatched = true;
    } else if (termEndIdx > 0 && termEndIdx < lastIdx) {
      sliceEnd = termEndIdx;
      endMatched = true;
    }
  } else if (startAtTerminal) {
    if (termStartIdx >= 0 && termStartIdx < lastIdx) {
      sliceStart = termStartIdx;
      startMatched = true;
    }
  } else if (endAtTerminal) {
    if (termEndIdx > 0 && termEndIdx <= lastIdx) {
      sliceEnd = termEndIdx;
      endMatched = true;
    }
  }

  if ((!startMatched && !endMatched) || sliceStart >= sliceEnd) {
    return {
      train,
      isSliced: false,
      startMatched: false,
      endMatched: false,
      startStationName: null,
      endStationName: null,
    };
  }

  const isActuallySliced = sliceStart > 0 || sliceEnd < lastIdx;
  if (!isActuallySliced) {
    return {
      train,
      isSliced: false,
      startMatched,
      endMatched,
      startStationName: startMatched ? cleanStationDisplayName(train.stops[0].station) : null,
      endStationName: endMatched ? cleanStationDisplayName(train.stops[lastIdx].station) : null,
    };
  }

  const slicedStops = train.stops.slice(sliceStart, sliceEnd + 1);
  const firstStop = slicedStops[0];
  const lastStop = slicedStops[slicedStops.length - 1];

  return {
    train: {
      ...train,
      origin: cleanStationDisplayName(firstStop.station),
      departTime: firstStop.time,
      destination: cleanStationDisplayName(lastStop.station),
      arriveTime: lastStop.time,
      stops: slicedStops,
    },
    isSliced: true,
    startMatched,
    endMatched,
    startStationName: startMatched ? cleanStationDisplayName(firstStop.station) : null,
    endStationName: endMatched ? cleanStationDisplayName(lastStop.station) : null,
  };
}
