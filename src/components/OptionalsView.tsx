import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { CLAIM_CODES } from '../data/claimCodes';
import {
  DEADHEAD_LOCATIONS,
  getDeadheadDestinationsForOrigin,
  lookupDeadheadTime,
  matchesDeadheadLocationQuery,
} from '../data/deadheadTable';
import {
  formatMiles,
  getDestinationsForOrigin,
  getOriginsForDestination,
  lookupMileage,
  matchesLocationQuery,
  MILEAGE_DESTINATIONS,
  MILEAGE_ORIGINS,
} from '../data/mileageTable';

interface SearchableLocationSelectProps {
  label: string;
  placeholder: string;
  value: string;
  options: readonly string[];
  otherLocation?: string;
  pairedLocations?: readonly string[];
  restrictToPaired?: boolean;
  matchQuery?: (location: string, query: string) => boolean;
  onChange: (next: string) => void;
}

const SearchableLocationSelect: React.FC<SearchableLocationSelectProps> = ({
  label,
  placeholder,
  value,
  options,
  otherLocation = '',
  pairedLocations,
  restrictToPaired = false,
  matchQuery = matchesLocationQuery,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const labelId = useId();

  const pairedSet = useMemo(() => new Set<string>(pairedLocations ?? []), [pairedLocations]);

  const { pairedOptions, otherOptions, flatOptions } = useMemo(() => {
    const filtered = options.filter((loc) => matchQuery(loc, query));

    if (!otherLocation || !pairedLocations) {
      return {
        pairedOptions: filtered,
        otherOptions: [] as string[],
        flatOptions: filtered,
      };
    }

    const paired: string[] = [];
    const others: string[] = [];
    for (const loc of filtered) {
      if (pairedSet.has(loc)) {
        paired.push(loc);
      } else if (!restrictToPaired) {
        others.push(loc);
      }
    }

    return {
      pairedOptions: paired,
      otherOptions: others,
      flatOptions: [...paired, ...others],
    };
  }, [options, query, matchQuery, otherLocation, pairedLocations, pairedSet, restrictToPaired]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    setHighlightedIndex(0);
    const rafId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (highlightedIndex >= flatOptions.length) {
      setHighlightedIndex(0);
    }
  }, [flatOptions.length, highlightedIndex]);

  const handleSelect = (location: string) => {
    onChange(location);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatOptions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % flatOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatOptions.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + flatOptions.length) % flatOptions.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = flatOptions[highlightedIndex];
      if (target) {
        handleSelect(target);
      }
    }
  };

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1">
      <label
        id={labelId}
        className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
      >
        {label}
      </label>

      <div className="relative flex items-center">
        <button
          ref={triggerRef}
          type="button"
          role="combobox"
          aria-labelledby={labelId}
          aria-expanded={open}
          aria-controls={listId}
          aria-haspopup="listbox"
          onClick={() => setOpen((prev) => !prev)}
          className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border bg-white px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 sm:min-h-[40px] dark:bg-slate-950 ${
            open
              ? 'border-blue-600 ring-1 ring-blue-600/20 dark:border-blue-500'
              : 'border-slate-300 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-600'
          }`}
        >
          <span
            className={`truncate ${
              value
                ? 'font-medium text-slate-900 dark:text-slate-100'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {value || placeholder}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {value && (
              <span
                role="button"
                tabIndex={-1}
                aria-label={`Clear ${label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange('');
                }}
                className="flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </span>
            )}
            <ChevronDown
              className={`h-4 w-4 text-slate-400 transition-transform duration-150 ${
                open ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
              }`}
            />
          </span>
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1.5 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="border-b border-slate-200 p-2 dark:border-slate-800">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search location..."
                aria-label={`Search ${label}`}
                className="h-10 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-7 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-slate-950 sm:h-9 sm:text-sm"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-1.5 flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div
            id={listId}
            role="listbox"
            aria-labelledby={labelId}
            className="max-h-64 overflow-y-auto overscroll-contain py-1"
          >
            {flatOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No matching locations
              </div>
            ) : (
              <>
                {otherLocation && pairedLocations && !restrictToPaired && pairedOptions.length > 0 && (
                  <div className="px-3 py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Listed with {otherLocation}
                  </div>
                )}

                {pairedOptions.map((loc, idx) => {
                  const isSelected = value === loc;
                  const isHighlighted = highlightedIndex === idx;
                  return (
                    <button
                      key={loc}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelect(loc)}
                      className={`flex min-h-[40px] w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors ${
                        isSelected
                          ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : isHighlighted
                            ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                            : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <Check
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isSelected ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                      <span className="truncate">{loc}</span>
                    </button>
                  );
                })}

                {otherLocation && otherOptions.length > 0 && (
                  <>
                    <div className="mt-1 border-t border-slate-100 px-3 pt-2 pb-1 text-[11px] font-medium text-slate-400 dark:border-slate-800 dark:text-slate-500">
                      Other locations
                    </div>
                    {otherOptions.map((loc, offsetIdx) => {
                      const flatIdx = pairedOptions.length + offsetIdx;
                      const isSelected = value === loc;
                      const isHighlighted = highlightedIndex === flatIdx;
                      return (
                        <button
                          key={loc}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setHighlightedIndex(flatIdx)}
                          onClick={() => handleSelect(loc)}
                          className={`flex min-h-[40px] w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors ${
                            isSelected
                              ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                              : isHighlighted
                                ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                                : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <Check
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isSelected ? 'opacity-100' : 'opacity-0'
                            }`}
                          />
                          <span className="truncate">{loc}</span>
                        </button>
                      );
                    })}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const OptionalsView: React.FC = React.memo(() => {
  const [origin, setOrigin] = useState<string>('');
  const [destination, setDestination] = useState<string>('');

  const [deadheadOrigin, setDeadheadOrigin] = useState<string>('');
  const [deadheadDestination, setDeadheadDestination] = useState<string>('');

  const [claimCodesOpen, setClaimCodesOpen] = useState<boolean>(false);
  const [claimCodeQuery, setClaimCodeQuery] = useState<string>('');
  const claimCodesPanelId = useId();

  const result = useMemo(() => lookupMileage(origin, destination), [origin, destination]);
  const pairedOriginNames = useMemo(
    () => getOriginsForDestination(destination).map((entry) => entry.location),
    [destination]
  );
  const pairedDestinationNames = useMemo(
    () => getDestinationsForOrigin(origin).map((entry) => entry.location),
    [origin]
  );
  const bothSelected = Boolean(origin && destination);

  const deadheadResult = useMemo(
    () => lookupDeadheadTime(deadheadOrigin, deadheadDestination),
    [deadheadOrigin, deadheadDestination]
  );
  const deadheadDestinationOptions = useMemo(
    () => getDeadheadDestinationsForOrigin(deadheadOrigin),
    [deadheadOrigin]
  );
  const filteredClaimCodes = useMemo(() => {
    const q = claimCodeQuery.trim().toLowerCase();
    if (!q) return CLAIM_CODES;
    return CLAIM_CODES.filter(
      (entry) =>
        entry.code.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        (entry.isPto && 'pto'.includes(q))
    );
  }, [claimCodeQuery]);

  const handleOriginChange = (nextOrigin: string) => {
    setOrigin(nextOrigin);
    if (nextOrigin && destination) {
      const hit = lookupMileage(nextOrigin, destination);
      if (!hit || hit.isSameLocation) {
        setDestination('');
      }
    }
  };

  const handleClear = () => {
    setOrigin('');
    setDestination('');
  };

  const handleDeadheadOriginChange = (nextOrigin: string) => {
    setDeadheadOrigin(nextOrigin);
    if (nextOrigin && deadheadDestination && nextOrigin === deadheadDestination) {
      setDeadheadDestination('');
    }
  };

  const handleClearDeadhead = () => {
    setDeadheadOrigin('');
    setDeadheadDestination('');
  };

  return (
    <div>
      <p className="mb-3 text-xs font-medium text-slate-500 dark:text-slate-400">
        Pulled from utulocal60
      </p>
      <div className="space-y-6">
      {/* Mileage Section */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Mileage</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Select an origin and destination to view one-way and round-trip mileage.
            </p>
          </div>
          {(origin || destination) && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex h-9 shrink-0 items-center rounded-md border border-slate-200 px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              Clear
            </button>
          )}
        </div>

        <div className="px-5 py-5 sm:px-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SearchableLocationSelect
              label="Origin"
              placeholder="Select origin..."
              value={origin}
              options={MILEAGE_ORIGINS}
              otherLocation={destination}
              pairedLocations={pairedOriginNames}
              onChange={handleOriginChange}
            />

            <SearchableLocationSelect
              label="Destination"
              placeholder="Select destination..."
              value={destination}
              options={MILEAGE_DESTINATIONS}
              otherLocation={origin}
              pairedLocations={pairedDestinationNames}
              restrictToPaired
              onChange={setDestination}
            />
          </div>

          {bothSelected && !result && (
            <p
              role="status"
              className="mt-4 text-xs text-amber-700 dark:text-amber-400"
            >
              No mileage is listed between {origin} and {destination}. Select a paired destination
              from the dropdown list.
            </p>
          )}

          {result && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {result.origin}
              </span>
              <span aria-hidden="true">↔</span>
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {result.destination}
              </span>
              {result.isSameLocation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Same location</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* One Way & Round Trip Readout */}
        <div className="grid grid-cols-2 divide-x divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">One Way</div>
            <div
              className={`mt-1.5 flex items-baseline gap-1.5 font-mono text-2xl font-semibold tabular-nums sm:text-3xl ${
                result
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              <span>{result ? formatMiles(result.oneWay) : '—'}</span>
              {result && (
                <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                  Miles
                </span>
              )}
            </div>
          </div>

          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Round Trip
            </div>
            <div
              className={`mt-1.5 flex items-baseline gap-1.5 font-mono text-2xl font-semibold tabular-nums sm:text-3xl ${
                result
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              <span>{result ? formatMiles(result.roundTrip) : '—'}</span>
              {result && (
                <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                  Miles
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Deadhead Section */}
      <section
        aria-label="Deadhead"
        className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Deadhead</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Select an origin and destination to view deadhead travel time.
            </p>
          </div>
          {(deadheadOrigin || deadheadDestination) && (
            <button
              type="button"
              onClick={handleClearDeadhead}
              className="inline-flex h-9 shrink-0 items-center rounded-md border border-slate-200 px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              Clear
            </button>
          )}
        </div>

        <div className="px-5 py-5 sm:px-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SearchableLocationSelect
              label="Origin"
              placeholder="Select origin..."
              value={deadheadOrigin}
              options={DEADHEAD_LOCATIONS}
              matchQuery={matchesDeadheadLocationQuery}
              onChange={handleDeadheadOriginChange}
            />

            <SearchableLocationSelect
              label="Destination"
              placeholder="Select destination..."
              value={deadheadDestination}
              options={deadheadDestinationOptions}
              matchQuery={matchesDeadheadLocationQuery}
              onChange={setDeadheadDestination}
            />
          </div>

          {deadheadResult && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {deadheadResult.origin}
              </span>
              <span aria-hidden="true">→</span>
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {deadheadResult.destination}
              </span>
            </div>
          )}
        </div>

        {/* Deadhead Time Readout */}
        <div className="border-t border-slate-200 dark:border-slate-800">
          <div className="border-b border-slate-100 px-5 py-2.5 text-xs font-medium text-slate-500 sm:px-6 dark:border-slate-800/80 dark:text-slate-400">
            Deadhead Time
          </div>
          <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 dark:divide-slate-800">
            <div className="px-5 py-4 sm:px-6 sm:py-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">One Way</div>
              <div
                className={`mt-1.5 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
                  deadheadResult
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {deadheadResult ? deadheadResult.formattedLong : '—'}
              </div>
            </div>

            <div className="px-5 py-4 sm:px-6 sm:py-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Round Trip
              </div>
              <div
                className={`mt-1.5 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
                  deadheadResult
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {deadheadResult ? deadheadResult.roundTripFormattedLong : '—'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Claim Codes Section (Collapsible) */}
      <section
        aria-label="Claim Codes"
        className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          onClick={() => setClaimCodesOpen((prev) => !prev)}
          aria-expanded={claimCodesOpen}
          aria-controls={claimCodesPanelId}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-slate-50/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600 sm:px-6 dark:hover:bg-slate-800/40"
        >
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Claim Codes</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Payroll and PTO claim code reference.
            </p>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
              claimCodesOpen ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
            }`}
          />
        </button>

        {claimCodesOpen && (
          <div
            id={claimCodesPanelId}
            className="border-t border-slate-200 px-5 py-5 sm:px-6 dark:border-slate-800"
          >
            <div className="relative mb-4 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={claimCodeQuery}
                onChange={(e) => setClaimCodeQuery(e.target.value)}
                placeholder="Search code or description..."
                aria-label="Search Claim Codes"
                className="h-10 w-full rounded-md border border-slate-300 bg-white pl-8.5 pr-8 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none sm:h-9 sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
              />
              {claimCodeQuery && (
                <button
                  type="button"
                  onClick={() => setClaimCodeQuery('')}
                  aria-label="Clear claim code search"
                  className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {filteredClaimCodes.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No matching claim codes
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
                {filteredClaimCodes.map((entry) => (
                  <div
                    key={entry.code}
                    className={`flex items-baseline gap-3 rounded-md px-2.5 py-2 text-sm ${
                      entry.isPto
                        ? 'bg-slate-100/80 dark:bg-slate-800/60'
                        : 'border-b border-slate-100 last:border-b-0 sm:border-b-0 dark:border-slate-800/60'
                    }`}
                  >
                    <span className="w-9 shrink-0 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {entry.code}
                    </span>
                    <span className="min-w-0 text-slate-700 dark:text-slate-300">
                      {entry.description}
                      {entry.isPto && (
                        <>
                          <span className="mx-1.5 text-slate-400 dark:text-slate-500" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs font-semibold tracking-wide text-amber-700 dark:text-amber-400">
                            PTO
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
      </div>
    </div>
  );
});
