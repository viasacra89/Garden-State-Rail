import { ALL_DAYS, CrewJob, DayCode, DivisionId, HolidayRule, JobCategory, ScheduleRule } from '../types/schedule';

export interface PdfTextItem {
  x: number;
  y: number;
  str: string;
}

export interface PdfPageInput {
  pageNumber: number;
  items: PdfTextItem[];
}

const DAY_INDEX: Record<DayCode, number> = {
  MON: 0,
  TUE: 1,
  WED: 2,
  THU: 3,
  FRI: 4,
  SAT: 5,
  SUN: 6,
};

export const KNOWN_TERMINALS = new Set([
  'ATLANTIC CITY',
  'ATLANTIC CITY YARD',
  'BAY HEAD',
  'BAY HEAD YARD',
  'BOUND BROOK',
  'CAMDEN',
  'COUNTY',
  'COUNTY YARD',
  'CRANFORD',
  'DOVER',
  'DOVER YARD',
  'GLADSTONE',
  'GREAT NOTCH',
  'HIGH BRIDGE',
  'HOBOKEN',
  'HOBOKEN YARD',
  'JERSEY AVE',
  'JERSEY AVE YARD',
  'JERSEY AVENUE',
  'LONG BRANCH',
  'LONG BRANCH YARD',
  'METROPARK',
  'METUCHEN',
  'MMC',
  'MMC YARD',
  'MORRISVILLE',
  'MORRISVILLE YARD',
  'NEW BRUNSWICK',
  'NEW YORK',
  'NEWARK',
  'NEWARK YARD',
  'PERTH AMBOY',
  'PHILADELPHIA',
  'PLAINFIELD',
  'PORT JERVIS',
  'PORT MORRIS',
  'PORT MORRIS YARD',
  'PRINCETON',
  'PRINCETON JCT',
  'RAHWAY',
  'RARITAN',
  'RARITAN YARD',
  'RED BANK',
  'SECAUCUS',
  'SOMERVILLE',
  'SOUTH AMBOY',
  'SOUTH AMBOY YARD',
  'SPRING VALLEY',
  'SUFFERN',
  'SUNNYSIDE',
  'SUNNYSIDE YARD',
  'TRENTON',
  'TRENTON YARD',
  'UNION',
  'WOODBRIDGE',
]);

const TERMINAL_ALIASES: Record<string, string> = {
  'ATLANTIC CITY RAIL TERMINAL': 'ATLANTIC CITY',
  'ATLANTIC CITY TERMINAL': 'ATLANTIC CITY',
  'ATLANTIC CITY STATION': 'ATLANTIC CITY',
  'BAY HEAD STATION': 'BAY HEAD',
  'BAY HEAD TERMINAL': 'BAY HEAD',
  'COUNTY STATION': 'COUNTY',
  'DOVER STATION': 'DOVER',
  'DOVER TERMINAL': 'DOVER',
  'GLADSTONE STATION': 'GLADSTONE',
  'GREAT NOTCH STATION': 'GREAT NOTCH',
  'HIGH BRIDGE STATION': 'HIGH BRIDGE',
  'HOBOKEN TERMINAL': 'HOBOKEN',
  'HOBOKEN STATION': 'HOBOKEN',
  'JERSEY AVE': 'JERSEY AVE',
  'JERSEY AVENUE': 'JERSEY AVE',
  'JERSEY AVENUE YARD': 'JERSEY AVE YARD',
  'LONG BRANCH STATION': 'LONG BRANCH',
  'LONG BRANCH TERMINAL': 'LONG BRANCH',
  'MEADOWS MAINTENANCE COMPLEX': 'MMC',
  'MEADOWS MAINTENANCE': 'MMC',
  'MORRISVILLE STATION': 'MORRISVILLE',
  'MORRISVILLE TERMINAL': 'MORRISVILLE',
  'NEW YORK PENN': 'NEW YORK',
  'NEW YORK PENN STATION': 'NEW YORK',
  'NY PENN': 'NEW YORK',
  'NY PENN STATION': 'NEW YORK',
  'PENN STATION NEW YORK': 'NEW YORK',
  'PENN STATION NY': 'NEW YORK',
  'PSNY': 'NEW YORK',
  'NYPS': 'NEW YORK',
  'NEWARK PENN': 'NEWARK',
  'NEWARK PENN STATION': 'NEWARK',
  'PENN STATION NEWARK': 'NEWARK',
  'NEWARK STATION': 'NEWARK',
  'NEWARK TERMINAL': 'NEWARK',
  'NWK': 'NEWARK',
  'PHILADELPHIA 30TH ST': 'PHILADELPHIA',
  'PHILADELPHIA 30TH STREET': 'PHILADELPHIA',
  '30TH ST': 'PHILADELPHIA',
  '30TH STREET': 'PHILADELPHIA',
  '30TH STREET STATION': 'PHILADELPHIA',
  'PHILA': 'PHILADELPHIA',
  'PHILA 30TH ST': 'PHILADELPHIA',
  'PORT JERVIS STATION': 'PORT JERVIS',
  'PORT MORRIS STATION': 'PORT MORRIS',
  'PRINCETON JUNCTION': 'PRINCETON JCT',
  'PRINCETON JCT STATION': 'PRINCETON JCT',
  'PRINCETON STATION': 'PRINCETON',
  'RARITAN STATION': 'RARITAN',
  'RARITAN TERMINAL': 'RARITAN',
  'SOUTH AMBOY STATION': 'SOUTH AMBOY',
  'S AMBOY': 'SOUTH AMBOY',
  'SPRING VALLEY STATION': 'SPRING VALLEY',
  'SUFFERN STATION': 'SUFFERN',
  'SUNNYSIDE STATION': 'SUNNYSIDE',
  'TRENTON TRANSIT CENTER': 'TRENTON',
  'TRENTON STATION': 'TRENTON',
  'TRENTON TERMINAL': 'TRENTON',
};

const HOBOKEN_ONLY_TERMINALS = new Set([
  'DOVER',
  'DOVER YARD',
  'GLADSTONE',
  'GREAT NOTCH',
  'HOBOKEN',
  'HOBOKEN YARD',
  'PORT JERVIS',
  'PORT MORRIS',
  'PORT MORRIS YARD',
  'SPRING VALLEY',
  'SUFFERN',
]);

const ROAD_SYMBOL_TERMINAL_MAP: Record<string, string> = {
  // Hoboken Division
  DO: 'DOVER',
  GL: 'GLADSTONE',
  GN: 'GREAT NOTCH',
  HB: 'HOBOKEN',
  PO: 'PORT JERVIS',
  UM: 'PORT MORRIS',
  SV: 'SPRING VALLEY',
  SF: 'SUFFERN',
  // Newark Division
  AC: 'ATLANTIC CITY',
  BB: 'BOUND BROOK',
  BH: 'BAY HEAD',
  CA: 'CAMDEN',
  CM: 'CAMDEN',
  CO: 'COUNTY',
  CR: 'CRANFORD',
  CY: 'COUNTY',
  HG: 'HIGH BRIDGE',
  HI: 'HIGH BRIDGE',
  JA: 'JERSEY AVE',
  LB: 'LONG BRANCH',
  MC: 'MMC',
  ME: 'METUCHEN',
  MM: 'MMC',
  MP: 'METROPARK',
  MV: 'MORRISVILLE',
  MY: 'MORRISVILLE',
  NB: 'NEW BRUNSWICK',
  NK: 'NEWARK',
  NP: 'NEWARK',
  NW: 'NEWARK',
  NY: 'NEW YORK',
  PA: 'PERTH AMBOY',
  PH: 'PHILADELPHIA',
  PJ: 'PRINCETON JCT',
  PL: 'PLAINFIELD',
  PR: 'PRINCETON',
  PS: 'NEW YORK',
  RA: 'RARITAN',
  RB: 'RED BANK',
  RH: 'RAHWAY',
  RV: 'RARITAN',
  RW: 'RAHWAY',
  SA: 'SOUTH AMBOY',
  SO: 'SOMERVILLE',
  SS: 'SUNNYSIDE',
  SY: 'SUNNYSIDE',
  TL: 'TRENTON',
  TR: 'TRENTON',
  UN: 'UNION',
  WB: 'WOODBRIDGE',
};

const YARD_SYMBOL_TERMINAL_MAP: Record<string, string> = {
  // Hoboken Division Yards
  YD: 'DOVER YARD',
  YH: 'HOBOKEN YARD',
  UM: 'PORT MORRIS YARD',
  // Newark Division Yards
  TL: 'TRENTON YARD',
  YA: 'ATLANTIC CITY YARD',
  YB: 'BAY HEAD YARD',
  YC: 'COUNTY YARD',
  YJ: 'JERSEY AVE YARD',
  YL: 'LONG BRANCH YARD',
  YM: 'MORRISVILLE YARD',
  YN: 'SUNNYSIDE YARD',
  YR: 'RARITAN YARD',
  YS: 'SUNNYSIDE YARD',
  YT: 'TRENTON YARD',
};

const HOBOKEN_ROAD_YARD_PREFIXES = new Set([
  'DO',
  'GL',
  'GN',
  'HB',
  'PO',
  'SF',
  'SV',
  'UM',
  'YD',
  'YH',
]);

const HOBOKEN_EXTRA_PREFIXES = new Set([
  'ODO',
  'OGL',
  'OGN',
  'OHB',
  'OPO',
  'OSF',
  'OSV',
  'OUM',
  'OYD',
  'OYH',
]);

const NEWARK_ROAD_YARD_PREFIXES = new Set([
  'AC',
  'BB',
  'BH',
  'CA',
  'CM',
  'CO',
  'CR',
  'CY',
  'HG',
  'HI',
  'JA',
  'LB',
  'MC',
  'ME',
  'MM',
  'MP',
  'MV',
  'MY',
  'NB',
  'NK',
  'NP',
  'NW',
  'NY',
  'PA',
  'PH',
  'PJ',
  'PL',
  'PR',
  'PS',
  'RA',
  'RB',
  'RH',
  'RV',
  'RW',
  'SA',
  'SO',
  'SS',
  'SY',
  'TL',
  'TR',
  'UN',
  'WB',
  'YA',
  'YB',
  'YC',
  'YJ',
  'YL',
  'YM',
  'YN',
  'YR',
  'YS',
  'YT',
]);

const NEWARK_EXTRA_PREFIXES = new Set([
  'OAC',
  'OBH',
  'OJA',
  'OLB',
  'OMM',
  'OMV',
  'ONW',
  'ONY',
  'ORA',
  'OSA',
  'OSS',
  'OTL',
  'OTR',
  'OYA',
  'OYB',
  'OYC',
  'OYJ',
  'OYL',
  'OYM',
  'OYN',
  'OYR',
  'OYS',
  'OYT',
]);

const NEWARK_ONLY_TERMINALS = new Set(
  Array.from(KNOWN_TERMINALS).filter(
    (t) => !HOBOKEN_ONLY_TERMINALS.has(t) && t !== 'SECAUCUS'
  )
);

