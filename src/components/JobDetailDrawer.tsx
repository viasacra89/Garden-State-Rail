import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, ChevronDown, ChevronUp, Flag, Star, X } from 'lucide-react';
import { CrewJob, DayCode, TrainServiceType } from '../types/schedule';
import { OffDutyLookupFn, ResolvedTrainLookup } from '../hooks/useTimetableStore';
import {
  calculateDurationMinutes,
  calculateTotalHours,
  CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE,
  CREW_BOARD_HOURS_ERROR_MESSAGE,
  CREW_BOARD_HOURS_ERROR_SHORT_LABEL,
  formatHosType,
  getPendingEffectiveDateInfo,
  hasFewerThanFiveWorkingDaysError,
  hasValidDutyTime,
  INCOMPLETE_CREW_BOARD_MESSAGE,
  isNonTrainDirectiveToken,
  isProseYardInstruction,
  isSingleReportDirective,
  isTotalHoursExceedingLimit,
  splitAssignmentTasks,
} from '../utils/scheduleResolver';
import { isCrewJobFlagman } from '../utils/crewboardParser';
import { useTimeFormat } from '../contexts/TimeFormatContext';
import { TrainStopsPanel } from './TrainStopsPanel';

interface JobDetailDrawerProps {
  job: CrewJob | null;
  allJobs: CrewJob[];
  isMyJob: boolean;
  resolveAssignmentCode: (
    rawCode: string,
    options?: {
      service?: TrainServiceType;
      dayCode?: DayCode;
      isHoliday?: boolean;
      role?: string;
      terminal?: string;
      isFirstTrain?: boolean;
      isLastTrain?: boolean;
    }
  ) => ResolvedTrainLookup;
  getOffDutyTime: OffDutyLookupFn;
  onClose: () => void;
  onTogglePinMyJob: (jobId: string) => void;
  onViewInSchedule: (jobId: string) => void;
  onSelectJobDetail: (job: CrewJob) => void;
}

