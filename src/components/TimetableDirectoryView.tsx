import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  lookupTarget?: TrainLookupTarget | null;
  resolveAssignmentCode: (
    rawCode: string,
    options?: { service?: TrainServiceType; dayCode?: DayCode; isHoliday?: boolean }
  ) => ResolvedTrainLookup;
  onSelectJobDetail: (job: CrewJob) => void;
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
  lookupTarget,
  resolveAssignmentCode,
  onSelectJobDetail,
  onOpenImport,
  isLoading,
}) => {
  const { formatTime } = useTimeFormat();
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
  }, [lookupTarget, resolveAssignmentCode]);

  const trainLineMap = useMemo(() => {
    const map = new Map<string, RailLineInfo>();
    for (const t of trains) {
      map.set(t.id, resolveTrainRailLine(t));
    }
    return map;
  }, [trains]);

  const availableRailLines = useMemo(() => {
    if (trains.length === 0) return RAIL_LINE_LIST;
    const presentIds = new Set<RailLineId>();
    for (const line of trainLineMap.values()) {
      presentIds.add(line.id);
    }
    return RAIL_LINE_LIST.filter((l) => presentIds.has(l.id));
  }, [trains.length, trainLineMap]);

  useEffect(() => {
    if (
      trains.length > 0 &&
      lineFilter !== 'ALL' &&
      !availableRailLines.some((l) => l.id === lineFilter)
    ) {
      setLineFilter('ALL');
      setPage(1);
    }
  }, [trains.length, lineFilter, availableRailLines]);

  const filteredTrains = useMemo(() => {
    const rawQ = search.trim().toLowerCase();
    // Allow searching "0408" to find "408"
    const normalizedNumQ = /^0+\d+$/.test(rawQ) ? rawQ.replace(/^0+/, '') : rawQ;

    return trains.filter((t) => {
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
  }, [trains, trainLineMap, search, lineFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTrains.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageTrains = useMemo(
    () => filteredTrains.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredTrains, safePage]
  );

  const selectedTrain = useMemo(() => {
    if (trains.length === 0) return null;
    if (unmatchedLookupCode && filteredTrains.length === 0) return null;
    if (!selectedTrainId) return findDefaultTrain(filteredTrains) || filteredTrains[0] || null;
    return (
      trains.find((t) => t.id === selectedTrainId) ||
      findDefaultTrain(filteredTrains) ||
      filteredTrains[0] ||
      null
    );
  }, [selectedTrainId, trains, filteredTrains, unmatchedLookupCode]);

  const prevTrainCountRef = useRef(trains.length);

  useEffect(() => {
    const hadTrains = prevTrainCountRef.current > 0;
    prevTrainCountRef.current = trains.length;

    if (trains.length === 0) {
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
        findDefaultTrain(trains)?.id || filteredTrains[0]?.id || trains[0]?.id || null
      );
      return;
    }
    if (selectedTrainId && !trains.some((t) => t.id === selectedTrainId)) {
      setSelectedTrainId(
        findDefaultTrain(trains)?.id || filteredTrains[0]?.id || trains[0]?.id || null
      );
    }
  }, [
    trains,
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
      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400 sm:top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setUnmatchedLookupCode(null);
                  setPage(1);
                }}
                placeholder="Lookup train number (6612, 3800, 3202, 5404) or origin station..."
                className="h-11 w-full rounded-md border border-slate-300 bg-white pl-9 pr-9 text-base text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:h-9 sm:pr-8 sm:text-sm"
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
                  className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center text-slate-400 hover:text-slate-600 sm:right-2.5 sm:top-2.5 sm:h-auto sm:w-auto"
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
                className="h-11 rounded-md border border-slate-300 bg-white px-2.5 text-base font-medium text-slate-700 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 sm:h-9 sm:text-xs"
              >
                <option value="ALL">All Rail Lines</option>
                {availableRailLines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(search || lineFilter !== 'ALL') && (
            <div className="flex items-center text-xs">
              <button
                type="button"
                onClick={clearFilters}
                className="font-medium text-blue-700 hover:underline dark:text-blue-400"
              >
                Clear filters
              </button>
            </div>
          )}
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
                    {trains.length === 0 ? (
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
                          Try another train number (e.g. 6612, 3800, 3202, 5404) or origin station.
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
                key={`${selectedTrain.id}-${lookupContext?.holidayName || lookupContext?.days?.join(',') || 'browse'}`}
                train={selectedTrain}
                allJobs={jobs}
                activeDayCode={
                  lookupContext?.days && lookupContext.days.length === 1
                    ? lookupContext.days[0]
                    : undefined
                }
                activeDays={lookupContext?.days}
                activeHolidayName={lookupContext?.holidayName}
                onSelectJobDetail={onSelectJobDetail}
              />
            ) : unmatchedLookupCode && trains.length > 0 ? (
              <TrainStopsPanel
                key={`${unmatchedLookupCode}-${lookupContext?.holidayName || lookupContext?.days?.join(',') || 'browse'}`}
                train={null}
                rawCode={unmatchedLookupCode}
                allJobs={jobs}
                activeDayCode={
                  lookupContext?.days && lookupContext.days.length === 1
                    ? lookupContext.days[0]
                    : undefined
                }
                activeDays={lookupContext?.days}
                activeHolidayName={lookupContext?.holidayName}
                onSelectJobDetail={onSelectJobDetail}
              />
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                {trains.length === 0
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
