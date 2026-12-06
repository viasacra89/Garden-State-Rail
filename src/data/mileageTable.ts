export interface MileagePair {
  from: string;
  to: string;
  oneWay: number;
  roundTrip: number;
}

export interface MileageLookupResult {
  origin: string;
  destination: string;
  oneWay: number;
  roundTrip: number;
  isSameLocation: boolean;
}

export interface PairedDestination {
  location: string;
  oneWay: number;
  roundTrip: number;
}

/**
 * Official terminal-to-terminal One Way and Round Trip mileage entries
 * transcribed verbatim from Mileage.pdf.
 */
export const MILEAGE_PAIRS: readonly MileagePair[] = [
  // Origin: Hoboken
  { from: 'Hoboken', to: 'Dover', oneWay: 40.5, roundTrip: 81 },
  { from: 'Hoboken', to: 'Port Morris', oneWay: 48, roundTrip: 96 },
  { from: 'Hoboken', to: 'Gladstone', oneWay: 42.2, roundTrip: 84.4 },
  { from: 'Hoboken', to: 'Great Notch', oneWay: 16, roundTrip: 32 },
  { from: 'Hoboken', to: 'Suffern', oneWay: 30.5, roundTrip: 61 },
  { from: 'Hoboken', to: 'Woodbine', oneWay: 31.2, roundTrip: 62.4 },
  { from: 'Hoboken', to: 'Port Jervis', oneWay: 95, roundTrip: 190 },
  { from: 'Hoboken', to: 'MMC', oneWay: 6.4, roundTrip: 12.8 },
  { from: 'Hoboken', to: 'New York', oneWay: 15.8, roundTrip: 31.6 },

  // Origin: Dover
  { from: 'Dover', to: 'Hoboken', oneWay: 40.5, roundTrip: 81 },
  { from: 'Dover', to: 'Great Notch', oneWay: 22.3, roundTrip: 44.6 },
  { from: 'Dover', to: 'Port Jervis', oneWay: 135.5, roundTrip: 271 },
  { from: 'Dover', to: 'Suffern', oneWay: 71, roundTrip: 142 },
  { from: 'Dover', to: 'Woodbine', oneWay: 71.1, roundTrip: 142.2 },
  { from: 'Dover', to: 'Gladstone', oneWay: 40.1, roundTrip: 80.2 },
  { from: 'Dover', to: 'Port Morris', oneWay: 8.6, roundTrip: 17.2 },

  // Origin: New York
  { from: 'New York', to: 'Hoboken', oneWay: 15.8, roundTrip: 31.6 },
  { from: 'New York', to: 'MMC', oneWay: 12, roundTrip: 24 },
  { from: 'New York', to: 'Raritan', oneWay: 36.1, roundTrip: 72.2 },
  { from: 'New York', to: 'Princeton Junction', oneWay: 46.3, roundTrip: 92.6 },
  { from: 'New York', to: 'County', oneWay: 32.9, roundTrip: 65.8 },
  { from: 'New York', to: 'Trenton', oneWay: 56.6, roundTrip: 113.2 },
  { from: 'New York', to: 'Morrisville', oneWay: 59.6, roundTrip: 119.2 },
  { from: 'New York', to: 'Long Branch', oneWay: 48.1, roundTrip: 96.2 },
  { from: 'New York', to: 'Bay Head', oneWay: 63.9, roundTrip: 127.8 },
  { from: 'New York', to: 'Atlantic City', oneWay: 142.4, roundTrip: 284.8 },
  { from: 'New York', to: 'Hammonton', oneWay: 114, roundTrip: 228 },

  // Origin: MMC
  { from: 'MMC', to: 'New York', oneWay: 12, roundTrip: 24 },
  { from: 'MMC', to: 'Hoboken', oneWay: 6.4, roundTrip: 12.8 },
  { from: 'MMC', to: 'Raritan', oneWay: 37.9, roundTrip: 75.8 },
  { from: 'MMC', to: 'County', oneWay: 44.9, roundTrip: 89.8 },
  { from: 'MMC', to: 'Princeton Junction', oneWay: 41.5, roundTrip: 83 },
  { from: 'MMC', to: 'Trenton', oneWay: 50.9, roundTrip: 101.8 },
  { from: 'MMC', to: 'Morrisville', oneWay: 53.9, roundTrip: 107.8 },
  { from: 'MMC', to: 'Long Branch', oneWay: 41.1, roundTrip: 82.2 },
  { from: 'MMC', to: 'Bay Head', oneWay: 59, roundTrip: 118 },
  { from: 'MMC', to: 'Atlantic City', oneWay: 135.4, roundTrip: 270.8 },
  { from: 'MMC', to: 'Hammonton', oneWay: 108.1, roundTrip: 216.2 },

  // Origin: Long Branch
  { from: 'Long Branch', to: 'New York', oneWay: 48.1, roundTrip: 96.2 },
  { from: 'Long Branch', to: 'MMC', oneWay: 41.1, roundTrip: 82.2 },
  { from: 'Long Branch', to: 'Raritan', oneWay: 66.2, roundTrip: 132.4 },
  { from: 'Long Branch', to: 'County', oneWay: 41.2, roundTrip: 82.4 },
  { from: 'Long Branch', to: 'Princeton Junction', oneWay: 53.9, roundTrip: 107.8 },
  { from: 'Long Branch', to: 'Trenton', oneWay: 64.7, roundTrip: 129.4 },
  { from: 'Long Branch', to: 'Morrisville', oneWay: 67.7, roundTrip: 135.4 },
  { from: 'Long Branch', to: 'Bay Head', oneWay: 15.6, roundTrip: 31.2 },
  { from: 'Long Branch', to: 'Atlantic City', oneWay: 150.8, roundTrip: 301.6 },
  { from: 'Long Branch', to: 'Hammonton', oneWay: 122, roundTrip: 244 },

  // Origin: Morrisville
  { from: 'Morrisville', to: 'New York', oneWay: 59.6, roundTrip: 119.2 },
  { from: 'Morrisville', to: 'MMC', oneWay: 53.9, roundTrip: 107.8 },
  { from: 'Morrisville', to: 'Raritan', oneWay: 77.7, roundTrip: 155.4 },
  { from: 'Morrisville', to: 'County', oneWay: 26.7, roundTrip: 53.4 },
  { from: 'Morrisville', to: 'Princeton Junction', oneWay: 11.7, roundTrip: 23.4 },
  { from: 'Morrisville', to: 'Trenton', oneWay: 3.5, roundTrip: 7 },
  { from: 'Morrisville', to: 'Long Branch', oneWay: 67.7, roundTrip: 135.4 },
  { from: 'Morrisville', to: 'Bay Head', oneWay: 83.4, roundTrip: 166.8 },
  { from: 'Morrisville', to: 'Atlantic City', oneWay: 88.7, roundTrip: 177.4 },
  { from: 'Morrisville', to: 'Hammonton', oneWay: 87, roundTrip: 174 },

  // Origin: Atlantic City
  { from: 'Atlantic City', to: 'New York', oneWay: 142.4, roundTrip: 284.8 },
  { from: 'Atlantic City', to: 'MMC', oneWay: 135.4, roundTrip: 270.8 },
  { from: 'Atlantic City', to: 'Raritan', oneWay: 160.4, roundTrip: 320.8 },
  { from: 'Atlantic City', to: 'County', oneWay: 109.4, roundTrip: 218.8 },
  { from: 'Atlantic City', to: 'Princeton Junction', oneWay: 94.4, roundTrip: 188.8 },
  { from: 'Atlantic City', to: 'Trenton', oneWay: 85.7, roundTrip: 171.4 },
  { from: 'Atlantic City', to: 'Morrisville', oneWay: 88.7, roundTrip: 177.4 },
  { from: 'Atlantic City', to: 'Long Branch', oneWay: 150.8, roundTrip: 301.6 },
  { from: 'Atlantic City', to: 'Bay Head', oneWay: 166.9, roundTrip: 333.8 },
  { from: 'Atlantic City', to: 'Hammonton', oneWay: 28, roundTrip: 56 },
];

