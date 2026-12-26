import {
  ALL_DAYS,
  CrewJob,
  DayCode,
  DivisionId,
  TrainServiceType,
} from '../types/schedule';
import {
  AssignmentCodeLookupFn,
  OffDutyLookupFn,
} from '../hooks/useTimetableStore';
import { formatDaysLabel, isCrewJobFlagman } from './crewboardParser';
import {
  addDays,
  AssignmentTask,
  calculateDailyOvertimeMinutes,
  calculateDurationMinutes,
  calculateLongestTrainBreak,
  calculatePaidHoursMinutes,
  calculateWeeklyOvertimeMinutes,
  DailyOvertimeInput,
  formatDecimalHours,
  formatDurationMinutes,
  getEffectiveWorkingDays,
  getHolidayNameForDate,
  getPrimaryOnDutyTime,
  getWeekDates,
  hasFewerThanFiveWorkingDaysError,
  hasValidDutyTime,
  HOLIDAY_OFF_MINUTES,
  isDrillOnlyAssignment,
  isExtraCrewJob,
  isTotalHoursExceedingLimit,
  parseAssignmentLegs,
  parseISODate,
  resolveJobForDate,
  toISODate,
} from './scheduleResolver';

export { isExtraCrewJob };

export const OVERTIME_PAGE_SIZE = 25;

export interface JobWeeklyOvertimeRow {
  job: CrewJob;
  isFlagman: boolean;
  isExtra: boolean;
  usesFlagFallback: boolean;
  usesDrillFallback: boolean;
  division: DivisionId;
  workingDaysLabel: string;
  isWeekdayOnly: boolean;
  onDuty: string;
  overtimeMinutes: number | null;
  overtimeFormatted: string;
  overtimeDecimalFormatted: string | null;
  paidMinutes: number | null;
  paidFormatted: string;
  paidDecimalFormatted: string | null;
  longestBreakMinutes: number | null;
  longestBreakFormatted: string;
  longestBreakDaysLabel: string | null;
  scheduledLegCount: number | null;
  scheduledLegsPerDayLabel: string | null;
  overtimeDaysCount: number;
  workingHolidayDaysCount: number;
  totalWorkedMinutes: number | null;
  hasIncompleteDutyTime: boolean;
  hasExcessiveTotalHours: boolean;
  hasFewerThanFiveWorkingDays: boolean;
}

export type OvertimeScheduleMode = 'normal' | 'holiday';
export type OvertimeRoleFilter = '' | 'TC' | 'AC' | 'CO';
export type OvertimeSortBy = 'overtime' | 'longestBreak' | 'legs';
export type OvertimeSortDirection = 'desc' | 'asc';

export interface OvertimeHolidayWeekOption {
  weekStartIso: string;
  label: string;
  holidays: string[];
}

export interface OvertimeViewState {
  search: string;
  terminalFilter: string;
  roleFilter: OvertimeRoleFilter;
  weekdayOnly: boolean;
  extraOnly: boolean;
  sortBy: OvertimeSortBy;
  sortDirection: OvertimeSortDirection;
  page: number;
  lastSelectedJobId: string | null;
}

