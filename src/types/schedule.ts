export type DivisionId = 'hoboken' | 'newark';

export const DIVISIONS: Record<
  DivisionId,
  { id: DivisionId; label: string; shortLabel: string }
> = {
  hoboken: { id: 'hoboken', label: 'Hoboken Division', shortLabel: 'Hoboken' },
  newark: { id: 'newark', label: 'Newark Division', shortLabel: 'Newark' },
};

export const DIVISION_LIST: { id: DivisionId; label: string; shortLabel: string }[] = [
  DIVISIONS.hoboken,
  DIVISIONS.newark,
];

export type DayCode = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';

export const ALL_DAYS: DayCode[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export const DAY_FULL_NAMES: Record<DayCode, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
  SUN: 'Sunday',
};

export type CrewRole = 'CO' | 'COND' | 'AC' | 'TC' | string;

export type JobCategory = 'ROAD' | 'YARD' | 'EXTRA';

export interface ScheduleRule {
  id: string;
  onDuty: string;       // e.g. "05:28 AM"
  daysLabel: string;    // e.g. "WED-THU", "MON TUE FRI"
  days: DayCode[];      // e.g. ['WED', 'THU']
  hos: string;          // e.g. "(1)", "(2)" — preserved as-is
  assignment: string;   // e.g. "6612-DHNY-6627"
}

export interface HolidayRule {
  id: string;
  holiday: string;      // e.g. "Thanksgiving Day", "MLK Day"
  onDuty: string;       // e.g. "05:55 AM"
  hos: string;          // e.g. "(1)"
  assignment: string;   // e.g. "8908-8921"
}

export type BulletinActionType =
  | 'ASSIGNMENT_CHANGE'
  | 'NEW_ASSIGNMENT'
  | 'ABOLISHED'
  | 'ADVERTISED';

export interface CrewJob {
  id: string;
  division?: DivisionId;
  symbol: string;
  role: CrewRole;
  isFlagman?: boolean;
  terminal: string;
  category: JobCategory;
  regularSchedules: ScheduleRule[];
  reliefDaysLabel: string;
  reliefDays: DayCode[];
  holidaySchedules: HolidayRule[];
  fraHosType: string;
  notes: string[];
  effectiveDate: string;
  effectiveIsoDate?: string | null;
  bulletinAction?: BulletinActionType;
  sourcePage?: number;
  isCustom?: boolean;
  isModified?: boolean;
  updatedAt?: string;
  existsInCrewBoard?: boolean;
}

export interface DateOverride {
  id: string;
  date: string;         // YYYY-MM-DD
  jobId: string;
  status: 'SCHEDULED' | 'RELIEF' | 'SWAPPED' | 'CUSTOM';
  onDuty?: string;
  hos?: string;
  assignment?: string;
  note: string;
}

export interface CrewBoardMeta {
  title: string;
  division: string;
  effectiveDate: string;
  sourceFile: string;
  totalPages: number;
}

export type ImportDatedFileOutcome = 'active' | 'scheduled' | 'inactive';

export interface CrewBoardFileEntry {
  id: string;
  division: DivisionId;
  sourceFile: string;
  effectiveDate: string;
  effectiveIsoDate: string | null;
  totalPages: number;
  jobs: CrewJob[];
  uploadedAt: string;
}

export interface ScheduledCrewBoardEntry {
  id: string;
  division: DivisionId;
  sourceFile: string;
  effectiveDate: string;
  effectiveIsoDate: string;
  totalPages: number;
  jobCount: number;
  uploadedAt: string;
}

export interface InactiveCrewBoardEntry {
  id: string;
  division: DivisionId;
  sourceFile: string;
  effectiveDate: string;
  effectiveIsoDate: string | null;
  totalPages: number;
  supersedingEffectiveDate?: string | null;
  uploadedAt: string;
}

export interface CrewBulletinEntry {
  id: string;
  bulletinCode?: string | null;
  bulletinNumber: number | null;
  isRevised?: boolean;
  sourceFile: string;
  effectiveDate: string;
  effectiveIsoDate?: string | null;
  expiresDate?: string | null;
  expiresIsoDate?: string | null;
  divisionHint?: DivisionId | null;
  jobs: CrewJob[];
  uploadedAt: string;
}

export type InactiveBulletinReason = 'before_active_crew_board' | 'expired';

export interface InactiveBulletinEntry {
  id: string;
  bulletinCode?: string | null;
  bulletinNumber: number | null;
  isRevised?: boolean;
  sourceFile: string;
  effectiveDate: string;
  effectiveIsoDate?: string | null;
  expiresDate?: string | null;
  expiresIsoDate?: string | null;
  divisionHint?: DivisionId | null;
  reason: InactiveBulletinReason;
  supersedingCrewBoardDate?: string | null;
  uploadedAt: string;
}

