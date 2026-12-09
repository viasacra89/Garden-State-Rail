import {
  ALL_DAYS,
  CrewJob,
  DayCode,
  DivisionId,
} from '../types/schedule';
import { LongestBreakLookupFn, OffDutyLookupFn } from '../hooks/useTimetableStore';
import { formatDaysLabel, isCrewJobFlagman } from './crewboardParser';
import {
  addDays,
  calculateDailyOvertimeMinutes,
  calculateDurationMinutes,
  calculatePaidHoursMinutes,
  calculateWeeklyOvertimeMinutes,
  DailyOvertimeInput,
  formatDecimalHours,
  formatDurationMinutes,
  getHolidayNameForDate,
  getPrimaryOnDutyTime,
  getWeekDates,
  hasValidDutyTime,
  HOLIDAY_OFF_MINUTES,
  LongestTrainBreakResult,
  parseISODate,
  resolveJobForDate,
  toISODate,
} from './scheduleResolver';

export const OVERTIME_PAGE_SIZE = 25;

export interface JobWeeklyOvertimeRow {
  job: CrewJob;
  isFlagman: boolean;
  usesFlagFallback: boolean;
  usesDrillFallback: boolean;
  division: DivisionId;
  workingDaysLabel: string;
  onDuty: string;
  overtimeMinutes: number | null;
  overtimeFormatted: string;
  overtimeDecimalFormatted: string | null;
  paidMinutes: number | null;
  paidFormatted: string;
  paidDecimalFormatted: string | null;
  longestBreakMinutes: number | null;
  longestBreakFormatted: string;
  longestBreakPair: string | null;
  overtimeDaysCount: number;
  workingHolidayDaysCount: number;
  totalWorkedMinutes: number | null;
  hasIncompleteDutyTime: boolean;
}

export type OvertimeScheduleMode = 'normal' | 'holiday';
export type OvertimeSortBy = 'overtime' | 'break';

export interface OvertimeHolidayWeekOption {
  weekStartIso: string;
  label: string;
  holidays: string[];
}

export interface OvertimeViewState {
  search: string;
  terminalFilter: string;
  scheduleMode: OvertimeScheduleMode;
  weekStartIso: string | null;
  sortBy: OvertimeSortBy;
  sortDirection: 'desc' | 'asc';
  page: number;
  lastSelectedJobId: string | null;
}

export const DEFAULT_OVERTIME_VIEW_STATE: OvertimeViewState = {
  search: '',
  terminalFilter: '',
  scheduleMode: 'normal',
  weekStartIso: null,
  sortBy: 'overtime',
  sortDirection: 'desc',
  page: 1,
  lastSelectedJobId: null,
};

export function getHolidayWeekOptions(todayIso: string): OvertimeHolidayWeekOption[] {
  const currentWeekStartIso = getWeekDates(todayIso)[0];
  const cutoff = parseISODate(todayIso);
  cutoff.setMonth(cutoff.getMonth() + 6);
  const sixMonthCutoffIso = toISODate(cutoff);

  const options: OvertimeHolidayWeekOption[] = [];
  for (let offset = 0; offset <= 28; offset += 1) {
    const startIso = addDays(currentWeekStartIso, offset * 7);
    const dates = getWeekDates(startIso);
    const holidays = dates
      .map((d) => getHolidayNameForDate(d))
      .filter((h): h is string => Boolean(h));
    const hasHolidayWithin6Months = dates.some(
      (d) => Boolean(getHolidayNameForDate(d)) && d <= sixMonthCutoffIso
    );
    if (holidays.length === 0 || !hasHolidayWithin6Months) {
      continue;
    }
    const mon = parseISODate(dates[0]);
    const sun = parseISODate(dates[6]);
    const sameYear = mon.getFullYear() === sun.getFullYear();
    const startFmt = mon.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
    const endFmt = sun.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const parts = [`${startFmt} – ${endFmt}`];
    if (offset === 0) parts.push('(This Week)');
    parts.push(`· ${holidays.join(', ')}`);
    options.push({
      weekStartIso: startIso,
      label: parts.join(' '),
      holidays,
    });
  }
  return options;
}