export const DEFAULT_OVERTIME_VIEW_STATE: OvertimeViewState = {
  search: '',
  terminalFilter: '',
  roleFilter: '',
  weekdayOnly: false,
  extraOnly: false,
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
    resolveAssignmentCode?: AssignmentCodeLookupFn;
  }
): JobWeeklyOvertimeRow[] {
  const weekDates = getWeekDates(todayIso);
  const resolveAssignmentCode = options?.resolveAssignmentCode;
  const parsedLegsCache = new Map<string, AssignmentTask[]>();
  const dayBreakCache = new Map<string, number | null>();
  const dayLegCountCache = new Map<string, number>();

  const getParsedLegs = (assignment: string): AssignmentTask[] => {
    let legs = parsedLegsCache.get(assignment);
    if (!legs) {
      legs = parseAssignmentLegs(assignment);
      parsedLegsCache.set(assignment, legs);
    }
    return legs;
  };

  const getDayScheduledLegCount = (assignment: string): number => {
    const trimmed = assignment.trim();
    if (!trimmed) return 0;
    const cached = dayLegCountCache.get(trimmed);
    if (cached !== undefined) return cached;
    if (isDrillOnlyAssignment(trimmed)) {
      dayLegCountCache.set(trimmed, 0);
      return 0;
    }
    const legs = getParsedLegs(trimmed);
    if (legs.length === 0 || legs[0]?.kind === 'INSTRUCTION') {
      dayLegCountCache.set(trimmed, 0);
      return 0;
    }
    let count = 0;
    for (const leg of legs) {
      if (
        (leg.kind === 'DEADHEAD' ||
          leg.kind === 'EXTRA' ||
          (leg.kind === 'TASK' && /\d/.test(leg.code))) &&
        !/^\(?\s*DRILL\s*\)?[.,;:]*$/i.test(leg.code)
      ) {
        count += 1;
      }
    }
    dayLegCountCache.set(trimmed, count);
    return count;
  };

  const getDayLongestBreakMinutes = (
    assignment: string,
    params: {
      dayCode: DayCode;
      isHoliday: boolean;
      targetDate: string;
      role: string;
      terminal: string;
    }
  ): number | null => {
    if (!resolveAssignmentCode || !assignment.trim()) return null;
    const service: TrainServiceType =
      params.dayCode === 'SAT' || params.dayCode === 'SUN' || params.isHoliday
        ? 'WEEKEND_HOLIDAY'
        : 'WEEKDAY';
    const cacheKey = `${assignment}|${service}|${params.dayCode}|${params.isHoliday ? '1' : '0'}|${params.targetDate}|${params.role}|${params.terminal}`;
    if (dayBreakCache.has(cacheKey)) {
      return dayBreakCache.get(cacheKey) ?? null;
    }

    const legs = getParsedLegs(assignment);
    if (legs.length < 2 || legs[0]?.kind === 'INSTRUCTION') {
      dayBreakCache.set(cacheKey, null);
      return null;
    }

    let firstMovementIdx = -1;
    let lastMovementIdx = -1;
    for (let i = 0; i < legs.length; i++) {
      if (legs[i].kind !== 'REPORT' && legs[i].kind !== 'INSTRUCTION') {
        if (firstMovementIdx === -1) firstMovementIdx = i;
        lastMovementIdx = i;
      }
    }

    const breakLegs = legs.map((leg, idx) => {
      const lookup = resolveAssignmentCode(leg.code, {
        service,
        dayCode: params.dayCode,
        isHoliday: params.isHoliday,
        targetDate: params.targetDate,
        role: params.role,
        terminal: params.terminal,
        isFirstTrain: idx === firstMovementIdx,
        isLastTrain: idx === lastMovementIdx,
      });
      return lookup.train
        ? {
            code: leg.code,
            departTime: lookup.train.departTime,
            arriveTime: lookup.train.arriveTime,
          }
        : null;
    });

    const result = calculateLongestTrainBreak(breakLegs);
    const minutes = result ? result.minutes : null;
    dayBreakCache.set(cacheKey, minutes);
    return minutes;
  };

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
    let hasExcessiveWeekTotalHours = false;
    let longestBreakMinutes: number | null = null;
    let longestBreakDays: DayCode[] = [];
    let weeklyLegTotal = 0;
    let minDailyLegs: number | null = null;
    let maxDailyLegs: number | null = null;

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
      if (isTotalHoursExceedingLimit(duration)) {
        hasExcessiveWeekTotalHours = true;
      }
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

      const dayLegCount = getDayScheduledLegCount(row.assignment);
      if (dayLegCount > 0) {
        weeklyLegTotal += dayLegCount;
        minDailyLegs =
          minDailyLegs === null ? dayLegCount : Math.min(minDailyLegs, dayLegCount);
        maxDailyLegs =
          maxDailyLegs === null ? dayLegCount : Math.max(maxDailyLegs, dayLegCount);
      }

      const dayBreakMinutes = getDayLongestBreakMinutes(row.assignment, {
        dayCode: row.dayCode,
        isHoliday: Boolean(row.usesHolidayTimetable),
        targetDate: row.date,
        role: dateJob.role,
        terminal: dateJob.terminal,
      });
      if (dayBreakMinutes !== null && Number.isFinite(dayBreakMinutes)) {
        if (longestBreakMinutes === null || dayBreakMinutes > longestBreakMinutes) {
          longestBreakMinutes = dayBreakMinutes;
          longestBreakDays = [row.dayCode];
        } else if (dayBreakMinutes === longestBreakMinutes) {
          if (!longestBreakDays.includes(row.dayCode)) {
            longestBreakDays.push(row.dayCode);
          }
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

    const effectiveWorkedDays = getEffectiveWorkingDays(job);
    let workingDaysLabel = '—';
    if (effectiveWorkedDays.length > 0) {
      workingDaysLabel = formatDaysLabel(effectiveWorkedDays) || '—';
    } else {
      const labels = Array.from(
        new Set(job.regularSchedules.map((r) => r.daysLabel.trim()).filter(Boolean))
      );
      if (labels.length > 0) workingDaysLabel = labels.join(' ');
    }

    const isWeekdayOnly =
      effectiveWorkedDays.length > 0 &&
      !effectiveWorkedDays.includes('SAT') &&
      !effectiveWorkedDays.includes('SUN');

    const primaryOnDuty = getPrimaryOnDutyTime(job);
    const hasMissingRuleOnDuty = job.regularSchedules.some((r) => !hasValidDutyTime(r.onDuty));
    const hasNoSchedules = job.regularSchedules.length === 0 && job.holidaySchedules.length === 0;
    const hasIncompleteDutyTime =
      !usesFlagFallback &&
      (hasNoSchedules ||
        !hasValidDutyTime(primaryOnDuty) ||
        hasMissingRuleOnDuty ||
        hasMissingWeekDutyTime);
    const hasExcessiveTotalHours = !usesFlagFallback && hasExcessiveWeekTotalHours;
    const hasFewerThanFiveWorkingDays = hasFewerThanFiveWorkingDaysError(job, {
      usesFlagFallback,
    });

    const noNumericTotals = usesFlagFallback || usesDrillFallback;
    const effectiveLongestBreakMinutes = noNumericTotals ? null : longestBreakMinutes;
    const longestBreakDaysLabel =
      effectiveLongestBreakMinutes !== null && longestBreakDays.length > 0
        ? formatDaysLabel(longestBreakDays) || null
        : null;
    const scheduledLegCount =
      noNumericTotals || weeklyLegTotal <= 0 ? null : weeklyLegTotal;
    const scheduledLegsPerDayLabel =
      scheduledLegCount !== null && minDailyLegs !== null && maxDailyLegs !== null
        ? minDailyLegs === maxDailyLegs
          ? `${minDailyLegs}/day`
          : `${minDailyLegs}–${maxDailyLegs}/day`
        : null;

    return {
      job,
      isFlagman: isFlagmanJob,
      isExtra: isExtraCrewJob(job),
      usesFlagFallback,
      usesDrillFallback,
      division: job.division === 'newark' ? 'newark' : 'hoboken',
      workingDaysLabel,
      isWeekdayOnly,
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
      longestBreakMinutes: effectiveLongestBreakMinutes,
      longestBreakFormatted: formatDurationMinutes(effectiveLongestBreakMinutes),
      longestBreakDaysLabel,
      scheduledLegCount,
      scheduledLegsPerDayLabel,
      overtimeDaysCount: noNumericTotals ? 0 : overtimeDaysCount,
      workingHolidayDaysCount: noNumericTotals ? 0 : workingHolidayDaysCount,
      totalWorkedMinutes: !noNumericTotals && countedDays > 0 ? totalWorked : null,
      hasIncompleteDutyTime,
      hasExcessiveTotalHours,
      hasFewerThanFiveWorkingDays,
    };
  });
}

