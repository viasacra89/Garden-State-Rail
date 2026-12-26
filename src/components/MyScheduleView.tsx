import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flag,
  Save,
  Search,
} from 'lucide-react';
import {
  CrewJob,
  DayCode,
  DivisionId,
  TrainServiceType,
} from '../types/schedule';
import { OffDutyLookupFn, ResolvedTrainLookup } from '../hooks/useTimetableStore';
import {
  addDays,
  calculateDurationMinutes,
  calculateLongestTrainBreak,
  calculatePaidHoursMinutes,
  calculateTotalHours,
  calculateWeeklyOvertimeMinutes,
  CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE,
  CREW_BOARD_HOURS_ERROR_MESSAGE,
  CREW_BOARD_HOURS_ERROR_SHORT_LABEL,
  formatDecimalHours,
  formatDurationMinutes,
  formatHosType,
  formatReadableDate,
  getDayCodeFromDate,
  getHolidayNameForDate,
  getPendingEffectiveDateInfo,
  getUpcomingHolidays,
  getWeekDates,
  hasFewerThanFiveWorkingDaysError,
  hasValidDutyTime,
  HOLIDAY_OFF_MINUTES,
  INCOMPLETE_CREW_BOARD_MESSAGE,
  isTotalHoursExceedingLimit,
  parseAssignmentLegs,
  parseISODate,
  resolveJobForDate,
  toISODate,
} from '../utils/scheduleResolver';
import { isCrewJobFlagman } from '../utils/crewboardParser';
import { isoDateToUs } from '../utils/effectiveDate';
import { jobHasAnyWorkingDutyTime } from '../utils/overtimeCalculator';
import { DIRECTION_LABELS } from '../utils/timetableParser';
import { resolveTrainRailLine } from '../utils/railLineColors';
import { findJobsWorkingTrain } from '../utils/trainJobMatcher';
import { formatDisplayTime } from '../utils/timeFormat';
import { useTimeFormat } from '../contexts/TimeFormatContext';
import { TrainStopsPanel } from './TrainStopsPanel';

interface MyScheduleViewProps {
  allJobs: CrewJob[];
  myJob: CrewJob | null;
  pinnedMyJobId: string | null;
  resolveAssignmentCode: (
    rawCode: string,
    options?: {
      service?: TrainServiceType;
      dayCode?: DayCode;
      isHoliday?: boolean;
      targetDate?: string;
      role?: string;
      terminal?: string;
      isFirstTrain?: boolean;
      isLastTrain?: boolean;
    }
  ) => ResolvedTrainLookup;
  getOffDutyTime: OffDutyLookupFn;
  onSelectMyJob: (jobId: string, targetDivision?: DivisionId) => void;
  onTogglePinMyJob: (jobId: string) => void;
  onSelectJobDetail: (job: CrewJob) => void;
  onOpenImport: () => void;
  getJobForDate?: (job: CrewJob, isoDate: string) => CrewJob;
  externalDateTarget?: { date: string; seq: number } | null;
  isLoading?: boolean;
}