/**
 * Determines whether a parsed Crew Board belongs to the Hoboken Division or
 * Newark Division using explicit document headers first, then parsed job symbol
 * prefixes and terminals, then filename hints. Returns null if indeterminate.
 */
export function detectCrewBoardDivision(params: {
  parsedDivision?: string;
  jobs: CrewJob[];
  fileName?: string;
}): DivisionId | null {
  const { parsedDivision, jobs, fileName } = params;

  // 1. Explicit division header found inside the Crew Board document
  const divUpper = (parsedDivision || '').toUpperCase();
  const hasHobHeader = /\bHOBOKEN\b/.test(divUpper);
  const hasNwkHeader = /\bNEWARK\b/.test(divUpper);
  if (hasHobHeader && !hasNwkHeader) return 'hoboken';
  if (hasNwkHeader && !hasHobHeader) return 'newark';

  // 2. Vote across parsed job symbols and home terminals
  let hobokenVotes = 0;
  let newarkVotes = 0;

  for (const job of jobs) {
    const sym = (job.symbol || '').trim().toUpperCase();
    const dashMatch = sym.match(/^([A-Z]{2})-\d{2,3}$/);
    if (dashMatch) {
      const prefix = dashMatch[1];
      if (HOBOKEN_ROAD_YARD_PREFIXES.has(prefix)) {
        hobokenVotes += 2;
        continue;
      }
      if (NEWARK_ROAD_YARD_PREFIXES.has(prefix)) {
        newarkVotes += 2;
        continue;
      }
    } else if (/^O[A-Z]{3,5}\d+$/.test(sym)) {
      const extraPrefix = sym.slice(0, 3);
      if (HOBOKEN_EXTRA_PREFIXES.has(extraPrefix)) {
        hobokenVotes += 2;
        continue;
      }
      if (NEWARK_EXTRA_PREFIXES.has(extraPrefix)) {
        newarkVotes += 2;
        continue;
      }
    }

    const term = (job.terminal || '').trim().toUpperCase();
    if (HOBOKEN_ONLY_TERMINALS.has(term)) {
      hobokenVotes += 1;
    } else if (NEWARK_ONLY_TERMINALS.has(term)) {
      newarkVotes += 1;
    }
  }

  if (hobokenVotes > 0 && newarkVotes === 0) return 'hoboken';
  if (newarkVotes > 0 && hobokenVotes === 0) return 'newark';
  if (hobokenVotes >= newarkVotes * 4 && hobokenVotes > 0) return 'hoboken';
  if (newarkVotes >= hobokenVotes * 4 && newarkVotes > 0) return 'newark';

  // 3. Filename hint fallback (only when document header and job votes are inconclusive)
  const fileUpper = (fileName || '').toUpperCase();
  const fileHasHob = /(?:^|[^A-Z])(HOBOKEN|HOB)(?:[^A-Z]|$)/.test(fileUpper);
  const fileHasNwk = /(?:^|[^A-Z])(NEWARK|NWK)(?:[^A-Z]|$)/.test(fileUpper);
  if (fileHasHob && !fileHasNwk) return 'hoboken';
  if (fileHasNwk && !fileHasHob) return 'newark';

  return null;
}

const GENERIC_TERMINALS = new Set(['', 'TERMINAL', 'YARD', 'CUSTOM', 'UNKNOWN']);

/**
 * Recognizes a station/terminal heading line in Hoboken or Newark Crew Boards
 * and Bulletins, normalizing common NJ TRANSIT aliases and stripping inline
 * page metadata (e.g. "EFFECTIVE 11/15/2026", "NEWARK DIVISION", "PAGE 4").
 */
export function matchTerminalHeading(rawLine: string): string | null {
  if (!rawLine) return null;
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.length > 80) return null;
  // Never confuse schedule rows, symbols, FRA lines, or relief lines with a terminal heading
  if (
    /\d{1,2}\s*:\s*\d{2}\s*[AP]M/i.test(trimmed) ||
    /\b[A-Z]{2}-\d{2,3}\b/.test(trimmed) ||
    /\bO[A-Z]{3,5}\d+\b/.test(trimmed) ||
    /RELIEF\s+DAYS|FRA\s*-?\s*H\.?O\.?S|SYMBOL\s+ON\s+DUTY|SYM\s+NO\.|REPORT\s+TO/i.test(trimmed)
  ) {
    return null;
  }

  let candidate = trimmed
    .toUpperCase()
    .replace(/\bTRAINMEN\s+CREW\s+BOARD\b/g, ' ')
    .replace(/\b(HOBOKEN|NEWARK)\s+DIVISION\b/g, ' ')
    .replace(/\bEFFECTIVE\s+\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, ' ')
    .replace(/\bPAGE\s+\d+(?:\s+OF\s+\d+)?\b/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[.:,;*_–—\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!candidate) return null;

  if (TERMINAL_ALIASES[candidate]) return TERMINAL_ALIASES[candidate];
  if (KNOWN_TERMINALS.has(candidate)) {
    return candidate === 'JERSEY AVENUE' ? 'JERSEY AVE' : candidate;
  }

  // Strip optional trailing descriptors like "ROAD", "BOARD", "ASSIGNMENTS", "CREW BASE"
  const stripped = candidate
    .replace(/\b(ROAD|BOARD|CREW\s+BASE|CREW\s+BOARD|ASSIGNMENTS?|TERMINAL|STATION)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (stripped) {
    if (TERMINAL_ALIASES[stripped]) return TERMINAL_ALIASES[stripped];
    if (KNOWN_TERMINALS.has(stripped)) {
      return stripped === 'JERSEY AVENUE' ? 'JERSEY AVE' : stripped;
    }
  }

  return null;
}

export const STANDARD_HOLIDAYS = [
  'New Years Day',
  'MLK Day',
  'Presidents Day',
  'Memorial Day',
  'Juneteenth',
  'Independence Day',
  'Labor Day',
  "Veterans' Day",
  'Thanksgiving Day',
  'Day After Thanksgiving',
  'Christmas Eve',
  'Christmas Day',
  "New Year's Eve",
];

function normalizeDayToken(tok: string): DayCode | null {
  const clean = tok.toUpperCase().replace(/[^A-Z]/g, '');
  if (clean === 'MON' || clean === 'MONDAY') return 'MON';
  if (clean === 'TUE' || clean === 'TUES' || clean === 'TUESDAY') return 'TUE';
  if (clean === 'WED' || clean === 'WEDNESDAY') return 'WED';
  if (clean === 'THU' || clean === 'THUR' || clean === 'THURS' || clean === 'THURSDAY') return 'THU';
  if (clean === 'FRI' || clean === 'FRIDAY') return 'FRI';
  if (clean === 'SAT' || clean === 'SATURDAY') return 'SAT';
  if (clean === 'SUN' || clean === 'SUNDAY') return 'SUN';
  return null;
}

export function parseDaysExpression(raw: string): DayCode[] {
  if (!raw) return [];
  // Clean stray prose if present (e.g. DO-97 note in source PDF)
  let cleaned = raw
    .replace(/The job listings.*/i, '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\bM\s*-\s*F\b/gi, 'MON-FRI')
    .replace(
      /\b(MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY)\.?\s+(?:THRU|THROUGH|TO)\s+(MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY)\.?\b/gi,
      '$1-$2'
    )
    .replace(/[\/,&]/g, ' ')
    .trim();

  const found = new Set<DayCode>();
  // First handle ranges like MON-FRI, WED-SUN, SUN-THU, SAT-SUN
  const rangeRegex = /\b(MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY)\.?\s*-\s*(MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY)\.?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = rangeRegex.exec(cleaned)) !== null) {
    const start = normalizeDayToken(match[1]);
    const end = normalizeDayToken(match[2]);
    if (start && end) {
      let idx = DAY_INDEX[start];
      const endIdx = DAY_INDEX[end];
      for (let guard = 0; guard < 7; guard++) {
        found.add(ALL_DAYS[idx]);
        if (idx === endIdx) break;
        idx = (idx + 1) % 7;
      }
    }
  }
  // Remove matched ranges and parse individual day tokens
  const remainder = cleaned.replace(rangeRegex, ' ');
  for (const token of remainder.split(/\s+/)) {
    const d = normalizeDayToken(token);
    if (d) found.add(d);
  }
  return ALL_DAYS.filter((d) => found.has(d));
}

export function formatDaysLabel(days: DayCode[]): string {
  if (days.length === 0) return '';
  if (days.length === 7) return 'MON-SUN';
  const sorted = ALL_DAYS.filter((d) => days.includes(d));
  if (sorted.length === 1) return sorted[0];

  // Check contiguous run (including wrap-around like SUN-THU or WED-SUN)
  const indices = sorted.map((d) => DAY_INDEX[d]);
  let isContiguous = true;
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] !== indices[i - 1] + 1) {
      isContiguous = false;
      break;
    }
  }
  if (isContiguous && sorted.length >= 2) {
    return `${sorted[0]}-${sorted[sorted.length - 1]}`;
  }
  // Check wrap-around contiguous (e.g., SUN-MON, SUN-THU)
  if (sorted.includes('SUN') && sorted.includes('MON')) {
    const missing = ALL_DAYS.filter((d) => !sorted.includes(d));
    if (missing.length > 0) {
      const mIdx = missing.map((d) => DAY_INDEX[d]);
      let missingContiguous = true;
      for (let i = 1; i < mIdx.length; i++) {
        if (mIdx[i] !== mIdx[i - 1] + 1) {
          missingContiguous = false;
          break;
        }
      }
      if (missingContiguous) {
        const startIdx = (mIdx[mIdx.length - 1] + 1) % 7;
        const endIdx = (mIdx[0] + 6) % 7;
        return `${ALL_DAYS[startIdx]}-${ALL_DAYS[endIdx]}`;
      }
    }
  }
  return sorted.join(' ');
}

