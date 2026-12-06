import { matchesLocationQuery } from './mileageTable';

export interface DeadheadLookupResult {
  origin: string;
  destination: string;
  totalMinutes: number;
  hours: number;
  minutes: number;
  formattedLong: string;
  roundTripMinutes: number;
  roundTripFormattedLong: string;
}

/**
 * Column/row order matching Deadhead.pdf (18 x 18 directional From -> To matrix).
 * Values are total minutes (e.g. 1'20" = 80, 2' = 120, 45" = 45).
 */
const DEADHEAD_MATRIX_ORDER = [
  'New York',
  'Raritan',
  'County',
  'Morrisville',
  'Long Branch',
  'Bay Head',
  'Atlantic City',
  'MMC',
  'Trenton',
  'Princeton Junction',
  'Hammonton',
  'Hoboken',
  'Great Notch',
  'Dover',
  'Port Morris',
  'Gladstone',
  'Port Jervis',
  'Suffern',
] as const;

type DeadheadLocation = (typeof DEADHEAD_MATRIX_ORDER)[number];

/**
 * Directional From (row) -> To (column) deadhead times in minutes from Deadhead_387b8a0c.pdf.
 * Note: Column 17 is Port Jervis (header mislabeled as Princeton Junction on page 2), and
 * the final two rows (Port Jervis & Suffern) had swapped row labels and an unflipped diagonal
 * in the source sheet; they are aligned here to match the Port Jervis and Suffern columns.
 */
const DEADHEAD_MINUTES_MATRIX: Record<DeadheadLocation, readonly (number | null)[]> = {
  'New York': [null, 80, 60, 100, 95, 120, 240, 45, 85, 80, 240, 45, 60, 90, 120, 105, 120, 75],
  Raritan: [80, null, 120, 120, 120, 120, 240, 90, 120, 120, 240, 105, 120, 120, 120, 120, 120, 120],
  County: [60, 120, null, 50, 120, 120, 240, 65, 35, 15, 240, 80, 110, 120, 120, 120, 120, 120],
  Morrisville: [100, 120, 50, null, 120, 120, 180, 110, 20, 30, 180, 120, 120, 120, 120, 120, 120, 120],
  'Long Branch': [95, 120, 120, 120, null, 40, 180, 110, 120, 120, 180, 110, 120, 120, 120, 120, 120, 120],
  'Bay Head': [120, 120, 120, 120, 40, null, 240, 120, 120, 120, 240, 120, 120, 120, 120, 120, 120, 120],
  'Atlantic City': [240, 240, 240, 180, 180, 240, null, 240, 180, 180, 40, 240, 240, 240, 240, 240, 240, 240],
  MMC: [45, 90, 65, 110, 110, 120, 240, null, 95, 75, 240, 20, 45, 80, 95, 85, 120, 120],
  Trenton: [85, 120, 35, 20, 120, 120, 180, 95, null, 15, 240, 85, 120, 120, 120, 120, 120, 120],
  'Princeton Junction': [80, 120, 15, 30, 120, 120, 240, 75, 15, null, 180, 80, 120, 120, 120, 120, 120, 120],
  Hammonton: [240, 240, 240, 180, 180, 240, 40, 240, 240, 180, null, 240, 240, 240, 240, 240, 240, 240],
  Hoboken: [45, 105, 80, 120, 110, 120, 240, 20, 85, 80, 240, null, 65, 95, 110, 105, 120, 70],
  'Great Notch': [60, 120, 110, 120, 120, 120, 240, 45, 120, 120, 240, 65, null, 50, 70, 120, 120, 120],
  Dover: [90, 120, 120, 120, 120, 120, 240, 100, 120, 120, 240, 95, 50, null, 20, 90, 120, 120],
  'Port Morris': [120, 120, 120, 120, 120, 120, 240, 120, 120, 120, 240, 110, 70, 20, null, 110, 120, 120],
  Gladstone: [105, 120, 120, 120, 120, 120, 240, 85, 120, 120, 240, 105, 120, 90, 110, null, 120, 120],
  'Port Jervis': [120, 120, 120, 120, 120, 120, 240, 120, 120, 120, 240, 120, 120, 120, 120, 120, null, 95],
  Suffern: [75, 120, 120, 120, 120, 120, 240, 120, 120, 120, 240, 70, 120, 120, 120, 120, 95, null],
};

const DEADHEAD_EXTRA_ALIASES: Record<string, readonly string[]> = {
  'Atlantic City': ['Atl. City'],
  Hammonton: ['HMT'],
  Morrisville: ["M'ville"],
  'Port Morris': ['P. Morris'],
  'Princeton Junction': ['P Jct.'],
  'Port Jervis': ['PJ'],
};

const LOCATION_INDEX = new Map<string, number>(
  DEADHEAD_MATRIX_ORDER.map((loc, idx) => [loc.toLowerCase(), idx])
);

export const DEADHEAD_LOCATIONS: readonly string[] = [...DEADHEAD_MATRIX_ORDER].sort((a, b) =>
  a.localeCompare(b)
);

export function formatDeadheadDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  const parts: string[] = [];

  if (hours > 0) {
    parts.push(`${hours} ${hours === 1 ? 'Hour' : 'Hours'}`);
  }
  if (minutes > 0 || hours === 0) {
    parts.push(`${minutes} ${minutes === 1 ? 'Minute' : 'Minutes'}`);
  }
  return parts.join(' ');
}

export function lookupDeadheadTime(
  origin: string,
  destination: string
): DeadheadLookupResult | null {
  const fromIdx = LOCATION_INDEX.get(origin.trim().toLowerCase());
  const toIdx = LOCATION_INDEX.get(destination.trim().toLowerCase());
  if (fromIdx === undefined || toIdx === undefined) return null;

  const fromName = DEADHEAD_MATRIX_ORDER[fromIdx];
  const toName = DEADHEAD_MATRIX_ORDER[toIdx];
  const mins = DEADHEAD_MINUTES_MATRIX[fromName][toIdx];
  if (mins === null || mins === undefined) return null;

  const roundTripMins = mins * 2;

  return {
    origin: fromName,
    destination: toName,
    totalMinutes: mins,
    hours: Math.floor(mins / 60),
    minutes: mins % 60,
    formattedLong: formatDeadheadDuration(mins),
    roundTripMinutes: roundTripMins,
    roundTripFormattedLong: formatDeadheadDuration(roundTripMins),
  };
}

export function getDeadheadDestinationsForOrigin(origin: string): string[] {
  const clean = origin.trim().toLowerCase();
  if (!clean) return [...DEADHEAD_LOCATIONS];
  return DEADHEAD_LOCATIONS.filter((loc) => loc.toLowerCase() !== clean);
}

export function matchesDeadheadLocationQuery(location: string, rawQuery: string): boolean {
  if (matchesLocationQuery(location, rawQuery)) return true;
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const extra = DEADHEAD_EXTRA_ALIASES[location];
  if (extra) {
    return extra.some((alias) => alias.toLowerCase().includes(q));
  }
  return false;
}