export const MyScheduleView: React.FC<MyScheduleViewProps> = React.memo(({
  allJobs,
  myJob,
  pinnedMyJobId,
  resolveAssignmentCode,
  getOffDutyTime,
  onSelectMyJob,
  onTogglePinMyJob,
  onSelectJobDetail,
  onOpenImport,
  getJobForDate,
  externalDateTarget,
  isLoading,
}) => {
  const { formatTime } = useTimeFormat();
  const todayStr = useMemo(() => toISODate(new Date()), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  const scheduleHeading = useMemo(() => {
    if (selectedDate === todayStr) return "Today's Schedule";
    const picked = parseISODate(selectedDate);
    const today = parseISODate(todayStr);
    const includeYear = picked.getFullYear() !== today.getFullYear();
    const label = picked.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      ...(includeYear ? { year: 'numeric' } : {}),
    });
    return `${label} Schedule`;
  }, [selectedDate, todayStr]);
  const [jobPickerOpen, setJobPickerOpen] = useState(false);
  const [jobQuery, setJobQuery] = useState('');
  const [dateCalendarOpen, setDateCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const dt = parseISODate(todayStr);
    return { year: dt.getFullYear(), month: dt.getMonth() };
  });
  const [expandedLegs, setExpandedLegs] = useState<Record<string, boolean>>({});
  const [regularScheduleOpen, setRegularScheduleOpen] = useState(false);
  const [holidayScheduleOpen, setHolidayScheduleOpen] = useState(false);

  React.useEffect(() => {
    if (!dateCalendarOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDateCalendarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dateCalendarOpen]);

  React.useEffect(() => {
    if (allJobs.length === 0 || !myJob) {
      setJobPickerOpen(false);
      setJobQuery('');
      setDateCalendarOpen(false);
      setExpandedLegs({});
      setRegularScheduleOpen(false);
      setHolidayScheduleOpen(false);
    }
  }, [allJobs.length, myJob]);

  React.useEffect(() => {
    setExpandedLegs({});
    setJobPickerOpen(false);
    setJobQuery('');
  }, [myJob?.id]);

  React.useEffect(() => {
    if (!externalDateTarget?.date) return;
    setSelectedDate(externalDateTarget.date);
    const dt = parseISODate(externalDateTarget.date);
    setCalendarMonth({ year: dt.getFullYear(), month: dt.getMonth() });
    setDateCalendarOpen(false);
  }, [externalDateTarget]);

  const filteredPickerJobs = useMemo(() => {
    const q = jobQuery.trim().toLowerCase();
    const normalizeCompact = (val: string) => val.toLowerCase().replace(/[()\-–—_/\s]+/g, '');
    const stripLeadingZeros = (val: string) => val.replace(/(^|[^0-9])0+(?=[0-9])/g, '$1');
    const normalizeFlexible = (val: string) => normalizeCompact(stripLeadingZeros(val));
    const matchesField = (
      targetCompact: string,
      targetFlex: string,
      queryCompact: string,
      queryFlex: string
    ) => {
      if (targetCompact.includes(queryCompact)) return true;
      if (queryCompact === queryFlex) return targetFlex.includes(queryFlex);
      return targetFlex === queryFlex;
    };

    const qCompact = normalizeCompact(q);
    const qFlex = normalizeFlexible(q);
    // Browse and search across the unified pooled Crew Board database (Hoboken + Newark).
    const pool = allJobs;
    if (!qCompact) return pool.slice(0, 40);

    const qTokens = q
      .replace(/[()]/g, ' ')
      .split(/\s+/)
      .map((t) => ({
        compact: normalizeCompact(t),
        flex: normalizeFlexible(t),
      }))
      .filter((t) => t.compact.length > 0);

    const matched: Array<{ job: CrewJob; rank: number }> = [];

    for (const j of pool) {
      const symCompact = normalizeCompact(j.symbol);
      const symFlex = normalizeFlexible(j.symbol);
      const roleCompact = normalizeCompact(j.role);
      const roleFlex = normalizeFlexible(j.role);
      const termCompact = normalizeCompact(j.terminal);
      const termFlex = normalizeFlexible(j.terminal);
      const symRoleCompact = `${symCompact}${roleCompact}`;
      const symRoleFlex = `${symFlex}${roleFlex}`;
      const isFlagman = isCrewJobFlagman(j);
      const flagmanCompact = isFlagman ? 'flagman flag cofl' : '';
      const flagmanFlex = isFlagman ? 'flagman flag cofl' : '';

      let isMatch =
        matchesField(symCompact, symFlex, qCompact, qFlex) ||
        matchesField(roleCompact, roleFlex, qCompact, qFlex) ||
        matchesField(termCompact, termFlex, qCompact, qFlex) ||
        matchesField(symRoleCompact, symRoleFlex, qCompact, qFlex) ||
        (isFlagman &&
          (matchesField('flagman', 'flagman', qCompact, qFlex) ||
            matchesField('cofl', 'cofl', qCompact, qFlex)));

      if (!isMatch) {
        isMatch = j.regularSchedules.some((r) => {
          const assignCompact = normalizeCompact(r.assignment);
          const assignFlex = normalizeFlexible(r.assignment);
          const onDuty24 = formatDisplayTime(r.onDuty, '24h');
          const dutyCompact = normalizeCompact(r.onDuty);
          const dutyFlex = normalizeFlexible(r.onDuty);
          const duty24Compact = normalizeCompact(onDuty24);
          const duty24Flex = normalizeFlexible(onDuty24);
          const hosCompact = normalizeCompact(formatHosType(r.hos, j.fraHosType));
          return (
            r.assignment.toLowerCase().includes(q) ||
            matchesField(assignCompact, assignFlex, qCompact, qFlex) ||
            r.onDuty.toLowerCase().includes(q) ||
            onDuty24.toLowerCase().includes(q) ||
            matchesField(dutyCompact, dutyFlex, qCompact, qFlex) ||
            matchesField(duty24Compact, duty24Flex, qCompact, qFlex) ||
            (hosCompact.length > 0 && hosCompact === qCompact)
          );
        });
      }

      if (!isMatch) {
        isMatch = j.holidaySchedules.some((h) => {
          const assignCompact = normalizeCompact(h.assignment);
          const assignFlex = normalizeFlexible(h.assignment);
          const holCompact = normalizeCompact(h.holiday);
          const holFlex = normalizeFlexible(h.holiday);
          return (
            matchesField(assignCompact, assignFlex, qCompact, qFlex) ||
            matchesField(holCompact, holFlex, qCompact, qFlex)
          );
        });
      }

      if (!isMatch && qTokens.length > 1) {
        const combinedCompact = [
          symCompact,
          roleCompact,
          flagmanCompact,
          termCompact,
          ...j.regularSchedules.map(
            (r) =>
              `${normalizeCompact(r.onDuty)} ${normalizeCompact(formatDisplayTime(r.onDuty, '24h'))} ${normalizeCompact(r.assignment)} ${normalizeCompact(formatHosType(r.hos, j.fraHosType))}`
          ),
          ...j.holidaySchedules.map(
            (h) => `${normalizeCompact(h.holiday)} ${normalizeCompact(h.assignment)}`
          ),
        ].join(' ');

        const combinedFlex = [
          symFlex,
          roleFlex,
          flagmanFlex,
          termFlex,
          ...j.regularSchedules.map(
            (r) =>
              `${normalizeFlexible(r.onDuty)} ${normalizeFlexible(formatDisplayTime(r.onDuty, '24h'))} ${normalizeFlexible(r.assignment)} ${normalizeFlexible(formatHosType(r.hos, j.fraHosType))}`
          ),
          ...j.holidaySchedules.map(
            (h) => `${normalizeFlexible(h.holiday)} ${normalizeFlexible(h.assignment)}`
          ),
        ].join(' ');

        const flexTokenSet = new Set(combinedFlex.split(/\s+/).filter(Boolean));
        isMatch = qTokens.every(
          (tok) =>
            combinedCompact.includes(tok.compact) ||
            (tok.compact === tok.flex
              ? combinedFlex.includes(tok.flex)
              : flexTokenSet.has(tok.flex))
        );
      }

      if (!isMatch) continue;

      const isExactSymbol =
        symCompact === qCompact ||
        symFlex === qFlex ||
        symRoleCompact === qCompact ||
        symRoleFlex === qFlex;
      const isSymbolPrefix =
        symCompact.startsWith(qCompact) ||
        (qCompact === qFlex && symFlex.startsWith(qFlex));
      const isSymbolContains =
        matchesField(symCompact, symFlex, qCompact, qFlex) ||
        matchesField(symRoleCompact, symRoleFlex, qCompact, qFlex);
      const isFlagQueryMatch =
        isFlagman &&
        (qCompact === 'flagman' ||
          qCompact === 'flag' ||
          qCompact === 'cofl' ||
          qCompact === 'coflag' ||
          qCompact === 'coflagman' ||
          (qTokens.length > 1 &&
            qTokens.some(
              (t) => t.compact === 'flagman' || t.compact === 'flag' || t.compact === 'cofl'
            )));
      const rank = isExactSymbol
        ? 0
        : isSymbolPrefix
          ? 1
          : isFlagQueryMatch
            ? 2
            : isSymbolContains
              ? 3
              : 4;

      matched.push({ job: j, rank });
    }

    matched.sort((a, b) => a.rank - b.rank);
    return matched.slice(0, 200).map((m) => m.job);
  }, [allJobs, jobQuery]);

  const effectiveMyJob = useMemo(() => {
    if (!myJob) return null;
    return getJobForDate ? getJobForDate(myJob, selectedDate) : myJob;
  }, [myJob, selectedDate, getJobForDate]);

  const resolvedToday = useMemo(() => {
    if (!effectiveMyJob) return null;
    return resolveJobForDate(effectiveMyJob, selectedDate, [], null);
  }, [effectiveMyJob, selectedDate]);

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  const weekRows = useMemo(() => {
    if (!myJob) return [];
    return weekDates.map((d) => {
      const dateJob = getJobForDate ? getJobForDate(myJob, d) : myJob;
      return resolveJobForDate(dateJob, d, [], null);
    });
  }, [myJob, weekDates, getJobForDate]);

  const weekRowSummaries = useMemo(() => {
    if (!myJob) return [];
    return weekRows.map((row) => {
      const dateJob = getJobForDate ? getJobForDate(myJob, row.date) : myJob;
      const isRowFlagman = isCrewJobFlagman(dateJob);
      const usesRowFlagFallback =
        isRowFlagman && !jobHasAnyWorkingDutyTime(dateJob, getOffDutyTime, row.date);
      if (row.status === 'HOLIDAY_OFF') {
        return {
          row,
          offDuty: 'Holiday',
          durationMinutes: HOLIDAY_OFF_MINUTES,
          totalHours: formatDurationMinutes(HOLIDAY_OFF_MINUTES),
          isIncomplete: false,
          isExcessiveHours: false,
          isWorkingHoliday: false,
          isFlagman: isRowFlagman,
          usesFlagFallback: usesRowFlagFallback,
          hasWorkingDutyTime: false,
        };
      }
      const isOff = row.status === 'RELIEF' || row.status === 'UNSCHEDULED';
      const isWorkingHoliday =
        !isOff && (row.status === 'HOLIDAY' || Boolean(row.holidayName));
      const offDuty = isOff
        ? '—'
        : usesRowFlagFallback
          ? 'Flag'
          : getOffDutyTime(row.assignment, {
              dayCode: row.dayCode,
              isHoliday: Boolean(row.usesHolidayTimetable),
              role: dateJob.role,
              terminal: dateJob.terminal,
              targetDate: row.date,
              onDuty: row.onDuty,
              notes: dateJob.notes,
            });
      const isRowDrill = !isOff && !usesRowFlagFallback && offDuty === 'Drill';
      const isIncomplete =
        !isOff &&
        !usesRowFlagFallback &&
        (!hasValidDutyTime(row.onDuty) || (!isRowDrill && !hasValidDutyTime(offDuty)));
      const durationMinutes =
        isOff || usesRowFlagFallback || isRowDrill
          ? null
          : calculateDurationMinutes(row.onDuty, offDuty);
      const isExcessiveHours =
        !isOff &&
        !usesRowFlagFallback &&
        !isRowDrill &&
        isTotalHoursExceedingLimit(durationMinutes);
      const totalHours = isRowDrill ? 'Drill' : formatDurationMinutes(durationMinutes);
      const hasWorkingDutyTime =
        !isOff && (hasValidDutyTime(offDuty) || durationMinutes !== null);
      return {
        row,
        offDuty,
        durationMinutes,
        totalHours,
        isIncomplete,
        isExcessiveHours,
        isWorkingHoliday,
        isFlagman: isRowFlagman,
        usesFlagFallback: usesRowFlagFallback,
        hasWorkingDutyTime,
      };
    });
  }, [weekRows, myJob, getJobForDate, getOffDutyTime]);

  const isMyJobFlagman = useMemo(
    () => Boolean(isCrewJobFlagman(myJob) || weekRowSummaries.some((item) => item.isFlagman)),
    [myJob, weekRowSummaries]
  );

  const useMyJobFlagFallback = useMemo(
    () =>
      isMyJobFlagman &&
      !jobHasAnyWorkingDutyTime(myJob, getOffDutyTime, selectedDate) &&
      weekRowSummaries.every(
        (item) =>
          item.row.status === 'RELIEF' ||
          item.row.status === 'UNSCHEDULED' ||
          item.row.status === 'HOLIDAY_OFF' ||
          item.usesFlagFallback
      ),
    [isMyJobFlagman, myJob, getOffDutyTime, selectedDate, weekRowSummaries]
  );

  const hasDrillDayInWeek = useMemo(
    () =>
      !useMyJobFlagFallback &&
      weekRowSummaries.some(
        (item) =>
          item.row.status !== 'RELIEF' &&
          item.row.status !== 'UNSCHEDULED' &&
          item.row.status !== 'HOLIDAY_OFF' &&
          !item.usesFlagFallback &&
          item.offDuty === 'Drill'
      ),
    [useMyJobFlagFallback, weekRowSummaries]
  );

  const weeklyOvertimeHours = useMemo(() => {
    if (useMyJobFlagFallback) return 'Flag';
    if (hasDrillDayInWeek) return 'Drill';
    let hasAnyWorkingDay = false;
    let hasHolidayOff = false;
    const inputs = weekRowSummaries.map((item) => {
      if (item.row.status === 'HOLIDAY_OFF') {
        hasHolidayOff = true;
        return null;
      }
      if (item.row.status === 'RELIEF' || item.row.status === 'UNSCHEDULED') {
        return null;
      }
      hasAnyWorkingDay = true;
      return {
        durationMinutes: item.durationMinutes,
        isHoliday: item.isWorkingHoliday,
        isWorking: true,
      };
    });
    const computedOt = calculateWeeklyOvertimeMinutes(inputs);
    const overtimeMinutes =
      computedOt !== null ? computedOt : !hasAnyWorkingDay && hasHolidayOff ? 0 : null;
    return formatDurationMinutes(overtimeMinutes);
  }, [useMyJobFlagFallback, hasDrillDayInWeek, weekRowSummaries]);

  const hasWorkingHolidayInWeek = useMemo(
    () => !useMyJobFlagFallback && weekRowSummaries.some((item) => item.isWorkingHoliday),
    [useMyJobFlagFallback, weekRowSummaries]
  );

  const weeklyPaidTotalMinutes = useMemo(() => {
    if (useMyJobFlagFallback || hasDrillDayInWeek) return null;
    let total = 0;
    let countedDays = 0;
    for (const item of weekRowSummaries) {
      if (item.row.status === 'RELIEF' || item.row.status === 'UNSCHEDULED') {
        continue;
      }
      const dayPaid =
        item.row.status === 'HOLIDAY_OFF'
          ? calculatePaidHoursMinutes(HOLIDAY_OFF_MINUTES, { isHoliday: true, isWorking: false })
          : calculatePaidHoursMinutes(item.durationMinutes, {
              isHoliday: item.isWorkingHoliday,
              isWorking: true,
            });
      if (dayPaid !== null) {
        total += dayPaid;
        countedDays += 1;
      }
    }
    return countedDays > 0 ? total : null;
  }, [useMyJobFlagFallback, hasDrillDayInWeek, weekRowSummaries]);

  const weeklyPaidHours = useMemo(
    () =>
      useMyJobFlagFallback
        ? 'Flag'
        : hasDrillDayInWeek
          ? 'Drill'
          : formatDurationMinutes(weeklyPaidTotalMinutes),
    [useMyJobFlagFallback, hasDrillDayInWeek, weeklyPaidTotalMinutes]
  );

  const weeklyPaidDecimalHours = useMemo(
    () =>
      useMyJobFlagFallback || hasDrillDayInWeek ? null : formatDecimalHours(weeklyPaidTotalMinutes),
    [useMyJobFlagFallback, hasDrillDayInWeek, weeklyPaidTotalMinutes]
  );

  const upcomingHolidays = useMemo(() => getUpcomingHolidays(todayStr, 13), [todayStr]);

  const isEffectiveFlagman = useMemo(
    () => isCrewJobFlagman(effectiveMyJob ?? myJob),
    [effectiveMyJob, myJob]
  );

  const useEffectiveFlagFallback = useMemo(
    () =>
      isEffectiveFlagman &&
      !jobHasAnyWorkingDutyTime(effectiveMyJob ?? myJob, getOffDutyTime, selectedDate),
    [isEffectiveFlagman, effectiveMyJob, myJob, getOffDutyTime, selectedDate]
  );

  const legs = useMemo(() => {
    if (!resolvedToday || useEffectiveFlagFallback) return [];
    if (
      resolvedToday.status === 'RELIEF' ||
      resolvedToday.status === 'UNSCHEDULED' ||
      resolvedToday.status === 'HOLIDAY_OFF'
    ) {
      return [];
    }
    return parseAssignmentLegs(resolvedToday.assignment);
  }, [resolvedToday, useEffectiveFlagFallback]);

  const activeServiceType: TrainServiceType = useMemo(() => {
    if (!resolvedToday) return 'WEEKDAY';
    const isWeekendOrHoliday =
      resolvedToday.dayCode === 'SAT' ||
      resolvedToday.dayCode === 'SUN' ||
      Boolean(resolvedToday.usesHolidayTimetable);
    return isWeekendOrHoliday ? 'WEEKEND_HOLIDAY' : 'WEEKDAY';
  }, [resolvedToday]);

  const resolvedLegs = useMemo(() => {
    if (!resolvedToday || !myJob || useEffectiveFlagFallback) return [];
    const activeJobForToday = effectiveMyJob ?? myJob;
    const movementIndices: number[] = [];
    legs.forEach((leg, idx) => {
      if (leg.kind !== 'REPORT' && leg.kind !== 'INSTRUCTION') {
        movementIndices.push(idx);
      }
    });
    const firstMovementIdx = movementIndices[0] ?? -1;
    const lastMovementIdx = movementIndices[movementIndices.length - 1] ?? -1;

    return legs.map((leg, idx) => {
      const lookup = resolveAssignmentCode(leg.code, {
        service: activeServiceType,
        dayCode: resolvedToday.dayCode,
        isHoliday: Boolean(resolvedToday.usesHolidayTimetable),
        targetDate: resolvedToday.date,
        role: activeJobForToday.role,
        terminal: activeJobForToday.terminal,
        isFirstTrain: idx === firstMovementIdx,
        isLastTrain: idx === lastMovementIdx,
      });
      const targetCode = lookup.train?.trainNumber || lookup.yardMove?.moveCode || leg.code;
      const otherCrewCount = findJobsWorkingTrain(allJobs, targetCode, {
        excludeJobId: myJob.id,
        activeDayCode: resolvedToday.dayCode,
        activeHolidayName: resolvedToday.holidayName,
      }).length;
      return { leg, lookup, otherCrewCount };
    });
  }, [
    legs,
    resolvedToday,
    myJob,
    effectiveMyJob,
    useEffectiveFlagFallback,
    allJobs,
    activeServiceType,
    resolveAssignmentCode,
  ]);

  const longestTrainBreak = useMemo(() => {
    if (
      !resolvedToday ||
      useEffectiveFlagFallback ||
      resolvedLegs.length < 2 ||
      resolvedLegs[0]?.leg.kind === 'INSTRUCTION'
    ) {
      return null;
    }
    return calculateLongestTrainBreak(
      resolvedLegs.map(({ leg, lookup }) =>
        lookup.train
          ? {
              code: leg.code,
              departTime: lookup.train.departTime,
              arriveTime: lookup.train.arriveTime,
            }
          : null
      )
    );
  }, [resolvedToday, useEffectiveFlagFallback, resolvedLegs]);

  const toggleLegExpand = (legKey: string) => {
    setExpandedLegs((prev) => ({ ...prev, [legKey]: !prev[legKey] }));
  };

  const allExpanded = useMemo(() => {
    if (!myJob || !resolvedToday || resolvedLegs.length === 0) return false;
    return resolvedLegs.every((_, i) => Boolean(expandedLegs[`${myJob.id}__${resolvedToday.date}__${i}`]));
  }, [myJob, resolvedToday, resolvedLegs, expandedLegs]);

  const toggleExpandAllLegs = () => {
    if (!myJob || !resolvedToday) return;
    const target = !allExpanded;
    setExpandedLegs((prev) => {
      const next = { ...prev };
      resolvedLegs.forEach((_, i) => {
        next[`${myJob.id}__${resolvedToday.date}__${i}`] = target;
      });
      return next;
    });
  };

  const resolvedOffDuty = useMemo(() => {
    if (!resolvedToday || !myJob) return '—';
    if (resolvedToday.status === 'HOLIDAY_OFF') return 'Holiday';
    if (resolvedToday.status === 'RELIEF' || resolvedToday.status === 'UNSCHEDULED') return '—';
    if (useEffectiveFlagFallback) return 'Flag';
    const activeJobForToday = effectiveMyJob ?? myJob;
    return getOffDutyTime(resolvedToday.assignment, {
      service: activeServiceType,
      dayCode: resolvedToday.dayCode,
      isHoliday: Boolean(resolvedToday.usesHolidayTimetable),
      role: activeJobForToday.role,
      terminal: activeJobForToday.terminal,
      targetDate: resolvedToday.date,
      onDuty: resolvedToday.onDuty,
      notes: activeJobForToday.notes,
    });
  }, [
    resolvedToday,
    myJob,
    effectiveMyJob,
    useEffectiveFlagFallback,
    activeServiceType,
    getOffDutyTime,
  ]);

  const resolvedTotalMinutes = useMemo(() => {
    if (!resolvedToday) return null;
    if (resolvedToday.status === 'HOLIDAY_OFF') return HOLIDAY_OFF_MINUTES;
    if (resolvedToday.status === 'RELIEF' || resolvedToday.status === 'UNSCHEDULED') return null;
    if (useEffectiveFlagFallback) return null;
    return calculateDurationMinutes(resolvedToday.onDuty, resolvedOffDuty);
  }, [resolvedToday, resolvedOffDuty, useEffectiveFlagFallback]);

  const isDailyDrill =
    !useEffectiveFlagFallback &&
    Boolean(resolvedToday) &&
    resolvedToday!.status !== 'RELIEF' &&
    resolvedToday!.status !== 'UNSCHEDULED' &&
    resolvedToday!.status !== 'HOLIDAY_OFF' &&
    resolvedOffDuty === 'Drill';

  const resolvedTotalHours = useMemo(
    () => (isDailyDrill ? 'Drill' : formatDurationMinutes(resolvedTotalMinutes)),
    [isDailyDrill, resolvedTotalMinutes]
  );

  const resolvedTotalDecimalHours = useMemo(
    () => formatDecimalHours(resolvedTotalMinutes),
    [resolvedTotalMinutes]
  );

  const resolvedPaidMinutes = useMemo(() => {
    if (!resolvedToday) return null;
    if (resolvedToday.status === 'RELIEF' || resolvedToday.status === 'UNSCHEDULED') return null;
    if (resolvedToday.status === 'HOLIDAY_OFF') {
      return calculatePaidHoursMinutes(HOLIDAY_OFF_MINUTES, { isHoliday: true, isWorking: false });
    }
    if (useEffectiveFlagFallback) return null;
    const isWorkingHoliday =
      resolvedToday.status === 'HOLIDAY' || Boolean(resolvedToday.holidayName);
    return calculatePaidHoursMinutes(resolvedTotalMinutes, {
      isHoliday: isWorkingHoliday,
      isWorking: true,
    });
  }, [resolvedToday, resolvedTotalMinutes, useEffectiveFlagFallback]);

  const isDailyWorkingFlagman =
    useEffectiveFlagFallback &&
    Boolean(resolvedToday) &&
    resolvedToday!.status !== 'RELIEF' &&
    resolvedToday!.status !== 'UNSCHEDULED' &&
    resolvedToday!.status !== 'HOLIDAY_OFF';

  const resolvedPaidHours = useMemo(
    () => (isDailyWorkingFlagman ? 'Flag' : formatDurationMinutes(resolvedPaidMinutes)),
    [isDailyWorkingFlagman, resolvedPaidMinutes]
  );

  const resolvedPaidDecimalHours = useMemo(
    () => (isDailyWorkingFlagman ? null : formatDecimalHours(resolvedPaidMinutes)),
    [isDailyWorkingFlagman, resolvedPaidMinutes]
  );

  const isPinnedMyJob = Boolean(myJob && pinnedMyJobId === myJob.id);

  const activeJobDivisionLabel = myJob
    ? myJob.division === 'newark'
      ? 'Newark'
      : 'Hoboken'
    : null;

  const divisionBanner = (
    <div
      aria-live="polite"
      className="flex h-10 items-center justify-center"
    >
      {activeJobDivisionLabel ? (
        <span className="text-sm font-semibold tracking-wide text-slate-700 dark:text-slate-300">
          {activeJobDivisionLabel}
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="invisible select-none text-sm font-semibold tracking-wide"
        >
          &nbsp;
        </span>
      )}
    </div>
  );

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

  const selectedHolidayName = useMemo(
    () => getHolidayNameForDate(selectedDate),
    [selectedDate]
  );

  const dateControlBar = (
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
          onClick={() => {
            setSelectedDate(todayStr);
            setDateCalendarOpen(false);
          }}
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
            onClick={() => {
              setSelectedDate(addDays(selectedDate, -1));
              setDateCalendarOpen(false);
            }}
            aria-label="Previous day"
            className="flex h-full w-8 items-center justify-center rounded-l-md text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 sm:w-9"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setJobPickerOpen(false);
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
            aria-label={`Select schedule date (${formattedSelectedDate})`}
            className="flex h-full min-w-0 cursor-pointer items-center justify-center border-x border-slate-200 px-2 font-mono text-xs font-medium tabular-nums text-slate-900 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600 dark:border-slate-800 dark:text-slate-100 dark:hover:bg-slate-800 sm:px-3"
          >
            {formattedSelectedDate}
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedDate(addDays(selectedDate, 1));
              setDateCalendarOpen(false);
            }}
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
                aria-label="Choose schedule date"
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
                      onClick={() => {
                        setSelectedDate(cell.iso);
                        setDateCalendarOpen(false);
                      }}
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
                  onClick={() => {
                    setSelectedDate(todayStr);
                    setDateCalendarOpen(false);
                  }}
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
  );

  if (!myJob || !resolvedToday) {
    if (isLoading && allJobs.length === 0) {
      return (
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
              Loading Crew Board...
            </p>
          </section>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div>
          {/* Control Bar preserved with interactive job search dropdown */}
          <div className="no-print flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setDateCalendarOpen(false);
                  setJobPickerOpen((o) => !o);
                }}
                className="flex min-h-[44px] max-w-full items-center gap-3 rounded-md border border-slate-300 bg-white px-3.5 text-left text-sm font-medium text-slate-500 transition-colors hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:border-slate-600 sm:h-10 sm:min-h-0"
              >
                <span className="text-slate-400 dark:text-slate-500">
                  No Job Loaded
                </span>
                <Search className="ml-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
              </button>

              {jobPickerOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setJobPickerOpen(false)} />
                  <div className="absolute left-0 top-12 z-30 w-[calc(100vw-2.5rem)] max-w-sm rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900 sm:w-96 sm:max-w-none">
                    <div className="border-b border-slate-200 p-2.5 dark:border-slate-800">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-slate-400 sm:top-2.5" />
                        <input
                          type="text"
                          autoFocus
                          value={jobQuery}
                          onChange={(e) => setJobQuery(e.target.value)}
                          placeholder="Search symbol DO-01, role CO, Flagman, train 6612..."
                          className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-base text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:py-1.5 sm:text-sm"
                        />
                      </div>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredPickerJobs.length === 0 ? (
                        <div className="p-4 text-center">
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {allJobs.length === 0
                              ? 'No Crew Board sources loaded.'
                              : 'No matching jobs found.'}
                          </p>
                          {allJobs.length === 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setJobPickerOpen(false);
                                onOpenImport();
                              }}
                              className="mt-2.5 inline-flex h-8 items-center rounded-md bg-blue-700 px-3 text-xs font-medium text-white hover:bg-blue-800"
                            >
                              Go to Config
                            </button>
                          )}
                        </div>
                      ) : (
                        filteredPickerJobs.map((j) => {
                          const jobDiv: DivisionId = j.division === 'newark' ? 'newark' : 'hoboken';
                          const pickerPending = getPendingEffectiveDateInfo(j, todayStr);
                          return (
                            <button
                              key={j.id}
                              type="button"
                              onClick={() => {
                                onSelectMyJob(j.id, jobDiv);
                                setJobPickerOpen(false);
                                setJobQuery('');
                              }}
                              className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm leading-snug">
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    {j.symbol}
                                  </span>
                                  <span className="text-slate-400">·</span>
                                  <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                                    {j.role}
                                    {isCrewJobFlagman(j) && (
                                      <Flag
                                        className="h-3.5 w-3.5 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400"
                                        aria-label="Flagman"
                                      />
                                    )}
                                  </span>
                                  <span className="text-slate-400">·</span>
                                  <span className="truncate text-slate-600 dark:text-slate-400">
                                    {j.terminal}
                                  </span>
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    {jobDiv === 'newark' ? 'Newark' : 'Hoboken'}
                                  </span>
                                  {pickerPending.isPending && (
                                    <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/60 dark:text-amber-300">
                                      <AlertTriangle className="h-3 w-3 shrink-0" />
                                      {pickerPending.shortLabel}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1 truncate text-xs tabular-nums text-slate-500 dark:text-slate-400">
                                  {formatTime(j.regularSchedules[0]?.onDuty) || '—'} · {j.regularSchedules[0]?.assignment || 'No assignment'}
                                </div>
                              </div>
                              <span className="shrink-0 text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                                {formatHosType(j.regularSchedules[0]?.hos, j.fraHosType)}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              disabled
              title="Load a Crew Board source to save a job"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-400 opacity-60 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-500 sm:h-10 sm:min-h-0"
            >
              <Save className="h-4 w-4" />
              Save Job
            </button>
          </div>

          {dateControlBar}
        </div>

        {divisionBanner}

        {/* Selected Day Schedule Shell Preserved */}
        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-6 py-3.5 text-center dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {scheduleHeading}
            </h2>
          </div>

          <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 dark:border-slate-800 md:flex-row md:items-start md:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>No Crew Board Source Loaded</span>
              </div>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h3 className="font-mono text-2xl font-bold tracking-tight text-slate-400 dark:text-slate-500 sm:text-3xl">
                  —
                </h3>
                <span className="text-base font-medium text-slate-600 dark:text-slate-300">
                  {formatReadableDate(selectedDate)}
                </span>
                {selectedHolidayName && (
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-700 dark:text-amber-400">
                    <CalendarClock className="h-4 w-4 shrink-0" />
                    Holiday ({selectedHolidayName})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-y divide-slate-200 border-b border-slate-200 dark:divide-slate-800 dark:border-slate-800 md:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
            <div className="px-4 py-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                On Duty / Off Duty
              </div>
              <div className="mt-1 space-y-0.5">
                <div className="flex items-baseline gap-1.5">
                  <span className="w-7 shrink-0 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    On
                  </span>
                  <span className="whitespace-nowrap font-mono text-base font-semibold tabular-nums text-slate-400 dark:text-slate-500 xl:text-lg">
                    —
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="w-7 shrink-0 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    Off
                  </span>
                  <span className="whitespace-nowrap font-mono text-base font-semibold tabular-nums text-slate-400 dark:text-slate-500 xl:text-lg">
                    —
                  </span>
                </div>
              </div>
            </div>
            <div className="px-4 py-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Longest Break
              </div>
              <div className="mt-1 whitespace-nowrap font-mono text-xl font-semibold tabular-nums text-slate-400 dark:text-slate-500 xl:text-2xl">
                —
              </div>
            </div>
            <div className="px-4 py-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Hours
              </div>
              <div className="mt-1 whitespace-nowrap font-mono text-xl font-semibold tabular-nums text-slate-400 dark:text-slate-500 xl:text-2xl">
                —
              </div>
            </div>
            <div className="px-4 py-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Paid Hours{' '}
                <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                  (Normalized)
                </span>
              </div>
              <div className="mt-1 whitespace-nowrap font-mono text-xl font-semibold tabular-nums text-slate-400 dark:text-slate-500 xl:text-2xl">
                —
              </div>
            </div>
            <div className="px-4 py-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">HOS Type</div>
              <div className="mt-1 whitespace-nowrap font-mono text-xl font-semibold tabular-nums text-slate-400 dark:text-slate-500 xl:text-2xl">
                —
              </div>
            </div>
            <div className="px-4 py-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Relief Days
              </div>
              <div className="mt-1 font-mono text-base font-medium text-slate-400 dark:text-slate-500">
                —
              </div>
            </div>
          </div>

          <div className="px-6 py-5">
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
              Daily Assignment
            </h3>
            <div className="mt-2 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Upload a Crew Board PDF or Word file in Config to populate jobs and daily
                assignments.
              </p>
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex h-9 shrink-0 items-center rounded-md bg-blue-700 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                Go to Config
              </button>
            </div>
          </div>
        </section>
        </div>

        {/* 7-Day Weekly Schedule Grid Preserved */}
        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-6 py-3.5 text-center dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Weekly Schedule
            </h2>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  No Job Loaded
                </h3>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Paid Hours{' '}
                  <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                    (Normalized)
                  </span>
                  :{' '}
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                    —
                  </span>
                </span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Overtime:{' '}
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                    —
                  </span>
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Week of {formatReadableDate(weekDates[0])} through{' '}
                {formatReadableDate(weekDates[6])}
              </p>
            </div>
            <div className="no-print flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedDate(addDays(selectedDate, -7))}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev Week
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(addDays(selectedDate, 7))}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Next Week
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-6 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Day</th>
                  <th className="px-4 py-2.5">On Duty</th>
                  <th className="px-4 py-2.5">Off Duty</th>
                  <th className="px-4 py-2.5">Total Hours</th>
                  <th className="px-4 py-2.5">HOS</th>
                  <th className="px-4 py-2.5">Assignment</th>
                  <th className="px-6 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {weekDates.map((d) => {
                  const isSelected = d === selectedDate;
                  const isToday = d === todayStr;
                  const rowHoliday = getHolidayNameForDate(d);
                  return (
                    <tr
                      key={d}
                      onClick={() => setSelectedDate(d)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="whitespace-nowrap px-6 py-3 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                        {d}
                        {isToday && (
                          <span className="ml-2 font-sans text-xs font-semibold text-blue-700 dark:text-blue-400">
                            Today
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {getDayCodeFromDate(d)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-sm text-slate-400">
                        —
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-sm text-slate-400">
                        —
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-sm text-slate-400">
                        —
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-400">
                        —
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-400">—</td>
                      <td className="whitespace-nowrap px-6 py-3 text-xs">
                        {rowHoliday ? (
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            Holiday · {rowHoliday}
                          </span>
                        ) : (
                          <span className="text-slate-400">No source</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Regular & Holiday Schedule Cards Preserved with Full Interactive Accordions */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setRegularScheduleOpen((open) => !open)}
              aria-expanded={regularScheduleOpen}
              className={`flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                regularScheduleOpen
                  ? 'rounded-t-lg border-b border-slate-200 dark:border-slate-800'
                  : 'rounded-lg'
              }`}
            >
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Regular Schedule
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Relief Days: <span className="font-mono font-medium">—</span>
                </p>
              </div>
              {regularScheduleOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
              )}
            </button>
            {regularScheduleOpen && (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="px-6 py-2">On Duty</th>
                      <th className="px-4 py-2">Off Duty</th>
                      <th className="px-4 py-2">Total Hours</th>
                      <th className="px-4 py-2">Days</th>
                      <th className="px-3 py-2">HOS</th>
                      <th className="px-4 py-2">Assignment</th>
                    </tr>
                  </thead>
                </table>
                <div className="px-6 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No Crew Board source loaded.
                </div>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setHolidayScheduleOpen((open) => !open)}
              aria-expanded={holidayScheduleOpen}
              className={`flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                holidayScheduleOpen
                  ? 'rounded-t-lg border-b border-slate-200 dark:border-slate-800'
                  : 'rounded-lg'
              }`}
            >
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Holiday Schedule
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Working Holidays: <span className="font-mono font-medium">—</span>
                </p>
              </div>
              {holidayScheduleOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
              )}
            </button>
            {holidayScheduleOpen && (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                        <th className="px-6 py-2">Holiday</th>
                        <th className="px-4 py-2">On Duty</th>
                        <th className="px-4 py-2">Off Duty</th>
                        <th className="px-4 py-2">Total Hours</th>
                        <th className="px-3 py-2">HOS</th>
                        <th className="px-4 py-2">Assignment</th>
                      </tr>
                    </thead>
                  </table>
                  <div className="px-6 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No Crew Board source loaded.
                  </div>
                </div>
                {upcomingHolidays.length > 0 && (
                  <div className="no-print border-t border-slate-100 px-6 py-3 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                      <span className="font-medium text-slate-500 dark:text-slate-400">
                        Jump to:
                      </span>
                      {upcomingHolidays.map((uh) => (
                        <button
                          key={uh.date}
                          type="button"
                          onClick={() => setSelectedDate(uh.date)}
                          className="text-blue-700 underline-offset-2 hover:underline dark:text-blue-400"
                        >
                          {uh.name} ({uh.date.slice(5)})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    );
  }

  const activeJob = effectiveMyJob ?? myJob;
  const useActiveFlagFallback = useEffectiveFlagFallback;
  const workingHolidayNames = Array.from(
    new Set(activeJob.holidaySchedules.map((h) => h.holiday).filter(Boolean))
  );
  const workingHolidaySet = new Set(workingHolidayNames.map((name) => name.toLowerCase()));
  const upcomingWorkingHolidays = upcomingHolidays.filter((uh) =>
    workingHolidaySet.has(uh.name.toLowerCase())
  );

  const regularScheduleRows = activeJob.regularSchedules.map((r) => {
    const rowOffDuty = useActiveFlagFallback
      ? 'Flag'
      : getOffDutyTime(r.assignment, {
          days: r.days,
          role: activeJob.role,
          terminal: activeJob.terminal,
          targetDate: selectedDate,
          onDuty: r.onDuty,
          notes: activeJob.notes,
        });
    const isDrill = !useActiveFlagFallback && rowOffDuty === 'Drill';
    const isIncomplete =
      !useActiveFlagFallback &&
      (!hasValidDutyTime(r.onDuty) || (!isDrill && !hasValidDutyTime(rowOffDuty)));
    const rowDurationMinutes =
      useActiveFlagFallback || isDrill ? null : calculateDurationMinutes(r.onDuty, rowOffDuty);
    const isExcessiveHours =
      !useActiveFlagFallback && !isDrill && isTotalHoursExceedingLimit(rowDurationMinutes);
    return {
      rule: r,
      rowOffDuty,
      rowTotalHours: useActiveFlagFallback ? '—' : calculateTotalHours(r.onDuty, rowOffDuty),
      isIncomplete,
      isExcessiveHours,
    };
  });

  const holidayScheduleRows = activeJob.holidaySchedules.map((h) => {
    const rowOffDuty = useActiveFlagFallback
      ? 'Flag'
      : getOffDutyTime(h.assignment, {
          isHoliday: true,
          role: activeJob.role,
          terminal: activeJob.terminal,
          targetDate: selectedDate,
          onDuty: h.onDuty,
          notes: activeJob.notes,
        });
    const isDrill = !useActiveFlagFallback && rowOffDuty === 'Drill';
    const isIncomplete =
      !useActiveFlagFallback &&
      (!hasValidDutyTime(h.onDuty) || (!isDrill && !hasValidDutyTime(rowOffDuty)));
    const rowDurationMinutes =
      useActiveFlagFallback || isDrill ? null : calculateDurationMinutes(h.onDuty, rowOffDuty);
    const isExcessiveHours =
      !useActiveFlagFallback && !isDrill && isTotalHoursExceedingLimit(rowDurationMinutes);
    return {
      rule: h,
      rowOffDuty,
      rowTotalHours: useActiveFlagFallback ? '—' : calculateTotalHours(h.onDuty, rowOffDuty),
      isIncomplete,
      isExcessiveHours,
    };
  });

  const isActiveDayWorking =
    resolvedToday.status !== 'RELIEF' &&
    resolvedToday.status !== 'UNSCHEDULED' &&
    resolvedToday.status !== 'HOLIDAY_OFF';
  const isTodayOnDutyMissing =
    !useActiveFlagFallback && isActiveDayWorking && !hasValidDutyTime(resolvedToday.onDuty);
  const isTodayOffDutyMissing =
    !useActiveFlagFallback &&
    isActiveDayWorking &&
    resolvedOffDuty !== 'Drill' &&
    !hasValidDutyTime(resolvedOffDuty);
  const isTodayIncomplete = isTodayOnDutyMissing || isTodayOffDutyMissing;
  const isTodayExcessiveHours =
    !useActiveFlagFallback &&
    isActiveDayWorking &&
    !isDailyDrill &&
    isTotalHoursExceedingLimit(resolvedTotalMinutes);
  const isJobGloballyIncomplete =
    !useActiveFlagFallback &&
    ((activeJob.regularSchedules.length === 0 && activeJob.holidaySchedules.length === 0) ||
      (regularScheduleRows.length > 0 && regularScheduleRows.every((item) => item.isIncomplete)) ||
      (regularScheduleRows.length === 0 && holidayScheduleRows.some((item) => item.isIncomplete)));
  const showTodayIncompleteError =
    !useActiveFlagFallback && (isTodayIncomplete || isJobGloballyIncomplete);
  const hasIncompleteWeekRow =
    !useMyJobFlagFallback &&
    (weekRowSummaries.some((item) => item.isIncomplete) || isJobGloballyIncomplete);
  const hasExcessiveWeekRow =
    !useMyJobFlagFallback && weekRowSummaries.some((item) => item.isExcessiveHours);
  const hasIncompleteRegularRow =
    !useActiveFlagFallback &&
    (regularScheduleRows.length === 0 || regularScheduleRows.some((item) => item.isIncomplete));
  const hasExcessiveRegularRow =
    !useActiveFlagFallback && regularScheduleRows.some((item) => item.isExcessiveHours);
  const hasIncompleteHolidayRow =
    !useActiveFlagFallback && holidayScheduleRows.some((item) => item.isIncomplete);
  const hasExcessiveHolidayRow =
    !useActiveFlagFallback && holidayScheduleRows.some((item) => item.isExcessiveHours);
  const hasActiveJobFewerThanFiveDays =
    hasFewerThanFiveWorkingDaysError(activeJob, { usesFlagFallback: useActiveFlagFallback }) &&
    !(activeJob.regularSchedules.length === 0 && activeJob.holidaySchedules.length === 0);
  const hasMyJobFewerThanFiveDays =
    hasFewerThanFiveWorkingDaysError(myJob, { usesFlagFallback: useMyJobFlagFallback }) &&
    !(myJob.regularSchedules.length === 0 && myJob.holidaySchedules.length === 0);

  const todayPendingInfo = getPendingEffectiveDateInfo(activeJob, selectedDate);
  let weekPendingInfo = getPendingEffectiveDateInfo(null);
  if (todayPendingInfo.isPending) {
    for (const d of weekDates) {
      const dateJob = getJobForDate ? getJobForDate(myJob, d) : myJob;
      const info = getPendingEffectiveDateInfo(dateJob, d);
      if (info.isPending) {
        weekPendingInfo = info;
        break;
      }
    }
  }

  const renderStatusLabel = (status: typeof resolvedToday.status) => {
    switch (status) {
      case 'SCHEDULED':
        return (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Scheduled Duty
          </span>
        );
      case 'HOLIDAY':
        return (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-700 dark:text-amber-400">
            <CalendarClock className="h-4 w-4 shrink-0" />
            <span>
              <span className="text-emerald-700 dark:text-emerald-400">Scheduled</span> Holiday ·{' '}
              {resolvedToday.holidayName}
            </span>
          </span>
        );
      case 'HOLIDAY_OFF':
      case 'RELIEF':
        return (
          <span className="inline-flex items-center text-sm font-medium text-slate-600 dark:text-slate-400">
            Relief Day
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 dark:text-slate-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Not Scheduled
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        {/* Control Bar: Active Job Switcher + Date Navigation + Holiday Preview */}
        <div className="no-print flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Job Selector Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setDateCalendarOpen(false);
                setJobPickerOpen((o) => !o);
              }}
              className="flex min-h-[44px] max-w-full items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-left text-sm font-medium text-slate-900 transition-colors hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:border-slate-600 sm:h-10 sm:min-h-0"
            >
              <span className="shrink-0 font-semibold text-blue-700 dark:text-blue-400">
                {myJob.symbol}
              </span>
              <span className="text-slate-400">·</span>
              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                {myJob.role}
                {isCrewJobFlagman(myJob) && (
                  <Flag
                    className="h-3.5 w-3.5 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400"
                    aria-label="Flagman"
                  />
                )}
              </span>
              <span className="text-slate-400">·</span>
              <span className="max-w-[140px] truncate text-slate-600 dark:text-slate-400 sm:max-w-[190px]">
                {myJob.terminal}
              </span>
              <Search className="ml-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>

            {jobPickerOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setJobPickerOpen(false)} />
                <div className="absolute left-0 top-12 z-30 w-[calc(100vw-2.5rem)] max-w-sm rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900 sm:w-96 sm:max-w-none">
                  <div className="border-b border-slate-200 p-2.5 dark:border-slate-800">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-slate-400 sm:top-2.5" />
                      <input
                        type="text"
                        autoFocus
                        value={jobQuery}
                        onChange={(e) => setJobQuery(e.target.value)}
                        placeholder="Search symbol DO-01, role CO, Flagman, train 6612..."
                        className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-base text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:py-1.5 sm:text-sm"
                      />
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredPickerJobs.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                        No matching jobs found.
                      </div>
                    ) : (
                      filteredPickerJobs.map((j) => {
                        const jobDiv: DivisionId = j.division === 'newark' ? 'newark' : 'hoboken';
                        const pickerPending = getPendingEffectiveDateInfo(j, todayStr);
                        return (
                        <button
                          key={j.id}
                          type="button"
                          onClick={() => {
                            onSelectMyJob(j.id, jobDiv);
                            setJobPickerOpen(false);
                            setJobQuery('');
                          }}
                          className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70 ${
                            j.id === myJob.id ? 'bg-blue-50/70 dark:bg-blue-950/40' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm leading-snug">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {j.symbol}
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                                {j.role}
                                {isCrewJobFlagman(j) && (
                                  <Flag
                                    className="h-3.5 w-3.5 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400"
                                    aria-label="Flagman"
                                  />
                                )}
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="truncate text-slate-600 dark:text-slate-400">
                                {j.terminal}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {jobDiv === 'newark' ? 'Newark' : 'Hoboken'}
                              </span>
                              {pickerPending.isPending && (
                                <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/60 dark:text-amber-300">
                                  <AlertTriangle className="h-3 w-3 shrink-0" />
                                  {pickerPending.shortLabel}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 truncate text-xs tabular-nums text-slate-500 dark:text-slate-400">
                              {formatTime(j.regularSchedules[0]?.onDuty) || '—'} · {j.regularSchedules[0]?.assignment || 'No assignment'}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                            {formatHosType(j.regularSchedules[0]?.hos, j.fraHosType)}
                          </span>
                        </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onTogglePinMyJob(myJob.id)}
            title={isPinnedMyJob ? 'Saved as My Job — click to unsave' : 'Save this job as My Job'}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 sm:h-10 sm:min-h-0 ${
              isPinnedMyJob
                ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Save className="h-4 w-4" />
            Save Job
          </button>
        </div>

        {/* Date Picker */}
        {dateControlBar}
      </div>

      {divisionBanner}

      {/* Dominant Focal Anchor: Selected Day's Resolved Assignment */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-6 py-3.5 text-center dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {scheduleHeading}
          </h2>
        </div>
        <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 dark:border-slate-800 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">{activeJob.terminal}</span>
              {activeJob.effectiveDate && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span>Effective {activeJob.effectiveDate}</span>
                </>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h3 className="inline-flex items-center gap-2 font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
                <span>{activeJob.symbol} {activeJob.role}</span>
                {isEffectiveFlagman && (
                  <Flag
                    className="h-5 w-5 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400"
                    aria-label="Flagman"
                  />
                )}
              </h3>
              <span className="text-base font-medium text-slate-600 dark:text-slate-300">
                {formatReadableDate(resolvedToday.date)}
              </span>
              {renderStatusLabel(resolvedToday.status)}
            </div>
          </div>
        </div>

        {todayPendingInfo.isPending && (
          <div
            role="alert"
            className="flex items-center gap-2.5 border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{todayPendingInfo.warningMessage}</span>
          </div>
        )}

        {/* Key Operational Readout Row */}
        <div className="grid grid-cols-2 divide-y divide-slate-200 border-b border-slate-200 dark:divide-slate-800 dark:border-slate-800 md:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
          <div className="px-4 py-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              On Duty / Off Duty
            </div>
            <div className="mt-1 space-y-0.5">
              <div className="flex items-baseline gap-1.5">
                <span className="w-7 shrink-0 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  On
                </span>
                <span
                  className={`whitespace-nowrap font-mono text-base font-semibold tabular-nums xl:text-lg ${
                    isTodayOnDutyMissing
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatTime(resolvedToday.onDuty) || '—'}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="w-7 shrink-0 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  Off
                </span>
                <span
                  className={`whitespace-nowrap font-mono text-base font-semibold tabular-nums xl:text-lg ${
                    isDailyWorkingFlagman
                      ? 'text-amber-700 dark:text-amber-400'
                      : isTodayOffDutyMissing
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatTime(resolvedOffDuty) || '—'}
                </span>
              </div>
            </div>
          </div>
          <div
            className="px-4 py-4"
            title={
              longestTrainBreak
                ? `${formatDurationMinutes(longestTrainBreak.minutes)} between ${longestTrainBreak.fromCode} (arr ${formatTime(longestTrainBreak.fromArriveTime)}) and ${longestTrainBreak.toCode} (dep ${formatTime(longestTrainBreak.toDepartTime)})`
                : undefined
            }
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Longest Break
            </div>
            <div className="mt-1 whitespace-nowrap font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white xl:text-2xl">
              {resolvedToday.status === 'HOLIDAY_OFF'
                ? 'Holiday'
                : longestTrainBreak
                  ? formatDurationMinutes(longestTrainBreak.minutes)
                  : '—'}
            </div>
            {resolvedToday.status !== 'HOLIDAY_OFF' && longestTrainBreak && (
              <div className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                {longestTrainBreak.fromCode} → {longestTrainBreak.toCode}
              </div>
            )}
          </div>
          <div className="px-4 py-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Hours
            </div>
            <div
              className={`mt-1 whitespace-nowrap font-mono text-xl font-semibold tabular-nums xl:text-2xl ${
                isTodayExcessiveHours
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {resolvedTotalHours}
            </div>
            {resolvedTotalDecimalHours && (
              <div
                className={`mt-0.5 font-mono text-xs tabular-nums ${
                  isTodayExcessiveHours
                    ? 'font-semibold text-red-600 dark:text-red-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {resolvedTotalDecimalHours}
              </div>
            )}
          </div>
          <div className="px-4 py-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Paid Hours{' '}
              <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                (Normalized)
              </span>
            </div>
            <div
              className={`mt-1 whitespace-nowrap font-mono text-xl font-semibold tabular-nums xl:text-2xl ${
                isDailyWorkingFlagman
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {resolvedPaidHours}
            </div>
            {resolvedPaidDecimalHours && (
              <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {resolvedPaidDecimalHours}
              </div>
            )}
          </div>
          <div className="px-4 py-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">HOS Type</div>
            <div className="mt-1 whitespace-nowrap font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white xl:text-2xl">
              {resolvedToday.hos || '—'}
            </div>
          </div>
          <div className="px-4 py-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Relief Days</div>
            <div className="mt-1 font-mono text-base font-medium text-slate-900 dark:text-slate-100">
              {activeJob.reliefDaysLabel || 'None'}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {activeJob.holidaySchedules.length} holiday schedules listed
            </div>
          </div>
        </div>

        {useActiveFlagFallback && (
          <div className="flex items-center gap-2.5 border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
            <span>Flag</span>
          </div>
        )}
        {!useActiveFlagFallback && showTodayIncompleteError && (
          <div
            role="alert"
            className="flex items-center gap-2.5 border-b border-red-200 bg-red-50 px-6 py-3 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{INCOMPLETE_CREW_BOARD_MESSAGE}</span>
          </div>
        )}
        {!useActiveFlagFallback && isTodayExcessiveHours && (
          <div
            role="alert"
            className="flex items-center gap-2.5 border-b border-red-200 bg-red-50 px-6 py-3 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{CREW_BOARD_HOURS_ERROR_MESSAGE}</span>
          </div>
        )}
        {hasActiveJobFewerThanFiveDays && (
          <div
            role="alert"
            className="flex items-center gap-2.5 border-b border-red-200 bg-red-50 px-6 py-3 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE}</span>
          </div>
        )}

        {/* Assignment Breakdown Section */}
        <div className="px-6 py-5">
          <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            Daily Assignment
          </h3>

          <div className="mt-2 font-mono text-lg font-semibold leading-relaxed text-slate-900 dark:text-white">
            {resolvedToday.assignment}
          </div>

          {resolvedToday.note && (
            <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">
              Note: {resolvedToday.note}
            </p>
          )}

          {/* Structured Train Numbers & Station Stops List (dash-delimited) */}
          {!useActiveFlagFallback &&
            resolvedLegs.length > 0 &&
            resolvedLegs[0].leg.kind !== 'INSTRUCTION' && (
            <div className="mt-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Daily Train Sequence ({resolvedLegs.length}{' '}
                  {resolvedLegs.length === 1 ? 'train' : 'trains'} in order · click any train number
                  to view station stops and other working jobs)
                </div>
                <div className="no-print flex items-center gap-3">
                  <button
                    type="button"
                    onClick={toggleExpandAllLegs}
                    className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {allExpanded ? 'Collapse All' : 'Expand All'}
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-y border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="w-12 px-3 py-2">Leg</th>
                      <th className="w-32 px-3 py-2">Train Number</th>
                      <th className="px-3 py-2">Route & Schedule</th>
                      <th className="w-44 px-3 py-2 text-right">Stops & Crew</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {resolvedLegs.map(({ leg: task, lookup, otherCrewCount }, i) => {
                      const taskKey = `${myJob.id}__${resolvedToday.date}__${i}`;
                      const isExpanded = Boolean(expandedLegs[taskKey]);
                      const stopCount = lookup.train
                        ? lookup.train.stops.filter((s) => s.isStop).length
                        : 0;
                      const hasDetails = Boolean(lookup.train || lookup.yardMove || otherCrewCount > 0);

                      const railLine = lookup.train ? resolveTrainRailLine(lookup.train) : null;

                      return (
                        <React.Fragment key={`${task.code}-${i}`}>
                          <tr
                            onClick={() => toggleLegExpand(taskKey)}
                            className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                              railLine ? `border-l-4 ${railLine.borderLeftClass}` : ''
                            } ${
                              isExpanded ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                            }`}
                          >
                            <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-500">
                              {String(task.index).padStart(2, '0')}
                            </td>
                            <td
                              className={`${
                                task.code.length > 18 ? 'min-w-[14rem]' : 'whitespace-nowrap'
                              } px-3 py-2.5 font-mono font-semibold text-blue-700 dark:text-blue-400`}
                            >
                              <div>{task.code}</div>
                              {lookup.train && lookup.normalizedCode !== task.code.toUpperCase() && (
                                <div className="font-sans text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                  Train {lookup.normalizedCode}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                              {lookup.train && railLine ? (
                                <div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-medium text-slate-900 dark:text-slate-100">
                                    <span>{lookup.train.origin}</span>
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {formatTime(lookup.train.departTime)}
                                    </span>
                                    <ArrowRight className="h-3 w-3 text-slate-400" />
                                    <span>{lookup.train.destination}</span>
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {formatTime(lookup.train.arriveTime)}
                                    </span>
                                  </div>
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span
                                      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none ${railLine.bgClass} ${railLine.textOnBgClass}`}
                                    >
                                      {railLine.name}
                                    </span>
                                    <span>· {DIRECTION_LABELS[lookup.train.direction]}</span>
                                    {lookup.modifierNote ? <span>· {lookup.modifierNote}</span> : null}
                                  </div>
                                </div>
                              ) : lookup.yardMove ? (
                                <div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-medium text-slate-900 dark:text-slate-100">
                                    <span>{lookup.yardMove.departLocation}</span>
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {formatTime(lookup.yardMove.departTime)}
                                    </span>
                                    <ArrowRight className="h-3 w-3 text-slate-400" />
                                    <span>{lookup.yardMove.arriveLocation}</span>
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {formatTime(lookup.yardMove.arriveTime)}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                    Hoboken Yard / Fuel Move
                                    {lookup.yardMove.equipment ? ` · ${lookup.yardMove.equipment}` : ''}
                                    {lookup.yardMove.toTrain ? ` · For Train ${lookup.yardMove.toTrain}` : ''}
                                  </div>
                                </div>
                              ) : lookup.fixedDurationMinutes ? (
                                <div className="font-medium text-slate-700 dark:text-slate-300">
                                  {lookup.modifierNote || task.label}
                                </div>
                              ) : (
                                <div className="text-slate-500 dark:text-slate-400">
                                  {lookup.modifierNote || task.label}
                                </div>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right text-xs">
                              <span
                                className={`inline-flex items-center gap-1 font-medium ${
                                  hasDetails
                                    ? 'text-blue-700 dark:text-blue-400'
                                    : 'text-slate-400'
                                }`}
                              >
                                {lookup.train
                                  ? `${stopCount} stops`
                                  : lookup.yardMove
                                    ? 'Move'
                                    : lookup.fixedDurationMinutes
                                      ? formatDurationMinutes(lookup.fixedDurationMinutes)
                                      : 'Info'}
                                {otherCrewCount > 0 && (
                                  <span className="text-slate-500 dark:text-slate-400">
                                    · {otherCrewCount} {otherCrewCount === 1 ? 'job' : 'jobs'}
                                  </span>
                                )}
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </span>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-slate-50/40 dark:bg-slate-950/30">
                              <td colSpan={4} className="px-3 py-3 sm:px-5">
                                <TrainStopsPanel
                                  train={lookup.train}
                                  yardMove={lookup.yardMove}
                                  alternateVariants={lookup.alternateVariants}
                                  modifierNote={lookup.modifierNote}
                                  rawCode={task.code}
                                  allJobs={allJobs}
                                  currentJobId={myJob.id}
                                  activeDayCode={resolvedToday.dayCode}
                                  activeHolidayName={resolvedToday.holidayName}
                                  onSelectJobDetail={onSelectJobDetail}
                                  compact
                                />
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeJob.notes.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Job Bulletin Notes
              </div>
              <ul className="mt-1 space-y-1 font-mono text-xs text-slate-700 dark:text-slate-300">
                {activeJob.notes.map((n, idx) => (
                  <li key={idx}>{n}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
      </div>

      {/* 7-Day Weekly Schedule Grid */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-6 py-3.5 text-center dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Weekly Schedule
          </h2>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h3 className="inline-flex items-center gap-1.5 font-mono text-base font-semibold text-slate-900 dark:text-white">
                <span>{myJob.symbol} {myJob.role}</span>
                {isMyJobFlagman && (
                  <Flag
                    className="h-3.5 w-3.5 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400"
                    aria-label="Flagman"
                  />
                )}
              </h3>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Paid Hours{' '}
                <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                  (Normalized)
                </span>
                :{' '}
                <span
                  className={`font-mono text-sm font-semibold tabular-nums ${
                    useMyJobFlagFallback
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {weeklyPaidHours}
                </span>
                {weeklyPaidDecimalHours && (
                  <span className="ml-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    ({weeklyPaidDecimalHours})
                  </span>
                )}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Overtime:{' '}
                <span
                  className={`font-mono text-sm font-semibold tabular-nums ${
                    useMyJobFlagFallback
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {weeklyOvertimeHours}
                </span>
                {hasWorkingHolidayInWeek && (
                  <span className="ml-1.5 font-semibold text-amber-700 dark:text-amber-400">
                    Holiday
                  </span>
                )}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Week of {formatReadableDate(weekDates[0])} through {formatReadableDate(weekDates[6])}
            </p>
          </div>
          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedDate(addDays(selectedDate, -7))}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev Week
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(addDays(selectedDate, 7))}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Next Week
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {weekPendingInfo.isPending && (
          <div
            role="alert"
            className="flex items-center gap-2.5 border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{weekPendingInfo.warningMessage}</span>
          </div>
        )}

        {useMyJobFlagFallback && (
          <div className="flex items-center gap-2.5 border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
            <span>Flag</span>
          </div>
        )}
        {!useMyJobFlagFallback && hasIncompleteWeekRow && (
          <div
            role="alert"
            className="flex items-center gap-2.5 border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{INCOMPLETE_CREW_BOARD_MESSAGE}</span>
          </div>
        )}
        {!useMyJobFlagFallback && hasExcessiveWeekRow && (
          <div
            role="alert"
            className="flex items-center gap-2.5 border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{CREW_BOARD_HOURS_ERROR_MESSAGE}</span>
          </div>
        )}
        {hasMyJobFewerThanFiveDays && (
          <div
            role="alert"
            className="flex items-center gap-2.5 border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-6 py-2.5">Date</th>
                <th className="px-4 py-2.5">Day</th>
                <th className="px-4 py-2.5">On Duty</th>
                <th className="px-4 py-2.5">Off Duty</th>
                <th className="px-4 py-2.5">Total Hours</th>
                <th className="px-4 py-2.5">HOS</th>
                <th className="px-4 py-2.5">Assignment</th>
                <th className="px-6 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {weekRowSummaries.map(({ row, offDuty: rowOffDuty, totalHours: rowTotalHours, isIncomplete, isExcessiveHours, usesFlagFallback: isRowFlagFallback }) => {
                const isSelected = row.date === selectedDate;
                const isToday = row.date === todayStr;
                const isRowWorking =
                  row.status !== 'RELIEF' &&
                  row.status !== 'UNSCHEDULED' &&
                  row.status !== 'HOLIDAY_OFF';
                const rowOnDutyMissing =
                  !isRowFlagFallback && isRowWorking && !hasValidDutyTime(row.onDuty);
                const rowOffDutyMissing =
                  !isRowFlagFallback &&
                  isRowWorking &&
                  rowOffDuty !== 'Drill' &&
                  !hasValidDutyTime(rowOffDuty);
                return (
                  <tr
                    key={row.date}
                    onClick={() => setSelectedDate(row.date)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="whitespace-nowrap px-6 py-3 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {row.date}
                      {isToday && (
                        <span className="ml-2 font-sans text-xs font-semibold text-blue-700 dark:text-blue-400">
                          Today
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {row.dayCode}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 font-mono text-sm font-medium tabular-nums ${
                        rowOnDutyMissing
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {formatTime(row.onDuty) || '—'}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 font-mono text-sm tabular-nums ${
                        isRowWorking && isRowFlagFallback
                          ? 'font-semibold text-amber-700 dark:text-amber-400'
                          : rowOffDutyMissing
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {formatTime(rowOffDuty) || '—'}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 font-mono text-sm tabular-nums ${
                        isExcessiveHours
                          ? 'font-semibold text-red-600 dark:text-red-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {rowTotalHours}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {row.hos || '—'}
                    </td>
                    <td className="max-w-md truncate px-4 py-3 font-mono text-xs text-slate-800 dark:text-slate-200">
                      {row.assignment}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-xs">
                      {isIncomplete ? (
                        <span className="font-semibold text-red-600 dark:text-red-400">
                          Incomplete Times
                        </span>
                      ) : isExcessiveHours ? (
                        <span className="font-semibold text-red-600 dark:text-red-400">
                          {CREW_BOARD_HOURS_ERROR_SHORT_LABEL}
                        </span>
                      ) : row.status === 'SCHEDULED' ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          Scheduled
                        </span>
                      ) : row.status === 'HOLIDAY' ? (
                        <span className="font-medium text-amber-700 dark:text-amber-400">
                          <span className="text-emerald-700 dark:text-emerald-400">Scheduled</span>{' '}
                          Holiday · {row.holidayName}
                        </span>
                      ) : row.status === 'HOLIDAY_OFF' || row.status === 'RELIEF' ? (
                        <span className="text-slate-500 dark:text-slate-400">Relief Day</span>
                      ) : (
                        <span className="text-slate-400">Unscheduled</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Complete Job Specification: Regular Patterns & Holiday Schedule */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setRegularScheduleOpen((open) => !open)}
            aria-expanded={regularScheduleOpen}
            className={`flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
              regularScheduleOpen
                ? 'rounded-t-lg border-b border-slate-200 dark:border-slate-800'
                : 'rounded-lg'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Regular Schedule
                </h3>
                {todayPendingInfo.isPending && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {todayPendingInfo.shortLabel}
                  </span>
                )}
                {useActiveFlagFallback && (
                  <span className="inline-flex items-center text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    Flag
                  </span>
                )}
                {!useActiveFlagFallback && hasIncompleteRegularRow && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Incomplete
                  </span>
                )}
                {(hasExcessiveRegularRow || hasActiveJobFewerThanFiveDays) && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {CREW_BOARD_HOURS_ERROR_SHORT_LABEL}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Relief Days:{' '}
                <span className="font-mono font-medium">{activeJob.reliefDaysLabel || 'None'}</span>
              </p>
            </div>
            {regularScheduleOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            )}
          </button>
          {regularScheduleOpen && (
            <>
              {todayPendingInfo.isPending && (
                <div
                  role="alert"
                  className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>{todayPendingInfo.warningMessage}</span>
                </div>
              )}
              {useActiveFlagFallback && (
                <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
                  <span>Flag</span>
                </div>
              )}
              {!useActiveFlagFallback && hasIncompleteRegularRow && (
                <div
                  role="alert"
                  className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span>{INCOMPLETE_CREW_BOARD_MESSAGE}</span>
                </div>
              )}
              {!useActiveFlagFallback && hasExcessiveRegularRow && (
                <div
                  role="alert"
                  className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span>{CREW_BOARD_HOURS_ERROR_MESSAGE}</span>
                </div>
              )}
              {hasActiveJobFewerThanFiveDays && (
                <div
                  role="alert"
                  className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span>{CREW_BOARD_FEWER_THAN_FIVE_DAYS_ERROR_MESSAGE}</span>
                </div>
              )}
              {regularScheduleRows.length === 0 ? (
                <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No regular weekly assignments listed for {activeJob.symbol} ({activeJob.role}).
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                        <th className="px-6 py-2">On Duty</th>
                        <th className="px-4 py-2">Off Duty</th>
                        <th className="px-4 py-2">Total Hours</th>
                        <th className="px-4 py-2">Days</th>
                        <th className="px-3 py-2">HOS</th>
                        <th className="px-4 py-2">Assignment</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {regularScheduleRows.map(({ rule: r, rowOffDuty, rowTotalHours, isExcessiveHours }) => {
                        const rowOnDutyMissing = !useActiveFlagFallback && !hasValidDutyTime(r.onDuty);
                        const rowOffDutyMissing =
                          !useActiveFlagFallback &&
                          rowOffDuty !== 'Drill' &&
                          !hasValidDutyTime(rowOffDuty);
                        return (
                          <tr key={r.id}>
                            <td
                              className={`whitespace-nowrap px-6 py-2.5 font-mono font-medium tabular-nums ${
                                rowOnDutyMissing
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {formatTime(r.onDuty) || '—'}
                            </td>
                            <td
                              className={`whitespace-nowrap px-4 py-2.5 font-mono tabular-nums ${
                                useActiveFlagFallback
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
                              {formatHosType(r.hos, activeJob.fraHosType) || '—'}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                              {r.assignment}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setHolidayScheduleOpen((open) => !open)}
            aria-expanded={holidayScheduleOpen}
            className={`flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
              holidayScheduleOpen
                ? 'rounded-t-lg border-b border-slate-200 dark:border-slate-800'
                : 'rounded-lg'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Holiday Schedule
                </h3>
                {useActiveFlagFallback && holidayScheduleRows.length > 0 ? (
                  <span className="inline-flex items-center text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    Flag
                  </span>
                ) : (
                  <>
                    {hasIncompleteHolidayRow && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Incomplete
                      </span>
                    )}
                    {hasExcessiveHolidayRow && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {CREW_BOARD_HOURS_ERROR_SHORT_LABEL}
                      </span>
                    )}
                  </>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Working Holidays:{' '}
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {workingHolidayNames.length > 0 ? workingHolidayNames.join(', ') : 'None'}
                </span>
              </p>
            </div>
            {holidayScheduleOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            )}
          </button>

          {holidayScheduleOpen && (
            <>
              {useActiveFlagFallback && holidayScheduleRows.length > 0 ? (
                <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-xs font-bold tracking-wide text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
                  <span>Flag</span>
                </div>
              ) : (
                <>
                  {hasIncompleteHolidayRow && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                      <span>{INCOMPLETE_CREW_BOARD_MESSAGE}</span>
                    </div>
                  )}
                  {hasExcessiveHolidayRow && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-bold tracking-wide text-red-700 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                      <span>{CREW_BOARD_HOURS_ERROR_MESSAGE}</span>
                    </div>
                  )}
                </>
              )}
              {holidayScheduleRows.length === 0 ? (
                <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No holiday overrides listed on the crewboard for {activeJob.symbol} ({activeJob.role}).
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                        <th className="px-6 py-2">Holiday</th>
                        <th className="px-4 py-2">On Duty</th>
                        <th className="px-4 py-2">Off Duty</th>
                        <th className="px-4 py-2">Total Hours</th>
                        <th className="px-3 py-2">HOS</th>
                        <th className="px-4 py-2">Assignment</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {holidayScheduleRows.map(({ rule: h, rowOffDuty, rowTotalHours, isExcessiveHours }) => {
                        const rowOnDutyMissing = !useActiveFlagFallback && !hasValidDutyTime(h.onDuty);
                        const rowOffDutyMissing =
                          !useActiveFlagFallback &&
                          rowOffDuty !== 'Drill' &&
                          !hasValidDutyTime(rowOffDuty);
                        return (
                          <tr key={h.id}>
                            <td className="whitespace-nowrap px-6 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                              {h.holiday}
                            </td>
                            <td
                              className={`whitespace-nowrap px-4 py-2.5 font-mono tabular-nums ${
                                rowOnDutyMissing
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {formatTime(h.onDuty) || '—'}
                            </td>
                            <td
                              className={`whitespace-nowrap px-4 py-2.5 font-mono tabular-nums ${
                                useActiveFlagFallback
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
                            <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {formatHosType(h.hos, activeJob.fraHosType) || '—'}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                              {h.assignment}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Upcoming working holidays quick jump strip */}
              {upcomingWorkingHolidays.length > 0 && (
                <div className="no-print border-t border-slate-100 px-6 py-3 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                    <span className="font-medium text-slate-500 dark:text-slate-400">Jump to:</span>
                    {upcomingWorkingHolidays.map((uh) => (
                      <button
                        key={uh.date}
                        type="button"
                        onClick={() => setSelectedDate(uh.date)}
                        className="text-blue-700 underline-offset-2 hover:underline dark:text-blue-400"
                      >
                        {uh.name} ({uh.date.slice(5)})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
});
