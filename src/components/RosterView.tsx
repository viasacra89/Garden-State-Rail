import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
  Users,
  X,
} from 'lucide-react';
import { RosterDocument, RosterEntry } from '../types/roster';

const ROSTER_PAGE_SIZE = 50;

type RosterSortMode =
  | 'rank-asc'
  | 'rank-desc'
  | 'name-asc'
  | 'name-desc'
  | 'emp-asc'
  | 'emp-desc'
  | 'date-asc'
  | 'date-desc';

interface RosterViewProps {
  roster: RosterDocument | null;
  isLoading?: boolean;
  onOpenImport?: () => void;
}

function normalizeForSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.,_'"()/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSeniorityDateMs(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const slashOrDash = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slashOrDash) {
    const month = parseInt(slashOrDash[1], 10);
    const day = parseInt(slashOrDash[2], 10);
    let year = parseInt(slashOrDash[3], 10);
    if (slashOrDash[3].length === 2) {
      year += year >= 50 ? 1900 : 2000;
    }
    const ts = Date.UTC(year, month - 1, day);
    return Number.isFinite(ts) ? ts : null;
  }

  const iso = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (iso) {
    const year = parseInt(iso[1], 10);
    const month = parseInt(iso[2], 10);
    const day = parseInt(iso[3], 10);
    const ts = Date.UTC(year, month - 1, day);
    return Number.isFinite(ts) ? ts : null;
  }

  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function matchesRosterQuery(entry: RosterEntry, rawQuery: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;

  const rankStr = String(entry.rank ?? '');

  // Support "#123" exact Rank lookup
  if (/^#\d+$/.test(trimmed)) {
    return rankStr === trimmed.slice(1);
  }

  const normalizedQuery = normalizeForSearch(trimmed);
  if (!normalizedQuery) return true;

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  const empStr = String(entry.employeeNumber ?? '').toLowerCase();
  const safeName = String(entry.name ?? '');
  const normalizedName = normalizeForSearch(safeName);
  const compactName = safeName.toLowerCase();
  const rawDate = String(entry.seniorityDate ?? '').toLowerCase();
  const normalizedDate = normalizeForSearch(rawDate);

  return tokens.every(
    (token) =>
      rankStr === token ||
      rankStr.includes(token) ||
      empStr.includes(token) ||
      normalizedName.includes(token) ||
      compactName.includes(token) ||
      rawDate.includes(token) ||
      normalizedDate.includes(token)
  );
}