const JOB_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function sortJobWeeklyOvertimeRows(
  rows: JobWeeklyOvertimeRow[],
  direction: OvertimeSortDirection = 'desc',
  sortBy: OvertimeSortBy = 'overtime'
): JobWeeklyOvertimeRow[] {
  return [...rows].sort((a, b) => {
    if (sortBy === 'longestBreak') {
      const aBreakKnown = a.longestBreakMinutes !== null;
      const bBreakKnown = b.longestBreakMinutes !== null;
      if (aBreakKnown !== bBreakKnown) return aBreakKnown ? -1 : 1;

      if (aBreakKnown && bBreakKnown && a.longestBreakMinutes !== b.longestBreakMinutes) {
        return direction === 'desc'
          ? (b.longestBreakMinutes as number) - (a.longestBreakMinutes as number)
          : (a.longestBreakMinutes as number) - (b.longestBreakMinutes as number);
      }

      const aOtKnown = a.overtimeMinutes !== null;
      const bOtKnown = b.overtimeMinutes !== null;
      if (aOtKnown !== bOtKnown) return aOtKnown ? -1 : 1;
      if (aOtKnown && bOtKnown && a.overtimeMinutes !== b.overtimeMinutes) {
        return (b.overtimeMinutes as number) - (a.overtimeMinutes as number);
      }

      const aTotal = a.totalWorkedMinutes ?? -1;
      const bTotal = b.totalWorkedMinutes ?? -1;
      if (aTotal !== bTotal) {
        return bTotal - aTotal;
      }

      const symCmp = JOB_COLLATOR.compare(a.job.symbol, b.job.symbol);
      if (symCmp !== 0) return symCmp;
      return JOB_COLLATOR.compare(a.job.role, b.job.role);
    }

    if (sortBy === 'legs') {
      const aLegsKnown = a.scheduledLegCount !== null;
      const bLegsKnown = b.scheduledLegCount !== null;
      if (aLegsKnown !== bLegsKnown) return aLegsKnown ? -1 : 1;

      if (aLegsKnown && bLegsKnown && a.scheduledLegCount !== b.scheduledLegCount) {
        return direction === 'desc'
          ? (b.scheduledLegCount as number) - (a.scheduledLegCount as number)
          : (a.scheduledLegCount as number) - (b.scheduledLegCount as number);
      }

      const aOtKnown = a.overtimeMinutes !== null;
      const bOtKnown = b.overtimeMinutes !== null;
      if (aOtKnown !== bOtKnown) return aOtKnown ? -1 : 1;
      if (aOtKnown && bOtKnown && a.overtimeMinutes !== b.overtimeMinutes) {
        return (b.overtimeMinutes as number) - (a.overtimeMinutes as number);
      }

      const aTotal = a.totalWorkedMinutes ?? -1;
      const bTotal = b.totalWorkedMinutes ?? -1;
      if (aTotal !== bTotal) {
        return bTotal - aTotal;
      }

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
