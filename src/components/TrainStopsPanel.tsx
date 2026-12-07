import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Flag,
  Info,
  MapPin,
  TrainFront,
  Users,
  Wrench,
} from 'lucide-react';
import {
  ALL_DAYS,
  CrewJob,
  DAY_FULL_NAMES,
  DayCode,
  TrainSchedule,
  YardFuelMove,
} from '../types/schedule';
import { isCrewJobFlagman } from '../utils/crewboardParser';
import { DIRECTION_LABELS, STOP_PREFIX_LEGEND } from '../utils/timetableParser';
import { resolveTrainRailLine } from '../utils/railLineColors';
import { findJobsWorkingTrain } from '../utils/trainJobMatcher';
import { useTimeFormat } from '../contexts/TimeFormatContext';

const PREFIX_MAP = new Map(STOP_PREFIX_LEGEND.map((item) => [item.code, item]));

const WEEKDAY_CODES: DayCode[] = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
const WEEKEND_CODES: DayCode[] = ['SAT', 'SUN'];

function getTodayDayCode(): DayCode {
  const map: DayCode[] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  return map[new Date().getDay()];
}

interface TrainStopsPanelProps {
  train: TrainSchedule | null;
  yardMove?: YardFuelMove | null;
  alternateVariants?: TrainSchedule[];
  modifierNote?: string | null;
  rawCode?: string;
  allJobs?: CrewJob[];
  currentJobId?: string;
  activeDayCode?: DayCode;
  activeDays?: DayCode[];
  activeHolidayName?: string | null;
  checkKeyPrefix?: string;
  completedStops?: Record<string, boolean>;
  onToggleStopComplete?: (key: string) => void;
  onSelectJobDetail?: (job: CrewJob) => void;
  compact?: boolean;
}