export const RosterView: React.FC<RosterViewProps> = React.memo(({
  roster,
  isLoading,
  onOpenImport,
}) => {
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<RosterSortMode>('rank-asc');
  const [page, setPage] = useState(1);

  const entries = roster?.entries ?? [];

  const filteredEntries = useMemo(() => {
    const trimmed = search.trim();
    const matched = trimmed
      ? entries.filter((entry) => matchesRosterQuery(entry, trimmed))
      : entries;

    const sorted = [...matched];
    const numericQuery = /^\d+$/.test(trimmed) ? trimmed : null;

    sorted.sort((a, b) => {
      // If user typed a pure number, float exact Rank or exact Employee Number match to the top
      if (numericQuery) {
        const aExact =
          String(a.rank) === numericQuery || a.employeeNumber === numericQuery ? 0 : 1;
        const bExact =
          String(b.rank) === numericQuery || b.employeeNumber === numericQuery ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
      }

      if (sortMode === 'rank-desc') {
        return b.rank - a.rank;
      }
      if (sortMode === 'name-asc') {
        const cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        return cmp !== 0 ? cmp : a.rank - b.rank;
      }
      if (sortMode === 'name-desc') {
        const cmp = b.name.localeCompare(a.name, undefined, { sensitivity: 'base' });
        return cmp !== 0 ? cmp : a.rank - b.rank;
      }
      if (sortMode === 'emp-asc') {
        const cmp = a.employeeNumber.localeCompare(b.employeeNumber, undefined, {
          numeric: true,
        });
        return cmp !== 0 ? cmp : a.rank - b.rank;
      }
      if (sortMode === 'emp-desc') {
        const cmp = b.employeeNumber.localeCompare(a.employeeNumber, undefined, {
          numeric: true,
        });
        return cmp !== 0 ? cmp : a.rank - b.rank;
      }
      if (sortMode === 'date-asc' || sortMode === 'date-desc') {
        const aMs = parseSeniorityDateMs(a.seniorityDate);
        const bMs = parseSeniorityDateMs(b.seniorityDate);
        if (aMs === null && bMs === null) return a.rank - b.rank;
        if (aMs === null) return 1;
        if (bMs === null) return -1;
        if (aMs !== bMs) {
          return sortMode === 'date-asc' ? aMs - bMs : bMs - aMs;
        }
        return a.rank - b.rank;
      }
      return a.rank - b.rank;
    });

    return sorted;
  }, [entries, search, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / ROSTER_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (!roster) {
      setSearch('');
      setSortMode('rank-asc');
      setPage(1);
    } else if (page > totalPages) {
      setPage(totalPages);
    }
  }, [roster, page, totalPages]);

  const pageRows = useMemo(
    () =>
      filteredEntries.slice(
        (safePage - 1) * ROSTER_PAGE_SIZE,
        safePage * ROSTER_PAGE_SIZE
      ),
    [filteredEntries, safePage]
  );

  const rangeStart =
    filteredEntries.length === 0 ? 0 : (safePage - 1) * ROSTER_PAGE_SIZE + 1;
  const rangeEnd = Math.min(safePage * ROSTER_PAGE_SIZE, filteredEntries.length);

  return (
    <div className="space-y-4">
      {/* Header & Search Controls */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
              {roster?.title || 'Seniority Roster'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {roster
                ? filteredEntries.length > 0
                  ? `Showing ${rangeStart.toLocaleString()}–${rangeEnd.toLocaleString()} of ${filteredEntries.length.toLocaleString()} ${filteredEntries.length === 1 ? 'employee' : 'employees'}${search.trim() ? ` (filtered from ${entries.length.toLocaleString()})` : ''}`
                  : `0 of ${entries.length.toLocaleString()} employees match "${search.trim()}"`
                : 'Search by Rank, Name, or Employee Number'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-72 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search Rank, Name, or Employee #..."
                aria-label="Search Roster by Rank, Name, or Employee Number"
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
              value={sortMode}
              onChange={(e) => {
                setSortMode(e.target.value as RosterSortMode);
                setPage(1);
              }}
              aria-label="Sort roster"
              className="h-11 rounded-md border border-slate-300 bg-white px-2.5 text-base font-medium text-slate-700 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 sm:h-9 sm:text-xs"
            >
              <option value="rank-asc">Sort: Rank (Low → High)</option>
              <option value="rank-desc">Sort: Rank (High → Low)</option>
              <option value="name-asc">Sort: Name (A → Z)</option>
              <option value="name-desc">Sort: Name (Z → A)</option>
              <option value="emp-asc">Sort: Employee # (Low → High)</option>
              <option value="emp-desc">Sort: Employee # (High → Low)</option>
              <option value="date-asc">Sort: Date (Oldest → Newest)</option>
              <option value="date-desc">Sort: Date (Newest → Oldest)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table Card */}
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {!roster ? (
          <div className="px-6 py-12 text-center">
            {isLoading ? (
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                Loading Roster...
              </p>
            ) : (
              <>
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                  <Users className="h-6 w-6" />
                </div>
                <p className="mt-4 text-sm font-medium text-slate-900 dark:text-white">
                  No Roster loaded
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Upload a Roster file in Config to search by Rank, Name, or Employee Number.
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
            )}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              No matching employees found
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Try a different Rank, Name, or Employee Number.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setPage(1);
              }}
              className="mt-3 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              Clear search
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="w-16 whitespace-nowrap px-3 py-2.5 font-semibold sm:w-24 sm:px-4">
                      Rank
                    </th>
                    <th className="px-2.5 py-2.5 font-semibold sm:px-3">Name</th>
                    <th className="w-28 whitespace-nowrap px-2.5 py-2.5 text-right font-semibold sm:w-40 sm:px-3">
                      Employee Number
                    </th>
                    <th className="w-28 whitespace-nowrap px-3 py-2.5 text-right font-semibold sm:w-36 sm:px-4">
                      Date
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pageRows.map((entry) => (
                    <tr
                      key={`${entry.rank}-${entry.employeeNumber}`}
                      className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200 sm:px-4">
                        {entry.rank}
                      </td>
                      <td className="px-2.5 py-3 text-sm font-medium text-slate-900 dark:text-white sm:px-3">
                        {entry.name}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono text-sm tabular-nums text-slate-700 dark:text-slate-300 sm:px-3">
                        {entry.employeeNumber}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-sm tabular-nums text-slate-700 dark:text-slate-300 sm:px-4">
                        {entry.seniorityDate || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  Page {safePage} of {totalPages} · {rangeStart.toLocaleString()}–
                  {rangeEnd.toLocaleString()} of {filteredEntries.length.toLocaleString()}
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
