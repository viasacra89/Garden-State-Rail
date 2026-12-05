import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
  Star,
  X,
} from 'lucide-react';
import {
  CrewJob,
  DIVISIONS,
  DivisionId,
} from '../types/schedule';
import { OffDutyLookupFn } from '../hooks/useTimetableStore';
import {
  computeJobWeeklyOvertimeRows,
  DEFAULT_OVERTIME_VIEW_STATE,
  JobWeeklyOvertimeRow,
  OVERTIME_PAGE_SIZE,
  OvertimeViewState,
  sortJobWeeklyOvertimeRows,
} from '../utils/overtimeCalculator';
import {
  getPendingEffectiveDateInfo,
  hasValidDutyTime,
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
  pinnedMyJobId: string | null;
  getOffDutyTime: OffDutyLookupFn;
  getJobForDate?: (job: CrewJob, isoDate: string) => CrewJob;
  precomputedRows?: JobWeeklyOvertimeRow[];
  viewState?: OvertimeViewState;
  onChangeViewState?: React.Dispatch<React.SetStateAction<OvertimeViewState>>;
  onTogglePinMyJob: (jobId: string) => void;
  onSelectJobInSchedule: (job: CrewJob) => void;
  onOpenImport?: () => void;
  isLoading?: boolean;
}

