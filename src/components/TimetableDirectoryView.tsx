import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
  X,
} from 'lucide-react';
import {
  CrewJob,
  DayCode,
  TrainSchedule,
  TrainServiceType,
  YardFuelMove,
} from '../types/schedule';
import { ResolvedTrainLookup } from '../hooks/useTimetableStore';
import { DIRECTION_SHORT } from '../utils/timetableParser';
import {
  RAIL_LINES,
  RAIL_LINE_LIST,
  RailLineId,
  RailLineInfo,
  resolveTrainRailLine,
} from '../utils/railLineColors';
import { TrainStopsPanel } from './TrainStopsPanel';
import { useTimeFormat } from '../contexts/TimeFormatContext';
import { isoDateToUs } from '../utils/effectiveDate';
import {
  addDays,
  getDayCodeFromDate,
  getHolidayNameForDate,
  parseISODate,
  toISODate,
} from '../utils/scheduleResolver';

export interface TrainLookupTarget {
  code: string;
  days?: DayCode[];
  holidayName?: string | null;
  seq: number;
}

interface TimetableDirectoryViewProps {
  trains: TrainSchedule[];
  yardMoves?: YardFuelMove[];
  jobs: CrewJob[];
  getTrainsForDate?: (isoDate: string) => TrainSchedule[];
  getJobsForDate?: (isoDate: string) => CrewJob[];
  lookupTarget?: TrainLookupTarget | null;
  resolveAssignmentCode: (
    rawCode: string,
    options?: {
      service?: TrainServiceType;
      dayCode?: DayCode;
      isHoliday?: boolean;
      targetDate?: string;
    }
  ) => ResolvedTrainLookup;
  onSelectJobInSchedule: (job: CrewJob, targetDate?: string) => void;
  onOpenImport?: () => void;
  isLoading?: boolean;
}

const PAGE_SIZE = 35;
const DEFAULT_TRAIN_NUMBER = 'X04';

function findDefaultTrain(trains: TrainSchedule[]): TrainSchedule | undefined {
  return trains.find((t) => t.trainNumber.trim().toUpperCase() === DEFAULT_TRAIN_NUMBER);
}