export const JobDetailDrawer: React.FC<JobDetailDrawerProps> = React.memo(({
  job,
  allJobs,
  isMyJob,
  resolveAssignmentCode,
  getOffDutyTime,
  onClose,
  onTogglePinMyJob,
  onViewInSchedule,
  onSelectJobDetail,
}) => {
  const { formatTime } = useTimeFormat();
  const [inspectedTrain, setInspectedTrain] = useState<{
    rawCode: string;
    service: TrainServiceType;
    days?: DayCode[];
    holidayName?: string | null;
    ruleKey: string;
    isFirstTrain?: boolean;
    isLastTrain?: boolean;
  } | null>(null);

  const [holidayScheduleOpen, setHolidayScheduleOpen] = useState(false);

  // Reset inspected train and collapse holiday schedule when switching to another job inside the drawer
  useEffect(() => {
    setInspectedTrain(null);
    setHolidayScheduleOpen(false);
  }, [job?.id]);

  // Prevent background scrolling on iOS/Android while drawer is open and close on Escape
  useEffect(() => {
    if (!job) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [job, onClose]);

  const inspectedLookup = useMemo(() => {
    if (!inspectedTrain) return null;
    return resolveAssignmentCode(inspectedTrain.rawCode, {
      service: inspectedTrain.service,
      role: job?.role,
      terminal: job?.terminal,
      isFirstTrain: inspectedTrain.isFirstTrain,
      isLastTrain: inspectedTrain.isLastTrain,
    });
  }, [inspectedTrain, job?.role, job?.terminal, resolveAssignmentCode]);

  if (!job) return null;

  const isFlagmanJob = isCrewJobFlagman(job);

  const rawRegularRows = job.regularSchedules.map((r) => {
    const computedOffDuty = getOffDutyTime(r.assignment, {
      days: r.days,
      role: job.role,
      terminal: job.terminal,
      onDuty: r.onDuty,
      notes: job.notes,
    });
    const hasResolvedTime =
      hasValidDutyTime(computedOffDuty) ||
      calculateDurationMinutes(r.onDuty, computedOffDuty) !== null;
    return { rule: r, computedOffDuty, hasResolvedTime };
  });

  const rawHolidayRows = job.holidaySchedules.map((h) => {
    const computedOffDuty = getOffDutyTime(h.assignment, {
      isHoliday: true,
      role: job.role,
      terminal: job.terminal,
      onDuty: h.onDuty,
      notes: job.notes,
    });
    const hasResolvedTime =
      hasValidDutyTime(computedOffDuty) ||
      calculateDurationMinutes(h.onDuty, computedOffDuty) !== null;
    return { rule: h, computedOffDuty, hasResolvedTime };
  });

  const useFlagFallback =
    isFlagmanJob &&
    !rawRegularRows.some((item) => item.hasResolvedTime) &&
    !rawHolidayRows.some((item) => item.hasResolvedTime);

  const regularRows = rawRegularRows.map(({ rule: r, computedOffDuty }) => {
    const rowOffDuty = useFlagFallback ? 'Flag' : computedOffDuty;
    const isDrill = !useFlagFallback && rowOffDuty === 'Drill';
    const isIncomplete =
      !useFlagFallback && (!hasValidDutyTime(r.onDuty) || (!isDrill && !hasValidDutyTime(rowOffDuty)));
    const rowDurationMinutes =
      useFlagFallback || isDrill ? null : calculateDurationMinutes(r.onDuty, rowOffDuty);
    const isExcessiveHours =
      !useFlagFallback && !isDrill && isTotalHoursExceedingLimit(rowDurationMinutes);
    return {
      rule: r,
      rowOffDuty,
      rowTotalHours: useFlagFallback ? '—' : calculateTotalHours(r.onDuty, rowOffDuty),
      isIncomplete,
      isExcessiveHours,
    };
  });

  const holidayRows = rawHolidayRows.map(({ rule: h, computedOffDuty }) => {
    const rowOffDuty = useFlagFallback ? 'Flag' : computedOffDuty;
    const isDrill = !useFlagFallback && rowOffDuty === 'Drill';
    const isIncomplete =
      !useFlagFallback && (!hasValidDutyTime(h.onDuty) || (!isDrill && !hasValidDutyTime(rowOffDuty)));
    const rowDurationMinutes =
      useFlagFallback || isDrill ? null : calculateDurationMinutes(h.onDuty, rowOffDuty);
    const isExcessiveHours =
      !useFlagFallback && !isDrill && isTotalHoursExceedingLimit(rowDurationMinutes);
    return {
      rule: h,
      rowOffDuty,
      rowTotalHours: useFlagFallback ? '—' : calculateTotalHours(h.onDuty, rowOffDuty),
      isIncomplete,
      isExcessiveHours,
    };
  });

  const hasIncompleteRegular =
    !useFlagFallback && (regularRows.length === 0 || regularRows.some((item) => item.isIncomplete));
  const hasExcessiveRegular =
    !useFlagFallback && regularRows.some((item) => item.isExcessiveHours);
  const hasIncompleteHoliday = !useFlagFallback && holidayRows.some((item) => item.isIncomplete);
  const hasExcessiveHoliday =
    !useFlagFallback && holidayRows.some((item) => item.isExcessiveHours);
  const hasFewerThanFiveWorkingDays =
    hasFewerThanFiveWorkingDaysError(job, { usesFlagFallback: useFlagFallback }) &&
    !(job.regularSchedules.length === 0 && job.holidaySchedules.length === 0);
  const pendingEffectiveInfo = getPendingEffectiveDateInfo(job);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40">
      <div className="fixed inset-0" onClick={onClose} />
      <aside className="pt-safe pb-safe pr-safe relative z-10 flex h-screen h-dvh w-full max-w-2xl flex-col overscroll-contain border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Drawer Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{job.terminal}</span>
              <span aria-hidden="true">·</span>
              <span>{job.category}</span>
              {job.effectiveDate && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Effective {job.effectiveDate}</span>
                </>
              )}
            </div>
            <div className="mt-1.5 flex items-baseline gap-3">
              <h2 className="font-mono text-2xl font-bold text-slate-900 dark:text-white">
                {job.symbol}
              </h2>
              <span className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-slate-600 dark:text-slate-300">
                {job.role}
                {isFlagmanJob && (
                  <Flag
                    className="h-3.5 w-3.5 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400"
                    aria-label="Flagman"
                  />
                )}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="flex h-10 w-10 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-9 sm:w-9"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Lookup Action Strip */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-6 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={() => onTogglePinMyJob(job.id)}
            title={isMyJob ? 'Pinned as My Job — click to unpin' : 'Pin this job as My Job'}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isMyJob
                ? 'bg-blue-700 text-white hover:bg-blue-800'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${isMyJob ? 'fill-current' : ''}`} />
            My Job
          </button>

          <button
            type="button"
            onClick={() => onViewInSchedule(job.id)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Calendar className="h-3.5 w-3.5" />
            View Daily Schedule
          </button>
        </div>

        {/* Drawer Scroll Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {pendingEffectiveInfo.isPending && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{pendingEffectiveInfo.warningMessage}</span>
            </div>
          )}

          {/* Regular Schedule Table */}
          <div>
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
              Regular Weekly Schedule
            </h3>
            {useFlagFallback && (
              <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
                <span>Flag</span>
              </div>
            )}
            {!useFlagFallback && hasIncompleteRegular && (
              <div
                role="alert"
                className="mt-2 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>{INCOMPLETE_CREW_BOARD_MESSAGE}</span>
              </div>
            )}
            {!useFlagFallback && hasExcessiveRegular && (
              <div
                role="alert"
                className="mt-2 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>{CREW_BOARD_HOURS_ERROR_MESSAGE}</span>
              </div>
            )}
            {hasFewerThanFiveWorkingDays && (
              <div
                role="alert"
                className="mt-2 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>{CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE}</span>
              </div>
            )}
            <div className="mt-2 overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <th className="px-4 py-2">On Duty</th>
                    <th className="px-4 py-2">Off Duty</th>
                    <th className="px-4 py-2">Total Hours</th>
                    <th className="px-4 py-2">Days</th>
                    <th className="px-3 py-2">HOS</th>
                    <th className="px-4 py-2">
                      {useFlagFallback ? 'Daily Assignment' : 'Assignment (Train Numbers)'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {regularRows.map(({ rule: r, rowOffDuty, rowTotalHours, isExcessiveHours }) => {
                    const rowOnDutyMissing = !useFlagFallback && !hasValidDutyTime(r.onDuty);
                    const rowOffDutyMissing =
                      !useFlagFallback &&
                      rowOffDuty !== 'Drill' &&
                      !hasValidDutyTime(rowOffDuty);
                    return (
                    <tr key={r.id}>
                      <td
                        className={`whitespace-nowrap px-4 py-2.5 font-mono font-semibold tabular-nums ${
                          rowOnDutyMissing
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {formatTime(r.onDuty) || '—'}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-2.5 font-mono tabular-nums ${
                          useFlagFallback
                            ? 'font-semibold text-amber-700 dark:text-amber-400'
                            : rowOffDutyMissing
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {formatTime(rowOffDuty) || '—'}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-2.5 font-mono tabular-nums ${
                          isExcessiveHours
                            ? 'font-semibold text-red-600 dark:text-red-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {rowTotalHours}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                        {r.daysLabel}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatHosType(r.hos, job.fraHosType) || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                        {useFlagFallback ||
                        isProseYardInstruction(r.assignment) ||
                        isSingleReportDirective(r.assignment) ? (
                          <div>{r.assignment || '—'}</div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                            {(() => {
                              const tasks = splitAssignmentTasks(r.assignment);
                              const movementIndices: number[] = [];
                              tasks.forEach((tok, tIdx) => {
                                if (!isNonTrainDirectiveToken(tok)) {
                                  movementIndices.push(tIdx);
                                }
                              });
                              const firstMovementIdx = movementIndices[0] ?? -1;
                              const lastMovementIdx =
                                movementIndices[movementIndices.length - 1] ?? -1;
                              return tasks.map((trainCode, idx) => {
                                const isWeekendOnly = r.days.every(
                                  (d) => d === 'SAT' || d === 'SUN'
                                );
                                const svc: TrainServiceType = isWeekendOnly
                                  ? 'WEEKEND_HOLIDAY'
                                  : 'WEEKDAY';
                                const active =
                                  inspectedTrain?.rawCode === trainCode &&
                                  inspectedTrain?.ruleKey === r.id;
                                return (
                                  <React.Fragment key={`${r.id}-${trainCode}-${idx}`}>
                                    {idx > 0 && (
                                      <span className="text-slate-400" aria-hidden="true">
                                        -
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setInspectedTrain(
                                          active
                                            ? null
                                            : {
                                                rawCode: trainCode,
                                                service: svc,
                                                days: r.days,
                                                holidayName: null,
                                                ruleKey: r.id,
                                                isFirstTrain: idx === firstMovementIdx,
                                                isLastTrain: idx === lastMovementIdx,
                                              }
                                        )
                                      }
                                      className={`rounded px-1 py-0.5 font-mono font-semibold underline-offset-2 transition-colors hover:underline ${
                                        active
                                          ? 'bg-blue-700 text-white'
                                          : 'text-blue-700 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50'
                                      }`}
                                      title={`Click to view station stops and other working jobs for ${trainCode}`}
                                    >
                                      {trainCode}
                                    </button>
                                  </React.Fragment>
                                );
                              });
                            })()}
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                  <tr className="bg-slate-50/70 dark:bg-slate-950/40">
                    <td className="px-4 py-2.5 text-slate-400">—</td>
                    <td className="px-4 py-2.5 text-slate-400">—</td>
                    <td className="px-4 py-2.5 text-slate-400">—</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-700 dark:text-slate-300">
                      RELIEF DAYS
                    </td>
                    <td className="px-3 py-2.5 text-slate-400">—</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 dark:text-white">
                      {job.reliefDaysLabel || 'None'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            {!useFlagFallback && (
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Click any Train Number to inspect its station stops and see which other jobs work that
                train.
              </p>
            )}
          </div>

          {/* Inline Inspected Train Stops & Working Jobs Panel */}
          {!useFlagFallback && inspectedTrain && inspectedLookup && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Train {inspectedTrain.rawCode} — Stops & Working Crew Jobs
                </span>
                <button
                  type="button"
                  onClick={() => setInspectedTrain(null)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Close
                </button>
              </div>
              <TrainStopsPanel
                key={`${inspectedTrain.ruleKey}-${inspectedTrain.rawCode}`}
                train={inspectedLookup.train}
                yardMove={inspectedLookup.yardMove}
                alternateVariants={inspectedLookup.alternateVariants}
                modifierNote={inspectedLookup.modifierNote}
                rawCode={inspectedTrain.rawCode}
                allJobs={allJobs}
                currentJobId={job.id}
                activeDayCode={
                  inspectedTrain.days && inspectedTrain.days.length === 1
                    ? inspectedTrain.days[0]
                    : undefined
                }
                activeDays={inspectedTrain.days}
                activeHolidayName={inspectedTrain.holidayName}
                onSelectJobDetail={onSelectJobDetail}
                compact
              />
            </div>
          )}

          {/* Holiday Schedule */}
          <div className="rounded-md border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setHolidayScheduleOpen((open) => !open)}
              aria-expanded={holidayScheduleOpen}
              className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                holidayScheduleOpen
                  ? 'rounded-t-md border-b border-slate-200 dark:border-slate-800'
                  : 'rounded-md'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold tracking-wide text-slate-600 dark:text-slate-300">
                  Holiday Schedule
                </span>
                {useFlagFallback && holidayRows.length > 0 ? (
                  <span className="inline-flex items-center text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    Flag
                  </span>
                ) : (
                  <>
                    {hasIncompleteHoliday && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Incomplete
                      </span>
                    )}
                    {hasExcessiveHoliday && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {CREW_BOARD_HOURS_ERROR_SHORT_LABEL}
                      </span>
                    )}
                  </>
                )}
              </div>
              {holidayScheduleOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
              )}
            </button>
            {holidayScheduleOpen &&
              (holidayRows.length === 0 ? (
                <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                  No holiday assignments listed for this job.
                </p>
              ) : (
                <div>
                  {useFlagFallback ? (
                    <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
                      <span>Flag</span>
                    </div>
                  ) : (
                    <>
                      {hasIncompleteHoliday && (
                        <div
                          role="alert"
                          className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                        >
                          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                          <span>{INCOMPLETE_CREW_BOARD_MESSAGE}</span>
                        </div>
                      )}
                      {hasExcessiveHoliday && (
                        <div
                          role="alert"
                          className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                        >
                          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                          <span>{CREW_BOARD_HOURS_ERROR_MESSAGE}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                        <th className="px-4 py-2">On Duty</th>
                        <th className="px-4 py-2">Off Duty</th>
                        <th className="px-4 py-2">Total Hours</th>
                        <th className="px-4 py-2">Holiday</th>
                        <th className="px-3 py-2">HOS</th>
                        <th className="px-4 py-2">
                          {useFlagFallback ? 'Daily Assignment' : 'Assignment'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {holidayRows.map(({ rule: h, rowOffDuty, rowTotalHours, isExcessiveHours }) => {
                        const rowOnDutyMissing = !useFlagFallback && !hasValidDutyTime(h.onDuty);
                        const rowOffDutyMissing =
                          !useFlagFallback &&
                          rowOffDuty !== 'Drill' &&
                          !hasValidDutyTime(rowOffDuty);
                        return (
                        <tr key={h.id}>
                          <td
                            className={`whitespace-nowrap px-4 py-2.5 font-mono font-medium tabular-nums ${
                              rowOnDutyMissing
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {formatTime(h.onDuty) || '—'}
                          </td>
                          <td
                            className={`whitespace-nowrap px-4 py-2.5 font-mono tabular-nums ${
                              useFlagFallback
                                ? 'font-semibold text-amber-700 dark:text-amber-400'
                                : rowOffDutyMissing
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {formatTime(rowOffDuty) || '—'}
                          </td>
                          <td
                            className={`whitespace-nowrap px-4 py-2.5 font-mono tabular-nums ${
                              isExcessiveHours
                                ? 'font-semibold text-red-600 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {rowTotalHours}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">
                            {h.holiday}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {formatHosType(h.hos, job.fraHosType) || '—'}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                            {useFlagFallback ||
                            isProseYardInstruction(h.assignment) ||
                            isSingleReportDirective(h.assignment) ? (
                              h.assignment || '—'
                            ) : (
                              <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                                {(() => {
                                  const tasks = splitAssignmentTasks(h.assignment);
                                  const movementIndices: number[] = [];
                                  tasks.forEach((tok, tIdx) => {
                                    if (!isNonTrainDirectiveToken(tok)) {
                                      movementIndices.push(tIdx);
                                    }
                                  });
                                  const firstMovementIdx = movementIndices[0] ?? -1;
                                  const lastMovementIdx =
                                    movementIndices[movementIndices.length - 1] ?? -1;
                                  return tasks.map((trainCode, idx) => {
                                    const active =
                                      inspectedTrain?.rawCode === trainCode &&
                                      inspectedTrain?.ruleKey === h.id;
                                    return (
                                      <React.Fragment key={`${h.id}-${trainCode}-${idx}`}>
                                        {idx > 0 && (
                                          <span className="text-slate-400" aria-hidden="true">
                                            -
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setInspectedTrain(
                                              active
                                                ? null
                                                : {
                                                    rawCode: trainCode,
                                                    service: 'WEEKEND_HOLIDAY',
                                                    holidayName: h.holiday,
                                                    ruleKey: h.id,
                                                    isFirstTrain: idx === firstMovementIdx,
                                                    isLastTrain: idx === lastMovementIdx,
                                                  }
                                            )
                                          }
                                          className={`rounded px-1 py-0.5 font-mono font-semibold underline-offset-2 transition-colors hover:underline ${
                                            active
                                              ? 'bg-blue-700 text-white'
                                              : 'text-blue-700 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50'
                                          }`}
                                        >
                                          {trainCode}
                                        </button>
                                      </React.Fragment>
                                    );
                                  });
                                })()}
                              </div>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              ))}
          </div>

          {/* Bulletin Notes */}
          {job.notes.length > 0 && (
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
                Bulletin Notes
              </h3>
              <div className="mt-2 space-y-1.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                {job.notes.map((n, i) => (
                  <div key={i}>{n}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
});
