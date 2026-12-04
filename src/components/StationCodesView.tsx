import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Search, X } from 'lucide-react';
import {
  NJ_TRANSIT_STATION_CODES,
  STATION_LINE_FILTERS,
  StationDivision,
} from '../data/stationCodes';

type DivisionFilter = 'ALL' | 'Hoboken' | 'Newark';
type SortBy = 'station' | 'code';

export const StationCodesView: React.FC = () => {
  const [query, setQuery] = useState('');
  const [divisionFilter, setDivisionFilter] = useState<DivisionFilter>('ALL');
  const [lineFilter, setLineFilter] = useState<string>('All Lines');
  const [sortBy, setSortBy] = useState<SortBy>('station');

  const filteredStations = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qCompact = q.replace(/[\s\-–—/().]+/g, '');

    const matches = NJ_TRANSIT_STATION_CODES.filter((entry) => {
      if (
        divisionFilter !== 'ALL' &&
        entry.division !== divisionFilter &&
        entry.division !== 'Both'
      ) {
        return false;
      }
      if (lineFilter !== 'All Lines' && !entry.lines.includes(lineFilter)) {
        return false;
      }
      if (!q) return true;

      const codeLower = entry.code.toLowerCase();
      const stationLower = entry.station.toLowerCase();
      const stationCompact = stationLower.replace(/[\s\-–—/().]+/g, '');
      const linesLower = entry.lines.join(' ').toLowerCase();

      return (
        codeLower.includes(q) ||
        codeLower.includes(qCompact) ||
        stationLower.includes(q) ||
        stationCompact.includes(qCompact) ||
        linesLower.includes(q)
      );
    });

    const sorted = [...matches].sort((a, b) => {
      if (q) {
        const aExactCode = a.code.toLowerCase() === q || a.code.toLowerCase() === qCompact;
        const bExactCode = b.code.toLowerCase() === q || b.code.toLowerCase() === qCompact;
        if (aExactCode !== bExactCode) return aExactCode ? -1 : 1;

        const aStartsCode = a.code.toLowerCase().startsWith(qCompact);
        const bStartsCode = b.code.toLowerCase().startsWith(qCompact);
        if (aStartsCode !== bStartsCode) return aStartsCode ? -1 : 1;
      }

      if (sortBy === 'code') {
        return a.code.localeCompare(b.code, undefined, { numeric: true });
      }
      return a.station.localeCompare(b.station);
    });

    return sorted;
  }, [query, divisionFilter, lineFilter, sortBy]);

  const divisionBadgeClass = (division: StationDivision) => {
    if (division === 'Hoboken') {
      return 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300';
    }
    if (division === 'Newark') {
      return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
    }
    return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  };

  return (
    <div className="space-y-6">
      {/* Division Filter Tabs */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
        <div role="tablist" aria-label="Station divisions" className="flex items-center gap-1">
          {(['ALL', 'Hoboken', 'Newark'] as DivisionFilter[]).map((div) => {
            const isActive = divisionFilter === div;
            const label = div === 'ALL' ? 'All Divisions' : div;
            return (
              <button
                key={div}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setDivisionFilter(div)}
                className={`relative px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'text-blue-700 dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {label}
                {isActive && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-blue-600 dark:bg-blue-400" />
                )}
              </button>
            );
          })}
        </div>

        <span className="pb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 sm:pb-0">
          {filteredStations.length} of {NJ_TRANSIT_STATION_CODES.length} stations
        </span>
      </div>

      {/* Search & Line Filter Bar */}
      <div className="no-print flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400 sm:top-2.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search station code (HB, DO, NP, SC) or station name..."
            className="h-11 w-full rounded-md border border-slate-300 bg-slate-50 pl-9 pr-9 text-base text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:h-9 sm:pr-8 sm:text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear station search"
              className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 sm:right-2.5 sm:top-2.5 sm:h-auto sm:w-auto"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={lineFilter}
            onChange={(e) => setLineFilter(e.target.value)}
            aria-label="Filter by rail line"
            className="h-11 rounded-md border border-slate-300 bg-white px-3 text-base font-medium text-slate-700 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 sm:h-9 sm:text-xs"
          >
            {STATION_LINE_FILTERS.map((line) => (
              <option key={line} value={line}>
                {line}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSortBy((prev) => (prev === 'station' ? 'code' : 'station'))}
            className="inline-flex h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 sm:h-9"
          >
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
            Sort: {sortBy === 'station' ? 'Station (A–Z)' : 'Code (A–Z)'}
          </button>
        </div>
      </div>

      {/* Station Codes Table */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="w-28 px-6 py-2.5">Code</th>
                <th className="px-4 py-2.5">Station</th>
                <th className="px-4 py-2.5">Rail Line</th>
                <th className="w-32 px-6 py-2.5">Division</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredStations.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    No station codes match your search.
                  </td>
                </tr>
              ) : (
                filteredStations.map((entry) => (
                  <tr
                    key={`${entry.code}-${entry.station}`}
                    className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="whitespace-nowrap px-6 py-3">
                      <span className="inline-flex min-w-[3rem] items-center justify-center rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-sm font-bold tracking-wider text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                        {entry.code}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {entry.station}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {entry.lines.join(' · ')}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${divisionBadgeClass(
                          entry.division
                        )}`}
                      >
                        {entry.division}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