export const OvertimeDirectoryView: React.FC<OvertimeDirectoryViewProps> = React.memo(({
  allJobs,
  todayIso,
  pinnedMyJobId,
  getOffDutyTime,
  getJobForDate,
  precomputedRows,
  viewState,
  onChangeViewState,
  onTogglePinMyJob,
  onSelectJobInSchedule,
  onOpenImport,
  isLoading,
}) => {
  const [localState, setLocalState] = useState<OvertimeViewState>(DEFAULT_OVERTIME_VIEW_STATE);
  const currentState = viewState ?? localState;
  const updateState = onChangeViewState ?? setLocalState;
  const { search, divisionFilter, sortDirection, page, lastSelectedJobId } = currentState;

  const setSearch = (nextSearch: string) =>
    updateState((prev) => ({ ...prev, search: nextSearch }));
  const setDivisionFilter = (nextDiv: DivisionId | 'ALL') =>
    updateState((prev) => ({ ...prev, divisionFilter: nextDiv }));
  const setSortDirection = (
    updater: 'desc' | 'asc' | ((prev: 'desc' | 'asc') => 'desc' | 'asc')
  ) =>
    updateState((prev) => ({
      ...prev,
      sortDirection: typeof updater === 'function' ? updater(prev.sortDirection) : updater,
    }));
  const setPage = (updater: number | ((prev: number) => number)) =>
    updateState((prev) => ({
      ...prev,
      page: typeof updater === 'function' ? updater(prev.page) : updater,
    }));

  const computedRows = useMemo(
    () =>
      precomputedRows ??
      computeJobWeeklyOvertimeRows(allJobs, todayIso, getOffDutyTime, getJobForDate),
    [precomputedRows, allJobs, todayIso, getOffDutyTime, getJobForDate]
  );

  const sortedRows = useMemo(
    () => sortJobWeeklyOvertimeRows(computedRows, sortDirection),
    [computedRows, sortDirection]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qCompact = q.replace(/[-–—_\s]+/g, '');
    return sortedRows.filter((item) => {
      if (divisionFilter !== 'ALL' && item.division !== divisionFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = `${item.job.symbol} ${item.job.role} ${item.job.terminal} ${item.workingDaysLabel}`.toLowerCase();
      if (haystack.includes(q)) return true;
      return qCompact.length > 0 && haystack.replace(/[-–—_\s]+/g, '').includes(qCompact);
    });
  }, [sortedRows, divisionFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / OVERTIME_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const hasBothDivisions = useMemo(() => {
    const divs = new Set(allJobs.map((j) => (j.division === 'newark' ? 'newark' : 'hoboken')));
    return divs.size > 1;
  }, [allJobs]);

  useEffect(() => {
    if (isLoading) return;
    if (allJobs.length === 0) {
      updateState((prev) => {
        if (
          prev.search === '' &&
          prev.divisionFilter === 'ALL' &&
          prev.page === 1 &&
          prev.lastSelectedJobId === null
        ) {
          return prev;
        }
        return {
          ...prev,
          search: '',
          divisionFilter: 'ALL',
          page: 1,
          lastSelectedJobId: null,
        };
      });
      return;
    }

    const needsDivisionReset = !hasBothDivisions && divisionFilter !== 'ALL';
    const nextPage = needsDivisionReset ? 1 : safePage;
    const needsPageSync = page !== nextPage;
    const needsLastSelectedReset =
      Boolean(lastSelectedJobId) && !allJobs.some((j) => j.id === lastSelectedJobId);

    if (needsDivisionReset || needsPageSync || needsLastSelectedReset) {
      updateState((prev) => ({
        ...prev,
        divisionFilter: !hasBothDivisions ? 'ALL' : prev.divisionFilter,
        page: !hasBothDivisions && prev.divisionFilter !== 'ALL' ? 1 : Math.min(prev.page, totalPages),
        lastSelectedJobId:
          prev.lastSelectedJobId && !allJobs.some((j) => j.id === prev.lastSelectedJobId)
            ? null
            : prev.lastSelectedJobId,
      }));
    }
  }, [
    isLoading,
    allJobs,
    hasBothDivisions,
    divisionFilter,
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
    setDivisionFilter('ALL');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Weekly Overtime Rankings
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {filteredRows.length > 0
                ? `Showing ${rangeStart}–${rangeEnd} of ${filteredRows.length} ${filteredRows.length === 1 ? 'job' : 'jobs'} (25 per page)`
                : 'Time over 8h per day summed across the current week'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search job, role, terminal..."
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

            {hasBothDivisions && (
              <select
                value={divisionFilter}
                onChange={(e) => {
                  setDivisionFilter(e.target.value as DivisionId | 'ALL');
                  setPage(1);
                }}
                aria-label="Filter by division"
                className="h-11 rounded-md border border-slate-300 bg-white px-2.5 text-base font-medium text-slate-700 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 sm:h-9 sm:text-xs"
              >
                <option value="ALL">All Divisions</option>
                <option value="hoboken">{DIVISIONS.hoboken.shortLabel}</option>
                <option value="newark">{DIVISIONS.newark.shortLabel}</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => {
                setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
                setPage(1);
              }}
              className="inline-flex h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 sm:h-9"
            >
              <ArrowDownUp className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span>{sortDirection === 'desc' ? 'Highest OT' : 'Lowest OT'}</span>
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
                    Upload a Crew Board or Bulletin in Local Files to rank jobs by Weekly Overtime.
                  </p>
                  {onOpenImport && (
                    <button
                      type="button"
                      onClick={onOpenImport}
                      className="mt-4 inline-flex h-9 items-center rounded-md bg-blue-700 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-800"
                    >
                      Go to Local Files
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
                  Try another job symbol, role, or terminal.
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
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="w-12 px-4 py-2.5 font-semibold">#</th>
                    <th className="px-3 py-2.5 font-semibold">Job</th>
                    <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">Terminal</th>
                    <th className="px-3 py-2.5 font-semibold">Working Days</th>
                    <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">On Duty</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Weekly Overtime</th>
                    <th className="w-10 px-2 py-2.5 text-right font-semibold">
                      <span className="sr-only">Save My Job</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pageRows.map((item, idx) => {
                    const rank = (safePage - 1) * OVERTIME_PAGE_SIZE + idx + 1;
                    const isPinned = item.job.id === pinnedMyJobId;
                    const hasPositiveOt =
                      item.overtimeMinutes !== null && item.overtimeMinutes > 0;

                    const isLastSelected = item.job.id === lastSelectedJobId;
                    const pendingInfo = getPendingEffectiveDateInfo(item.job, todayIso);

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
                        className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                          isLastSelected ? 'bg-blue-50/70 dark:bg-blue-950/35' : ''
                        }`}
                      >
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                          {rank}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                              {item.job.symbol} {item.job.role}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {DIVISIONS[item.division].shortLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 sm:hidden">
                            {item.job.terminal || '—'} ·{' '}
                            <span
                              className={
                                !hasValidDutyTime(item.onDuty)
                                  ? 'font-semibold text-red-600 dark:text-red-400'
                                  : ''
                              }
                            >
                              {item.onDuty}
                            </span>
                          </div>
                          {pendingInfo.isPending && (
                            <div
                              role="alert"
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400"
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>{pendingInfo.warningMessage}</span>
                            </div>
                          )}
                          {item.hasIncompleteDutyTime && (
                            <div
                              role="alert"
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400"
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>{INCOMPLETE_CREW_BOARD_MESSAGE}</span>
                            </div>
                          )}
                        </td>
                        <td className="hidden px-3 py-3 text-slate-700 dark:text-slate-300 sm:table-cell">
                          {item.job.terminal || '—'}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {item.workingDaysLabel}
                        </td>
                        <td
                          className={`hidden px-3 py-3 font-mono text-xs tabular-nums sm:table-cell ${
                            !hasValidDutyTime(item.onDuty)
                              ? 'font-semibold text-red-600 dark:text-red-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {item.onDuty}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div
                            className={`font-mono text-sm font-semibold tabular-nums ${
                              hasPositiveOt
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {item.overtimeFormatted === '—'
                              ? '—'
                              : `${item.overtimeFormatted} OT`}
                          </div>
                          {item.overtimeDaysCount > 0 && (
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {item.overtimeDaysCount}{' '}
                              {item.overtimeDaysCount === 1 ? 'day' : 'days'} &gt; 8h
                            </div>
                          )}
                        </td>
                        <td
                          className="px-2 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onTogglePinMyJob(item.job.id)}
                            aria-label={
                              isPinned
                                ? `Unpin ${item.job.symbol} ${item.job.role} from My Job`
                                : `Save ${item.job.symbol} ${item.job.role} as My Job`
                            }
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                              isPinned
                                ? 'text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60'
                                : 'text-slate-300 hover:bg-slate-100 hover:text-slate-500 dark:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-300'
                            }`}
                          >
                            <Star className={`h-4 w-4 ${isPinned ? 'fill-current' : ''}`} />
                          </button>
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
