import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Flag,
  Search,
  X,
} from 'lucide-react';
import {
  CrewJob,
  DIVISIONS,
} from '../types/schedule';
import {
  AssignmentCodeLookupFn,
  OffDutyLookupFn,
} from '../hooks/useTimetableStore';
import {
  computeJobWeeklyOvertimeRows,
  DEFAULT_OVERTIME_VIEW_STATE,
  JobWeeklyOvertimeRow,
  OVERTIME_PAGE_SIZE,
  OvertimeRoleFilter,
  OvertimeSortBy,
  OvertimeViewState,
  sortJobWeeklyOvertimeRows,
} from '../utils/overtimeCalculator';
import { normalizeCrewRole } from '../utils/crewboardParser';
import {
  CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE,
  CREW_BOARD_HOURS_ERROR_MESSAGE,
  getPendingEffectiveDateInfo,
  INCOMPLETE_CREW_BOARD_MESSAGE,
} from '../utils/scheduleResolver';

export {
  computeJobWeeklyOvertimeRows,
  DEFAULT_OVERTIME_VIEW_STATE,
  OVERTIME_PAGE_SIZE,
  sortJobWeeklyOvertimeRows,
};
export type { JobWeeklyOvertimeRow, OvertimeViewState };

interface OvertimeDirectoryViewProps {
  allJobs: CrewJob[];
  todayIso: string;
  getOffDutyTime: OffDutyLookupFn;
  resolveAssignmentCode?: AssignmentCodeLookupFn;
  getJobForDate?: (job: CrewJob, isoDate: string) => CrewJob;
  precomputedRows?: JobWeeklyOvertimeRow[];
  viewState?: OvertimeViewState;
  onChangeViewState?: React.Dispatch<React.SetStateAction<OvertimeViewState>>;
  onSelectJobInSchedule: (job: CrewJob) => void;
  onOpenImport?: () => void;
  isLoading?: boolean;
}