export const TrainStopsPanel: React.FC<TrainStopsPanelProps> = ({
  train,
  yardMove,
  alternateVariants = [],
  modifierNote,
  rawCode,
  allJobs = [],
  currentJobId,
  activeDayCode,
  activeDays,
  activeHolidayName,
  checkKeyPrefix,
  completedStops,
  onToggleStopComplete,
  onSelectJobDetail,
  compact = false,
}) => {
  const { formatTime, formatTextTimes } = useTimeFormat();
  const [showAllTimingPoints, setShowAllTimingPoints] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);

  const allVariants = useMemo(() => {
    if (!train) return [];
    return [train, ...alternateVariants];
  }, [train, alternateVariants]);

  const activeTrain = useMemo(() => {
    if (!train) return null;
    if (!selectedVariantId) return train;
    return allVariants.find((v) => v.id === selectedVariantId) || train;
  }, [train, allVariants, selectedVariantId]);

  // Determine the selectable days when a single calendar day or holiday isn't locked by the parent
  const selectableDays = useMemo<DayCode[]>(() => {
    if (activeHolidayName || activeDayCode) return [];
    if (activeDays && activeDays.length > 0) return activeDays;
    if (activeTrain) {
      return activeTrain.service === 'WEEKDAY' ? WEEKDAY_CODES : WEEKEND_CODES;
    }
    if (yardMove) {
      if (yardMove.dayType === 'SATURDAY') return ['SAT'];
      if (yardMove.dayType === 'SUNDAY') return ['SUN'];
      return WEEKDAY_CODES;
    }
    return ALL_DAYS;
  }, [activeHolidayName, activeDayCode, activeDays, activeTrain, yardMove]);

  const defaultPickedDay = useMemo<DayCode | undefined>(() => {
    if (activeDayCode) return activeDayCode;
    if (selectableDays.length === 0) return undefined;
    const today = getTodayDayCode();
    return selectableDays.includes(today) ? today : selectableDays[0];
  }, [activeDayCode, selectableDays]);

  const [pickedDay, setPickedDay] = useState<DayCode | undefined>(defaultPickedDay);

  // Keep pickedDay valid whenever train, yardMove, or activeDays changes
  useEffect(() => {
    if (activeDayCode || activeHolidayName) return;
    if (selectableDays.length === 0) return;
    setPickedDay((prev) => (prev && selectableDays.includes(prev) ? prev : defaultPickedDay));
  }, [activeDayCode, activeHolidayName, selectableDays, defaultPickedDay]);

  const effectiveDayCode: DayCode | undefined = activeHolidayName
    ? activeDayCode
    : activeDayCode || pickedDay || defaultPickedDay;

  const lookupTargetCode = activeTrain?.trainNumber || yardMove?.moveCode || rawCode || '';

  const otherWorkingJobs = useMemo(() => {
    if (!lookupTargetCode || allJobs.length === 0) return [];
    return findJobsWorkingTrain(allJobs, lookupTargetCode, {
      excludeJobId: currentJobId,
      activeDayCode: effectiveDayCode,
      activeHolidayName,
    });
  }, [allJobs, lookupTargetCode, currentJobId, effectiveDayCode, activeHolidayName]);

  const stopOnlyCount = useMemo(
    () => (activeTrain ? activeTrain.stops.filter((s) => s.isStop).length : 0),
    [activeTrain]
  );

  const displayedStops = useMemo(() => {
    if (!activeTrain) return [];
    if (showAllTimingPoints || stopOnlyCount === 0) return activeTrain.stops;
    return activeTrain.stops.filter((s) => s.isStop);
  }, [activeTrain, showAllTimingPoints, stopOnlyCount]);

  const renderWorkingJobsSection = () => {
    if (allJobs.length === 0 || !lookupTargetCode) return null;

    const targetLabel = activeTrain ? `Train ${activeTrain.trainNumber}` : lookupTargetCode;
    const dayLabel = activeHolidayName
      ? activeHolidayName
      : effectiveDayCode
        ? DAY_FULL_NAMES[effectiveDayCode]
        : '';

    const headingLabel = currentJobId
      ? `Other Crew Jobs Working ${targetLabel}`
      : `Crew Board Jobs Working ${targetLabel}`;

    const showDayPicker = !activeHolidayName && !activeDayCode && selectableDays.length > 1;

    return (
      <div className="border-t border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <Users className="h-3.5 w-3.5 text-slate-400" />
            <span>
              {headingLabel}
              {dayLabel ? ` · ${dayLabel}` : ''} ({otherWorkingJobs.length})
            </span>
          </div>

          {showDayPicker && (
            <div className="no-print flex items-center gap-0.5 rounded-md bg-slate-200/70 p-0.5 dark:bg-slate-800">
              {selectableDays.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setPickedDay(d)}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                    effectiveDayCode === d
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          )}
        </div>

        {otherWorkingJobs.length === 0 ? (
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {currentJobId
              ? `No other Crew Board jobs work ${targetLabel}${dayLabel ? ` on ${dayLabel}` : ''}.`
              : `No Crew Board jobs work ${targetLabel}${dayLabel ? ` on ${dayLabel}` : ''}.`}
          </p>
        ) : (
          <div className="mt-2 divide-y divide-slate-200/70 rounded-md border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
            {otherWorkingJobs.map((match) => (
              <button
                key={`${match.job.id}-${match.matchedToken}`}
                type="button"
                onClick={() => onSelectJobDetail?.(match.job)}
                disabled={!onSelectJobDetail}
                className={`flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-left text-xs transition-colors ${
                  onSelectJobDetail ? 'hover:bg-slate-50 dark:hover:bg-slate-800/60' : ''
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                    {match.job.symbol}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono font-medium text-slate-700 dark:text-slate-300">
                    {match.job.role}
                    {isCrewJobFlagman(match.job) && (
                      <Flag
                        className="h-3 w-3 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400"
                        aria-label="Flagman"
                      />
                    )}
                  </span>
                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-600 dark:text-slate-400">{match.job.terminal}</span>
                  {match.matchedToken.toUpperCase() !== lookupTargetCode.toUpperCase() && (
                    <>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {match.matchedToken}
                      </span>
                    </>
                  )}
                  {match.isDeadhead && (
                    <>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                        Deadhead
                      </span>
                    </>
                  )}
                </div>

                <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {formatTextTimes(match.scheduleContext)}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  // Case 1: Yard / Fuel Move
  if (!activeTrain && yardMove) {
    const categoryLabel =
      yardMove.moveCategory === 'TO_YARD'
        ? 'Move to Yard'
        : yardMove.moveCategory === 'FROM_YARD'
          ? 'Move from Yard to Depot'
          : yardMove.moveCategory === 'WB_FUEL'
            ? 'Westbound Fuel Move'
            : 'Eastbound Fuel Move';

    return (
      <div className="overflow-hidden rounded-md border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                  <Wrench className="h-3.5 w-3.5 text-slate-500" />
                  {categoryLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{yardMove.dayType}</span>
                {yardMove.equipment && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{yardMove.equipment}</span>
                  </>
                )}
                {yardMove.yardTrack && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">Track: {yardMove.yardTrack}</span>
                  </>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                <span>{yardMove.departLocation}</span>
                <span className="text-xs font-normal text-slate-500">
                  ({formatTime(yardMove.departTime) || '—'})
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                <span>{yardMove.arriveLocation}</span>
                <span className="text-xs font-normal text-slate-500">
                  ({formatTime(yardMove.arriveTime) || '—'})
                </span>
              </div>
            </div>
          </div>

          {(yardMove.fromTrain || yardMove.toTrain) && (
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-200 pt-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              {yardMove.fromTrain && (
                <div>
                  Off EB Train:{' '}
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {yardMove.fromTrain}
                  </span>
                  {yardMove.fromTrainArrival && (
                    <span className="ml-1 font-mono tabular-nums text-slate-500">
                      (Arr {formatTime(yardMove.fromTrainArrival)})
                    </span>
                  )}
                </div>
              )}
              {yardMove.toTrain && (
                <div>
                  Next WB Train:{' '}
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {yardMove.toTrain}
                  </span>
                  {yardMove.toTrainDeparture && (
                    <span className="ml-1 font-mono tabular-nums text-slate-500">
                      (Dep {formatTime(yardMove.toTrainDeparture)})
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {renderWorkingJobsSection()}
      </div>
    );
  }

  // Case 2: No timetable entry found (e.g. pure deadhead DHNY or non-Hoboken train)
  if (!activeTrain) {
    return (
      <div className="overflow-hidden rounded-md border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <div>
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {rawCode ? `No station stop schedule for ${rawCode}.` : 'No station stops listed.'}
              </span>
              {modifierNote && <p className="mt-0.5">{modifierNote}</p>}
              {!modifierNote && (
                <p className="mt-0.5">
                  This code is a deadhead, terminal turn, or equipment move not listed in the loaded
                  Employee Schedules.
                </p>
              )}
            </div>
          </div>
        </div>
        {renderWorkingJobsSection()}
      </div>
    );
  }

  // Case 3: Full Train Schedule with ordered station stops + Other Working Jobs for that day
  const hasTimingPoints = activeTrain.stops.length > stopOnlyCount;
  const railLine = resolveTrainRailLine(activeTrain);

  return (
    <div
      className={`overflow-hidden rounded-md border border-slate-200 border-t-4 bg-white dark:border-slate-800 dark:bg-slate-950/40 ${railLine.borderTopClass}`}
    >
      {/* Header strip */}
      <div
        className={`flex flex-col gap-2.5 border-b border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/80 sm:flex-row sm:items-center sm:justify-between ${
          compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
        }`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 font-mono font-bold text-blue-700 dark:text-blue-400">
              <TrainFront className="h-3.5 w-3.5" />
              Train {activeTrain.trainNumber}
            </span>
            <span
              className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold leading-tight ${railLine.bgClass} ${railLine.textOnBgClass}`}
            >
              {railLine.name}
            </span>
            <span aria-hidden="true">·</span>
            <span>{DIRECTION_LABELS[activeTrain.direction]}</span>
            <span aria-hidden="true">·</span>
            <span>
              {activeTrain.service === 'WEEKDAY' ? 'Mon–Fri' : 'Sat / Sun / Holidays'}
            </span>
            {activeTrain.isEquipmentMove && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-amber-700 dark:text-amber-400">
                  Equipment Move (No Passengers)
                </span>
              </>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-900 dark:text-white">
            <span>{activeTrain.origin}</span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {formatTime(activeTrain.departTime)}
            </span>
            <ArrowRight className="h-3 w-3 text-slate-400" />
            <span>{activeTrain.destination}</span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {formatTime(activeTrain.arriveTime)}
            </span>
          </div>

          {modifierNote && (
            <div className="mt-1 text-xs text-blue-700 dark:text-blue-400">
              Assignment note: {modifierNote}
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          {allVariants.length > 1 && (
            <select
              value={activeTrain.id}
              onChange={(e) => setSelectedVariantId(e.target.value)}
              aria-label="Select schedule variant"
              className="h-10 rounded border border-slate-300 bg-white px-2 text-base text-slate-700 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 sm:h-7 sm:text-xs"
            >
              {allVariants.map((v, idx) => (
                <option key={v.id} value={v.id}>
                  {v.service === 'WEEKDAY' ? 'Mon–Fri' : 'Sat/Sun/Hol'}
                  {allVariants.length > 1 ? ` · Dep ${formatTime(v.departTime)}` : ''}
                  {v.footnotes[0] ? ` (v${idx + 1})` : ''}
                </option>
              ))}
            </select>
          )}

          {hasTimingPoints && (
            <div className="flex items-center rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setShowAllTimingPoints(false)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  !showAllTimingPoints
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                Stops ({stopOnlyCount})
              </button>
              <button
                type="button"
                onClick={() => setShowAllTimingPoints(true)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  showAllTimingPoints
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                All Points ({activeTrain.stops.length})
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Station Stops Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-white text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              {checkKeyPrefix && onToggleStopComplete && (
                <th className="no-print w-9 px-3 py-1.5 text-center">✓</th>
              )}
              <th className="w-12 px-3 py-1.5">#</th>
              <th className="px-3 py-1.5">Station</th>
              <th className="w-20 px-3 py-1.5">MP</th>
              <th className="px-3 py-1.5">Stop Code</th>
              <th className="w-28 px-4 py-1.5 text-right">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {displayedStops.map((stop, idx) => {
              const stopKey = checkKeyPrefix ? `${checkKeyPrefix}__stop_${idx}` : '';
              const isDone = Boolean(stopKey && completedStops?.[stopKey]);
              const prefixInfo = stop.prefix ? PREFIX_MAP.get(stop.prefix) : null;
              const isTerminal = idx === 0 || idx === displayedStops.length - 1;

              return (
                <tr
                  key={`${stop.station}-${stop.rawTime}-${idx}`}
                  onClick={() => {
                    if (stopKey && onToggleStopComplete) onToggleStopComplete(stopKey);
                  }}
                  className={`${
                    stopKey && onToggleStopComplete
                      ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/60'
                      : ''
                  } ${
                    !stop.isStop
                      ? 'bg-slate-50/50 text-slate-500 dark:bg-slate-900/30 dark:text-slate-400'
                      : ''
                  } ${isDone ? 'opacity-55' : ''}`}
                >
                  {checkKeyPrefix && onToggleStopComplete && (
                    <td className="no-print px-3 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={isDone}
                        onChange={() => onToggleStopComplete(stopKey)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Mark stop ${stop.station} complete`}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                    </td>
                  )}
                  <td className="px-3 py-1.5 font-mono tabular-nums text-slate-400">
                    {String(idx + 1).padStart(2, '0')}
                  </td>
                  <td
                    className={`px-3 py-1.5 ${
                      isDone
                        ? 'line-through text-slate-400'
                        : stop.isStop
                          ? isTerminal
                            ? 'font-semibold text-slate-900 dark:text-white'
                            : 'font-medium text-slate-800 dark:text-slate-200'
                          : 'italic text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {stop.isStop && (
                        <MapPin
                          className={`h-3 w-3 shrink-0 ${
                            isTerminal
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                      )}
                      {stop.station}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {stop.milepost || '—'}
                  </td>
                  <td className="px-3 py-1.5">
                    {stop.prefix ? (
                      <span
                        title={prefixInfo?.description || stop.prefix}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {stop.prefix}
                        </span>
                        <span className="hidden text-[11px] text-slate-500 dark:text-slate-400 sm:inline">
                          {prefixInfo?.label || ''}
                        </span>
                      </span>
                    ) : stop.isStop ? (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isTerminal ? 'Terminal' : 'Stop'}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">Pass-through</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-1.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    <span className="inline-flex items-center justify-end gap-1">
                      {isTerminal && <Clock className="h-3 w-3 text-slate-400" />}
                      {formatTime(stop.time)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footnotes */}
      {activeTrain.footnotes.length > 0 && (
        <div className="border-t border-slate-200 bg-amber-50/50 px-4 py-2.5 text-xs text-amber-900 dark:border-slate-800 dark:bg-amber-950/20 dark:text-amber-300">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="space-y-0.5 font-mono text-[11px]">
              {activeTrain.footnotes.map((fn, idx) => (
                <div key={idx}>{fn}</div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Other Crew Board Jobs Working This Train on That Day */}
      {renderWorkingJobsSection()}
    </div>
  );
};