export function jobHasAnyWorkingDutyTime(
  job: CrewJob | null | undefined,
  getOffDutyTime: OffDutyLookupFn,
  targetDate?: string
): boolean {
  if (!job) return false;
  for (const r of job.regularSchedules ?? []) {
    const offDuty = getOffDutyTime(r.assignment, {
      days: r.days,
      role: job.role,
      terminal: job.terminal,
      targetDate,
      onDuty: r.onDuty,
      notes: job.notes,
    });
    if (hasValidDutyTime(offDuty) || calculateDurationMinutes(r.onDuty, offDuty) !== null) {
      return true;
    }
  }
  for (const h of job.holidaySchedules ?? []) {
    const offDuty = getOffDutyTime(h.assignment, {
      isHoliday: true,
      role: job.role,
      terminal: job.terminal,
      targetDate,
      onDuty: h.onDuty,
      notes: job.notes,
    });
    if (hasValidDutyTime(offDuty) || calculateDurationMinutes(h.onDuty, offDuty) !== null) {
      return true;
    }
  }
  return false;
}

export function computeJobWeeklyOvertimeRows(
  jobs: CrewJob[],
  todayIso: string,
  getOffDutyTime: OffDutyLookupFn,
  getJobForDate?: (job: CrewJob, isoDate: string) => CrewJob,
  options?: {
    ignoreHolidays?: boolean;
    getLongestBreak?: LongestBreakLookupFn;
  }
): JobWeeklyOvertimeRow[] {
  const weekDates = getWeekDates(todayIso);

  return jobs.map((job) => {
    const dailyOvertimeInputs: Array<DailyOvertimeInput | null> = [];
    let overtimeDaysCount = 0;
    let workingHolidayDaysCount = 0;
    let totalWorked = 0;
    let totalPaid = 0;
    let countedDays = 0;
    let countedPaidDays = 0;
    let hasAnyWorkingDay = false;
    let hasHolidayOff = false;
    let hasMissingWeekDutyTime = false;
    let bestLongestBreak: LongestTrainBreakResult | null = null;

    let isFlagmanJob = isCrewJobFlagman(job);
    let hasWeekResolvedWorkingTime = false;
    let hasDrillDay = false;

    for (const d of weekDates) {
      const dateJob = getJobForDate ? getJobForDate(job, d) : job;
      if (isCrewJobFlagman(dateJob)) {
        isFlagmanJob = true;
      }
      const row = resolveJobForDate(dateJob, d, [], null, {
        ignoreHolidays: options?.ignoreHolidays,
      });
      if (row.status === 'RELIEF' || row.status === 'UNSCHEDULED') {
        dailyOvertimeInputs.push(null);
        continue;
      }
      if (row.status === 'HOLIDAY_OFF') {
        hasHolidayOff = true;
        countedDays += 1;
        totalWorked += HOLIDAY_OFF_MINUTES;
        const holidayOffPaid = calculatePaidHoursMinutes(HOLIDAY_OFF_MINUTES, {
          isHoliday: true,
          isWorking: false,
        });
        if (holidayOffPaid !== null) {
          totalPaid += holidayOffPaid;
          countedPaidDays += 1;
        }
        dailyOvertimeInputs.push(null);
        continue;
      }
      hasAnyWorkingDay = true;
      const isWorkingHoliday = row.status === 'HOLIDAY' || Boolean(row.holidayName);
      const offDuty = getOffDutyTime(row.assignment, {
        dayCode: row.dayCode,
        isHoliday: Boolean(row.usesHolidayTimetable),
        role: dateJob.role,
        terminal: dateJob.terminal,
        targetDate: row.date,
        onDuty: row.onDuty,
        notes: dateJob.notes,
      });
      if (
        !hasValidDutyTime(row.onDuty) ||
        (offDuty !== 'Drill' && !hasValidDutyTime(offDuty))
      ) {
        hasMissingWeekDutyTime = true;
      }
      if (offDuty === 'Drill') {
        hasDrillDay = true;
      }
      const duration = calculateDurationMinutes(row.onDuty, offDuty);
      if (hasValidDutyTime(offDuty) || (duration !== null && Number.isFinite(duration))) {
        hasWeekResolvedWorkingTime = true;
      }
      dailyOvertimeInputs.push({
        durationMinutes: duration,
        isHoliday: isWorkingHoliday,
        isWorking: true,
      });
      if (duration !== null && Number.isFinite(duration)) {
        countedDays += 1;
        totalWorked += duration;
        const dayPaid = calculatePaidHoursMinutes(duration, {
          isHoliday: isWorkingHoliday,
          isWorking: true,
        });
        if (dayPaid !== null) {
          totalPaid += dayPaid;
          countedPaidDays += 1;
        }
        const dayOt = calculateDailyOvertimeMinutes(duration, {
          isHoliday: isWorkingHoliday,
          isWorking: true,
        });
        if (dayOt !== null && dayOt > 0) {
          overtimeDaysCount += 1;
          if (isWorkingHoliday) {
            workingHolidayDaysCount += 1;
          }
        }
      }

      if (options?.getLongestBreak) {
        const dayBreak = options.getLongestBreak(row.assignment, {
          dayCode: row.dayCode,
          isHoliday: Boolean(row.usesHolidayTimetable),
          role: dateJob.role,
          terminal: dateJob.terminal,
          targetDate: row.date,
        });
        if (dayBreak && (!bestLongestBreak || dayBreak.minutes > bestLongestBreak.minutes)) {
          bestLongestBreak = dayBreak;
        }
      }
    }

    const usesFlagFallback =
      isFlagmanJob &&
      !hasWeekResolvedWorkingTime &&
      !jobHasAnyWorkingDutyTime(job, getOffDutyTime, todayIso);
    const usesDrillFallback = !usesFlagFallback && hasDrillDay;

    const computedOt = calculateWeeklyOvertimeMinutes(dailyOvertimeInputs);
    const overtimeMinutes =
      usesFlagFallback || usesDrillFallback
        ? null
        : computedOt !== null
          ? computedOt
          : !hasAnyWorkingDay && hasHolidayOff
            ? 0
            : null;
    const paidMinutes =
      usesFlagFallback || usesDrillFallback ? null : countedPaidDays > 0 ? totalPaid : null;

    const workedSet = new Set<DayCode>();
    for (const rule of job.regularSchedules) {
      for (const day of rule.days) {
        workedSet.add(day);
      }
    }
    let workingDaysLabel = '—';
    if (workedSet.size > 0) {
      workingDaysLabel = formatDaysLabel(ALL_DAYS.filter((d) => workedSet.has(d))) || '—';
    } else if (job.reliefDays && job.reliefDays.length > 0 && job.reliefDays.length < ALL_DAYS.length) {
      workingDaysLabel =
        formatDaysLabel(ALL_DAYS.filter((d) => !job.reliefDays.includes(d))) || '—';
    } else {
      const labels = Array.from(
        new Set(job.regularSchedules.map((r) => r.daysLabel.trim()).filter(Boolean))
      );
      if (labels.length > 0) workingDaysLabel = labels.join(' ');
    }

    const primaryOnDuty = getPrimaryOnDutyTime(job);
    const hasMissingRuleOnDuty = job.regularSchedules.some((r) => !hasValidDutyTime(r.onDuty));
    const hasNoSchedules = job.regularSchedules.length === 0 && job.holidaySchedules.length === 0;
    const hasIncompleteDutyTime =
      !usesFlagFallback &&
      (hasNoSchedules ||
        !hasValidDutyTime(primaryOnDuty) ||
        hasMissingRuleOnDuty ||
        hasMissingWeekDutyTime);

    const noNumericTotals = usesFlagFallback || usesDrillFallback;
    const longestBreakMinutes =
      !noNumericTotals && bestLongestBreak ? bestLongestBreak.minutes : null;
    const longestBreakFormatted =
      longestBreakMinutes !== null ? formatDurationMinutes(longestBreakMinutes) : '—';
    const longestBreakPair =
      !noNumericTotals && bestLongestBreak
        ? `${bestLongestBreak.fromCode} → ${bestLongestBreak.toCode}`
        : null;

    return {
      job,
      isFlagman: isFlagmanJob,
      usesFlagFallback,
      usesDrillFallback,
      division: job.division === 'newark' ? 'newark' : 'hoboken',
      workingDaysLabel,
      onDuty: primaryOnDuty,
      overtimeMinutes,
      overtimeFormatted: usesFlagFallback
        ? 'Flag'
        : usesDrillFallback
          ? 'Drill'
          : formatDurationMinutes(overtimeMinutes),
      overtimeDecimalFormatted: noNumericTotals ? null : formatDecimalHours(overtimeMinutes),
      paidMinutes,
      paidFormatted: usesFlagFallback
        ? 'Flag'
        : usesDrillFallback
          ? 'Drill'
          : formatDurationMinutes(paidMinutes),
      paidDecimalFormatted: noNumericTotals ? null : formatDecimalHours(paidMinutes),
      longestBreakMinutes,
      longestBreakFormatted,
      longestBreakPair,
      overtimeDaysCount: noNumericTotals ? 0 : overtimeDaysCount,
      workingHolidayDaysCount: noNumericTotals ? 0 : workingHolidayDaysCount,
      totalWorkedMinutes: !noNumericTotals && countedDays > 0 ? totalWorked : null,
      hasIncompleteDutyTime,
    };
  });
}