export const TimetableDirectoryView: React.FC<TimetableDirectoryViewProps> = React.memo(({
  trains,
  jobs,
  getTrainsForDate,
  getJobsForDate,
  lookupTarget,
  resolveAssignmentCode,
  onSelectJobInSchedule,
  onOpenImport,
  isLoading,
}) => {
  const { formatTime } = useTimeFormat();
  const todayStr = useMemo(() => toISODate(new Date()), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [dateCalendarOpen, setDateCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const dt = parseISODate(todayStr);
    return { year: dt.getFullYear(), month: dt.getMonth() };
  });
  const [search, setSearch] = useState('');
  const [lineFilter, setLineFilter] = useState<RailLineId | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [selectedTrainId, setSelectedTrainId] = useState<string | null>(
    () => findDefaultTrain(trains)?.id || trains[0]?.id || null
  );
  const [unmatchedLookupCode, setUnmatchedLookupCode] = useState<string | null>(null);
  const [lookupContext, setLookupContext] = useState<{
    days?: DayCode[];
    holidayName?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!dateCalendarOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDateCalendarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dateCalendarOpen]);

  const selectedDayCode = useMemo(() => getDayCodeFromDate(selectedDate), [selectedDate]);
  const selectedHolidayName = useMemo(() => getHolidayNameForDate(selectedDate), [selectedDate]);
  const selectedServiceType: TrainServiceType = useMemo(() => {
    if (selectedHolidayName || selectedDayCode === 'SAT' || selectedDayCode === 'SUN') {
      return 'WEEKEND_HOLIDAY';
    }
    return 'WEEKDAY';
  }, [selectedDayCode, selectedHolidayName]);

  const dateAllTrains = useMemo(
    () => (getTrainsForDate ? getTrainsForDate(selectedDate) : trains),
    [getTrainsForDate, selectedDate, trains]
  );

  const dateJobs = useMemo(
    () => (getJobsForDate ? getJobsForDate(selectedDate) : jobs),
    [getJobsForDate, selectedDate, jobs]
  );

  const activeTrains = useMemo(() => {
    if (dateAllTrains.length === 0) return [];
    const byService = dateAllTrains.filter((t) => t.service === selectedServiceType);
    return byService.length > 0 ? byService : dateAllTrains;
  }, [dateAllTrains, selectedServiceType]);

  const formattedSelectedDate = useMemo(
    () => isoDateToUs(selectedDate) || selectedDate,
    [selectedDate]
  );

  const calendarMonthLabel = useMemo(
    () =>
      new Date(calendarMonth.year, calendarMonth.month, 1).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      }),
    [calendarMonth]
  );

  const calendarGridDays = useMemo(() => {
    const firstOfMonth = new Date(calendarMonth.year, calendarMonth.month, 1);
    const startOffset = firstOfMonth.getDay();
    const daysInMonth = new Date(calendarMonth.year, calendarMonth.month + 1, 0).getDate();
    const cellCount = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const cells: Array<{ iso: string; dayNum: number; inCurrentMonth: boolean }> = [];
    for (let i = 0; i < cellCount; i += 1) {
      const cellDate = new Date(calendarMonth.year, calendarMonth.month, 1 - startOffset + i);
      cells.push({
        iso: toISODate(cellDate),
        dayNum: cellDate.getDate(),
        inCurrentMonth:
          cellDate.getMonth() === calendarMonth.month &&
          cellDate.getFullYear() === calendarMonth.year,
      });
    }
    return cells;
  }, [calendarMonth]);

  const shiftCalendarMonth = (delta: number) => {
    setCalendarMonth((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const applySelectedDate = (nextIso: string) => {
    setSelectedDate(nextIso);
    setDateCalendarOpen(false);
    setLookupContext(null);
    setUnmatchedLookupCode(null);
    setPage(1);
  };

  useEffect(() => {
    if (!lookupTarget?.code) return;
    const isHolidayOrWeekend =
      Boolean(lookupTarget.holidayName) ||
      Boolean(
        lookupTarget.days &&
          lookupTarget.days.length > 0 &&
          lookupTarget.days.every((d) => d === 'SAT' || d === 'SUN')
      );
    const resolved = resolveAssignmentCode(lookupTarget.code, {
      service: isHolidayOrWeekend ? 'WEEKEND_HOLIDAY' : 'WEEKDAY',
      dayCode: lookupTarget.days?.[0],
      isHoliday: Boolean(lookupTarget.holidayName),
      targetDate: selectedDate,
    });
    setLookupContext({
      days: lookupTarget.days,
      holidayName: lookupTarget.holidayName ?? null,
    });
    setLineFilter('ALL');
    setPage(1);
    if (resolved.train) {
      setSearch(resolved.train.trainNumber);
      setSelectedTrainId(resolved.train.id);
      setUnmatchedLookupCode(null);
    } else {
      setSearch(lookupTarget.code);
      setSelectedTrainId(null);
      setUnmatchedLookupCode(lookupTarget.code);
    }
  }, [lookupTarget, resolveAssignmentCode, selectedDate]);

  const trainLineMap = useMemo(() => {
    const map = new Map<string, RailLineInfo>();
    for (const t of activeTrains) {
      map.set(t.id, resolveTrainRailLine(t));
    }
    return map;
  }, [activeTrains]);

  const availableRailLines = useMemo(() => {
    if (activeTrains.length === 0) return RAIL_LINE_LIST;
    const presentIds = new Set<RailLineId>();
    for (const line of trainLineMap.values()) {
      presentIds.add(line.id);
    }
    return RAIL_LINE_LIST.filter((l) => presentIds.has(l.id));
  }, [activeTrains.length, trainLineMap]);

  useEffect(() => {
    if (
      activeTrains.length > 0 &&
      lineFilter !== 'ALL' &&
      !availableRailLines.some((l) => l.id === lineFilter)
    ) {
      setLineFilter('ALL');
      setPage(1);
    }
  }, [activeTrains.length, lineFilter, availableRailLines]);

  const filteredTrains = useMemo(() => {
    const rawQ = search.trim().toLowerCase();
    // Allow searching "0408" to find "408"
    const normalizedNumQ = /^0+\d+$/.test(rawQ) ? rawQ.replace(/^0+/, '') : rawQ;

    return activeTrains.filter((t) => {
      if (lineFilter !== 'ALL') {
        const line = trainLineMap.get(t.id);
        if (!line || line.id !== lineFilter) return false;
      }
      if (rawQ) {
        const tn = t.trainNumber.toLowerCase();
        const matchesTrain = tn.includes(rawQ) || tn.includes(normalizedNumQ);
        const matchesOrigin = t.origin.toLowerCase().includes(rawQ);
        if (!matchesTrain && !matchesOrigin) return false;
      }
      return true;
    });
  }, [activeTrains, trainLineMap, search, lineFilter]);

  const otherServiceMatchHint = useMemo(() => {
    const rawQ = search.trim().toLowerCase();
    if (!rawQ || filteredTrains.length > 0 || dateAllTrains.length === 0) return null;
    const normalizedNumQ = /^0+\d+$/.test(rawQ) ? rawQ.replace(/^0+/, '') : rawQ;
    const otherService: TrainServiceType =
      selectedServiceType === 'WEEKDAY' ? 'WEEKEND_HOLIDAY' : 'WEEKDAY';
    const hasOther = dateAllTrains.some((t) => {
      if (t.service !== otherService) return false;
      const tn = t.trainNumber.toLowerCase();
      return (
        tn.includes(rawQ) ||
        tn.includes(normalizedNumQ) ||
        t.origin.toLowerCase().includes(rawQ)
      );
    });
    if (!hasOther) return null;
    return otherService === 'WEEKEND_HOLIDAY'
      ? 'Matching trains operate on Sat / Sun / Holidays — select a weekend or holiday date to view them.'
      : 'Matching trains operate on Mon–Fri weekdays — select a weekday date to view them.';
  }, [search, filteredTrains.length, dateAllTrains, selectedServiceType]);

  const totalPages = Math.max(1, Math.ceil(filteredTrains.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageTrains = useMemo(
    () => filteredTrains.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredTrains, safePage]
  );

  const selectedTrain = useMemo(() => {
    if (activeTrains.length === 0) return null;
    if (unmatchedLookupCode && filteredTrains.length === 0) return null;
    if (!selectedTrainId) return findDefaultTrain(filteredTrains) || filteredTrains[0] || null;
    return (
      activeTrains.find((t) => t.id === selectedTrainId) ||
      findDefaultTrain(filteredTrains) ||
      filteredTrains[0] ||
      null
    );
  }, [selectedTrainId, activeTrains, filteredTrains, unmatchedLookupCode]);

  const prevTrainCountRef = useRef(activeTrains.length);
  const lastSelectedTrainNumberRef = useRef<string | null>(null);
  if (selectedTrain) {
    lastSelectedTrainNumberRef.current = selectedTrain.trainNumber;
  }

  useEffect(() => {
    const hadTrains = prevTrainCountRef.current > 0;
    prevTrainCountRef.current = activeTrains.length;

    if (activeTrains.length === 0) {
      if (selectedTrainId !== null) setSelectedTrainId(null);
      if (unmatchedLookupCode !== null) setUnmatchedLookupCode(null);
      if (lookupContext !== null) setLookupContext(null);
      if (hadTrains && !isLoading) {
        setSearch('');
        setLineFilter('ALL');
        setPage(1);
      }
      return;
    }
    if (page !== safePage) {
      setPage(safePage);
    }
    if (!selectedTrainId && !unmatchedLookupCode) {
      setSelectedTrainId(
        findDefaultTrain(activeTrains)?.id || filteredTrains[0]?.id || activeTrains[0]?.id || null
      );
      return;
    }
    if (selectedTrainId && !activeTrains.some((t) => t.id === selectedTrainId)) {
      const sameNumberMatch = lastSelectedTrainNumberRef.current
        ? activeTrains.find(
            (t) =>
              t.trainNumber.trim().toUpperCase() ===
              lastSelectedTrainNumberRef.current?.trim().toUpperCase()
          )
        : undefined;
      setSelectedTrainId(
        sameNumberMatch?.id ||
          findDefaultTrain(activeTrains)?.id ||
          filteredTrains[0]?.id ||
          activeTrains[0]?.id ||
          null
      );
    }
  }, [
    activeTrains,
    filteredTrains,
    selectedTrainId,
    unmatchedLookupCode,
    lookupContext,
    isLoading,
    page,
    safePage,
  ]);

  const clearFilters = () => {
    setSearch('');
    setLineFilter('ALL');
    setUnmatchedLookupCode(null);
    setLookupContext(null);
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* Search & Filter Controls */}
      <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setUnmatchedLookupCode(null);
                setPage(1);
              }}
              placeholder="Lookup train number (6612, 3800, 3202, 5404) or origin station..."
              className="h-11 w-full rounded-md border border-slate-300 bg-white pl-9 pr-9 text-base text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:h-10 sm:pr-8 sm:text-sm"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setUnmatchedLookupCode(null);
                  setPage(1);
                }}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center text-slate-400 hover:text-slate-600 sm:right-2.5 sm:h-auto sm:w-auto"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {lineFilter !== 'ALL' && (
              <span
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 rounded-sm border border-black/10 dark:border-white/15 ${RAIL_LINES[lineFilter].bgClass}`}
              />
            )}
            <select
              value={lineFilter}
              onChange={(e) => {
                setLineFilter(e.target.value as RailLineId | 'ALL');
                setPage(1);
              }}
              aria-label="Filter by rail line"
              className="h-11 rounded-md border border-slate-300 bg-white px-2.5 text-base font-medium text-slate-700 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 sm:h-10 sm:text-xs"
            >
              <option value="ALL">All Rail Lines</option>
              {availableRailLines.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.name}
                </option>
              ))}
            </select>
          </div>

          {(search || lineFilter !== 'ALL') && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              Clear filters
            </button>
          )}
        </div>

        <div className="flex h-11 w-full items-center justify-end gap-2 sm:h-10 lg:w-auto lg:shrink-0">
          <div className="flex h-full min-w-0 flex-1 items-center justify-end lg:flex-initial">
            {selectedHolidayName && (
              <span
                className="inline-flex h-full max-w-full items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/60 dark:text-amber-300 sm:px-2.5 lg:max-w-[200px] xl:max-w-none"
                title={`Holiday: ${selectedHolidayName}`}
              >
                <CalendarClock className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                <span className="flex min-w-0 flex-col leading-none sm:hidden">
                  <span className="text-[9px] font-bold uppercase tracking-wide text-amber-700/90 dark:text-amber-400/90">
                    Holiday
                  </span>
                  <span className="mt-0.5 truncate text-[11px] font-semibold leading-tight">
                    {selectedHolidayName}
                  </span>
                </span>
                <span className="hidden truncate text-xs font-semibold sm:inline">
                  Holiday · {selectedHolidayName}
                </span>
              </span>
            )}
          </div>

          <div className="flex h-full shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              aria-pressed={selectedDate === todayStr}
              onClick={() => applySelectedDate(todayStr)}
              className={`h-full rounded-md border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:px-3 ${
                selectedDate === todayStr
                  ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700 dark:border-blue-500 dark:bg-blue-600 dark:text-white dark:hover:bg-blue-500'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              Today
            </button>

            <div className="relative flex h-full items-center rounded-md border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => applySelectedDate(addDays(selectedDate, -1))}
                aria-label="Previous day"
                className="flex h-full w-8 items-center justify-center rounded-l-md text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 sm:w-9"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateCalendarOpen((prev) => {
                    const next = !prev;
                    if (next) {
                      const dt = parseISODate(selectedDate);
                      setCalendarMonth({ year: dt.getFullYear(), month: dt.getMonth() });
                    }
                    return next;
                  });
                }}
                aria-haspopup="dialog"
                aria-expanded={dateCalendarOpen}
                aria-label={`Select train schedule date (${formattedSelectedDate})`}
                className="flex h-full min-w-0 cursor-pointer items-center justify-center border-x border-slate-200 px-2 font-mono text-xs font-medium tabular-nums text-slate-900 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600 dark:border-slate-800 dark:text-slate-100 dark:hover:bg-slate-800 sm:px-3"
              >
                {formattedSelectedDate}
              </button>
              <button
                type="button"
                onClick={() => applySelectedDate(addDays(selectedDate, 1))}
                aria-label="Next day"
                className="flex h-full w-8 items-center justify-center rounded-r-md text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 sm:w-9"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              {dateCalendarOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setDateCalendarOpen(false)}
                  />
                  <div
                    role="dialog"
                    aria-label="Choose train schedule date"
                    className="absolute right-0 top-12 z-30 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => shiftCalendarMonth(-1)}
                        aria-label="Previous month"
                        className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {calendarMonthLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => shiftCalendarMonth(1)}
                        aria-label="Next month"
                        className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((wd) => (
                        <div key={wd} className="py-1">
                          {wd}
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 gap-0.5">
                      {calendarGridDays.map((cell) => {
                        const isSelected = cell.iso === selectedDate;
                        const isToday = cell.iso === todayStr;
                        return (
                          <button
                            key={cell.iso}
                            type="button"
                            onClick={() => applySelectedDate(cell.iso)}
                            aria-pressed={isSelected}
                            className={`flex h-9 items-center justify-center rounded-md font-mono text-xs tabular-nums transition-colors ${
                              isSelected
                                ? 'bg-blue-600 font-semibold text-white hover:bg-blue-700'
                                : isToday
                                  ? 'font-semibold text-blue-600 ring-1 ring-inset ring-blue-500 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50'
                                  : cell.inCurrentMonth
                                    ? 'text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                                    : 'text-slate-300 hover:bg-slate-50 dark:text-slate-600 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            {cell.dayNum}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => applySelectedDate(todayStr)}
                        className="rounded px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() => setDateCalendarOpen(false)}
                        className="rounded px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* PASSENGER & EQUIPMENT TRAINS MASTER-DETAIL */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left Master List */}
          <div className="xl:col-span-5">
            <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              {filteredTrains.length === 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                        <th className="px-4 py-2.5 font-semibold">Train #</th>
                        <th className="px-3 py-2.5 font-semibold">Origin → Destination</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Stops</th>
                      </tr>
                    </thead>
                  </table>
                  <div className="px-6 py-12 text-center">
                    {activeTrains.length === 0 ? (
                      isLoading ? (
                        <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                          Loading Employee Schedules...
                        </p>
                      ) : (
                        <>
                          <p className="text-sm font-medium text-slate-900 dark:text-white">
                            No Employee Schedule loaded
                          </p>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Upload a Hoboken or Newark Employee Schedule PDF or Word file in Config
                            to populate train schedules.
                          </p>
                          {onOpenImport && (
                            <button
                              type="button"
                              onClick={onOpenImport}
                              className="mt-4 inline-flex h-9 items-center rounded-md bg-blue-700 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-800"
                            >
                              Go to Config
                            </button>
                          )}
                        </>
                      )
                    ) : (
                      <>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          No train numbers match your search
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {otherServiceMatchHint ||
                            'Try another train number (e.g. 6612, 3800, 3202, 5404) or origin station.'}
                        </p>
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="mt-3 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                        >
                          Reset filters
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                          <th className="px-4 py-2.5 font-semibold">Train #</th>
                          <th className="px-3 py-2.5 font-semibold">Origin → Destination</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Stops</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {pageTrains.map((t) => {
                          const isSelected = selectedTrain?.id === t.id;
                          const stopCount = t.stops.filter((s) => s.isStop).length;
                          const railLine = trainLineMap.get(t.id) || resolveTrainRailLine(t);
                          return (
                            <tr
                              key={t.id}
                              onClick={() => {
                                setSelectedTrainId(t.id);
                                setUnmatchedLookupCode(null);
                                setLookupContext(null);
                              }}
                              className={`cursor-pointer border-l-4 transition-colors ${railLine.borderLeftClass} ${
                                isSelected
                                  ? 'bg-blue-50/80 dark:bg-blue-950/40'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="whitespace-nowrap px-3.5 py-2.5 align-top">
                                <div className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                                  {t.trainNumber}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  {t.service === 'WEEKDAY' ? 'Mon–Fri' : 'SSH'} ·{' '}
                                  {DIRECTION_SHORT[t.direction]}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 align-top">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {t.origin}{' '}
                                  <span className="text-slate-400">→</span> {t.destination}
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                    {formatTime(t.departTime)} – {formatTime(t.arriveTime)}
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none ${railLine.bgClass} ${railLine.textOnBgClass}`}
                                  >
                                    {railLine.name}
                                  </span>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-right align-top font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                {stopCount}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {totalPages > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        Page {safePage} / {totalPages}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setPage(1)}
                          className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 px-2 font-medium hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <ChevronsLeft className="h-3.5 w-3.5" />
                          <span>First</span>
                        </button>
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                          className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 px-2 font-medium hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          <span>Prev</span>
                        </button>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                          className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 px-2 font-medium hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <span>Next</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setPage(totalPages)}
                          className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 px-2 font-medium hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <span>Last</span>
                          <ChevronsRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Right Detail Panel: Station Stops + Crew Jobs Working This Train */}
          <div className="space-y-4 xl:col-span-7">
            {selectedTrain ? (
              <TrainStopsPanel
                key={`${selectedTrain.id}-${selectedDate}-${lookupContext?.holidayName || lookupContext?.days?.join(',') || 'date'}`}
                train={selectedTrain}
                allJobs={dateJobs}
                activeDayCode={
                  lookupContext?.days && lookupContext.days.length === 1
                    ? lookupContext.days[0]
                    : selectedDayCode
                }
                activeDays={lookupContext?.days}
                activeHolidayName={lookupContext ? lookupContext.holidayName : selectedHolidayName}
                onSelectJobDetail={(job) => onSelectJobInSchedule(job, selectedDate)}
              />
            ) : unmatchedLookupCode && activeTrains.length > 0 ? (
              <TrainStopsPanel
                key={`${unmatchedLookupCode}-${selectedDate}-${lookupContext?.holidayName || lookupContext?.days?.join(',') || 'date'}`}
                train={null}
                rawCode={unmatchedLookupCode}
                allJobs={dateJobs}
                activeDayCode={
                  lookupContext?.days && lookupContext.days.length === 1
                    ? lookupContext.days[0]
                    : selectedDayCode
                }
                activeDays={lookupContext?.days}
                activeHolidayName={lookupContext ? lookupContext.holidayName : selectedHolidayName}
                onSelectJobDetail={(job) => onSelectJobInSchedule(job, selectedDate)}
              />
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                {activeTrains.length === 0
                  ? isLoading
                    ? 'Loading Employee Schedules...'
                    : 'Upload an Employee Schedule in Config to inspect station stops and assigned crew jobs.'
                  : 'Select a train number on the left to inspect its station stops and assigned crew jobs.'}
              </div>
            )}
        </div>
      </div>
    </div>
  );
});
