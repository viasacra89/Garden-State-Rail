import { detectStandalone } from '../hooks/usePWAInstall';

export type ActiveTab =
  | 'schedule'
  | 'trains'
  | 'overtime'
  | 'roster'
  | 'deadhead'
  | 'stations'
  | 'instructions'
  | 'import';

export const DEFAULT_TAB: ActiveTab = 'schedule';
export const SHOW_STATION_CODES_TAB = false;

export const TAB_LABELS: Record<ActiveTab, string> = {
  schedule: 'Jobs',
  trains: 'Trains',
  overtime: 'Overtime',
  roster: 'Roster',
  deadhead: 'Optionals',
  stations: 'Station Codes',
  instructions: 'Instructions',
  import: 'Local Files',
};

export interface AppUiSnapshot {
  tab: ActiveTab;
  detailJobId: string | null;
  changelogOpen: boolean;
  sidebarOpen: boolean;
  colorModalOpen: boolean;
}

export interface AppHistoryState {
  gsRail: true;
  kind: 'guard' | 'screen';
  seq: number;
  snapshot: AppUiSnapshot;
}

export const DEFAULT_UI_SNAPSHOT: AppUiSnapshot = {
  tab: DEFAULT_TAB,
  detailJobId: null,
  changelogOpen: false,
  sidebarOpen: false,
  colorModalOpen: false,
};

export function isValidTab(value: unknown): value is ActiveTab {
  return (
    value === 'schedule' ||
    value === 'trains' ||
    value === 'overtime' ||
    value === 'roster' ||
    value === 'deadhead' ||
    value === 'stations' ||
    value === 'instructions' ||
    value === 'import'
  );
}

export function sanitizeUiSnapshot(raw: unknown): AppUiSnapshot {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_UI_SNAPSHOT };
  }
  const candidate = raw as Partial<Record<keyof AppUiSnapshot, unknown>>;
  const tab: ActiveTab =
    candidate.tab === 'releaseNotes'
      ? 'instructions'
      : isValidTab(candidate.tab) && (SHOW_STATION_CODES_TAB || candidate.tab !== 'stations')
        ? candidate.tab
        : DEFAULT_TAB;

  return {
    tab,
    detailJobId: typeof candidate.detailJobId === 'string' && candidate.detailJobId ? candidate.detailJobId : null,
    changelogOpen: candidate.changelogOpen === true,
    sidebarOpen: candidate.sidebarOpen === true,
    colorModalOpen: candidate.colorModalOpen === true,
  };
}

export function isSameAppSnapshot(a: AppUiSnapshot, b: AppUiSnapshot): boolean {
  return (
    a.tab === b.tab &&
    a.detailJobId === b.detailJobId &&
    a.changelogOpen === b.changelogOpen &&
    a.sidebarOpen === b.sidebarOpen &&
    a.colorModalOpen === b.colorModalOpen
  );
}

export function hasOpenOverlay(snapshot: AppUiSnapshot): boolean {
  return Boolean(
    snapshot.colorModalOpen ||
      snapshot.changelogOpen ||
      snapshot.detailJobId ||
      snapshot.sidebarOpen
  );
}

export function closeTopmostOverlay(snapshot: AppUiSnapshot): AppUiSnapshot {
  if (snapshot.colorModalOpen) {
    return { ...snapshot, colorModalOpen: false };
  }
  if (snapshot.changelogOpen) {
    return { ...snapshot, changelogOpen: false };
  }
  if (snapshot.detailJobId) {
    return { ...snapshot, detailJobId: null };
  }
  if (snapshot.sidebarOpen) {
    return { ...snapshot, sidebarOpen: false };
  }
  return snapshot;
}

export function createGuardHistoryState(seq: number): AppHistoryState {
  return {
    gsRail: true,
    kind: 'guard',
    seq,
    snapshot: { ...DEFAULT_UI_SNAPSHOT },
  };
}

export function createScreenHistoryState(
  snapshot: AppUiSnapshot,
  seq: number
): AppHistoryState {
  return {
    gsRail: true,
    kind: 'screen',
    seq,
    snapshot: sanitizeUiSnapshot(snapshot),
  };
}

export function readAppHistoryState(raw: unknown): AppHistoryState | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<AppHistoryState>;
  if (candidate.gsRail !== true) return null;
  if (candidate.kind !== 'guard' && candidate.kind !== 'screen') return null;
  const seq =
    typeof candidate.seq === 'number' && Number.isFinite(candidate.seq)
      ? candidate.seq
      : 0;
  return {
    gsRail: true,
    kind: candidate.kind,
    seq,
    snapshot:
      candidate.kind === 'guard'
        ? { ...DEFAULT_UI_SNAPSHOT }
        : sanitizeUiSnapshot(candidate.snapshot),
  };
}

export function getCurrentBaseUrl(): string {
  if (typeof window === 'undefined') return './';
  const pathname = window.location.pathname || '/';
  const search = window.location.search || '';
  return `${pathname}${search}`;
}

export function isPageReload(): boolean {
  if (typeof performance === 'undefined') return false;
  try {
    if (typeof performance.getEntriesByType === 'function') {
      const entries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
      if (entries.length > 0 && entries[0]?.type) {
        return entries[0].type === 'reload';
      }
    }
    const legacyNav = (
      performance as Performance & { navigation?: { type?: number } }
    ).navigation;
    if (legacyNav && typeof legacyNav.type === 'number') {
      return legacyNav.type === 1;
    }
  } catch {
    // ignore
  }
  return false;
}

export function isAppleStandalonePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isStandalone = nav.standalone === true || detectStandalone();
  if (!isStandalone) return false;
  const ua = (nav.userAgent || '').toLowerCase();
  const platform = (nav.platform || '').toLowerCase();
  const isAppleTouch =
    /iphone|ipad|ipod/.test(ua) ||
    (platform === 'macintel' && (nav.maxTouchPoints || 0) > 1);
  const isMac = /macintosh|mac os x/.test(ua) || platform.includes('mac');
  return isAppleTouch || isMac;
}