export function canonicalizeHolidayName(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/[’']/g, "'");
  if (s.includes('day after thanksgiving')) return 'Day After Thanksgiving';
  if (s.includes('thanksgiving')) return 'Thanksgiving Day';
  if (s.includes('memorial')) return 'Memorial Day';
  if (s.includes('juneteenth')) return 'Juneteenth';
  if (s.includes('independence')) return 'Independence Day';
  if (s.includes('labor')) return 'Labor Day';
  if (s.includes('veteran')) return "Veterans' Day";
  if (s.includes('christmas') && s.includes('eve')) return 'Christmas Eve';
  if (s.includes('christmas')) return 'Christmas Day';
  if (s.includes('new year') && s.includes('eve')) return "New Year's Eve";
  if (s.includes('new year')) return 'New Years Day';
  if (s.includes('mlk') || s.includes('martin luther')) return 'MLK Day';
  if (s.includes('president')) return 'Presidents Day';
  return raw.trim();
}

export function isHolidayLabel(raw: string): boolean {
  const s = raw.toLowerCase();
  return (
    s.includes('memorial') ||
    s.includes('juneteenth') ||
    s.includes('independence') ||
    s.includes('labor') ||
    s.includes('veteran') ||
    s.includes('thanksgiving') ||
    s.includes('christmas') ||
    s.includes('new year') ||
    s.includes('mlk') ||
    s.includes('president')
  );
}

export function normalizeTime(raw: string): string {
  const m = raw.replace(/\s+/g, ' ').match(/(\d{1,2})\s*:\s*(\d{2})\s*(A\.?M\.?|P\.?M\.?)/i);
  if (!m) return raw.trim();
  const hh = m[1].padStart(2, '0');
  const mm = m[2];
  const ap = m[3].replace(/\./g, '').toUpperCase();
  return `${hh}:${mm} ${ap}`;
}

export function inferTerminalFromSymbol(
  symbol: string,
  currentTerminal: string,
  category: JobCategory
): string {
  const sym = (symbol || '').trim().toUpperCase();
  const cleanCurrent = (currentTerminal || '').trim().toUpperCase();
  const hasExplicitCurrent = !GENERIC_TERMINALS.has(cleanCurrent);

  if (category === 'EXTRA') {
    return cleanCurrent === 'EXTRA YARD' ? 'EXTRA YARD' : 'EXTRA ASSIGNMENTS';
  }

  const prefixMatch = sym.match(/^([A-Z]{2})(?:-|\d)/);
  const prefix = prefixMatch ? prefixMatch[1] : '';

  if (prefix === 'YN') {
    return 'SUNNYSIDE YARD';
  }

  if (category === 'YARD') {
    if (prefix === 'YD') return 'DOVER YARD';
    if (prefix === 'YH') return 'HOBOKEN YARD';
    if (prefix === 'UM') return 'PORT MORRIS YARD';
    // If a Newark yard page explicitly declared its station heading, honor it
    if (hasExplicitCurrent && !HOBOKEN_ONLY_TERMINALS.has(cleanCurrent)) {
      return cleanCurrent.endsWith('YARD') ? cleanCurrent : `${cleanCurrent} YARD`;
    }
    if (prefix && YARD_SYMBOL_TERMINAL_MAP[prefix]) {
      return YARD_SYMBOL_TERMINAL_MAP[prefix];
    }
    if (prefix && ROAD_SYMBOL_TERMINAL_MAP[prefix]) {
      const base = ROAD_SYMBOL_TERMINAL_MAP[prefix];
      return base.endsWith('YARD') ? base : `${base} YARD`;
    }
    return hasExplicitCurrent ? cleanCurrent : 'YARD';
  }

  if (prefix && YARD_SYMBOL_TERMINAL_MAP[prefix] && prefix.startsWith('Y')) {
    return YARD_SYMBOL_TERMINAL_MAP[prefix];
  }
  if (prefix && ROAD_SYMBOL_TERMINAL_MAP[prefix]) {
    return ROAD_SYMBOL_TERMINAL_MAP[prefix];
  }

  return hasExplicitCurrent ? cleanCurrent : 'TERMINAL';
}

/**
 * Normalizes or repairs a job's station/terminal name (including previously saved
 * Newark jobs that defaulted to 'DOVER', 'TERMINAL', 'YARD', or empty string).
 */
export function normalizeJobTerminal(
  symbol: string,
  terminal: string | undefined,
  category: JobCategory,
  division?: string
): string {
  const raw = (terminal || '').trim();
  const upper = raw.toUpperCase();
  const isNewark = division === 'newark';
  const symUpper = (symbol || '').trim().toUpperCase();

  if (category === 'EXTRA') {
    if (upper === 'EXTRA YARD' || upper === 'EXTRA ASSIGNMENTS') return upper;
    return 'EXTRA ASSIGNMENTS';
  }

  if (/^YN(?:-|\d)/.test(symUpper)) {
    return 'SUNNYSIDE YARD';
  }

  // For standard road jobs, the 2-letter NJT symbol prefix unambiguously identifies the home station
  if (category === 'ROAD') {
    const fromSymbol = inferTerminalFromSymbol(symUpper, '', 'ROAD');
    if (!GENERIC_TERMINALS.has(fromSymbol)) {
      return fromSymbol;
    }
  }

  // Normalize any alias already stored in terminal (e.g. "NEWARK PENN STATION" -> "NEWARK")
  const matchedAlias = matchTerminalHeading(raw);
  const effectiveCurrent = matchedAlias || upper;

  // Detect stale Hoboken fallback ('DOVER', etc.) erroneously attached to a Newark job
  const isStaleHobokenOnNewark =
    isNewark &&
    HOBOKEN_ONLY_TERMINALS.has(effectiveCurrent) &&
    !/^(DO|GL|GN|HB|PO|UM|SV|SF|YD|YH)-/.test(symUpper);

  if (GENERIC_TERMINALS.has(effectiveCurrent) || isStaleHobokenOnNewark) {
    const inferred = inferTerminalFromSymbol(symUpper, '', category);
    if (!GENERIC_TERMINALS.has(inferred)) {
      return inferred;
    }
    return isStaleHobokenOnNewark ? (category === 'YARD' ? 'YARD' : 'TERMINAL') : inferred;
  }

  // Also upgrade generic Newark yard labels if a better prefix match exists
  if (category === 'YARD' && effectiveCurrent === 'YARD') {
    return inferTerminalFromSymbol(symUpper, '', 'YARD');
  }

  return effectiveCurrent;
}

interface GroupedRow {
  y: number;
  items: PdfTextItem[];
}

function groupIntoRows(items: PdfTextItem[], yTolerance = 3.5): GroupedRow[] {
  const sorted = [...items]
    .filter((i) => i.str && i.str.trim().length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: GroupedRow[] = [];
  for (const item of sorted) {
    const existing = rows.find((r) => Math.abs(r.y - item.y) <= yTolerance);
    if (existing) {
      existing.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
  }
  return rows;
}

function joinTokens(items: PdfTextItem[]): string {
  if (items.length === 0) return '';
  let out = items[0].str.trim();
  for (let i = 1; i < items.length; i++) {
    const cur = items[i].str.trim();
    if (!cur) continue;
    // Handle split single letters like "O" + "POCX1" or "(" + "RELAY" + ")"
    const prev = items[i - 1];
    const gap = items[i].x - prev.x;
    if ((prev.str.trim().length === 1 && gap < 12) || cur === ')' || prev.str.trim() === '(') {
      out += cur;
    } else {
      out += ' ' + cur;
    }
  }
  return out.replace(/[\u00A0\u2007\u202F]/g, ' ').replace(/\s+/g, ' ').trim();
}

function makeUniqueJobId(symbol: string, role: string, existingIds: Set<string>): string {
  const base = `${symbol}__${role || 'JOB'}`.replace(/\s+/g, '_');
  if (!existingIds.has(base)) {
    existingIds.add(base);
    return base;
  }
  let n = 2;
  while (existingIds.has(`${base}_${n}`)) n++;
  const finalId = `${base}_${n}`;
  existingIds.add(finalId);
  return finalId;
}

const ROAD_SYMBOL_RE = /^[A-Z]{2}-\d{2,3}$/;
const EXTRA_SYMBOL_RE = /^O[A-Z]{3,5}\d+$/;
export const ROLE_TOKEN_SRC =
  '(?:(?:CO|COND|AC|TC)(?:\\s*[\\/-]\\s*FL(?:G|AG(?:MAN)?)?|\\s+FL(?:G|AG(?:MAN)?)?|\\(\\s*FL(?:G|AG(?:MAN)?)?\\s*\\))|CONDUCTOR(?:\\s*[\\/-]?\\s*FL(?:G|AG(?:MAN)?)?)?|ASSISTANT\\s+CONDUCTOR|TICKET\\s+COLLECTOR|FL(?:G|AGMAN)|CO|COND|AC|TC)';
export const ROLE_RE = new RegExp(`^${ROLE_TOKEN_SRC}$`, 'i');
const LEADING_ROLE_STRICT_RE = new RegExp(`^(${ROLE_TOKEN_SRC})(?=\\s|$|:|\\))`, 'i');

export function isFlagmanRole(rawRole: string | undefined | null): boolean {
  const upper = (rawRole || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!upper) return false;
  return (
    upper === 'FL' ||
    upper === 'FLG' ||
    upper === 'FLAG' ||
    upper === 'FLAGMAN' ||
    /^(?:CO|COND|AC|TC|CONDUCTOR)\s*[\/\-(\s]\s*FL(?:G|AG(?:MAN)?)?\)?$/.test(upper) ||
    /\bFLAG(?:MAN)?\b/.test(upper)
  );
}

export function isCrewJobFlagman(
  job: Pick<CrewJob, 'role' | 'isFlagman'> | null | undefined
): boolean {
  return Boolean(job && (job.isFlagman || isFlagmanRole(job.role)));
}

export function normalizeCrewRole(rawRole: string | undefined | null): string {
  const upper = (rawRole || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!upper) return '';
  if (
    upper === 'CO' ||
    upper === 'COND' ||
    upper === 'CONDUCTOR' ||
    isFlagmanRole(upper)
  ) {
    return 'CO';
  }
  if (upper === 'AC' || upper === 'ASSISTANT CONDUCTOR') return 'AC';
  if (upper === 'TC' || upper === 'TICKET COLLECTOR') return 'TC';
  return upper;
}

export function extractLeadingCrewRole(text: string): {
  role: string | null;
  isFlagman: boolean;
  rest: string;
  rawToken: string;
} {
  const trimmed = (text || '').trim();
  if (!trimmed) return { role: null, isFlagman: false, rest: '', rawToken: '' };
  const m = trimmed.match(LEADING_ROLE_STRICT_RE);
  if (!m) return { role: null, isFlagman: false, rest: trimmed, rawToken: '' };
  const role = normalizeCrewRole(m[1]);
  const isFlagman = isFlagmanRole(m[1]);
  const rest = trimmed.slice(m[0].length).replace(/^[\s:)]+/, '').trim();
  return { role: role || null, isFlagman, rest, rawToken: m[1] };
}

export function stripLeadingCrewRole(text: string): string {
  return extractLeadingCrewRole(text).rest;
}
const TIME_RE = /^\d{1,2}\s*:\s*\d{2}\s*(A\.?M\.?|P\.?M\.?)$/i;
const INLINE_TIME_RE = /\b\d{1,2}\s*:\s*\d{2}\s*(?:A\.?M\.?|P\.?M\.?)\b/i;
const HOS_RE = /^\([0-9A-Za-z]+\)$/;
const HOS_INNER_SRC = '(?:[123](?:R[12]?)?|R[12])';
const LEADING_PARENS_HOS_RE = new RegExp(
  `^\\s*-?\\s*\\(\\s*(${HOS_INNER_SRC})\\s*\\)(?:\\s*-*\\s*([\\s\\S]*))?$`,
  'i'
);

/**
 * Extracts a leading parenthesized HOS token (e.g. "(2)" in "(2) TR3896NB-3897")
 * out of an assignment string into `hos`, leaving clean train/directive text in `assignment`.
 */
export function extractLeadingHosFromAssignment(
  rawAssignment: string,
  existingHos = ''
): { hos: string; assignment: string } {
  let assignment = (rawAssignment || '').replace(/\uFFFD/g, '-').trim();
  let hos = (existingHos || '').trim();

  for (let i = 0; i < 2; i++) {
    const m = assignment.match(LEADING_PARENS_HOS_RE);
    if (!m) break;
    const tag = `(${m[1].toUpperCase()})`;
    if (!hos) hos = tag;
    assignment = (m[2] || '').trim();
  }

  return { hos, assignment };
}

/**
 * Normalizes columnar PDF/virtual-PDF fields (colDays, colHos, colAssign) when an HOS
 * token drifts across column x-boundaries (into colDays, split across x=320, or into colAssign).
 */
export function normalizeColumnarFields(params: {
  colDays: string;
  colHos: string;
  colAssign: string;
  fraHosTag?: string;
}): {
  daysText: string;
  hos: string;
  assignment: string;
} {
  let daysText = (params.colDays || '').trim();
  let hosRaw = (params.colHos || '').trim();
  let assignRaw = (params.colAssign || '').replace(/\uFFFD/g, '-').trim();

  if (!hosRaw) {
    const trailingM = daysText.match(new RegExp(`\\s+(\\(\\s*${HOS_INNER_SRC}\\s*\\))$`, 'i'));
    if (trailingM) {
      hosRaw = trailingM[1].replace(/\s+/g, '').toUpperCase();
      daysText = daysText.slice(0, trailingM.index).trim();
    }
  }

  if (hosRaw === '(') {
    const splitM = assignRaw.match(new RegExp(`^(${HOS_INNER_SRC})\\)\\s*(?:-+\\s*)?([\\s\\S]*)$`, 'i'));
    if (splitM) {
      hosRaw = `(${splitM[1].toUpperCase()})`;
      assignRaw = (splitM[2] || '').trim();
    }
  }

  const hosPlusAssign = hosRaw.match(new RegExp(`^\\(\\s*(${HOS_INNER_SRC})\\s*\\)\\s+([\\s\\S]+)$`, 'i'));
  if (hosPlusAssign) {
    hosRaw = `(${hosPlusAssign[1].toUpperCase()})`;
    const spilled = hosPlusAssign[2].trim();
    assignRaw = assignRaw ? `${spilled}${assignRaw.startsWith('-') ? '' : ' '}${assignRaw}` : spilled;
  }

  const normalizedHos = HOS_RE.test(hosRaw)
    ? hosRaw
    : new RegExp(`^${HOS_INNER_SRC}$`, 'i').test(hosRaw)
      ? `(${hosRaw.toUpperCase()})`
      : hosRaw;

  const extracted = extractLeadingHosFromAssignment(assignRaw, normalizedHos || params.fraHosTag || '');

  return {
    daysText,
    hos: extracted.hos,
    assignment: extracted.assignment,
  };
}

export const HOLIDAY_EXPR_SRC =
  "(?:MLK(?:(?:\\s+Jr\\.?)?(?:['’]s)?\\s+(?:Birthday|Day))?|Martin\\s+Luther\\s+King(?:\\s+Jr\\.?)?(?:['’]s)?\\s+(?:Birthday|Day)|President(?:['’]?s|s['’]?)?\\s+Day|Memorial\\s+Day|Juneteenth|Independence\\s+Day|Labor\\s+Day|Veteran(?:['’]?s|s['’]?)?\\s+Day|Day\\s+After\\s+Thanksgiving|Thanksgiving\\s+Day|Christmas\\s+Eve|Christmas\\s+Day|New\\s+Year(?:['’]?s|s['’]?)?\\s+Eve|New\\s+Year(?:['’]?s|s['’]?)?\\s+Day)";

const WORKING_HOLIDAYS_HEADER_RE = /^\*{0,3}\s*(?:WORKING\s+)?HOLIDAYS?\s*:?\s*\*{0,3}$/i;

const DAY_TOKEN_GROUP =
  '(?:MON|MONDAY|TUE|TUES|TUESDAY|WED|WEDNESDAY|THU|THUR|THURS|THURSDAY|FRI|FRIDAY|SAT|SATURDAY|SUN|SUNDAY|M-F)\\.?';
const EXTRA_DAYS_EXPR_RE = new RegExp(
  `^(\\d{1,2}\\s*:\\s*\\d{2}\\s*[AP]\\.?M\\.?)\\s+(${DAY_TOKEN_GROUP}(?:[\\s,/-]+(?:&\\s*)?${DAY_TOKEN_GROUP})*)(?:\\s*(\\([0-9A-Za-z]+\\)))?(?:\\s+(.*))?$`,
  'i'
);
const INLINE_HOLIDAY_EXPR_RE = new RegExp(
  `^(\\d{1,2}\\s*:\\s*\\d{2}\\s*[AP]\\.?M\\.?)\\s+(${HOLIDAY_EXPR_SRC})(?:\\s*(\\([0-9A-Za-z]+\\)))?(?:\\s+(.*))?$`,
  'i'
);
const YARD_HOLIDAY_ROW_RE = new RegExp(
  `(\\d{1,2}\\s*:\\s*\\d{2}\\s*[AP]\\.?M\\.?)\\s*(${HOLIDAY_EXPR_SRC})(.*)`,
  'i'
);

function backfillEmptyHolidayRules(job: CrewJob) {
  if (job.holidaySchedules.length === 0) return;
  const fallbackAssign =
    job.holidaySchedules.find((h) => h.assignment.trim())?.assignment.trim() ||
    job.regularSchedules.find((r) => r.assignment.trim())?.assignment.trim() ||
    '';
  const hosFromFra = /Type\s*2/i.test(job.fraHosType)
    ? '(2)'
    : /Type\s*1/i.test(job.fraHosType)
      ? '(1)'
      : '';
  const fallbackHos =
    job.holidaySchedules.find((h) => h.hos.trim())?.hos.trim() ||
    job.regularSchedules.find((r) => r.hos.trim())?.hos.trim() ||
    hosFromFra;

  job.holidaySchedules.forEach((h) => {
    if (!h.assignment.trim() && fallbackAssign) {
      h.assignment = fallbackAssign;
    }
    if (!h.hos.trim() && fallbackHos) {
      h.hos = fallbackHos;
    }
  });
}

export const SHIFT_DURATION_NOTE_RE =
  /(?:^|[^\d:])\(?\s*\d{1,2}(?:\s*-?\s*(?:½|1\/2|¼|1\/4|¾|3\/4)|\.\d{1,2}|:\d{2})?\s*\)?\s*-?\s*(?:hours?|hrs?)\b|\b(?:four|five|six|seven|eight|nine|ten|eleven|twelve)\s*-?\s*(?:hours?|hrs?)\b/i;

export function hasShiftDurationNoteLine(line: string): boolean {
  return SHIFT_DURATION_NOTE_RE.test(line);
}

const FRA_CLAUSE_RE =
  /\*{0,3}\s*FRA\s*-?\s*H\.?O\.?S\.?(?:\s*(?:["'][^"']*["']|Type\s*[12]\b|["']?Type\b))?/i;

export function extractInlineFraHos(line: string): {
  hasFra: boolean;
  fraText: string;
  hosTag: string;
  withoutFra: string;
} {
  if (!/FRA\s*-?\s*H\.?O\.?S/i.test(line)) {
    return { hasFra: false, fraText: '', hosTag: '', withoutFra: line.trim() };
  }
  const fraM = line.match(/\*{0,3}\s*FRA\s*-?\s*H\.?O\.?S\.?\s*(?:["']([^"']+)["']|(Type\s*[12]))/i);
  const typeLabel = fraM ? (fraM[1] || fraM[2] || '').trim() : '';
  const fraText = typeLabel ? `FRA - H.O.S "${typeLabel}"` : line.replace(/^\*+\s*/, '').trim();
  const hosTag = typeLabel ? (/2/.test(typeLabel) ? '(2)' : '(1)') : '';
  const withoutFra = line
    .replace(FRA_CLAUSE_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\*+\s*$/, '')
    .trim();
  return { hasFra: true, fraText, hosTag, withoutFra };
}

export function parseCrewBoardPages(pages: PdfPageInput[]): {
  jobs: CrewJob[];
  effectiveDate: string;
  division: string;
} {
  let effectiveDate = '11/15/2026';
  let hobokenHeaderHits = 0;
  let newarkHeaderHits = 0;
  let currentTerminal = '';
  const jobs: CrewJob[] = [];
  const existingIds = new Set<string>();

  for (const page of pages) {
    const rows = groupIntoRows(page.items, 3.5);
    const fullPageText = rows.map((r) => joinTokens(r.items)).join('\n');

    const effMatch = fullPageText.match(/EFFECTIVE\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
    if (effMatch) effectiveDate = effMatch[1];

    const divMatches = fullPageText.match(/\b(HOBOKEN|NEWARK)\s+DIVISION\b/gi);
    if (divMatches) {
      for (const m of divMatches) {
        if (/HOBOKEN/i.test(m)) hobokenHeaderHits += 1;
        else if (/NEWARK/i.test(m)) newarkHeaderHits += 1;
      }
    }

    const isExtraPage =
      /EXTRA\s+(YARD\s+)?ASSIGNMENTS/i.test(fullPageText) ||
      (/\bO[A-Z]{3,5}\d+\b/.test(fullPageText) && !/\b[A-Z]{2}-\d{2,3}\b/.test(fullPageText));

    if (isExtraPage) {
      const prevJob = jobs.length > 0 && jobs[jobs.length - 1].category === 'EXTRA'
        ? jobs[jobs.length - 1]
        : null;
      const extraJobs = parseExtraPage(rows, page.pageNumber, effectiveDate, existingIds, prevJob);
      jobs.push(...extraJobs);
      continue;
    }

    // Detect Yard/Relay/Drill format (Hoboken & Newark: "SYM NO." or symbols Y[A-Z]-## / UM-81)
    const isYardPage =
      (/\b(Y[A-Z]-\d{2,3}|UM-81)\b/.test(fullPageText) || /^SYM NO\./im.test(fullPageText)) &&
      /REPORT TO|YDMSTR|YARDMASTER|S\/U\s+|YARD\s+ASSIGNMENTS?/i.test(fullPageText);

    if (isYardPage) {
      const prevJob = jobs.length > 0 ? jobs[jobs.length - 1] : null;
      const yardJobs = parseYardPage(rows, page.pageNumber, effectiveDate, existingIds, prevJob);
      jobs.push(...yardJobs);
      continue;
    }

    // Standard Road Crew Board Page (supports cross-page continuation of the previous page's last job)
    const prevPageJob = jobs.length > 0 ? jobs[jobs.length - 1] : null;
    let currentJob: CrewJob | null = prevPageJob;
    let isContinuingPrevJob = Boolean(prevPageJob);
    let lastTarget: { type: 'regular' | 'holiday'; index: number } | null = null;
    let inReliefContinuation = false;

    const finalizeJob = () => {
      if (!currentJob) return;
      // Clean any DO-97 prose note from reliefDaysLabel
      if (currentJob.reliefDaysLabel.includes('The job listings')) {
        currentJob.reliefDaysLabel = currentJob.reliefDaysLabel.replace(/The job listings.*/i, '').trim();
        currentJob.reliefDays = parseDaysExpression(currentJob.reliefDaysLabel);
      }
      if (
        currentJob.category === 'EXTRA' &&
        currentJob.reliefDays.length === 0 &&
        currentJob.regularSchedules.length > 0
      ) {
        const worked = new Set<DayCode>();
        currentJob.regularSchedules.forEach((r) => r.days.forEach((d) => worked.add(d)));
        const relief = ALL_DAYS.filter((d) => !worked.has(d));
        currentJob.reliefDays = relief;
        currentJob.reliefDaysLabel = formatDaysLabel(relief);
      }
      currentJob.regularSchedules.forEach((r) => {
        const cleaned = extractLeadingHosFromAssignment(r.assignment, r.hos);
        r.hos = cleaned.hos;
        r.assignment = cleaned.assignment;
      });
      currentJob.holidaySchedules.forEach((h) => {
        const cleaned = extractLeadingHosFromAssignment(h.assignment, h.hos);
        h.hos = cleaned.hos;
        h.assignment = cleaned.assignment;
      });
      backfillEmptyHolidayRules(currentJob);
      if (!isContinuingPrevJob) {
        currentJob.id = makeUniqueJobId(currentJob.symbol, currentJob.role, existingIds);
        jobs.push(currentJob);
      }
      currentJob = null;
      isContinuingPrevJob = false;
      lastTarget = null;
      inReliefContinuation = false;
    };

    for (const row of rows) {
      const fullLine = joinTokens(row.items);
      if (/^(HOBOKEN|NEWARK)\s+DIVISION$/i.test(fullLine)) {
        continue;
      }

      // Check terminal heading before skipping page header lines, in case a PDF places
      // a station name on the same Y band as "NEWARK DIVISION" or "EFFECTIVE ..."
      const matchedTerm = matchTerminalHeading(fullLine);
      if (matchedTerm) {
        currentTerminal = matchedTerm;
        continue;
      }

      if (
        /^TRAINMEN CREW BOARD/i.test(fullLine) ||
        /^SYMBOL\s+ON DUTY/i.test(fullLine) ||
        /^_+$/.test(fullLine)
      ) {
        continue;
      }

      // Split columns by x-coordinate
      const colSymbol = joinTokens(row.items.filter((i) => i.x < 110));
      const colOnDuty = joinTokens(row.items.filter((i) => i.x >= 110 && i.x < 170));
      const colDays = joinTokens(row.items.filter((i) => i.x >= 170 && i.x < 275));
      const colHos = joinTokens(row.items.filter((i) => i.x >= 275 && i.x < 320));
      const colAssign = joinTokens(row.items.filter((i) => i.x >= 320));

      // Handle wrapped FRA HOS line like `1"` or `2"`
      if (currentJob && /^[12]"$/.test(fullLine.trim())) {
        if (currentJob.fraHosType && !currentJob.fraHosType.includes('"Type 1"') && !currentJob.fraHosType.includes('"Type 2"')) {
          currentJob.fraHosType = `${currentJob.fraHosType} ${fullLine.trim()}`.replace(/\s+/g, ' ');
        }
        continue;
      }

      // Start of new job block (supports standard Road symbols and overflow Extra symbols)
      const colSymCompact = colSymbol.replace(/\s+/g, '').toUpperCase();
      const leadingSymM = fullLine.match(/^([A-Z]{2}\s*-\s*\d{2,3}|O[A-Z]{3,5}\d+)\b/);
      const leadingSymCompact = leadingSymM ? leadingSymM[1].replace(/\s+/g, '').toUpperCase() : '';
      const detectedRoadSym = ROAD_SYMBOL_RE.test(colSymCompact)
        ? colSymCompact
        : leadingSymCompact && ROAD_SYMBOL_RE.test(leadingSymCompact)
          ? leadingSymCompact
          : null;
      const detectedExtraSym = EXTRA_SYMBOL_RE.test(colSymCompact)
        ? colSymCompact
        : leadingSymCompact && EXTRA_SYMBOL_RE.test(leadingSymCompact)
          ? leadingSymCompact
          : null;

      if (detectedRoadSym || detectedExtraSym) {
        finalizeJob();
        const symbol = (detectedRoadSym || detectedExtraSym)!;
        const category: JobCategory = detectedExtraSym ? 'EXTRA' : 'ROAD';
        const terminal = inferTerminalFromSymbol(symbol, currentTerminal, category);
        currentJob = {
          id: '',
          symbol,
          role: 'CO',
          terminal,
          category,
          regularSchedules: [],
          reliefDaysLabel: '',
          reliefDays: [],
          holidaySchedules: [],
          fraHosType: '',
          notes: [],
          effectiveDate,
          sourcePage: page.pageNumber,
        };
        inReliefContinuation = false;
      }

      if (!currentJob) continue;

      // Role marker in first column (CO, AC, TC, COND, CO/FL, FL, FLAGMAN), even if time shifted into x < 110
      const colWithoutSym =
        detectedRoadSym || detectedExtraSym
          ? colSymbol.replace(/^(?:[A-Z]{2}\s*-\s*\d{2,3}|O[A-Z]{3,5}\d+)\b\s*/i, '').trim()
          : colSymbol;
      const { role: detectedColRole, isFlagman: colIsFlagman } = extractLeadingCrewRole(colWithoutSym);
      if (detectedColRole) {
        currentJob.role = detectedColRole;
        if (colIsFlagman) currentJob.isFlagman = true;
      } else {
        const lineWithoutSym =
          detectedRoadSym || detectedExtraSym
            ? fullLine.replace(/^(?:[A-Z]{2}\s*-\s*\d{2,3}|O[A-Z]{3,5}\d+)\b\s*/i, '').trim()
            : fullLine;
        const {
          role: detectedLineRole,
          isFlagman: lineIsFlagman,
          rawToken: lineRawToken,
        } = extractLeadingCrewRole(lineWithoutSym);
        const isUppercaseRoleToken = Boolean(lineRawToken && lineRawToken === lineRawToken.toUpperCase());
        if (
          detectedLineRole &&
          (isUppercaseRoleToken ||
            lineIsFlagman ||
            INLINE_TIME_RE.test(lineWithoutSym) ||
            ROLE_RE.test(lineWithoutSym) ||
            /FRA|RELIEF\s+DAYS|HOURS?|HRS?/i.test(lineWithoutSym))
        ) {
          currentJob.role = detectedLineRole;
          if (lineIsFlagman) currentJob.isFlagman = true;
        }
      }

      // FRA HOS line (standalone footer OR inline suffix on an Extra/Road/Yard schedule line)
      const fraInfo = extractInlineFraHos(fullLine);
      if (fraInfo.hasFra) {
        if (!INLINE_TIME_RE.test(fraInfo.withoutFra)) {
          currentJob.fraHosType = fraInfo.fraText;
          const noteRemainder = stripLeadingCrewRole(
            fraInfo.withoutFra.replace(/^(?:[A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)\b\s*/i, '')
          );
          if (noteRemainder && !currentJob.notes.includes(noteRemainder)) {
            currentJob.notes.push(noteRemainder);
          }
          inReliefContinuation = false;
          lastTarget = null;
          continue;
        }
        if (!currentJob.fraHosType) {
          currentJob.fraHosType = fraInfo.fraText;
        }
      }

      const cleanAssignCol = colAssign.replace(FRA_CLAUSE_RE, ' ').replace(/\s+/g, ' ').trim();

      // Special note line (e.g. "**A/C ALSO T/C 6679(M-F)", "***ALL HOLIDAYS: ...", "10 hours/standard lunch")
      if (
        (fullLine.startsWith('**') && !/FRA/i.test(fullLine)) ||
        (/\*\*\*ALL HOLIDAYS/i.test(fullLine) && !INLINE_TIME_RE.test(fullLine)) ||
        (!INLINE_TIME_RE.test(fullLine) &&
          !colOnDuty &&
          hasShiftDurationNoteLine(fraInfo.withoutFra))
      ) {
        const noteText = stripLeadingCrewRole(
          fraInfo.withoutFra.replace(/^(?:[A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)\b\s*/i, '')
        );
        if (noteText && !currentJob.notes.includes(noteText)) {
          currentJob.notes.push(noteText);
        }
        inReliefContinuation = false;
        continue;
      }

      // RELIEF DAYS row
      if (/^RELIEF DAYS$/i.test(colDays) || /RELIEF DAYS/i.test(fullLine)) {
        const reliefRaw = (cleanAssignCol || fullLine.replace(/.*RELIEF DAYS/i, '')).trim();
        const cleanRelief = reliefRaw.replace(/The job listings.*/i, '').trim();
        currentJob.reliefDaysLabel = cleanRelief;
        currentJob.reliefDays = parseDaysExpression(cleanRelief);
        inReliefContinuation = reliefRaw.includes('The job listings');
        lastTarget = null;
        continue;
      }

      // Skip stray prose lines from DO-97 note
      if (
        inReliefContinuation &&
        !colOnDuty &&
        !colDays &&
        !colHos &&
        /letters|numbers|different times|different days/i.test(cleanAssignCol)
      ) {
        continue;
      }

      // Skip standalone "WORKING HOLIDAYS" sub-header rows inside a job block
      if (WORKING_HOLIDAYS_HEADER_RE.test(fullLine.trim()) || WORKING_HOLIDAYS_HEADER_RE.test(cleanAssignCol)) {
        lastTarget = null;
        inReliefContinuation = false;
        continue;
      }

      // Regular or Holiday schedule line (columnar layout)
      if (colOnDuty && TIME_RE.test(colOnDuty) && colDays.trim()) {
        inReliefContinuation = false;
        const onDuty = normalizeTime(colOnDuty);
        const { daysText, hos, assignment } = normalizeColumnarFields({
          colDays,
          colHos,
          colAssign: cleanAssignCol,
          fraHosTag: fraInfo.hosTag,
        });

        if (isHolidayLabel(daysText)) {
          const rule: HolidayRule = {
            id: `${currentJob.symbol}-h-${currentJob.holidaySchedules.length + 1}`,
            holiday: canonicalizeHolidayName(daysText),
            onDuty,
            hos,
            assignment,
          };
          currentJob.holidaySchedules.push(rule);
          lastTarget = { type: 'holiday', index: currentJob.holidaySchedules.length - 1 };
        } else {
          const days = parseDaysExpression(daysText);
          const rule: ScheduleRule = {
            id: `${currentJob.symbol}-r-${currentJob.regularSchedules.length + 1}`,
            onDuty,
            daysLabel: daysText,
            days,
            hos,
            assignment,
          };
          currentJob.regularSchedules.push(rule);
          lastTarget = { type: 'regular', index: currentJob.regularSchedules.length - 1 };
        }
        continue;
      }

      // Inline fallback when schedule time shifted left of x=110 or days/holiday shifted out of colDays
      if (INLINE_TIME_RE.test(fraInfo.withoutFra)) {
        const strippedBody = stripLeadingCrewRole(
          fraInfo.withoutFra.replace(/^(?:[A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)\b\s*/i, '')
        );
        const inlineHolM = strippedBody.match(INLINE_HOLIDAY_EXPR_RE);
        if (inlineHolM) {
          inReliefContinuation = false;
          const onDuty = normalizeTime(inlineHolM[1]);
          const holidayLabel = inlineHolM[2].trim();
          const rawAssign = (inlineHolM[4] || '')
            .replace(/\(\*\*\*HOLIDAYS\*\*\*\)/i, '')
            .replace(/\uFFFD/g, '-')
            .trim();
          const extracted = extractLeadingHosFromAssignment(
            rawAssign,
            (inlineHolM[3] || '').trim() || fraInfo.hosTag
          );
          currentJob.holidaySchedules.push({
            id: `${currentJob.symbol}-h-${currentJob.holidaySchedules.length + 1}`,
            holiday: canonicalizeHolidayName(holidayLabel),
            onDuty,
            hos: extracted.hos,
            assignment: extracted.assignment,
          });
          lastTarget = { type: 'holiday', index: currentJob.holidaySchedules.length - 1 };
          continue;
        }
        const inlineM = strippedBody.match(EXTRA_DAYS_EXPR_RE);
        if (inlineM) {
          inReliefContinuation = false;
          const onDuty = normalizeTime(inlineM[1]);
          const daysLabel = inlineM[2].trim();
          const extracted = extractLeadingHosFromAssignment(
            inlineM[4] || '',
            (inlineM[3] || '').trim() || fraInfo.hosTag
          );
          currentJob.regularSchedules.push({
            id: `${currentJob.symbol}-r-${currentJob.regularSchedules.length + 1}`,
            onDuty,
            daysLabel,
            days: parseDaysExpression(daysLabel),
            hos: extracted.hos,
            assignment: extracted.assignment,
          });
          lastTarget = { type: 'regular', index: currentJob.regularSchedules.length - 1 };
          continue;
        }
      }

      // Wrapped continuation of assignment string on the next line (e.g. "SU6627", "0544", "XB33", "1872", "NY9225")
      const effectiveColOnDuty = ROLE_RE.test(colOnDuty.trim()) ? '' : colOnDuty;
      const effectiveAssignCol = stripLeadingCrewRole(cleanAssignCol);
      if (!effectiveColOnDuty && !colDays && !colHos && (effectiveAssignCol || cleanAssignCol) && lastTarget) {
        let cont = (effectiveAssignCol || cleanAssignCol).replace(/\uFFFD/g, '-').trim();
        const targetRule =
          lastTarget.type === 'regular'
            ? currentJob.regularSchedules[lastTarget.index]
            : currentJob.holidaySchedules[lastTarget.index];
        const prev = targetRule.assignment;
        if (!prev.trim()) {
          const extracted = extractLeadingHosFromAssignment(cont, targetRule.hos);
          if (extracted.hos && !targetRule.hos) {
            targetRule.hos = extracted.hos;
          }
          cont = extracted.assignment;
        }
        if (cont) {
          const joiner = !prev || prev.endsWith('-') || cont.startsWith('-') ? '' : '-';
          targetRule.assignment = `${prev}${joiner}${cont}`;
        }
      }
    }

    finalizeJob();
  }

  const division =
    hobokenHeaderHits > newarkHeaderHits
      ? 'HOBOKEN DIVISION'
      : newarkHeaderHits > hobokenHeaderHits
        ? 'NEWARK DIVISION'
        : '';

  return { jobs, effectiveDate, division };
}

function parseYardPage(
  rows: GroupedRow[],
  pageNumber: number,
  effectiveDate: string,
  existingIds: Set<string>,
  prevJob: CrewJob | null = null
): CrewJob[] {
  const jobs: CrewJob[] = [];
  let currentTerminal = '';
  let seenSymbolOnPage = false;
  let current: {
    symbol: string;
    role: string;
    isFlagman?: boolean;
    terminal: string;
    schedRows: { onDuty: string; daysLabel: string; hos?: string }[];
    reliefDaysLabel: string;
    holidayRows: { onDuty: string; holiday: string; hos?: string; extraAssign?: string }[];
    assignLines: string[];
    holidayAssignLines: string[];
    fraHosType: string;
    notes: string[];
    inHolidays: boolean;
  } | null = null;

  const flush = () => {
    if (!current) return;
    const hosNum = /Type\s*2/i.test(current.fraHosType) ? '(2)' : /Type\s*1/i.test(current.fraHosType) ? '(1)' : '';
    const mainExtracted = extractLeadingHosFromAssignment(
      current.assignLines.join(' ').replace(/\s+/g, ' ').trim()
    );
    const mainAssignment = mainExtracted.assignment;
    const holExtracted = extractLeadingHosFromAssignment(
      current.holidayAssignLines.join(' ').replace(/\s+/g, ' ').trim()
    );
    const holAssignment = holExtracted.assignment || mainAssignment;

    const regularSchedules: ScheduleRule[] = current.schedRows.map((s, idx) => ({
      id: `${current!.symbol}-r-${idx + 1}`,
      onDuty: normalizeTime(s.onDuty),
      daysLabel: s.daysLabel.trim(),
      days: parseDaysExpression(s.daysLabel),
      hos: s.hos || mainExtracted.hos || hosNum,
      assignment: mainAssignment,
    }));

    const holidaySchedules: HolidayRule[] = current.holidayRows.map((h, idx) => {
      const assignCleaned = extractLeadingHosFromAssignment(
        h.extraAssign || holAssignment,
        h.hos || holExtracted.hos || mainExtracted.hos || hosNum
      );
      return {
        id: `${current!.symbol}-h-${idx + 1}`,
        holiday: canonicalizeHolidayName(h.holiday),
        onDuty: normalizeTime(h.onDuty),
        hos: assignCleaned.hos,
        assignment: assignCleaned.assignment,
      };
    });

    const role = normalizeCrewRole(current.role) || 'CO';

    jobs.push({
      id: makeUniqueJobId(current.symbol, role, existingIds),
      symbol: current.symbol,
      role,
      ...(current.isFlagman ? { isFlagman: true } : {}),
      terminal: current.terminal,
      category: 'YARD',
      regularSchedules,
      reliefDaysLabel: current.reliefDaysLabel.trim(),
      reliefDays: parseDaysExpression(current.reliefDaysLabel),
      holidaySchedules,
      fraHosType: current.fraHosType || 'FRA - H.O.S "Type 1"',
      notes: current.notes,
      effectiveDate,
      sourcePage: pageNumber,
    });
    current = null;
  };

  for (const row of rows) {
    const fullLine = joinTokens(row.items);
    const matchedYardTerm = matchTerminalHeading(fullLine);
    if (matchedYardTerm) {
      if (current) flush();
      currentTerminal = matchedYardTerm;
      continue;
    }
    if (
      /^TRAINMEN CREW BOARD/i.test(fullLine) ||
      /^(HOBOKEN|NEWARK)\s+DIVISION$/i.test(fullLine) ||
      /^EFFECTIVE\s+\d{1,2}\/\d{1,2}\/\d{4}/i.test(fullLine) ||
      /^SYM NO\./i.test(fullLine) ||
      /^SYMBOL\s+ON DUTY/i.test(fullLine) ||
      /^_+$/.test(fullLine)
    ) {
      continue;
    }

    const leftSym = joinTokens(row.items.filter((i) => i.x < 94));
    const symMatch = leftSym.match(/^([A-Z]{2}-\d{2,3})\b/);
    if (symMatch) {
      flush();
      seenSymbolOnPage = true;
      current = {
        symbol: symMatch[1],
        role: 'CO',
        terminal: inferTerminalFromSymbol(symMatch[1], currentTerminal || 'YARD', 'YARD'),
        schedRows: [],
        reliefDaysLabel: '',
        holidayRows: [],
        assignLines: [],
        holidayAssignLines: [],
        fraHosType: '',
        notes: [],
        inHolidays: false,
      };
    }

    // Handle cross-page continuation when a Yard job's holidays/relief/FRA spill onto the top of the next page
    if (!current) {
      if (!seenSymbolOnPage && prevJob) {
        if (WORKING_HOLIDAYS_HEADER_RE.test(fullLine.trim())) {
          continue;
        }
        const contHolMatch = fullLine.match(YARD_HOLIDAY_ROW_RE);
        if (contHolMatch) {
          const rawTail = (contHolMatch[3] || '').replace(/\(\*\*\*HOLIDAYS\*\*\*\)/i, '').trim();
          const cleaned = extractLeadingHosFromAssignment(rawTail);
          prevJob.holidaySchedules.push({
            id: `${prevJob.symbol}-h-${prevJob.holidaySchedules.length + 1}`,
            holiday: canonicalizeHolidayName(contHolMatch[2].trim()),
            onDuty: normalizeTime(contHolMatch[1]),
            hos: cleaned.hos,
            assignment: cleaned.assignment,
          });
          backfillEmptyHolidayRules(prevJob);
          continue;
        }
        if (/RELIEF DAYS/i.test(fullLine) && !prevJob.reliefDaysLabel) {
          const after = fullLine.replace(/.*RELIEF DAYS[:\s]*/i, '').trim();
          prevJob.reliefDaysLabel = after;
          prevJob.reliefDays = parseDaysExpression(after);
          continue;
        }
        if (/FRA\s*-?\s*H\.?O\.?S/i.test(fullLine)) {
          const fraInfo = extractInlineFraHos(fullLine);
          if (fraInfo.hasFra) prevJob.fraHosType = fraInfo.fraText;
          const hoursPart = stripLeadingCrewRole(fraInfo.withoutFra);
          if (hoursPart && !prevJob.notes.includes(hoursPart)) {
            prevJob.notes.push(hoursPart);
          }
          backfillEmptyHolidayRules(prevJob);
          continue;
        }
        if (
          (/\*\*\*ALL HOLIDAYS/i.test(fullLine) ||
            (!INLINE_TIME_RE.test(fullLine) && hasShiftDurationNoteLine(fullLine))) &&
          !prevJob.notes.includes(fullLine.trim())
        ) {
          prevJob.notes.push(fullLine.trim());
          continue;
        }
      }
      continue;
    }

    // Role on left (handles standalone "CO", "CO/FL", "FLAGMAN" or combined "CO/FL 09:00 PM")
    const leftWithoutSym = symMatch
      ? leftSym.replace(/^[A-Z]{2}-\d{2,3}\b\s*/i, '').trim()
      : leftSym;
    const { role: leftRole, isFlagman: leftIsFlagman } = extractLeadingCrewRole(leftWithoutSym);
    if (leftRole) {
      current.role = leftRole;
      if (leftIsFlagman) current.isFlagman = true;
    } else if (symMatch) {
      const lineAfterSym = fullLine.replace(/^[A-Z]{2}-\d{2,3}\b\s*/i, '').trim();
      const { role: lineRole, isFlagman: lineIsFlagman } = extractLeadingCrewRole(lineAfterSym);
      if (lineRole) {
        current.role = lineRole;
        if (lineIsFlagman) current.isFlagman = true;
      }
    }

    // FRA HOS + hours line
    if (/FRA\s*-?\s*H\.?O\.?S/i.test(fullLine)) {
      const fraInfo = extractInlineFraHos(fullLine);
      if (fraInfo.hasFra) {
        current.fraHosType = fraInfo.fraText;
      }
      const hoursPart = stripLeadingCrewRole(
        fraInfo.withoutFra.replace(/^(?:[A-Z]{2}-\d{2,3})\b\s*/i, '')
      );
      if (hoursPart && !current.notes.includes(hoursPart)) {
        current.notes.push(hoursPart);
      }
      continue;
    }

    // ALL HOLIDAYS note or standalone shift-duration note line (e.g. "10 hours/standard lunch", "10 hours")
    if (
      /\*\*\*ALL HOLIDAYS/i.test(fullLine) ||
      (!INLINE_TIME_RE.test(fullLine) &&
        hasShiftDurationNoteLine(fullLine) &&
        !/REPORT TO|YARDMASTER|YDMSTR|DIRECTED BY/i.test(fullLine))
    ) {
      const cleanedNote = stripLeadingCrewRole(fullLine.replace(/^(?:[A-Z]{2}-\d{2,3})\b\s*/i, ''));
      if (cleanedNote && !current.notes.includes(cleanedNote)) {
        current.notes.push(cleanedNote);
      }
      continue;
    }

    // RELIEF DAYS
    if (/RELIEF DAYS/i.test(fullLine)) {
      const after = fullLine.replace(/.*RELIEF DAYS/i, '').trim();
      current.reliefDaysLabel = after;
      continue;
    }

    // WORKING HOLIDAYS section header
    if (WORKING_HOLIDAYS_HEADER_RE.test(fullLine.trim())) {
      current.inHolidays = true;
      continue;
    }

    // Check holiday line: time + holiday name
    const holMatch = fullLine.match(YARD_HOLIDAY_ROW_RE);
    if (holMatch) {
      current.inHolidays = true;
      const rawTail = (holMatch[3] || '').replace(/\(\*\*\*HOLIDAYS\*\*\*\)/i, '').trim();
      const cleaned = extractLeadingHosFromAssignment(rawTail);
      if (cleaned.assignment) {
        current.holidayAssignLines.push(cleaned.assignment);
      }
      current.holidayRows.push({
        onDuty: normalizeTime(holMatch[1]),
        holiday: holMatch[2].trim(),
        hos: cleaned.hos,
      });
      continue;
    }

    // Regular schedule time + days line (tolerant of x-drift, A.M./P.M., M-F, and optional (HOS))
    const restAfterSym = joinTokens(row.items.filter((i) => i.x >= 92));
    const strippedFull = stripLeadingCrewRole(
      fullLine.replace(/^[A-Z]{2}-\d{2,3}\b\s*/i, '')
    );
    const schedCandidate = /^\d{1,2}\s*:\s*\d{2}/.test(restAfterSym) ? restAfterSym : strippedFull;
    const schedMatch = schedCandidate.match(EXTRA_DAYS_EXPR_RE);
    if (schedMatch && !current.inHolidays) {
      const cleaned = extractLeadingHosFromAssignment(
        schedMatch[4] || '',
        (schedMatch[3] || '').trim()
      );
      current.schedRows.push({
        onDuty: normalizeTime(schedMatch[1]),
        daysLabel: schedMatch[2].trim(),
        hos: cleaned.hos,
      });
      if (cleaned.assignment) {
        current.assignLines.push(cleaned.assignment);
      }
      continue;
    }

    // Secondary days line for YH-88 / YH-89 ("SAT-SUN")
    const extraDaysOnly = joinTokens(row.items.filter((i) => i.x >= 120 && i.x < 260));
    if (
      !current.inHolidays &&
      /^(SAT-SUN|MON,THU,FRI)$/i.test(extraDaysOnly) &&
      current.schedRows.length > 0
    ) {
      const last = current.schedRows[current.schedRows.length - 1];
      last.daysLabel = `${last.daysLabel} ${extraDaysOnly}`;
      const rightText = joinTokens(row.items.filter((i) => i.x >= 260));
      if (rightText) {
        const cleaned =
          current.assignLines.length === 0
            ? extractLeadingHosFromAssignment(rightText, last.hos)
            : { hos: last.hos || '', assignment: rightText };
        if (cleaned.hos && !last.hos) last.hos = cleaned.hos;
        if (cleaned.assignment) current.assignLines.push(cleaned.assignment);
      }
      continue;
    }

    // Assignment / instruction prose lines
    const assignPart = joinTokens(row.items.filter((i) => i.x >= 130));
    if (assignPart) {
      if (current.inHolidays) {
        current.holidayAssignLines.push(assignPart);
      } else if (!/^\((DRILL|RELAY|AQUA TRAIN)\)$/i.test(assignPart)) {
        const cleaned =
          current.assignLines.length === 0
            ? extractLeadingHosFromAssignment(assignPart)
            : { hos: '', assignment: assignPart };
        if (cleaned.hos && current.schedRows.length > 0) {
          current.schedRows.forEach((s) => {
            if (!s.hos) s.hos = cleaned.hos;
          });
        }
        if (cleaned.assignment) current.assignLines.push(cleaned.assignment);
      } else {
        current.notes.push(assignPart);
      }
    }
  }

  flush();
  return jobs;
}

function parseExtraPage(
  rows: GroupedRow[],
  pageNumber: number,
  effectiveDate: string,
  existingIds: Set<string>,
  prevJob: CrewJob | null = null
): CrewJob[] {
  const jobs: CrewJob[] = [];
  let current: CrewJob | null = prevJob;
  let isContinuingPrev = Boolean(prevJob);
  let inExtraYard = prevJob?.terminal === 'EXTRA YARD';

  const flush = () => {
    if (!current) return;
    const worked = new Set<DayCode>();
    current.regularSchedules.forEach((r) => r.days.forEach((d) => worked.add(d)));
    if (current.reliefDays.length === 0) {
      // Compute implied relief days (days not worked)
      const relief = ALL_DAYS.filter((d) => !worked.has(d));
      current.reliefDays = relief;
      current.reliefDaysLabel = formatDaysLabel(relief);
    } else if (worked.size > 0) {
      // Never allow an explicitly worked day to remain in reliefDays
      const cleanedRelief = current.reliefDays.filter((d) => !worked.has(d));
      if (cleanedRelief.length !== current.reliefDays.length) {
        current.reliefDays = cleanedRelief;
        current.reliefDaysLabel = formatDaysLabel(cleanedRelief);
      }
    }
    backfillEmptyHolidayRules(current);
    if (!isContinuingPrev) {
      current.id = makeUniqueJobId(current.symbol, current.role, existingIds);
      jobs.push(current);
    }
    current = null;
    isContinuingPrev = false;
  };

  for (const row of rows) {
    const fullLine = joinTokens(row.items);
    if (
      /^TRAINMEN CREW BOARD/i.test(fullLine) ||
      /^(HOBOKEN|NEWARK)\s+DIVISION$/i.test(fullLine) ||
      /^EFFECTIVE\s+\d{1,2}\/\d{1,2}\/\d{4}/i.test(fullLine) ||
      /^EXTRA ASSIGNMENTS$/i.test(fullLine) ||
      /^SYM NO\./i.test(fullLine) ||
      /^_+$/.test(fullLine)
    ) {
      continue;
    }
    if (/^EXTRA YARD ASSIGNMENTS/i.test(fullLine)) {
      flush();
      inExtraYard = true;
      continue;
    }

    const leftSym = joinTokens(row.items.filter((i) => i.x < 94)).replace(/\s+/g, '');
    const leadingSymM = fullLine.match(/^(O[A-Z]{3,5}\d+)\b/);
    const detectedSym = EXTRA_SYMBOL_RE.test(leftSym)
      ? leftSym.toUpperCase()
      : leadingSymM
        ? leadingSymM[1].toUpperCase()
        : null;

    if (detectedSym) {
      flush();
      isContinuingPrev = false;
      current = {
        id: '',
        symbol: detectedSym,
        role: 'CO',
        terminal: inExtraYard ? 'EXTRA YARD' : 'EXTRA ASSIGNMENTS',
        category: 'EXTRA',
        regularSchedules: [],
        reliefDaysLabel: '',
        reliefDays: [],
        holidaySchedules: [],
        fraHosType: '',
        notes: [],
        effectiveDate,
        sourcePage: pageNumber,
      };
    }

    if (!current) continue;

    // Detect role whether standalone in left column or combined on the same line (e.g. "TC 08:48 AM SUN ...", "CO/FL ...", or "ODOTX1 TC ...")
    const afterLeadingSym = detectedSym
      ? fullLine.slice(detectedSym.length).trim()
      : fullLine.trim();
    const { role: leftExtraRole, isFlagman: leftExtraFlagman } = extractLeadingCrewRole(leftSym);
    const { role: leadingRoleM, isFlagman: leadingFlagman } = extractLeadingCrewRole(afterLeadingSym);
    if (leftExtraRole) {
      current.role = leftExtraRole;
      if (leftExtraFlagman) current.isFlagman = true;
    } else if (
      leadingRoleM &&
      (detectedSym || INLINE_TIME_RE.test(afterLeadingSym) || ROLE_RE.test(afterLeadingSym))
    ) {
      current.role = leadingRoleM;
      if (leadingFlagman) current.isFlagman = true;
    }

    // Extract FRA HOS if present on line (quoted or unquoted Type 1 / Type 2)
    const fraInfo = extractInlineFraHos(fullLine);
    const hosTag = fraInfo.hosTag;
    if (fraInfo.hasFra && !current.fraHosType) {
      current.fraHosType = fraInfo.fraText;
    }

    const withoutFra = fraInfo.withoutFra;

    // Explicit RELIEF DAYS row (if present on an Extra Assignment)
    if (/RELIEF DAYS/i.test(withoutFra)) {
      const reliefRaw = withoutFra.replace(/.*RELIEF DAYS[:\s]*/i, '').trim();
      current.reliefDaysLabel = reliefRaw;
      current.reliefDays = parseDaysExpression(reliefRaw);
      continue;
    }

    // Build schedule body robustly regardless of x-coordinate drift (<92 vs >=92)
    const restAfterSymCol = joinTokens(row.items.filter((i) => i.x >= 92))
      .replace(/\*\*?\s*FRA\s*-?\s*H\.?O\.?S.*/i, '')
      .trim();
    const strippedFromFull = stripLeadingCrewRole(
      withoutFra.replace(/^O[A-Z]{3,5}\d+\b\s*/i, '')
    );
    const candidateBody = INLINE_TIME_RE.test(restAfterSymCol) && /^\d{1,2}\s*:\s*\d{2}/.test(restAfterSymCol)
      ? restAfterSymCol
      : strippedFromFull;

    // Working Holidays header or inline holiday row
    if (WORKING_HOLIDAYS_HEADER_RE.test(withoutFra.trim())) {
      continue;
    }
    const holM = candidateBody.match(INLINE_HOLIDAY_EXPR_RE);
    if (holM) {
      const cleaned = extractLeadingHosFromAssignment(
        (holM[4] || '').replace(/\(\*\*\*HOLIDAYS\*\*\*\)/i, ''),
        (holM[3] || '').trim() || hosTag
      );
      current.holidaySchedules.push({
        id: `${current.symbol}-h-${current.holidaySchedules.length + 1}`,
        holiday: canonicalizeHolidayName(holM[2].trim()),
        onDuty: normalizeTime(holM[1]),
        hos: cleaned.hos,
        assignment: cleaned.assignment,
      });
      continue;
    }

    const schedM = candidateBody.match(EXTRA_DAYS_EXPR_RE);
    if (schedM) {
      const onDuty = normalizeTime(schedM[1]);
      const daysLabel = schedM[2].trim();
      const explicitHos = (schedM[3] || '').trim();
      const cleaned = extractLeadingHosFromAssignment(schedM[4] || '', explicitHos || hosTag);
      current.regularSchedules.push({
        id: `${current.symbol}-r-${current.regularSchedules.length + 1}`,
        onDuty,
        daysLabel,
        days: parseDaysExpression(daysLabel),
        hos: cleaned.hos,
        assignment: cleaned.assignment,
      });
      continue;
    }

    // Notes lines like "***MUST BE YARD QUALIFIED***", "WO# LO51869", "10 ½ hours/standard lunch", "10 hours"
    if (
      /MUST BE|WO#|ALL\s+HOLIDAYS/i.test(withoutFra) ||
      (!INLINE_TIME_RE.test(withoutFra) && hasShiftDurationNoteLine(withoutFra))
    ) {
      const note = stripLeadingCrewRole(withoutFra.replace(/^O[A-Z]{3,5}\d+\b\s*/i, ''));
      if (note && !current.notes.includes(note)) current.notes.push(note);
      // Backfill HOS tag onto extra yard regular schedule if missing
      if (hosTag && current.regularSchedules.length > 0) {
        current.regularSchedules.forEach((r) => {
          if (!r.hos) r.hos = hosTag;
        });
      }
      continue;
    }

    // Wrapped continuation of an Extra assignment string (only if non-role, non-FRA text exists)
    if (
      !detectedSym &&
      !leadingRoleM &&
      withoutFra &&
      current.regularSchedules.length > 0 &&
      !/^Page\s+\d+/i.test(withoutFra)
    ) {
      const lastRule = current.regularSchedules[current.regularSchedules.length - 1];
      let cont = withoutFra.replace(/\uFFFD/g, '-').trim();
      if (!lastRule.assignment.trim()) {
        const cleaned = extractLeadingHosFromAssignment(cont, lastRule.hos || hosTag);
        if (cleaned.hos && !lastRule.hos) lastRule.hos = cleaned.hos;
        cont = cleaned.assignment;
      }
      if (cont) {
        const joiner = !lastRule.assignment
          ? ''
          : lastRule.assignment.endsWith('-') || cont.startsWith('-')
            ? ''
            : '-';
        lastRule.assignment = `${lastRule.assignment}${joiner}${cont}`;
        if (hosTag && !lastRule.hos) {
          lastRule.hos = hosTag;
        }
      }
    }
  }

  flush();
  return jobs;
}

/**
 * Parse pasted plain-text crewboard rows into CrewJob objects.
 * Supports standard Hoboken crewboard text copied from PDFs or bulletins.
 */
export function parsePlainTextCrewBoard(text: string, defaultTerminal = 'CUSTOM'): CrewJob[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const jobs: CrewJob[] = [];
  const existingIds = new Set<string>();
  let currentTerminal = defaultTerminal;
  let current: CrewJob | null = null;
  let effectiveDate = new Date().toLocaleDateString('en-US');

  const flush = () => {
    if (!current) return;
    if (
      current.category === 'EXTRA' &&
      current.reliefDays.length === 0 &&
      current.regularSchedules.length > 0
    ) {
      const worked = new Set<DayCode>();
      current.regularSchedules.forEach((r) => r.days.forEach((d) => worked.add(d)));
      const relief = ALL_DAYS.filter((d) => !worked.has(d));
      current.reliefDays = relief;
      current.reliefDaysLabel = formatDaysLabel(relief);
    }
    backfillEmptyHolidayRules(current);
    current.id = makeUniqueJobId(current.symbol, current.role, existingIds);
    jobs.push(current);
    current = null;
  };

  for (const line of lines) {
    const eff = line.match(/EFFECTIVE\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
    if (eff) {
      effectiveDate = eff[1];
      continue;
    }
    if (/^EXTRA YARD ASSIGNMENTS/i.test(line)) {
      currentTerminal = 'EXTRA YARD';
      continue;
    }
    if (/^EXTRA ASSIGNMENTS/i.test(line)) {
      currentTerminal = 'EXTRA ASSIGNMENTS';
      continue;
    }
    const matchedPlainTerm = matchTerminalHeading(line);
    if (matchedPlainTerm) {
      currentTerminal = matchedPlainTerm;
      continue;
    }
    if (/^(TRAINMEN CREW BOARD|(HOBOKEN|NEWARK)\s+DIVISION|SYMBOL\s+ON DUTY)/i.test(line)) {
      continue;
    }

    // Line starting with symbol e.g. "DO-01 05:28 AM WED-THU (1) 6612-DHNY-6627" or standalone "OLBTT2"
    const startMatch = line.match(/^([A-Z]{2}-\d{2,3}|O[A-Z]{3,5}\d+)(?:\s+(.*))?$/);
    if (startMatch) {
      flush();
      const symbol = startMatch[1];
      const category: JobCategory = symbol.startsWith('O')
        ? 'EXTRA'
        : /^Y[A-Z]-\d{2,3}$/.test(symbol)
          ? 'YARD'
          : 'ROAD';
      current = {
        id: '',
        symbol,
        role: 'CO',
        terminal: inferTerminalFromSymbol(symbol, currentTerminal, category),
        category,
        regularSchedules: [],
        reliefDaysLabel: '',
        reliefDays: [],
        holidaySchedules: [],
        fraHosType: '',
        notes: [],
        effectiveDate,
        isCustom: true,
      };
      const restBody = (startMatch[2] || '').trim();
      if (restBody) {
        const { role: leadRole, isFlagman: leadFlagman, rest: afterRole } = extractLeadingCrewRole(restBody);
        if (leadRole) {
          current.role = leadRole;
          if (leadFlagman) current.isFlagman = true;
          if (afterRole) parseBodyLine(current, afterRole);
        } else {
          parseBodyLine(current, restBody);
        }
      }
      continue;
    }

    if (!current) continue;

    // Role prefix e.g. "CO 05:08 AM FRI (1) 6610-6613" or "CO/FL 05:08 AM FRI ..."
    const { role: lineRole, isFlagman: lineFlagman, rest: afterLineRole } = extractLeadingCrewRole(line);
    if (lineRole) {
      current.role = lineRole;
      if (lineFlagman) current.isFlagman = true;
      if (afterLineRole) parseBodyLine(current, afterLineRole);
      continue;
    }

    parseBodyLine(current, line);
  }

  flush();
  return jobs;
}

function parseBodyLine(job: CrewJob, body: string) {
  const fraInfo = extractInlineFraHos(body);
  if (fraInfo.hasFra) {
    if (!INLINE_TIME_RE.test(fraInfo.withoutFra)) {
      job.fraHosType = fraInfo.fraText;
      const noteRem = stripLeadingCrewRole(fraInfo.withoutFra);
      if (noteRem && !job.notes.includes(noteRem)) {
        job.notes.push(noteRem);
      }
      return;
    }
    if (!job.fraHosType) {
      job.fraHosType = fraInfo.fraText;
    }
  }

  const cleanBody = fraInfo.withoutFra;

  if (/RELIEF DAYS/i.test(cleanBody)) {
    const val = cleanBody.replace(/.*RELIEF DAYS[:\s]*/i, '').trim();
    job.reliefDaysLabel = val;
    job.reliefDays = parseDaysExpression(val);
    return;
  }

  // Match: Time + Days/Holiday + (HOS) + Assignment
  const m = cleanBody.match(
    /^(\d{1,2}\s*:\s*\d{2}\s*[AP]\.?M\.?)\s+(.+?)\s*(\([0-9A-Za-z]+\))\s+(.+)$/i
  );
  if (m) {
    const onDuty = normalizeTime(m[1]);
    const dayOrHol = m[2].trim();
    const cleaned = extractLeadingHosFromAssignment(m[4], m[3].trim());
    if (isHolidayLabel(dayOrHol)) {
      job.holidaySchedules.push({
        id: `${job.symbol}-h-${job.holidaySchedules.length + 1}`,
        holiday: canonicalizeHolidayName(dayOrHol),
        onDuty,
        hos: cleaned.hos,
        assignment: cleaned.assignment,
      });
    } else {
      job.regularSchedules.push({
        id: `${job.symbol}-r-${job.regularSchedules.length + 1}`,
        onDuty,
        daysLabel: dayOrHol,
        days: parseDaysExpression(dayOrHol),
        hos: cleaned.hos,
        assignment: cleaned.assignment,
      });
    }
    return;
  }

  if (WORKING_HOLIDAYS_HEADER_RE.test(cleanBody)) {
    return;
  }

  // Match Holiday row without required (HOS) parens (e.g. "09:00 PM MLK Jr.'s Birthday")
  const holM = cleanBody.match(INLINE_HOLIDAY_EXPR_RE);
  if (holM) {
    const onDuty = normalizeTime(holM[1]);
    const holidayLabel = holM[2].trim();
    const cleaned = extractLeadingHosFromAssignment(
      (holM[4] || '').replace(/\(\*\*\*HOLIDAYS\*\*\*\)/i, ''),
      (holM[3] || '').trim() || fraInfo.hosTag
    );
    job.holidaySchedules.push({
      id: `${job.symbol}-h-${job.holidaySchedules.length + 1}`,
      holiday: canonicalizeHolidayName(holidayLabel),
      onDuty,
      hos: cleaned.hos,
      assignment: cleaned.assignment,
    });
    return;
  }

  // Match Extra / Yard schedule row without inline (HOS) parens
  const extraM = cleanBody.match(EXTRA_DAYS_EXPR_RE);
  if (extraM) {
    const onDuty = normalizeTime(extraM[1]);
    const dayOrHol = extraM[2].trim();
    const cleaned = extractLeadingHosFromAssignment(
      extraM[4] || '',
      (extraM[3] || '').trim() || fraInfo.hosTag
    );
    job.regularSchedules.push({
      id: `${job.symbol}-r-${job.regularSchedules.length + 1}`,
      onDuty,
      daysLabel: dayOrHol,
      days: parseDaysExpression(dayOrHol),
      hos: cleaned.hos,
      assignment: cleaned.assignment,
    });
    return;
  }

  if (
    cleanBody.startsWith('**') ||
    /\*\*\*ALL HOLIDAYS/i.test(cleanBody) ||
    hasShiftDurationNoteLine(cleanBody)
  ) {
    if (!job.notes.includes(cleanBody)) {
      job.notes.push(cleanBody);
    }
  }
}