const JOB_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function sortJobWeeklyOvertimeRows(
  rows: JobWeeklyOvertimeRow[],
  direction: 'desc' | 'asc' = 'desc',
  sortBy: OvertimeSortBy = 'overtime'
): JobWeeklyOvertimeRow[] {
  return [...rows].sort((a, b) => {
    if (sortBy === 'break') {
      const aKnown = a.longestBreakMinutes !== null;
      const bKnown = b.longestBreakMinutes !== null;
      if (aKnown !== bKnown) return aKnown ? -1 : 1;

      if (aKnown && bKnown && a.longestBreakMinutes !== b.longestBreakMinutes) {
        return direction === 'desc'
          ? (b.longestBreakMinutes as number) - (a.longestBreakMinutes as number)
          : (a.longestBreakMinutes as number) - (b.longestBreakMinutes as number);
      }

      const aOt = a.overtimeMinutes ?? -1;
      const bOt = b.overtimeMinutes ?? -1;
      if (aOt !== bOt) return bOt - aOt;

      const aTotal = a.totalWorkedMinutes ?? -1;
      const bTotal = b.totalWorkedMinutes ?? -1;
      if (aTotal !== bTotal) return bTotal - aTotal;

      const symCmp = JOB_COLLATOR.compare(a.job.symbol, b.job.symbol);
      if (symCmp !== 0) return symCmp;
      return JOB_COLLATOR.compare(a.job.role, b.job.role);
    }

    const aKnown = a.overtimeMinutes !== null;
    const bKnown = b.overtimeMinutes !== null;
    if (aKnown !== bKnown) return aKnown ? -1 : 1;

    if (aKnown && bKnown && a.overtimeMinutes !== b.overtimeMinutes) {
      return direction === 'desc'
        ? (b.overtimeMinutes as number) - (a.overtimeMinutes as number)
        : (a.overtimeMinutes as number) - (b.overtimeMinutes as number);
    }

    const aTotal = a.totalWorkedMinutes ?? -1;
    const bTotal = b.totalWorkedMinutes ?? -1;
    if (aTotal !== bTotal) {
      return direction === 'desc' ? bTotal - aTotal : aTotal - bTotal;
    }

    const symCmp = JOB_COLLATOR.compare(a.job.symbol, b.job.symbol);
    if (symCmp !== 0) return symCmp;
    return JOB_COLLATOR.compare(a.job.role, b.job.role);
  });
}
