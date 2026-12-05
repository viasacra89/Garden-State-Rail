import {
  ALL_DAYS,
  CrewJob,
  DayCode,
  DivisionId,
} from '../types/schedule';
import { OffDutyLookupFn } from '../hooks/useTimetableStore';
import { formatDaysLabel } from './crewboardParser';
import {
  calculateDurationMinutes,
  calculateWeeklyOvertimeMinutes,
  formatDurationMinutes,
  getPrimaryOnDutyTime,
  getWeekDates,
  hasValidDutyTime,
  resolveJobForDate,
} from './scheduleResolver';

export const OVERTIME_PAGE_SIZE = 25;

export interface JobWeeklyOvertimeRow {
  job: CrewJob;
  division: DivisionId;
  workingDaysLabel: string;
  onDuty: string;
  overtimeMinutes: number | null;
  overtimeFormatted: string;
  overtimeDaysCount: number;
  totalWorkedMinutes: number | null;
  hasIncompleteDutyTime: boolean;
}

export interface OvertimeViewState {
  search: string;
  divisionFilter: DivisionId | 'ALL';
  sortDirection: 'desc' | 'asc';
  page: number;
  lastSelectedJobId: string | null;
}

export const DEFAULT_OVERTIME_VIEW_STATE: OvertimeViewState = {
  search: '',
  divisionFilter: 'ALL',
  sortDirection: 'desc',
  page: 1,
  lastSelectedJobId: null,
};

export function computeJobWeeklyOvertimeRows(
  jobs: CrewJob[],
  todayIso: string,
  getOffDutyTime: OffDutyLookupFn,
  getJobForDate?: (job: CrewJob, isoDate: string) => CrewJob
): JobWeeklyOvertimeRow[] {
  const weekDates = getWeekDates(todayIso);

  return jobs.map((job) => {
    const dailyDurations: Array<number | null> = [];
    let overtimeDaysCount = 0;
    let totalWorked = 0;
    let countedDays = 0;
    let hasMissingWeekDutyTime = false;

    for (const d of weekDates) {
      const dateJob = getJobForDate ? getJobForDate(job, d) : job;
      const row = resolveJobForDate(dateJob, d, [], null);
      if (row.status === 'RELIEF' || row.status === 'UNSCHEDULED') {
        dailyDurations.push(null);
        continue;
      }
      const offDuty = getOffDutyTime(row.assignment, {
        dayCode: row.dayCode,
        isHoliday: row.status === 'HOLIDAY' || Boolean(row.holidayName),
        role: dateJob.role,
        targetDate: row.date,
        onDuty: row.onDuty,
        notes: dateJob.notes,
      });
      if (!hasValidDutyTime(row.onDuty) || !hasValidDutyTime(offDuty)) {
        hasMissingWeekDutyTime = true;
      }
      const duration = calculateDurationMinutes(row.onDuty, offDuty);
      dailyDurations.push(duration);
      if (duration !== null && Number.isFinite(duration)) {
        countedDays += 1;
        totalWorked += duration;
        if (duration > 480) {
          overtimeDaysCount += 1;
        }
      }
    }

    const overtimeMinutes = calculateWeeklyOvertimeMinutes(dailyDurations);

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
      hasNoSchedules ||
      !hasValidDutyTime(primaryOnDuty) ||
      hasMissingRuleOnDuty ||
      hasMissingWeekDutyTime;

    return {
      job,
      division: job.division === 'newark' ? 'newark' : 'hoboken',
      workingDaysLabel,
      onDuty: primaryOnDuty,
      overtimeMinutes,
      overtimeFormatted: formatDurationMinutes(overtimeMinutes),
      overtimeDaysCount,
      totalWorkedMinutes: countedDays > 0 ? totalWorked : null,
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
  direction: 'desc' | 'asc' = 'desc'
): JobWeeklyOvertimeRow[] {
  return [...rows].sort((a, b) => {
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
