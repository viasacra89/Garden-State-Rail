import { CrewJob, DayCode } from '../types/schedule';
import { canonicalizeHolidayName, normalizeCrewRole } from './crewboardParser';
import {
  isNonTrainDirectiveToken,
  isProseYardInstruction,
  splitAssignmentTasks,
} from './scheduleResolver';

export interface WorkingJobMatch {
  job: CrewJob;
  matchedToken: string;
  isDeadhead: boolean;
  scheduleContext: string; // e.g. "WED-THU · On Duty 05:28 AM" or "Thanksgiving Day · On Duty 05:55 AM"
  matchesActiveDay: boolean;
  isHolidayMatch: boolean;
}

export interface FindWorkingJobsOptions {
  excludeJobId?: string;
  activeDayCode?: DayCode;
  activeDays?: DayCode[];
  activeHolidayName?: string | null;
}

const ROLE_ORDER: Record<string, number> = {
  CO: 0,
  COND: 1,
  AC: 2,
  TC: 3,
};

function tokenMatchesTarget(
  rawToken: string,
  targetCore: string
): { matched: boolean; isDeadhead: boolean } {
  const u = rawToken.trim().toUpperCase().replace(/\s+/g, '');
  const target = targetCore.trim().toUpperCase().replace(/\s+/g, '');
  if (!u || !target) return { matched: false, isDeadhead: false };

  const isDeadhead = /^(DH|DT)/.test(u);
  if (u === target) return { matched: true, isDeadhead };

  // Strip leading zeroes for pure numeric comparisons (0408 === 408)
  const targetNoZero = /^\d+$/.test(target) ? target.replace(/^0+/, '') : target;
  if (/^0+\d+$/.test(u) && u.replace(/^0+/, '') === targetNoZero) {
    return { matched: true, isDeadhead };
  }

  // Exact boundary check inside affixed/deadhead tokens:
  // e.g. target "6612" matches "6612NY", "DH6612", "SU6612", "MX6612"
  // but does NOT match "16612" or "66120" or "661"
  const escaped = targetNoZero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = isDeadhead ? u.replace(/^(DH|DT)/, '') : u;

  if (/^X[A-Z]?\d+/.test(target)) {
    // Yard or equipment move (e.g. XB02, X113, XG17)
    const regex = new RegExp(`(^|[^A-Z0-9])${escaped}([^0-9]|$)`);
    return { matched: regex.test(body), isDeadhead };
  }

  if (/^\d+$/.test(targetNoZero)) {
    // Numeric passenger train: avoid matching an X-prefixed equipment train (X113 != 113)
    if (/^X[A-Z]?\d/.test(body)) return { matched: false, isDeadhead };
    const regex = new RegExp(`(^|[^0-9])0*${escaped}([^0-9]|$)`);
    return { matched: regex.test(body), isDeadhead };
  }

  return { matched: u === target, isDeadhead };
}

function findMatchingTokenInAssignment(
  assignment: string,
  target: string
): { token: string; isDeadhead: boolean } | null {
  if (!assignment || isProseYardInstruction(assignment)) return null;
  const tokens = splitAssignmentTasks(assignment);
  let best: { token: string; isDeadhead: boolean } | null = null;
  for (const tok of tokens) {
    if (isNonTrainDirectiveToken(tok)) continue;
    const res = tokenMatchesTarget(tok, target);
    if (res.matched) {
      if (!best || (!res.isDeadhead && best.isDeadhead)) {
        best = { token: tok, isDeadhead: res.isDeadhead };
      }
    }
  }
  return best;
}

