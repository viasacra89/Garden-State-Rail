import { TrainSchedule } from '../types/schedule';

export type RailLineId =
  | 'atlantic-city'
  | 'bergen-county'
  | 'boonton'
  | 'gladstone'
  | 'main'
  | 'meadowlands'
  | 'montclair-branch'
  | 'montclair-boonton'
  | 'morristown'
  | 'north-jersey-coast'
  | 'northeast-corridor'
  | 'pascack-valley'
  | 'port-jervis'
  | 'princeton'
  | 'raritan-valley';

export interface RailLineInfo {
  id: RailLineId;
  name: string;
  hex: string;
  bgClass: string;
  textOnBgClass: string;
  borderLeftClass: string;
  borderTopClass: string;
}

export const RAIL_LINES: Record<RailLineId, RailLineInfo> = {
  'atlantic-city': {
    id: 'atlantic-city',
    name: 'Atlantic City Line',
    hex: '#005DAA',
    bgClass: 'bg-[#005DAA]',
    textOnBgClass: 'text-white',
    borderLeftClass: 'border-l-[#005DAA]',
    borderTopClass: 'border-t-[#005DAA]',
  },
  'bergen-county': {
    id: 'bergen-county',
    name: 'Bergen County Line',
    hex: '#B9C9DF',
    bgClass: 'bg-[#B9C9DF]',
    textOnBgClass: 'text-slate-950',
    borderLeftClass: 'border-l-[#B9C9DF]',
    borderTopClass: 'border-t-[#B9C9DF]',
  },
  boonton: {
    id: 'boonton',
    name: 'Boonton Line',
    hex: '#8B0000',
    bgClass: 'bg-[#8B0000]',
    textOnBgClass: 'text-white',
    borderLeftClass: 'border-l-[#8B0000]',
    borderTopClass: 'border-t-[#8B0000]',
  },
  gladstone: {
    id: 'gladstone',
    name: 'Gladstone Branch',
    hex: '#A2D5AE',
    bgClass: 'bg-[#A2D5AE]',
    textOnBgClass: 'text-slate-950',
    borderLeftClass: 'border-l-[#A2D5AE]',
    borderTopClass: 'border-t-[#A2D5AE]',
  },
  main: {
    id: 'main',
    name: 'Main Line',
    hex: '#FFCF01',
    bgClass: 'bg-[#FFCF01]',
    textOnBgClass: 'text-slate-950',
    borderLeftClass: 'border-l-[#FFCF01]',
    borderTopClass: 'border-t-[#FFCF01]',
  },
  meadowlands: {
    id: 'meadowlands',
    name: 'Meadowlands Rail Line',
    hex: '#B7A673',
    bgClass: 'bg-[#B7A673]',
    textOnBgClass: 'text-slate-950',
    borderLeftClass: 'border-l-[#B7A673]',
    borderTopClass: 'border-t-[#B7A673]',
  },
  'montclair-branch': {
    id: 'montclair-branch',
    name: 'Montclair Branch',
    hex: '#00A94F',
    bgClass: 'bg-[#00A94F]',
    textOnBgClass: 'text-white',
    borderLeftClass: 'border-l-[#00A94F]',
    borderTopClass: 'border-t-[#00A94F]',
  },
  'montclair-boonton': {
    id: 'montclair-boonton',
    name: 'Montclair–Boonton Line',
    hex: '#E66B5B',
    bgClass: 'bg-[#E66B5B]',
    textOnBgClass: 'text-slate-950',
    borderLeftClass: 'border-l-[#E66B5B]',
    borderTopClass: 'border-t-[#E66B5B]',
  },
  morristown: {
    id: 'morristown',
    name: 'Morristown Line',
    hex: '#00A94F',
    bgClass: 'bg-[#00A94F]',
    textOnBgClass: 'text-white',
    borderLeftClass: 'border-l-[#00A94F]',
    borderTopClass: 'border-t-[#00A94F]',
  },
  'north-jersey-coast': {
    id: 'north-jersey-coast',
    name: 'North Jersey Coast Line',
    hex: '#00A4E4',
    bgClass: 'bg-[#00A4E4]',
    textOnBgClass: 'text-slate-950',
    borderLeftClass: 'border-l-[#00A4E4]',
    borderTopClass: 'border-t-[#00A4E4]',
  },
  'northeast-corridor': {
    id: 'northeast-corridor',
    name: 'Northeast Corridor Line',
    hex: '#EF3E42',
    bgClass: 'bg-[#EF3E42]',
    textOnBgClass: 'text-white',
    borderLeftClass: 'border-l-[#EF3E42]',
    borderTopClass: 'border-t-[#EF3E42]',
  },
  'pascack-valley': {
    id: 'pascack-valley',
    name: 'Pascack Valley Line',
    hex: '#8E258D',
    bgClass: 'bg-[#8E258D]',
    textOnBgClass: 'text-white',
    borderLeftClass: 'border-l-[#8E258D]',
    borderTopClass: 'border-t-[#8E258D]',
  },
  'port-jervis': {
    id: 'port-jervis',
    name: 'Port Jervis Line',
    hex: '#FF7900',
    bgClass: 'bg-[#FF7900]',
    textOnBgClass: 'text-slate-950',
    borderLeftClass: 'border-l-[#FF7900]',
    borderTopClass: 'border-t-[#FF7900]',
  },
  princeton: {
    id: 'princeton',
    name: 'Princeton Branch',
    hex: '#EF3E42',
    bgClass: 'bg-[#EF3E42]',
    textOnBgClass: 'text-white',
    borderLeftClass: 'border-l-[#EF3E42]',
    borderTopClass: 'border-t-[#EF3E42]',
  },
  'raritan-valley': {
    id: 'raritan-valley',
    name: 'Raritan Valley Line',
    hex: '#FAA634',
    bgClass: 'bg-[#FAA634]',
    textOnBgClass: 'text-slate-950',
    borderLeftClass: 'border-l-[#FAA634]',
    borderTopClass: 'border-t-[#FAA634]',
  },
};