export interface ResolvedDailySchedule {
  date: string;         // YYYY-MM-DD
  dayCode: DayCode;
  holidayName: string | null;
  usesHolidayTimetable?: boolean;
  status: 'SCHEDULED' | 'HOLIDAY' | 'HOLIDAY_OFF' | 'RELIEF' | 'UNSCHEDULED' | 'OVERRIDE';
  onDuty: string;
  hos: string;
  assignment: string;
  matchedLabel: string;
  note?: string;
  override?: DateOverride;
}

export type TrainServiceType = 'WEEKDAY' | 'WEEKEND_HOLIDAY';
export type TrainDirection = 'EASTWARD' | 'WESTWARD' | 'NORTHWARD' | 'SOUTHWARD';
export type TrainLineGroup =
  | 'MORRISTOWN_GLADSTONE'
  | 'MONTCLAIR'
  | 'MAIN_BERGEN_ST'
  | 'PASCACK_VALLEY'
  | 'NEC_NJCL'
  | 'PRINCETON'
  | 'RARITAN_VALLEY'
  | 'ATLANTIC_CITY';

export interface TrainStop {
  milepost: string;
  station: string;
  prefix: string;        // 'S' | 'A' | 'L' | 'LV' | 'E' | 'D' | 'H' | 'R' | 'R*' | 'S*' | ''
  time: string;          // e.g. "6:12 AM"
  rawTime: string;       // e.g. "6.12"
  isStop: boolean;       // true for passenger/employee/terminal stops (has prefix), false for timing/interlocking pass-through
}

export interface TrainSchedule {
  id: string;            // unique key e.g. "6612__WEEKDAY" or "6318__WEEKDAY__v2"
  division?: DivisionId;
  trainNumber: string;   // e.g. "6612", "408", "44", "X633"
  lineGroup: TrainLineGroup;
  lineLabel: string;     // e.g. "Morristown / Gladstone Line"
  service: TrainServiceType;
  direction: TrainDirection;
  isEquipmentMove: boolean; // starts with X
  origin: string;
  destination: string;
  departTime: string;    // e.g. "6:12 AM"
  arriveTime: string;    // e.g. "7:26 AM"
  stops: TrainStop[];    // full ordered sequence (both stops and timing points)
  footnotes: string[];
  sourcePage: number;
  isCustom?: boolean;
  isModified?: boolean;
  updatedAt?: string;
}

export interface YardFuelMove {
  id: string;
  division?: DivisionId;
  moveCode: string;       // e.g. "XB02", "XT09", "XF05", "XD15"
  dayType: 'WEEKDAY' | 'SATURDAY' | 'SUNDAY' | 'WEEKEND';
  moveCategory: 'TO_YARD' | 'FROM_YARD' | 'WB_FUEL' | 'EB_FUEL';
  departLocation: string; // e.g. "Depot", "Yard (B YARD)", "Terminal", "Fuel Trk"
  arriveLocation: string;
  departTime: string;
  arriveTime: string;
  yardTrack?: string;
  equipment?: string;
  fromTrain?: string;
  fromTrainArrival?: string;
  toTrain?: string;
  toTrainDeparture?: string;
  sourcePage: number;
}

export interface TimetableMeta {
  title: string;
  division: string;
  explicitDivision?: string;
  effectiveDate: string;
  sourceFile: string;
  totalPages: number;
}

export interface TimetableDataset {
  meta: TimetableMeta;
  trains: TrainSchedule[];
  yardMoves: YardFuelMove[];
}

export interface TimetableFileEntry {
  id: string;
  division: DivisionId;
  sourceFile: string;
  effectiveDate: string;
  effectiveIsoDate: string | null;
  totalPages: number;
  trains: TrainSchedule[];
  yardMoves: YardFuelMove[];
  uploadedAt: string;
}

export interface ScheduledTimetableEntry {
  id: string;
  division: DivisionId;
  sourceFile: string;
  effectiveDate: string;
  effectiveIsoDate: string;
  totalPages: number;
  trainCount: number;
  yardMoveCount: number;
  uploadedAt: string;
}

export interface InactiveTimetableEntry {
  id: string;
  division: DivisionId;
  sourceFile: string;
  effectiveDate: string;
  effectiveIsoDate: string | null;
  totalPages: number;
  supersedingEffectiveDate?: string | null;
  uploadedAt: string;
}