export function findJobsWorkingTrain(
  jobs: CrewJob[],
  targetTrainOrCode: string,
  options?: FindWorkingJobsOptions
): WorkingJobMatch[] {
  const target = targetTrainOrCode.trim().toUpperCase();
  if (!target || isNonTrainDirectiveToken(target)) return [];

  const activeDayCode = options?.activeDayCode;
  const activeDays = options?.activeDays;
  const activeHolidayName = options?.activeHolidayName?.trim() || null;
  const canonicalHoliday = activeHolidayName
    ? canonicalizeHolidayName(activeHolidayName).toLowerCase()
    : null;

  const matches: WorkingJobMatch[] = [];

  for (const job of jobs) {
    if (options?.excludeJobId && job.id === options.excludeJobId) continue;

    let bestMatch: WorkingJobMatch | null = null;

    // Mode A: Holiday schedule lookup (e.g. Thanksgiving Day)
    if (canonicalHoliday) {
      const holRule = job.holidaySchedules.find(
        (h) => canonicalizeHolidayName(h.holiday).toLowerCase() === canonicalHoliday
      );
      if (holRule) {
        const hit = findMatchingTokenInAssignment(holRule.assignment, target);
        if (hit) {
          bestMatch = {
            job,
            matchedToken: hit.token,
            isDeadhead: hit.isDeadhead,
            scheduleContext: `${holRule.holiday} · On Duty ${holRule.onDuty}`,
            matchesActiveDay: true,
            isHolidayMatch: true,
          };
        }
      } else if (activeDayCode && !job.reliefDays.includes(activeDayCode)) {
        // Job has no explicit holiday override -> falls back to its regular rule for that calendar day
        const regRule = job.regularSchedules.find((r) => r.days.includes(activeDayCode));
        if (regRule) {
          const hit = findMatchingTokenInAssignment(regRule.assignment, target);
          if (hit) {
            bestMatch = {
              job,
              matchedToken: hit.token,
              isDeadhead: hit.isDeadhead,
              scheduleContext: `${regRule.daysLabel} · On Duty ${regRule.onDuty}`,
              matchesActiveDay: true,
              isHolidayMatch: false,
            };
          }
        }
      }
    }
    // Mode B: Single specific day of week (e.g. THU)
    else if (activeDayCode) {
      if (!job.reliefDays.includes(activeDayCode)) {
        for (const r of job.regularSchedules) {
          if (!r.days.includes(activeDayCode)) continue;
          const hit = findMatchingTokenInAssignment(r.assignment, target);
          if (hit) {
            const candidate: WorkingJobMatch = {
              job,
              matchedToken: hit.token,
              isDeadhead: hit.isDeadhead,
              scheduleContext: `${r.daysLabel} · On Duty ${r.onDuty}`,
              matchesActiveDay: true,
              isHolidayMatch: false,
            };
            if (!bestMatch || (!candidate.isDeadhead && bestMatch.isDeadhead)) {
              bestMatch = candidate;
            }
          }
        }
      }
    }
    // Mode C: Multiple specific days (e.g. WED-THU)
    else if (activeDays && activeDays.length > 0) {
      const workingDays = activeDays.filter((d) => !job.reliefDays.includes(d));
      if (workingDays.length > 0) {
        for (const r of job.regularSchedules) {
          if (!r.days.some((d) => workingDays.includes(d))) continue;
          const hit = findMatchingTokenInAssignment(r.assignment, target);
          if (hit) {
            const candidate: WorkingJobMatch = {
              job,
              matchedToken: hit.token,
              isDeadhead: hit.isDeadhead,
              scheduleContext: `${r.daysLabel} · On Duty ${r.onDuty}`,
              matchesActiveDay: true,
              isHolidayMatch: false,
            };
            if (!bestMatch || (!candidate.isDeadhead && bestMatch.isDeadhead)) {
              bestMatch = candidate;
            }
          }
        }
      }
    }
    // Mode D: Unfiltered fallback (no day or holiday specified)
    else {
      for (const r of job.regularSchedules) {
        const hit = findMatchingTokenInAssignment(r.assignment, target);
        if (hit) {
          const candidate: WorkingJobMatch = {
            job,
            matchedToken: hit.token,
            isDeadhead: hit.isDeadhead,
            scheduleContext: `${r.daysLabel} · On Duty ${r.onDuty}`,
            matchesActiveDay: false,
            isHolidayMatch: false,
          };
          if (!bestMatch || (!candidate.isDeadhead && bestMatch.isDeadhead)) {
            bestMatch = candidate;
          }
        }
      }
      if (!bestMatch) {
        for (const h of job.holidaySchedules) {
          const hit = findMatchingTokenInAssignment(h.assignment, target);
          if (hit) {
            bestMatch = {
              job,
              matchedToken: hit.token,
              isDeadhead: hit.isDeadhead,
              scheduleContext: `${h.holiday} · On Duty ${h.onDuty}`,
              matchesActiveDay: false,
              isHolidayMatch: true,
            };
            break;
          }
        }
      }
    }

    if (bestMatch) {
      matches.push(bestMatch);
    }
  }

  return matches.sort((a, b) => {
    // Working crew before deadhead crew
    if (a.isDeadhead !== b.isDeadhead) return a.isDeadhead ? 1 : -1;
    // Regular schedule before holiday-only
    if (a.isHolidayMatch !== b.isHolidayMatch) return a.isHolidayMatch ? 1 : -1;
    // Symbol order, then CO -> AC -> TC
    const symCmp = a.job.symbol.localeCompare(b.job.symbol, undefined, { numeric: true });
    if (symCmp !== 0) return symCmp;
    const roleA = normalizeCrewRole(a.job.role);
    const roleB = normalizeCrewRole(b.job.role);
    return (ROLE_ORDER[roleA] ?? 9) - (ROLE_ORDER[roleB] ?? 9);
  });
}