export const OvertimeDirectoryView: React.FC<OvertimeDirectoryViewProps> = React.memo(({
  allJobs,
  todayIso,
  getOffDutyTime,
  resolveAssignmentCode,
  getJobForDate,
  precomputedRows,
  viewState,
  onChangeViewState,
  onSelectJobInSchedule,
  onOpenImport,
  isLoading,
}) => {
  const [localState, setLocalState] = useState<OvertimeViewState>(DEFAULT_OVERTIME_VIEW_STATE);
  const currentState = viewState ?? localState;
  const updateState = onChangeViewState ?? setLocalState;
  const {
    search,
    terminalFilter,
    roleFilter,
    weekdayOnly = false,
    extraOnly = false,
    sortBy = 'overtime',
    sortDirection = 'desc',
    page,
    lastSelectedJobId,
  } = currentState;

  const setSearch = (nextSearch: string) =>
    updateState((prev) => ({ ...prev, search: nextSearch }));
  const setTerminalFilter = (nextTerminal: string) =>
    updateState((prev) => ({ ...prev, terminalFilter: nextTerminal }));
  const setRoleFilter = (nextRole: OvertimeRoleFilter) =>
    updateState((prev) => ({ ...prev, roleFilter: nextRole }));
  const setWeekdayOnly = (nextWeekdayOnly: boolean) =>
    updateState((prev) => ({ ...prev, weekdayOnly: nextWeekdayOnly }));
  const setExtraOnly = (nextExtraOnly: boolean) =>
    updateState((prev) => ({
      ...prev,
      extraOnly: nextExtraOnly,
      terminalFilter: '',
    }));
  const setPage = (updater: number | ((prev: number) => number)) =>
    updateState((prev) => ({
      ...prev,
      page: typeof updater === 'function' ? updater(prev.page) : updater,
    }));

  const handleToggleSort = (nextSortBy: OvertimeSortBy) =>
    updateState((prev) => {
      const currentSortBy = prev.sortBy ?? 'overtime';
      const currentDir = prev.sortDirection ?? 'desc';
      if (currentSortBy === nextSortBy) {
        return {
          ...prev,
          sortBy: nextSortBy,
          sortDirection: currentDir === 'desc' ? 'asc' : 'desc',
          page: 1,
        };
      }
      return {
        ...prev,
        sortBy: nextSortBy,
        sortDirection: 'desc',
        page: 1,
      };
    });

  const computedRows = useMemo(
    () =>
      precomputedRows ??
      computeJobWeeklyOvertimeRows(
        allJobs,
        todayIso,
        getOffDutyTime,
        getJobForDate,
        {
          ignoreHolidays: true,
          resolveAssignmentCode,
        }
      ),
    [
      precomputedRows,
      allJobs,
      todayIso,
      getOffDutyTime,
      resolveAssignmentCode,
      getJobForDate,
    ]
  );

  const sortedRows = useMemo(
    () => sortJobWeeklyOvertimeRows(computedRows, sortDirection, sortBy),
    [computedRows, sortDirection, sortBy]
  );

  const terminalOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of computedRows) {
      if (extraOnly ? !row.isExtra : row.isExtra) continue;
      const trimmed = (row.job.terminal || '').trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, trimmed);
      }
    }
    return Array.from(seen.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
  }, [computedRows, extraOnly]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qCompact = q.replace(/[-–—_\s]+/g, '');
    const selectedTerminalKey = terminalFilter.trim().toLowerCase();
    return sortedRows.filter((item) => {
      if (extraOnly ? !item.isExtra : item.isExtra) {
        return false;
      }
      if (weekdayOnly && !item.isWeekdayOnly) {
        return false;
      }
      if (selectedTerminalKey) {
        const itemTerminalKey = (item.job.terminal || '').trim().toLowerCase();
        if (itemTerminalKey !== selectedTerminalKey) return false;
      }
      if (roleFilter) {
        const itemRole =
          normalizeCrewRole(item.job.role) || (item.job.role || '').trim().toUpperCase();
        if (itemRole !== roleFilter) return false;
      }
      if (!q) return true;
      const haystack = `${item.job.symbol} ${item.isFlagman ? 'flag flagman' : ''} ${item.job.terminal} ${item.workingDaysLabel}`.toLowerCase();
      if (haystack.includes(q)) return true;
      return qCompact.length > 0 && haystack.replace(/[-–—_\s]+/g, '').includes(qCompact);
    });
  }, [sortedRows, search, terminalFilter, roleFilter, weekdayOnly, extraOnly]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / OVERTIME_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (isLoading) return;
    if (allJobs.length === 0) {
      updateState((prev) => {
        if (
          prev.search === '' &&
          prev.terminalFilter === '' &&
          prev.roleFilter === '' &&
          !prev.weekdayOnly &&
          !prev.extraOnly &&
          prev.page === 1 &&
          prev.lastSelectedJobId === null
        ) {
          return prev;
        }
        return {
          ...prev,
          search: '',
          terminalFilter: '',
          roleFilter: '',
          weekdayOnly: false,
          extraOnly: false,
          page: 1,
          lastSelectedJobId: null,
        };
      });
      return;
    }

    const needsTerminalReset =
      Boolean(terminalFilter) &&
      !terminalOptions.some(
        (t) => t.toLowerCase() === terminalFilter.trim().toLowerCase()
      );
    const needsPageSync = page !== safePage;
    const needsLastSelectedReset =
      Boolean(lastSelectedJobId) && !allJobs.some((j) => j.id === lastSelectedJobId);

    if (needsTerminalReset || needsPageSync || needsLastSelectedReset) {
      updateState((prev) => ({
        ...prev,
        terminalFilter: needsTerminalReset ? '' : prev.terminalFilter,
        page: needsTerminalReset ? 1 : Math.min(prev.page, totalPages),
        lastSelectedJobId:
          prev.lastSelectedJobId && !allJobs.some((j) => j.id === prev.lastSelectedJobId)
            ? null
            : prev.lastSelectedJobId,
      }));
    }
  }, [
    isLoading,
    allJobs,
    terminalFilter,
    terminalOptions,
    page,
    safePage,
    totalPages,
    lastSelectedJobId,
    updateState,
  ]);

  const pageRows = useMemo(
    () => filteredRows.slice((safePage - 1) * OVERTIME_PAGE_SIZE, safePage * OVERTIME_PAGE_SIZE),
    [filteredRows, safePage]
  );

  const rangeStart = filteredRows.length === 0 ? 0 : (safePage - 1) * OVERTIME_PAGE_SIZE + 1;
  const rangeEnd = Math.min(safePage * OVERTIME_PAGE_SIZE, filteredRows.length);

  const clearFilters = () => {
    setSearch('');
    setTerminalFilter('');
    setRoleFilter('');
    setWeekdayOnly(false);
    setExtraOnly(false);
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Weekly Overtime Rankings
            </h2>
            <p className="mt-0.5 min-h-12 text-xs leading-4 text-slate-500 dark:text-slate-400 sm:min-h-8">
              {filteredRows.length > 0
                ? `Showing ${rangeStart}–${rangeEnd} of ${filteredRows.length} ${filteredRows.length === 1 ? 'job' : 'jobs'} (25 per page)${
                    weekdayOnly ? ' · Mon–Fri only' : ''
                  }${
                    extraOnly ? ' · Extra only' : ''
                  }${
                    sortBy === 'longestBreak'
                      ? ` · Sorted by Longest Break (${sortDirection === 'desc' ? 'Longest → Shortest' : 'Shortest → Longest'})`
                      : sortBy === 'legs'
                        ? ` · Sorted by Trains (${sortDirection === 'desc' ? 'Most → Fewest' : 'Fewest → Most'})`
                        : sortDirection === 'asc'
                          ? ' · Sorted by Weekly Overtime (Lowest → Highest)'
                          : ''
                  }`
                : 'Time over 8h per day summed across the weekly schedule'}
            </p>
          </div>

          <div className="grid w-full grid-cols-[minmax(0,1fr)_136px] items-center gap-2 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_94px_110px_92px] xl:w-[660px] xl:shrink-0">
            <div className="relative col-span-2 w-full sm:col-span-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search job, terminal..."
                className="h-11 w-full rounded-md border border-slate-300 bg-white pl-8 pr-7 text-base text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:h-9 sm:text-xs"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={terminalFilter}
              onChange={(e) => {
                setTerminalFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by terminal"
              className={`h-11 w-full min-w-0 truncate rounded-md border bg-white px-2.5 text-base font-medium outline-none transition-colors focus:border-blue-600 dark:bg-slate-950 sm:h-9 sm:text-xs ${
                terminalFilter
                  ? 'border-blue-500 text-slate-900 dark:border-blue-500 dark:text-slate-100'
                  : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200'
              }`}
            >
              <option value="">All Terminals</option>
              {terminalOptions.map((terminal) => (
                <option key={terminal} value={terminal}>
                  {terminal}
                </option>
              ))}
            </select>

            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as OvertimeRoleFilter);
                setPage(1);
              }}
              aria-label="Filter by role"
              className={`h-11 w-full min-w-0 truncate rounded-md border bg-white px-2.5 text-base font-medium outline-none transition-colors focus:border-blue-600 dark:bg-slate-950 sm:h-9 sm:text-xs ${
                roleFilter
                  ? 'border-blue-500 text-slate-900 dark:border-blue-500 dark:text-slate-100'
                  : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200'
              }`}
            >
              <option value="">All Roles</option>
              <option value="TC">TC</option>
              <option value="AC">AC</option>
              <option value="CO">CO</option>
            </select>

            <button
              type="button"
              role="switch"
              aria-checked={weekdayOnly}
              onClick={() => {
                setWeekdayOnly(!weekdayOnly);
                setPage(1);
              }}
              title="Show only Weekday (Mon–Fri) jobs"
              className={`inline-flex h-11 w-full items-center justify-between gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors sm:h-9 ${
                weekdayOnly
                  ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900'
              }`}
            >
              <span className="truncate">Mon–Fri</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  weekdayOnly ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                    weekdayOnly ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={extraOnly}
              onClick={() => {
                setExtraOnly(!extraOnly);
                setPage(1);
              }}
              title="Show only Extra Assignments and Extra Yard jobs"
              className={`inline-flex h-11 w-full items-center justify-between gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors sm:h-9 ${
                extraOnly
                  ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900'
              }`}
            >
              <span className="truncate">Extra</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  extraOnly ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                    extraOnly ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Table Card */}
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filteredRows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            {allJobs.length === 0 ? (
              isLoading ? (
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  Loading overtime rankings...
                </p>
              ) : (
                <>
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    No Crew Board loaded
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Upload a Crew Board or Bulletin in Config to rank jobs by Weekly Overtime.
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
                  No jobs match your filters
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Try another job symbol, role, terminal, or turn off the Mon–Fri / Extra filters.
                </p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-3 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                >
                  Clear filters
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-left text-xs sm:table-auto lg:table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="w-[28%] py-2.5 pl-2.5 pr-1 text-[10px] font-semibold sm:w-auto sm:pl-4 sm:pr-3 sm:text-xs lg:w-[22%]">Job</th>
                    <th className="hidden px-3 py-2.5 font-semibold sm:table-cell lg:w-[15%]">Terminal</th>
                    <th className="hidden px-3 py-2.5 font-semibold sm:table-cell lg:w-[13%]">Working Days</th>
                    <th
                      aria-sort={
                        sortBy === 'legs'
                          ? sortDirection === 'desc'
                            ? 'descending'
                            : 'ascending'
                          : 'none'
                      }
                      className="w-[14%] whitespace-nowrap px-1 py-2.5 text-right text-[10px] font-semibold leading-tight sm:w-20 sm:px-3 sm:text-xs lg:w-[9%]"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSort('legs')}
                        className={`ml-auto inline-flex items-center justify-end gap-0.5 text-right transition-colors sm:gap-1 ${
                          sortBy === 'legs'
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                        }`}
                        title={
                          sortBy === 'legs'
                            ? `Sorted by Trains (${sortDirection === 'desc' ? 'Most first' : 'Fewest first'}). Click to reverse.`
                            : 'Sort by number of scheduled trains'
                        }
                      >
                        <span>Trains</span>
                        {sortBy === 'legs' ? (
                          sortDirection === 'desc' ? (
                            <ArrowDown className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowUp className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 shrink-0 opacity-50 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                    <th
                      aria-sort={
                        sortBy === 'overtime'
                          ? sortDirection === 'desc'
                            ? 'descending'
                            : 'ascending'
                          : 'none'
                      }
                      className="w-[22%] px-1 py-2.5 text-right text-[10px] font-semibold leading-tight sm:w-36 sm:whitespace-nowrap sm:px-3 sm:text-xs lg:w-[15.5%] xl:px-4"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSort('overtime')}
                        className={`ml-auto inline-flex items-center justify-end gap-0.5 text-right transition-colors sm:gap-1 ${
                          sortBy === 'overtime'
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                        }`}
                        title={
                          sortBy === 'overtime'
                            ? `Sorted by Weekly Overtime (${sortDirection === 'desc' ? 'Highest first' : 'Lowest first'}). Click to reverse.`
                            : 'Sort by Weekly Overtime'
                        }
                      >
                        <span>Weekly Overtime</span>
                        {sortBy === 'overtime' ? (
                          sortDirection === 'desc' ? (
                            <ArrowDown className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowUp className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 shrink-0 opacity-50 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                    <th className="w-[17%] px-1 py-2.5 text-right text-[10px] font-semibold leading-tight sm:w-28 sm:whitespace-nowrap sm:px-3 sm:text-xs lg:w-[11.5%] xl:px-4">
                      Paid Hours
                    </th>
                    <th
                      aria-sort={
                        sortBy === 'longestBreak'
                          ? sortDirection === 'desc'
                            ? 'descending'
                            : 'ascending'
                          : 'none'
                      }
                      className="w-[19%] py-2.5 pl-1 pr-2.5 text-right text-[10px] font-semibold leading-tight sm:w-36 sm:whitespace-nowrap sm:px-3 sm:text-xs lg:w-[14%] xl:px-4"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSort('longestBreak')}
                        className={`ml-auto inline-flex items-center justify-end gap-0.5 text-right transition-colors sm:gap-1 ${
                          sortBy === 'longestBreak'
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                        }`}
                        title={
                          sortBy === 'longestBreak'
                            ? `Sorted by Longest Break (${sortDirection === 'desc' ? 'Longest first' : 'Shortest first'}). Click to reverse.`
                            : 'Sort by Longest Break'
                        }
                      >
                        <span>Longest Break</span>
                        {sortBy === 'longestBreak' ? (
                          sortDirection === 'desc' ? (
                            <ArrowDown className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowUp className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 shrink-0 opacity-50 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pageRows.map((item) => {
                    const hasPositiveOt =
                      item.overtimeMinutes !== null && item.overtimeMinutes > 0;

                    const isLastSelected = item.job.id === lastSelectedJobId;
                    const pendingInfo = getPendingEffectiveDateInfo(
                      item.job,
                      todayIso
                    );

                    return (
                      <tr
                        key={item.job.id}
                        onClick={() => {
                          updateState((prev) => ({
                            ...prev,
                            lastSelectedJobId: item.job.id,
                          }));
                          onSelectJobInSchedule(item.job);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isLastSelected
                            ? 'bg-blue-200/90 hover:bg-blue-200 dark:bg-blue-900/55 dark:hover:bg-blue-900/65'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="min-w-0 py-2.5 pl-2.5 pr-1 sm:py-3 sm:pl-4 sm:pr-3">
                          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-slate-900 dark:text-white sm:gap-1.5 sm:text-sm">
                              <span>{item.job.symbol} {item.job.role}</span>
                              {item.isFlagman && (
                                <Flag
                                  className="h-3 w-3 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400 sm:h-3.5 sm:w-3.5"
                                  aria-label="Flagman"
                                />
                              )}
                            </span>
                            <span className="rounded bg-slate-100 px-1 py-0.5 text-[9px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300 sm:px-1.5 sm:text-[10px]">
                              {DIVISIONS[item.division].shortLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 space-y-0.5 text-[11px] leading-tight text-slate-500 dark:text-slate-400 sm:hidden">
                            <div>{item.job.terminal || '—'}</div>
                            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {item.workingDaysLabel}
                            </div>
                          </div>
                          {pendingInfo.isPending && (
                            <div
                              role="alert"
                              title={pendingInfo.warningMessage}
                              className="mt-1 flex items-start gap-1 text-[10px] font-bold leading-tight text-amber-700 dark:text-amber-400 sm:items-center sm:text-[11px]"
                            >
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 sm:mt-0 sm:h-3.5 sm:w-3.5" />
                              <span>IN EFFECT {pendingInfo.effectiveUsDate}</span>
                            </div>
                          )}
                          {item.usesFlagFallback && (
                            <div className="mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-400 sm:text-[11px]">
                              Flag
                            </div>
                          )}
                          {(item.hasIncompleteDutyTime ||
                            item.hasExcessiveTotalHours ||
                            item.hasFewerThanFiveWorkingDays) && (
                            <div
                              role="alert"
                              title={[
                                item.hasIncompleteDutyTime ? INCOMPLETE_CREW_BOARD_MESSAGE : null,
                                item.hasExcessiveTotalHours ? CREW_BOARD_HOURS_ERROR_MESSAGE : null,
                                item.hasFewerThanFiveWorkingDays
                                  ? CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                              className="mt-1 flex items-start gap-1 text-[10px] font-bold leading-tight text-red-600 dark:text-red-400 sm:items-center sm:text-[11px]"
                            >
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 sm:mt-0 sm:h-3.5 sm:w-3.5" />
                              <span>ERROR IN SOURCE</span>
                            </div>
                          )}
                        </td>
                        <td className="hidden px-3 py-3 text-slate-700 dark:text-slate-300 sm:table-cell">
                          {item.job.terminal || '—'}
                        </td>
                        <td className="hidden px-3 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 sm:table-cell">
                          {item.workingDaysLabel}
                        </td>
                        <td className="whitespace-nowrap px-1 py-2.5 text-right sm:px-3 sm:py-3">
                          <div
                            className={`font-mono text-[11px] font-semibold tabular-nums sm:text-sm ${
                              item.scheduledLegCount !== null
                                ? sortBy === 'legs'
                                  ? 'text-blue-700 dark:text-blue-400'
                                  : 'text-slate-900 dark:text-white'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {item.scheduledLegCount !== null ? item.scheduledLegCount : '—'}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-1 py-2.5 text-right sm:px-3 sm:py-3 xl:px-4">
                          <div
                            className={`font-mono text-[11px] font-semibold tabular-nums sm:text-sm ${
                              item.usesFlagFallback
                                ? 'text-amber-700 dark:text-amber-400'
                                : hasPositiveOt
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {item.usesFlagFallback
                              ? 'Flag'
                              : item.usesDrillFallback
                                ? 'Drill'
                                : item.overtimeFormatted === '—'
                                  ? '—'
                                  : `${item.overtimeFormatted} OT`}
                          </div>
                          {item.overtimeDecimalFormatted && (
                            <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400 sm:text-[11px]">
                              {item.overtimeDecimalFormatted}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-1 py-2.5 text-right sm:px-3 sm:py-3 xl:px-4">
                          <div
                            className={`font-mono text-[11px] font-semibold tabular-nums sm:text-sm ${
                              item.usesFlagFallback
                                ? 'text-amber-700 dark:text-amber-400'
                                : item.paidMinutes !== null
                                  ? 'text-slate-900 dark:text-white'
                                  : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {item.usesFlagFallback
                              ? 'Flag'
                              : item.usesDrillFallback
                                ? 'Drill'
                                : item.paidFormatted}
                          </div>
                          {item.paidDecimalFormatted && (
                            <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400 sm:text-[11px]">
                              {item.paidDecimalFormatted}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pl-1 pr-2.5 text-right sm:whitespace-nowrap sm:px-3 sm:py-3 xl:px-4">
                          <div
                            className={`whitespace-nowrap font-mono text-[11px] font-semibold tabular-nums sm:text-sm ${
                              item.longestBreakMinutes !== null
                                ? 'text-slate-900 dark:text-white'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {item.longestBreakFormatted}
                          </div>
                          {item.longestBreakDaysLabel && (
                            <div className="mt-0.5 font-mono text-[10px] leading-tight text-slate-500 dark:text-slate-400 sm:text-[11px]">
                              {item.longestBreakDaysLabel}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  Page {safePage} of {totalPages} · {rangeStart}–{rangeEnd} of {filteredRows.length}
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage(1)}
                    className="inline-flex h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <ChevronsLeft className="h-4 w-4" />
                    <span>First</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage(totalPages)}
                    className="inline-flex h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <span>Last</span>
                    <ChevronsRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
});