/**
 * Common railroad shorthand codes to make the location search inputs faster to filter.
 */
export const LOCATION_SEARCH_ALIASES: Record<string, readonly string[]> = {
  'Atlantic City': ['AC', 'YA'],
  'Bay Head': ['BH', 'YB'],
  County: ['CO', 'CY', 'YC'],
  Dover: ['DO', 'YD'],
  Gladstone: ['GL'],
  'Great Notch': ['GN'],
  Hammonton: ['HN'],
  Hoboken: ['HB', 'YH'],
  'Long Branch': ['LB', 'YL'],
  MMC: ['MM', 'MC', 'Meadows Maintenance Complex'],
  Morrisville: ['MV', 'MY', 'YM'],
  'New York': ['NY', 'PS', 'Penn Station', 'NYP'],
  'Port Jervis': ['PO', 'PJNY'],
  'Port Morris': ['PM', 'UM'],
  'Princeton Junction': ['PJ', 'Princeton Jct.'],
  Raritan: ['RA', 'YR', 'RV'],
  Suffern: ['SF', 'SY'],
  Trenton: ['TR', 'TL', 'YT'],
  Woodbine: ['SV', 'Spring Valley'],
};

function makePairKey(a: string, b: string): string {
  return `${a.trim().toLowerCase()}__${b.trim().toLowerCase()}`;
}