export const RAIL_LINE_LIST: RailLineInfo[] = [
  RAIL_LINES['atlantic-city'],
  RAIL_LINES['bergen-county'],
  RAIL_LINES.boonton,
  RAIL_LINES.gladstone,
  RAIL_LINES.main,
  RAIL_LINES.meadowlands,
  RAIL_LINES['montclair-branch'],
  RAIL_LINES['montclair-boonton'],
  RAIL_LINES.morristown,
  RAIL_LINES['north-jersey-coast'],
  RAIL_LINES['northeast-corridor'],
  RAIL_LINES['pascack-valley'],
  RAIL_LINES['port-jervis'],
  RAIL_LINES.princeton,
  RAIL_LINES['raritan-valley'],
];

const NJCL_STATIONS_RE =
  /WOODBRIDGE|AVENEL|PERTH AMBOY|SOUTH AMBOY|ABERDEEN|MATAWAN|HAZLET|MIDDLETOWN(?!,?\s*NY)|RED BANK|LITTLE SILVER|MONMOUTH PARK|LONG BRANCH|ELBERON|ALLENHURST|ASBURY PARK|BRADLEY BEACH|BELMAR|SPRING LAKE|MANASQUAN|POINT PLEASANT|BAY HEAD|OCEANPORT|\bRARE\b|\bESSAY\b/;

const GLADSTONE_STATIONS_RE =
  /GLADSTONE|PEAPACK|FAR HILLS|BERNARDSVILLE|BASKING RIDGE|LYONS|MILLINGTON|STIRLING|GILLETTE|BERKELEY HEIGHTS|MURRAY HILL|NEW PROVIDENCE/;

const PORT_JERVIS_STATIONS_RE =
  /PORT JERVIS|OTISVILLE|MIDDLETOWN,?\s*NY|CAMPBELL HALL|SALISBURY MILLS|HARRIMAN|TUXEDO|SLOATSBURG/;

const BERGEN_COUNTY_STATIONS_RE =
  /RUTHERFORD|WESMONT|GARFIELD|PLAUDERVILLE|BROADWAY|RADBURN|BORO HALL|BT \(NYS&W\)|HX \(NS\)/;

const MEADOWLANDS_STATIONS_RE = /MEADOWLANDS/;

/**
 * Resolves a TrainSchedule to its exact individual NJ TRANSIT rail line and official color.
 */
export function resolveTrainRailLine(train: TrainSchedule): RailLineInfo {
  const stations = train.stops.map((s) => s.station.toUpperCase());
  const tn = train.trainNumber.toUpperCase();
  const label = (train.lineLabel || '').toLowerCase();

  // Direct Meadowlands detection across any group
  if (stations.some((s) => MEADOWLANDS_STATIONS_RE.test(s)) || label.includes('meadowlands')) {
    return RAIL_LINES.meadowlands;
  }

  switch (train.lineGroup) {
    case 'ATLANTIC_CITY':
      return RAIL_LINES['atlantic-city'];

    case 'PRINCETON':
      return RAIL_LINES.princeton;

    case 'RARITAN_VALLEY':
      return RAIL_LINES['raritan-valley'];

    case 'PASCACK_VALLEY':
      return RAIL_LINES['pascack-valley'];

    case 'MONTCLAIR': {
      if (label.includes('montclair branch')) return RAIL_LINES['montclair-branch'];
      if (label === 'boonton line') return RAIL_LINES.boonton;
      return RAIL_LINES['montclair-boonton'];
    }

    case 'MORRISTOWN_GLADSTONE': {
      const isGladstone =
        stations.some((s) => GLADSTONE_STATIONS_RE.test(s)) ||
        /^(4|7|64|84)\d{2}$/.test(tn);
      return isGladstone ? RAIL_LINES.gladstone : RAIL_LINES.morristown;
    }

    case 'MAIN_BERGEN_ST': {
      if (stations.some((s) => PORT_JERVIS_STATIONS_RE.test(s))) {
        return RAIL_LINES['port-jervis'];
      }
      const isBergenCounty = stations.some((s) => BERGEN_COUNTY_STATIONS_RE.test(s));
      return isBergenCounty ? RAIL_LINES['bergen-county'] : RAIL_LINES.main;
    }

    case 'NEC_NJCL': {
      const isNjcl =
        stations.some((s) => NJCL_STATIONS_RE.test(s)) ||
        /^(32|33|35|43|47|52|72|76|82|83)\d{2}$/.test(tn) ||
        /^X(4|8)\d{2}$/.test(tn);
      return isNjcl ? RAIL_LINES['north-jersey-coast'] : RAIL_LINES['northeast-corridor'];
    }

    default:
      return RAIL_LINES['northeast-corridor'];
  }
}