const DIRECT_MILEAGE_INDEX: Map<string, { oneWay: number; roundTrip: number }> = (() => {
  const map = new Map<string, { oneWay: number; roundTrip: number }>();
  for (const pair of MILEAGE_PAIRS) {
    map.set(makePairKey(pair.from, pair.to), {
      oneWay: pair.oneWay,
      roundTrip: pair.roundTrip,
    });
  }
  return map;
})();

export const MILEAGE_ORIGINS: readonly string[] = (() => {
  const set = new Set<string>();
  for (const pair of MILEAGE_PAIRS) {
    set.add(pair.from);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
})();

const MILEAGE_ORIGIN_SET = new Set<string>(MILEAGE_ORIGINS.map((loc) => loc.toLowerCase()));

export const MILEAGE_DESTINATIONS: readonly string[] = (() => {
  const set = new Set<string>();
  for (const pair of MILEAGE_PAIRS) {
    set.add(pair.to);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
})();

export const MILEAGE_LOCATIONS: readonly string[] = MILEAGE_DESTINATIONS;

export function isMileageOrigin(location: string): boolean {
  return MILEAGE_ORIGIN_SET.has(location.trim().toLowerCase());
}

export function lookupMileage(origin: string, destination: string): MileageLookupResult | null {
  const from = origin.trim();
  const to = destination.trim();
  if (!from || !to) return null;

  if (from.toLowerCase() === to.toLowerCase()) {
    return {
      origin: from,
      destination: to,
      oneWay: 0,
      roundTrip: 0,
      isSameLocation: true,
    };
  }

  const found = DIRECT_MILEAGE_INDEX.get(makePairKey(from, to));
  if (!found) return null;

  return {
    origin: from,
    destination: to,
    oneWay: found.oneWay,
    roundTrip: found.roundTrip,
    isSameLocation: false,
  };
}

export function getDestinationsForOrigin(origin: string): PairedDestination[] {
  const clean = origin.trim();
  if (!clean) return [];
  const results: PairedDestination[] = [];
  for (const candidate of MILEAGE_DESTINATIONS) {
    if (candidate.toLowerCase() === clean.toLowerCase()) continue;
    const hit = DIRECT_MILEAGE_INDEX.get(makePairKey(clean, candidate));
    if (hit) {
      results.push({
        location: candidate,
        oneWay: hit.oneWay,
        roundTrip: hit.roundTrip,
      });
    }
  }
  return results;
}

export function getOriginsForDestination(destination: string): PairedDestination[] {
  const clean = destination.trim();
  if (!clean) return [];
  const results: PairedDestination[] = [];
  for (const candidate of MILEAGE_ORIGINS) {
    if (candidate.toLowerCase() === clean.toLowerCase()) continue;
    const hit = DIRECT_MILEAGE_INDEX.get(makePairKey(candidate, clean));
    if (hit) {
      results.push({
        location: candidate,
        oneWay: hit.oneWay,
        roundTrip: hit.roundTrip,
      });
    }
  }
  return results;
}

export function matchesLocationQuery(location: string, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (location.toLowerCase().includes(q)) return true;
  const compactQ = q.replace(/[.\s-]+/g, '');
  if (location.toLowerCase().replace(/[.\s-]+/g, '').includes(compactQ)) return true;
  const aliases = LOCATION_SEARCH_ALIASES[location];
  if (aliases) {
    return aliases.some((alias) => alias.toLowerCase().includes(q));
  }
  return false;
}

export function formatMiles(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
