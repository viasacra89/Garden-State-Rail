import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  DollarSign,
  Flag,
  FolderSync,
  MapPin,
  Menu,
  RefreshCw,
  Route,
  Star,
  TrainFront,
  Users,
  X,
} from 'lucide-react';
import { ChangelogModal } from './components/ChangelogModal';
import { APP_ICON_DATA_URI } from './assets/appIcon';
import { ImportExportView } from './components/ImportExportView';
import { InstructionsView } from './components/InstructionsView';
import { JobDetailDrawer } from './components/JobDetailDrawer';
import { MyScheduleView } from './components/MyScheduleView';
import { OptionalsView } from './components/OptionalsView';
import { OvertimeDirectoryView } from './components/OvertimeDirectoryView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { RosterView } from './components/RosterView';
import { StationCodesView } from './components/StationCodesView';
import { TimetableDirectoryView } from './components/TimetableDirectoryView';
import { useCrewBoardStore } from './hooks/useCrewBoardStore';
import { useRosterStore } from './hooks/useRosterStore';
import { useTimetableStore } from './hooks/useTimetableStore';
import {
  ActiveTab,
  AppUiSnapshot,
  createGuardHistoryState,
  createScreenHistoryState,
  DEFAULT_TAB,
  DEFAULT_UI_SNAPSHOT,
  getCurrentBaseUrl,
  getRootScreenPos,
  getTabBasePos,
  hasOpenOverlay,
  isPageReload,
  isSameAppSnapshot,
  isValidTab,
  markHistoryBooted,
  readAppHistoryState,
  shouldGuardRootHistory,
  SHOW_STATION_CODES_TAB,
  TAB_LABELS,
} from './utils/appNavigation';
import { detectStandalone } from './hooks/usePWAInstall';
import { ALL_DAYS, CrewJob, DayCode, DivisionId } from './types/schedule';
import { formatDaysLabel, isCrewJobFlagman } from './utils/crewboardParser';
import {
  computeJobWeeklyOvertimeRows,
  DEFAULT_OVERTIME_VIEW_STATE,
  getHolidayWeekOptions,
  jobHasAnyWorkingDutyTime,
  OvertimeViewState,
} from './utils/overtimeCalculator';
import {
  calculateDurationMinutes,
  calculateWeeklyOvertimeMinutes,
  DailyOvertimeInput,
  formatDurationMinutes,
  getWeekDates,
  hasValidDutyTime,
  resolveJobForDate,
} from './utils/scheduleResolver';
import {
  applyThemeColorPrefs,
  getSurfaceThemeColor,
  loadThemeColorPrefs,
  saveThemeColorPrefs,
  ThemeColorPrefs,
} from './utils/themeColors';
import { clearAllRawSourceFiles } from './utils/rawFileStorage';
import {
  checkNeedsVersionFileReload,
  CURRENT_APP_VERSION,
  markCurrentAppBuildId,
  reloadAllFilesForNewVersion,
  VersionReloadProgress,
  VersionReloadResult,
} from './utils/versionReload';
import {
  applyAppUpdate,
  AppUpdateState,
  checkForAppUpdate,
  getAppUpdateState,
  subscribeToAppUpdateState,
} from './utils/appUpdateCheck';

const TAB_SCROLL_STORAGE_KEY = 'gs_rail_tab_scroll_v1';

const DEFAULT_TAB_SCROLL_POSITIONS: Record<ActiveTab, number> = {
  schedule: 0,
  trains: 0,
  overtime: 0,
  roster: 0,
  deadhead: 0,
  stations: 0,
  instructions: 0,
  import: 0,
};

function loadInitialTabScrollState(): {
  activeTab: ActiveTab;
  positions: Record<ActiveTab, number>;
} {
  if (!isPageReload()) {
    return { activeTab: DEFAULT_TAB, positions: { ...DEFAULT_TAB_SCROLL_POSITIONS } };
  }
  try {
    const raw = sessionStorage.getItem(TAB_SCROLL_STORAGE_KEY);
    if (!raw) {
      return { activeTab: DEFAULT_TAB, positions: { ...DEFAULT_TAB_SCROLL_POSITIONS } };
    }
    const parsed = JSON.parse(raw) as {
      activeTab?: unknown;
      positions?: Partial<Record<ActiveTab, unknown>>;
    };
    const activeTab: ActiveTab =
      parsed.activeTab === 'releaseNotes'
        ? 'instructions'
        : isValidTab(parsed.activeTab) && (SHOW_STATION_CODES_TAB || parsed.activeTab !== 'stations')
          ? parsed.activeTab
          : DEFAULT_TAB;
    const positions: Record<ActiveTab, number> = { ...DEFAULT_TAB_SCROLL_POSITIONS };
    if (parsed.positions && typeof parsed.positions === 'object') {
      (Object.keys(DEFAULT_TAB_SCROLL_POSITIONS) as ActiveTab[]).forEach((tab) => {
        const val = parsed.positions?.[tab];
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
          positions[tab] = val;
        }
      });
    }
    return { activeTab, positions };
  } catch {
    return { activeTab: DEFAULT_TAB, positions: { ...DEFAULT_TAB_SCROLL_POSITIONS } };
  }
}

function persistTabScrollState(
  activeTab: ActiveTab,
  positions: Record<ActiveTab, number>
): void {
  try {
    sessionStorage.setItem(
      TAB_SCROLL_STORAGE_KEY,
      JSON.stringify({ activeTab, positions })
    );
  } catch {
    // ignore storage errors (e.g., private browsing quota)
  }
}

function getWindowScrollY(): number {
  if (typeof window === 'undefined') return 0;
  return (
    window.scrollY ??
    window.pageYOffset ??
    document.documentElement?.scrollTop ??
    document.body?.scrollTop ??
    0
  );
}

function scrollWindowInstant(top: number): void {
  if (typeof window === 'undefined') return;
  const clamped = Math.max(0, Math.round(top));
  const root = document.documentElement;
  const prevBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo(0, clamped);
  root.style.scrollBehavior = prevBehavior;
}

export default function App() {
  const [activeDivision, setActiveDivision] = useState<DivisionId>(() => {
    try {
      const saved = localStorage.getItem('njt_active_division_v1');
      if (saved === 'hoboken' || saved === 'newark') return saved;
    } catch {
      // ignore
    }
    return 'hoboken';
  });

  const store = useCrewBoardStore(activeDivision);
  const timetable = useTimetableStore();
  const rosterStore = useRosterStore();

  const initialTabState = useMemo(() => loadInitialTabScrollState(), []);
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTabState.activeTab);
  const [visitedTabs, setVisitedTabs] = useState<Record<ActiveTab, boolean>>(() => ({
    schedule: initialTabState.activeTab === 'schedule',
    trains: initialTabState.activeTab === 'trains',
    overtime: initialTabState.activeTab === 'overtime',
    roster: initialTabState.activeTab === 'roster',
    deadhead: initialTabState.activeTab === 'deadhead',
    stations: initialTabState.activeTab === 'stations',
    instructions: initialTabState.activeTab === 'instructions',
    import: initialTabState.activeTab === 'import',
  }));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hoboken_theme_v1') === 'dark';
    } catch {
      return false;
    }
  });
  const [themeColorPrefs, setThemeColorPrefs] = useState<ThemeColorPrefs>(() =>
    loadThemeColorPrefs()
  );

  const [detailJobId, setDetailJobId] = useState<string | null>(null);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [colorModalOpen, setColorModalOpen] = useState(false);
  const [versionReloadProgress, setVersionReloadProgress] =
    useState<VersionReloadProgress | null>(null);
  const [versionReloadNotice, setVersionReloadNotice] = useState<string | null>(null);
  const versionReloadDoneRef = useRef(false);
  const versionReloadRunningRef = useRef(false);
  const versionReloadEpochRef = useRef(0);
  const mobileNavRef = useRef<HTMLDivElement>(null);

  const scrollPositionsRef = useRef<Record<ActiveTab, number>>(initialTabState.positions);
  const isRestoringScrollRef = useRef(false);
  const activeTabRef = useRef<ActiveTab>(activeTab);
  activeTabRef.current = activeTab;

  const uiSnapshotRef = useRef<AppUiSnapshot>({
    tab: initialTabState.activeTab,
    detailJobId: null,
    changelogOpen: false,
    sidebarOpen: false,
    colorModalOpen: false,
  });
  uiSnapshotRef.current = {
    tab: activeTab,
    detailJobId,
    changelogOpen,
    sidebarOpen,
    colorModalOpen,
  };

  const historySeqRef = useRef(1);
  const guardedRef = useRef(false);
  const guardUserActivatedRef = useRef(false);
  const rootPosRef = useRef(0);
  const currentPosRef = useRef(initialTabState.activeTab === DEFAULT_TAB ? 0 : 1);
  const pendingGoRef = useRef<{
    targetPos: number;
    replaceAfterPop: AppUiSnapshot | null;
    pushAfterPop: AppUiSnapshot | null;
    timerId: number | null;
  } | null>(null);

  const clearPendingGo = useCallback(() => {
    const pending = pendingGoRef.current;
    if (pending?.timerId !== null && pending?.timerId !== undefined) {
      window.clearTimeout(pending.timerId);
    }
    pendingGoRef.current = null;
  }, []);

  const getLiveHistoryPos = useCallback((): number => {
    if (typeof window !== 'undefined' && window.history) {
      const state = readAppHistoryState(window.history.state);
      if (state && state.kind === 'screen') {
        return state.pos;
      }
      if (state && state.kind === 'guard') {
        return state.pos;
      }
    }
    return currentPosRef.current;
  }, []);

  const pushUiSnapshot = useCallback(
    (nextSnapshot: AppUiSnapshot) => {
      if (isSameAppSnapshot(nextSnapshot, uiSnapshotRef.current)) return;
      uiSnapshotRef.current = nextSnapshot;
      if (typeof window === 'undefined' || !window.history) return;
      if (pendingGoRef.current) {
        pendingGoRef.current.pushAfterPop = nextSnapshot;
        return;
      }
      const nextPos = getLiveHistoryPos() + 1;
      currentPosRef.current = nextPos;
      const seq = historySeqRef.current++;
      try {
        window.history.pushState(
          createScreenHistoryState(
            nextSnapshot,
            seq,
            nextPos,
            guardedRef.current,
            rootPosRef.current
          ),
          '',
          getCurrentBaseUrl()
        );
      } catch {
        // ignore History API restrictions in sandboxed / private WebViews
      }
    },
    [getLiveHistoryPos]
  );

  const replaceUiSnapshot = useCallback(
    (nextSnapshot: AppUiSnapshot) => {
      uiSnapshotRef.current = nextSnapshot;
      if (typeof window === 'undefined' || !window.history) return;
      if (pendingGoRef.current) {
        if (pendingGoRef.current.pushAfterPop) {
          pendingGoRef.current.pushAfterPop = nextSnapshot;
        } else {
          pendingGoRef.current.replaceAfterPop = nextSnapshot;
        }
        return;
      }
      const pos = Math.max(rootPosRef.current, getLiveHistoryPos());
      currentPosRef.current = pos;
      const seq = historySeqRef.current++;
      try {
        window.history.replaceState(
          createScreenHistoryState(
            nextSnapshot,
            seq,
            pos,
            guardedRef.current,
            rootPosRef.current
          ),
          '',
          getCurrentBaseUrl()
        );
      } catch {
        // ignore History API restrictions in sandboxed / private WebViews
      }
    },
    [getLiveHistoryPos]
  );

  const applySnapshotFromHistory = useCallback((nextSnapshot: AppUiSnapshot) => {
    scrollPositionsRef.current[activeTabRef.current] = getWindowScrollY();
    persistTabScrollState(nextSnapshot.tab, scrollPositionsRef.current);
    uiSnapshotRef.current = nextSnapshot;
    setVisitedTabs((prev) => (prev[nextSnapshot.tab] ? prev : { ...prev, [nextSnapshot.tab]: true }));
    setActiveTab(nextSnapshot.tab);
    setDetailJobId(nextSnapshot.detailJobId);
    setChangelogOpen(nextSnapshot.changelogOpen);
    setSidebarOpen(nextSnapshot.sidebarOpen);
    setColorModalOpen(nextSnapshot.colorModalOpen);
  }, []);

  const popToTargetPos = useCallback(
    (targetPos: number, replaceAfterPop: AppUiSnapshot | null) => {
      if (typeof window === 'undefined' || !window.history) return;
      const livePos = pendingGoRef.current ? pendingGoRef.current.targetPos : getLiveHistoryPos();
      const delta = livePos - targetPos;
      if (delta <= 0) {
        if (replaceAfterPop) {
          replaceUiSnapshot(replaceAfterPop);
        }
        return;
      }
      if (typeof window.history.length === 'number' && delta >= window.history.length) {
        replaceUiSnapshot(replaceAfterPop ?? uiSnapshotRef.current);
        return;
      }
      clearPendingGo();
      const timerId = window.setTimeout(() => {
        pendingGoRef.current = null;
      }, 250);
      pendingGoRef.current = {
        targetPos,
        replaceAfterPop,
        pushAfterPop: null,
        timerId,
      };
      currentPosRef.current = targetPos;
      try {
        window.history.go(-delta);
      } catch {
        clearPendingGo();
        currentPosRef.current = livePos;
      }
    },
    [clearPendingGo, getLiveHistoryPos, replaceUiSnapshot]
  );

  const popCurrentOverlays = useCallback(() => {
    const tabBasePos = getTabBasePos(uiSnapshotRef.current.tab, rootPosRef.current);
    popToTargetPos(tabBasePos, null);
  }, [popToTargetPos]);

  const openSidebar = useCallback(() => {
    setSidebarOpen(true);
    if (!uiSnapshotRef.current.sidebarOpen) {
      pushUiSnapshot({ ...uiSnapshotRef.current, sidebarOpen: true });
    }
  }, [pushUiSnapshot]);

  const closeSidebar = useCallback(() => {
    setSidebarOpen(false);
    if (uiSnapshotRef.current.sidebarOpen) {
      uiSnapshotRef.current = { ...uiSnapshotRef.current, sidebarOpen: false };
      popCurrentOverlays();
    }
  }, [popCurrentOverlays]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.history) return;

    const hasUserActivation = (): boolean => {
      const navWithActivation = window.navigator as Navigator & {
        userActivation?: { isActive?: boolean };
      };
      if (navWithActivation.userActivation) {
        return navWithActivation.userActivation.isActive === true;
      }
      return true;
    };

    const existing = readAppHistoryState(window.history.state);
    const isReload = isPageReload();
    const initialSnapshot: AppUiSnapshot = { ...uiSnapshotRef.current };
    const guarded = shouldGuardRootHistory(existing);
    guardedRef.current = guarded;
    guardUserActivatedRef.current = false;
    const initialRootPos = existing?.guarded ? existing.rootPos : getRootScreenPos(guarded);
    rootPosRef.current = initialRootPos;
    markHistoryBooted(guarded);

    const ensureGuardedChainFromZero = (targetSnapshot: AppUiSnapshot) => {
      const guardSeq = historySeqRef.current++;
      const rootSeq = historySeqRef.current++;
      rootPosRef.current = 1;
      window.history.replaceState(
        createGuardHistoryState(guardSeq, 0, 1),
        '',
        getCurrentBaseUrl()
      );
      window.history.pushState(
        createScreenHistoryState({ ...DEFAULT_UI_SNAPSHOT }, rootSeq, 1, true, 1),
        '',
        getCurrentBaseUrl()
      );
      if (targetSnapshot.tab !== DEFAULT_TAB) {
        const tabSeq = historySeqRef.current++;
        window.history.pushState(
          createScreenHistoryState(targetSnapshot, tabSeq, 2, true, 1),
          '',
          getCurrentBaseUrl()
        );
        currentPosRef.current = 2;
      } else {
        currentPosRef.current = 1;
      }
    };

    try {
      if (existing && existing.kind === 'guard') {
        historySeqRef.current = Math.max(historySeqRef.current, existing.seq + 1);
        guardedRef.current = true;
        const nextRootPos = existing.pos + 1;
        rootPosRef.current = nextRootPos;
        window.history.pushState(
          createScreenHistoryState(
            { ...DEFAULT_UI_SNAPSHOT },
            historySeqRef.current++,
            nextRootPos,
            true,
            nextRootPos
          ),
          '',
          getCurrentBaseUrl()
        );
        if (initialSnapshot.tab !== DEFAULT_TAB) {
          window.history.pushState(
            createScreenHistoryState(
              initialSnapshot,
              historySeqRef.current++,
              nextRootPos + 1,
              true,
              nextRootPos
            ),
            '',
            getCurrentBaseUrl()
          );
          currentPosRef.current = nextRootPos + 1;
        } else {
          currentPosRef.current = nextRootPos;
        }
      } else if (existing && existing.kind === 'screen' && isReload) {
        historySeqRef.current = Math.max(historySeqRef.current, existing.seq + 1);
        if (guarded && !existing.guarded && existing.pos === 0) {
          ensureGuardedChainFromZero(initialSnapshot);
        } else if (
          !guarded &&
          existing.pos === 1 &&
          initialSnapshot.tab !== DEFAULT_TAB &&
          window.history.length <= 1
        ) {
          rootPosRef.current = 0;
          window.history.replaceState(
            createScreenHistoryState({ ...DEFAULT_UI_SNAPSHOT }, historySeqRef.current++, 0, false, 0),
            '',
            getCurrentBaseUrl()
          );
          window.history.pushState(
            createScreenHistoryState(initialSnapshot, historySeqRef.current++, 1, false, 0),
            '',
            getCurrentBaseUrl()
          );
          currentPosRef.current = 1;
        } else {
          const restoredRootPos = existing.guarded ? existing.rootPos : initialRootPos;
          rootPosRef.current = restoredRootPos;
          const restoredPos = Math.max(restoredRootPos, existing.pos);
          currentPosRef.current = restoredPos;
          window.history.replaceState(
            createScreenHistoryState(
              initialSnapshot,
              historySeqRef.current++,
              restoredPos,
              guarded,
              restoredRootPos
            ),
            '',
            getCurrentBaseUrl()
          );
        }
      } else {
        if (existing) {
          historySeqRef.current = Math.max(historySeqRef.current, existing.seq + 1);
        }
        if (guarded) {
          ensureGuardedChainFromZero(initialSnapshot);
        } else if (initialSnapshot.tab !== DEFAULT_TAB) {
          rootPosRef.current = 0;
          window.history.replaceState(
            createScreenHistoryState({ ...DEFAULT_UI_SNAPSHOT }, historySeqRef.current++, 0, false, 0),
            '',
            getCurrentBaseUrl()
          );
          window.history.pushState(
            createScreenHistoryState(initialSnapshot, historySeqRef.current++, 1, false, 0),
            '',
            getCurrentBaseUrl()
          );
          currentPosRef.current = 1;
        } else {
          rootPosRef.current = 0;
          window.history.replaceState(
            createScreenHistoryState(initialSnapshot, historySeqRef.current++, 0, false, 0),
            '',
            getCurrentBaseUrl()
          );
          currentPosRef.current = 0;
        }
      }
    } catch {
      // ignore History API restrictions
    }

    const upgradeGuardWithUserActivation = (ev: Event) => {
      if (!ev.isTrusted) return;
      if (!guardedRef.current && !detectStandalone()) return;
      if (guardUserActivatedRef.current) return;
      if (pendingGoRef.current) return;
      if (!hasUserActivation()) return;

      const liveState = readAppHistoryState(window.history.state);
      const livePos = liveState ? liveState.pos : currentPosRef.current;
      if (liveState?.kind === 'screen' && livePos !== rootPosRef.current) {
        return;
      }

      try {
        guardedRef.current = true;
        markHistoryBooted(true);
        const guardPos = Math.max(0, livePos);
        const nextRootPos = guardPos + 1;
        const currentSnap = { ...uiSnapshotRef.current };
        rootPosRef.current = nextRootPos;
        currentPosRef.current = nextRootPos;
        window.history.replaceState(
          createGuardHistoryState(historySeqRef.current++, guardPos, nextRootPos),
          '',
          getCurrentBaseUrl()
        );
        window.history.pushState(
          createScreenHistoryState(currentSnap, historySeqRef.current++, nextRootPos, true, nextRootPos),
          '',
          getCurrentBaseUrl()
        );
        guardUserActivatedRef.current = true;
      } catch {
        // ignore History API restrictions
      }
    };

    const restoreScreenSafely = (targetSnap: AppUiSnapshot, asGuardTrap: boolean) => {
      guardUserActivatedRef.current = hasUserActivation();
      try {
        if (asGuardTrap || guardedRef.current || detectStandalone()) {
          guardedRef.current = true;
          markHistoryBooted(true);
          const incomingState = readAppHistoryState(window.history.state);
          if (incomingState && incomingState.kind === 'guard') {
            const pushedRootPos = incomingState.pos + 1;
            rootPosRef.current = pushedRootPos;
            window.history.pushState(
              createScreenHistoryState(
                { ...DEFAULT_UI_SNAPSHOT },
                historySeqRef.current++,
                pushedRootPos,
                true,
                pushedRootPos
              ),
              '',
              getCurrentBaseUrl()
            );
            if (targetSnap.tab !== DEFAULT_TAB || hasOpenOverlay(targetSnap)) {
              const targetPos = pushedRootPos + 1;
              window.history.pushState(
                createScreenHistoryState(
                  targetSnap,
                  historySeqRef.current++,
                  targetPos,
                  true,
                  pushedRootPos
                ),
                '',
                getCurrentBaseUrl()
              );
              currentPosRef.current = targetPos;
            } else {
              currentPosRef.current = pushedRootPos;
            }
          } else {
            const guardPos = 0;
            const rootScreenPos = 1;
            rootPosRef.current = rootScreenPos;
            window.history.replaceState(
              createGuardHistoryState(historySeqRef.current++, guardPos, rootScreenPos),
              '',
              getCurrentBaseUrl()
            );
            window.history.pushState(
              createScreenHistoryState(
                { ...DEFAULT_UI_SNAPSHOT },
                historySeqRef.current++,
                rootScreenPos,
                true,
                rootScreenPos
              ),
              '',
              getCurrentBaseUrl()
            );
            if (targetSnap.tab !== DEFAULT_TAB || hasOpenOverlay(targetSnap)) {
              const targetPos = rootScreenPos + 1;
              window.history.pushState(
                createScreenHistoryState(
                  targetSnap,
                  historySeqRef.current++,
                  targetPos,
                  true,
                  rootScreenPos
                ),
                '',
                getCurrentBaseUrl()
              );
              currentPosRef.current = targetPos;
            } else {
              currentPosRef.current = rootScreenPos;
            }
          }
        } else {
          rootPosRef.current = 0;
          currentPosRef.current = 0;
          window.history.replaceState(
            createScreenHistoryState(targetSnap, historySeqRef.current++, 0, false, 0),
            '',
            getCurrentBaseUrl()
          );
        }
      } catch {
        // ignore History API restrictions
      }
      applySnapshotFromHistory(targetSnap);
      if (!hasOpenOverlay(targetSnap) && document.body.style.overflow === 'hidden') {
        document.body.style.overflow = '';
      }
    };

    const handlePopState = (event: PopStateEvent) => {
      const incoming = readAppHistoryState(event.state);
      const pending = pendingGoRef.current;
      if (pending) {
        clearPendingGo();
      }

      if (pending?.replaceAfterPop) {
        const replaceTarget = pending.replaceAfterPop;
        if (!incoming || incoming.kind === 'guard') {
          restoreScreenSafely(replaceTarget, incoming?.kind === 'guard');
        } else {
          if (incoming.guarded) {
            guardedRef.current = true;
            rootPosRef.current = incoming.rootPos;
          }
          currentPosRef.current = incoming.pos;
          try {
            window.history.replaceState(
              createScreenHistoryState(
                replaceTarget,
                historySeqRef.current++,
                incoming.pos,
                guardedRef.current,
                rootPosRef.current
              ),
              '',
              getCurrentBaseUrl()
            );
          } catch {
            // ignore
          }
          applySnapshotFromHistory(replaceTarget);
        }
        if (pending.pushAfterPop) {
          pushUiSnapshot(pending.pushAfterPop);
        }
        return;
      }

      if (!incoming) {
        if (guardedRef.current || detectStandalone()) {
          restoreScreenSafely(pending?.pushAfterPop ?? { ...DEFAULT_UI_SNAPSHOT }, false);
        }
        return;
      }

      if (incoming.kind === 'guard') {
        restoreScreenSafely(pending?.pushAfterPop ?? { ...DEFAULT_UI_SNAPSHOT }, true);
        return;
      }

      if (incoming.guarded) {
        guardedRef.current = true;
        rootPosRef.current = incoming.rootPos;
      }
      currentPosRef.current = incoming.pos;

      if (pending?.pushAfterPop) {
        const nextSnap = pending.pushAfterPop;
        const nextPos = incoming.pos + 1;
        currentPosRef.current = nextPos;
        try {
          window.history.pushState(
            createScreenHistoryState(
              nextSnap,
              historySeqRef.current++,
              nextPos,
              guardedRef.current,
              rootPosRef.current
            ),
            '',
            getCurrentBaseUrl()
          );
        } catch {
          // ignore
        }
        applySnapshotFromHistory(nextSnap);
        return;
      }

      if (!isSameAppSnapshot(incoming.snapshot, uiSnapshotRef.current)) {
        applySnapshotFromHistory(incoming.snapshot);
      } else {
        uiSnapshotRef.current = incoming.snapshot;
      }
      if (!hasOpenOverlay(incoming.snapshot) && document.body.style.overflow === 'hidden') {
        document.body.style.overflow = '';
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      const rootEl = document.getElementById('root');
      if (!rootEl || rootEl.childElementCount === 0) {
        window.location.reload();
        return;
      }
      if (!event.persisted) return;
      const state = readAppHistoryState(window.history.state);
      if (state && state.kind === 'screen') {
        if (state.guarded) {
          guardedRef.current = true;
          rootPosRef.current = state.rootPos;
        }
        currentPosRef.current = state.pos;
        applySnapshotFromHistory(state.snapshot);
      } else if (state && state.kind === 'guard') {
        restoreScreenSafely({ ...DEFAULT_UI_SNAPSHOT }, true);
      } else if (guardedRef.current || detectStandalone()) {
        restoreScreenSafely({ ...DEFAULT_UI_SNAPSHOT }, false);
      } else {
        currentPosRef.current = 0;
        applySnapshotFromHistory({ ...DEFAULT_UI_SNAPSHOT });
      }
      if (!hasOpenOverlay(uiSnapshotRef.current) && document.body.style.overflow === 'hidden') {
        document.body.style.overflow = '';
      }
    };

    window.addEventListener('pointerup', upgradeGuardWithUserActivation, true);
    window.addEventListener('click', upgradeGuardWithUserActivation, true);
    window.addEventListener('keydown', upgradeGuardWithUserActivation, true);
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      clearPendingGo();
      window.removeEventListener('pointerup', upgradeGuardWithUserActivation, true);
      window.removeEventListener('click', upgradeGuardWithUserActivation, true);
      window.removeEventListener('keydown', upgradeGuardWithUserActivation, true);
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [applySnapshotFromHistory, clearPendingGo, pushUiSnapshot]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSidebar();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [sidebarOpen, closeSidebar]);

  useEffect(() => {
    const navEl = mobileNavRef.current;
    if (!navEl) return;
    const activeBtn = navEl.querySelector<HTMLElement>('[aria-current="page"]');
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem('njt_active_division_v1', activeDivision);
    } catch {
      // ignore
    }
  }, [activeDivision]);

  useEffect(() => {
    applyThemeColorPrefs(themeColorPrefs);
    saveThemeColorPrefs(themeColorPrefs);
  }, [themeColorPrefs]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    const themeColor = getSurfaceThemeColor(themeColorPrefs.surface, darkMode);
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', themeColor);
    });
    const statusBarMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (statusBarMeta) {
      statusBarMeta.setAttribute('content', darkMode ? 'black-translucent' : 'default');
    }
    try {
      localStorage.setItem('hoboken_theme_v1', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode, themeColorPrefs.surface]);

  const handleSelectDivision = useCallback((next: DivisionId) => {
    setActiveDivision((prev) => (prev === next ? prev : next));
  }, []);

  // Look up detail job across the entire pooled crew board resource
  const detailJob = useMemo(
    () => (detailJobId ? store.pooledJobs.find((j) => j.id === detailJobId) || null : null),
    [detailJobId, store.pooledJobs]
  );

  const pinnedWorkingDays = useMemo(() => {
    const job = store.pinnedMyJob;
    if (!job) return '—';
    const workedSet = new Set<DayCode>();
    for (const rule of job.regularSchedules) {
      for (const day of rule.days) {
        workedSet.add(day);
      }
    }
    if (workedSet.size > 0) {
      return formatDaysLabel(ALL_DAYS.filter((d) => workedSet.has(d))) || '—';
    }
    if (job.reliefDays && job.reliefDays.length > 0 && job.reliefDays.length < ALL_DAYS.length) {
      return formatDaysLabel(ALL_DAYS.filter((d) => !job.reliefDays.includes(d))) || '—';
    }
    const labels = Array.from(
      new Set(job.regularSchedules.map((r) => r.daysLabel.trim()).filter(Boolean))
    );
    return labels.length > 0 ? labels.join(' ') : '—';
  }, [store.pinnedMyJob]);

  const pinnedWeeklyOvertime = useMemo(() => {
    const job = store.pinnedMyJob;
    if (!job) return '—';
    let isFlagmanJob = isCrewJobFlagman(job);
    let hasWorkingDutyTime = jobHasAnyWorkingDutyTime(
      job,
      timetable.getOffDutyTime,
      store.todayIso
    );
    const weekDates = getWeekDates(store.todayIso);
    const dailyOvertimeInputs: Array<DailyOvertimeInput | null> = [];
    let hasAnyWorkingDay = false;
    let hasHolidayOff = false;
    let hasDrillDay = false;
    for (const d of weekDates) {
      const dateJob = store.getJobForDate(job, d);
      if (isCrewJobFlagman(dateJob)) {
        isFlagmanJob = true;
      }
      const row = resolveJobForDate(dateJob, d, [], null);
      if (row.status === 'RELIEF' || row.status === 'UNSCHEDULED') {
        dailyOvertimeInputs.push(null);
        continue;
      }
      if (row.status === 'HOLIDAY_OFF') {
        hasHolidayOff = true;
        dailyOvertimeInputs.push(null);
        continue;
      }
      hasAnyWorkingDay = true;
      const isWorkingHoliday = row.status === 'HOLIDAY' || Boolean(row.holidayName);
      const offDuty = timetable.getOffDutyTime(row.assignment, {
        dayCode: row.dayCode,
        isHoliday: Boolean(row.usesHolidayTimetable),
        role: dateJob.role,
        terminal: dateJob.terminal,
        targetDate: row.date,
        onDuty: row.onDuty,
        notes: dateJob.notes,
      });
      if (offDuty === 'Drill') {
        hasDrillDay = true;
      }
      const duration = calculateDurationMinutes(row.onDuty, offDuty);
      if (hasValidDutyTime(offDuty) || duration !== null) {
        hasWorkingDutyTime = true;
      }
      dailyOvertimeInputs.push({
        durationMinutes: duration,
        isHoliday: isWorkingHoliday,
        isWorking: true,
      });
    }
    if (isFlagmanJob && !hasWorkingDutyTime) return 'Flag';
    if (hasDrillDay) return 'Drill';
    const computedOt = calculateWeeklyOvertimeMinutes(dailyOvertimeInputs);
    const finalOt =
      computedOt !== null ? computedOt : !hasAnyWorkingDay && hasHolidayOff ? 0 : null;
    return formatDurationMinutes(finalOt);
  }, [store.pinnedMyJob, store.todayIso, store.getJobForDate, timetable.getOffDutyTime]);

  const [overtimeWarmReady, setOvertimeWarmReady] = useState(false);

  // Pre-warm all visible tabs and weekly overtime calculations right after first paint
  // so first-click switching to any tab is instantaneous with zero mount/compute lag.
  useEffect(() => {
    let cancelled = false;
    const warmAll = () => {
      if (cancelled) return;
      setVisitedTabs((prev) => {
        if (
          prev.schedule &&
          prev.trains &&
          prev.overtime &&
          prev.roster &&
          prev.deadhead &&
          prev.instructions &&
          prev.import
        ) {
          return prev;
        }
        return {
          ...prev,
          schedule: true,
          trains: true,
          overtime: true,
          roster: true,
          deadhead: true,
          instructions: true,
          import: true,
        };
      });
      setOvertimeWarmReady(true);
    };

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    let idleId: number | null = null;
    let timerId: number | null = null;
    const rafId = window.requestAnimationFrame(() => {
      if (typeof w.requestIdleCallback === 'function') {
        idleId = w.requestIdleCallback(warmAll, { timeout: 120 });
      } else {
        timerId = window.setTimeout(warmAll, 32);
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (idleId !== null) w.cancelIdleCallback?.(idleId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'overtime' && !overtimeWarmReady) {
      setOvertimeWarmReady(true);
    }
  }, [activeTab, overtimeWarmReady]);

  const [overtimeViewState, setOvertimeViewState] = useState<OvertimeViewState>(
    DEFAULT_OVERTIME_VIEW_STATE
  );

  const shouldComputeOvertime =
    (overtimeWarmReady || activeTab === 'overtime') &&
    store.pooledJobs.length > 0 &&
    !timetable.isLoading;

  const overtimeHolidayWeekOptions = useMemo(
    () => getHolidayWeekOptions(store.todayIso),
    [store.todayIso]
  );

  const overtimeCurrentWeekStartIso = useMemo(
    () => getWeekDates(store.todayIso)[0],
    [store.todayIso]
  );

  const overtimeTargetDate = useMemo(() => {
    if (overtimeViewState.scheduleMode === 'normal') {
      return store.todayIso;
    }
    const matched =
      overtimeHolidayWeekOptions.find(
        (opt) => opt.weekStartIso === overtimeViewState.weekStartIso
      ) ?? overtimeHolidayWeekOptions[0];
    if (!matched) return store.todayIso;
    return matched.weekStartIso === overtimeCurrentWeekStartIso
      ? store.todayIso
      : matched.weekStartIso;
  }, [
    overtimeViewState.scheduleMode,
    overtimeViewState.weekStartIso,
    overtimeHolidayWeekOptions,
    overtimeCurrentWeekStartIso,
    store.todayIso,
  ]);

  const precomputedOvertimeRows = useMemo(() => {
    if (!shouldComputeOvertime) return undefined;
    return computeJobWeeklyOvertimeRows(
      store.pooledJobs,
      overtimeTargetDate,
      timetable.getOffDutyTime,
      store.getJobForDate,
      {
        ignoreHolidays: overtimeViewState.scheduleMode === 'normal',
        resolveAssignmentCode: timetable.resolveAssignmentCode,
      }
    );
  }, [
    shouldComputeOvertime,
    store.pooledJobs,
    overtimeTargetDate,
    overtimeViewState.scheduleMode,
    timetable.getOffDutyTime,
    timetable.resolveAssignmentCode,
    store.getJobForDate,
  ]);
  const navigateToTab = useCallback(
    (
      nextTab: ActiveTab,
      options?: { resetTargetScroll?: boolean; closeDetailJob?: boolean }
    ) => {
      scrollPositionsRef.current[activeTabRef.current] = getWindowScrollY();
      if (options?.resetTargetScroll) {
        scrollPositionsRef.current[nextTab] = 0;
      }
      persistTabScrollState(nextTab, scrollPositionsRef.current);
      setVisitedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));

      const prevSnapshot = uiSnapshotRef.current;
      const nextSnapshot: AppUiSnapshot = {
        ...prevSnapshot,
        tab: nextTab,
        sidebarOpen: false,
        detailJobId: options?.closeDetailJob ? null : prevSnapshot.detailJobId,
      };

      if (options?.closeDetailJob && prevSnapshot.detailJobId !== null) {
        setDetailJobId(null);
      }
      if (prevSnapshot.sidebarOpen) {
        setSidebarOpen(false);
      }
      if (prevSnapshot.tab !== nextTab) {
        setActiveTab(nextTab);
      }

      if (isSameAppSnapshot(prevSnapshot, nextSnapshot)) {
        return;
      }

      const livePos = pendingGoRef.current ? pendingGoRef.current.targetPos : getLiveHistoryPos();
      const rootPos = rootPosRef.current;

      if (nextTab === DEFAULT_TAB) {
        uiSnapshotRef.current = nextSnapshot;
        if (livePos > rootPos) {
          popToTargetPos(rootPos, null);
        }
        return;
      }

      const targetTabPos = rootPos + 1;
      if (livePos < targetTabPos) {
        pushUiSnapshot(nextSnapshot);
      } else if (livePos === targetTabPos) {
        replaceUiSnapshot(nextSnapshot);
      } else {
        uiSnapshotRef.current = nextSnapshot;
        popToTargetPos(targetTabPos, nextSnapshot);
      }
    },
    [getLiveHistoryPos, popToTargetPos, pushUiSnapshot, replaceUiSnapshot]
  );

  const handleOpenImport = useCallback(() => {
    navigateToTab('import');
  }, [navigateToTab]);

  const handleSelectJobDetail = useCallback(
    (job: CrewJob) => {
      setDetailJobId(job.id);
      if (uiSnapshotRef.current.detailJobId !== job.id) {
        pushUiSnapshot({ ...uiSnapshotRef.current, detailJobId: job.id });
      }
    },
    [pushUiSnapshot]
  );

  const handleCloseJobDetail = useCallback(() => {
    setDetailJobId(null);
    if (uiSnapshotRef.current.detailJobId !== null) {
      uiSnapshotRef.current = { ...uiSnapshotRef.current, detailJobId: null };
      popCurrentOverlays();
    }
  }, [popCurrentOverlays]);

  const handleOpenChangelog = useCallback(() => {
    const prevSnapshot = uiSnapshotRef.current;
    const nextSnapshot: AppUiSnapshot = {
      ...prevSnapshot,
      sidebarOpen: false,
      changelogOpen: true,
    };
    if (prevSnapshot.sidebarOpen) {
      setSidebarOpen(false);
    }
    setChangelogOpen(true);
    if (prevSnapshot.sidebarOpen) {
      replaceUiSnapshot(nextSnapshot);
    } else if (!prevSnapshot.changelogOpen) {
      pushUiSnapshot(nextSnapshot);
    }
  }, [pushUiSnapshot, replaceUiSnapshot]);

  const handleCloseChangelog = useCallback(() => {
    setChangelogOpen(false);
    if (uiSnapshotRef.current.changelogOpen) {
      uiSnapshotRef.current = { ...uiSnapshotRef.current, changelogOpen: false };
      popCurrentOverlays();
    }
  }, [popCurrentOverlays]);

  const handleColorModalOpenChange = useCallback(
    (nextOpen: boolean) => {
      setColorModalOpen(nextOpen);
      if (nextOpen && !uiSnapshotRef.current.colorModalOpen) {
        pushUiSnapshot({ ...uiSnapshotRef.current, colorModalOpen: true });
      } else if (!nextOpen && uiSnapshotRef.current.colorModalOpen) {
        uiSnapshotRef.current = { ...uiSnapshotRef.current, colorModalOpen: false };
        popCurrentOverlays();
      }
    },
    [popCurrentOverlays, pushUiSnapshot]
  );

  const handleSelectMyJob = useCallback(
    (jobId: string, targetDivision?: DivisionId) => {
      if (targetDivision) {
        handleSelectDivision(targetDivision);
      }
      store.setSelectedJobId(jobId, targetDivision);
    },
    [handleSelectDivision, store.setSelectedJobId]
  );

  const [scheduleDateTarget, setScheduleDateTarget] = useState<{
    date: string;
    seq: number;
  } | null>(null);

  const handleSelectJobInSchedule = useCallback(
    (job: CrewJob, targetDate?: string) => {
      const targetDiv = job.division || 'hoboken';
      const matchedPooledJob =
        store.pooledJobs.find((j) => j.id === job.id) ||
        store.pooledJobs.find(
          (j) =>
            (j.division || 'hoboken') === targetDiv &&
            j.symbol.trim().toUpperCase() === job.symbol.trim().toUpperCase() &&
            j.role.trim().toUpperCase() === job.role.trim().toUpperCase()
        );
      const resolvedJobId = matchedPooledJob?.id || job.id;
      handleSelectDivision(targetDiv);
      store.setSelectedJobId(resolvedJobId, targetDiv);
      if (targetDate) {
        setScheduleDateTarget((prev) => ({ date: targetDate, seq: (prev?.seq ?? 0) + 1 }));
      }
      navigateToTab('schedule', { resetTargetScroll: true, closeDetailJob: true });
    },
    [store.pooledJobs, handleSelectDivision, store.setSelectedJobId, navigateToTab]
  );

  const handleViewJobInSchedule = useCallback(
    (id: string) => {
      const targetJob = store.pooledJobs.find((j) => j.id === id);
      const targetDiv = targetJob?.division || 'hoboken';
      handleSelectDivision(targetDiv);
      store.setSelectedJobId(id, targetDiv);
      navigateToTab('schedule', { resetTargetScroll: true, closeDetailJob: true });
    },
    [store.pooledJobs, handleSelectDivision, store.setSelectedJobId, navigateToTab]
  );

  const [isManualReloading, setIsManualReloading] = useState(false);

  const handleClearAllUploads = useCallback(() => {
    versionReloadEpochRef.current += 1;
    versionReloadRunningRef.current = false;
    versionReloadDoneRef.current = true;
    markCurrentAppBuildId();
    setIsManualReloading(false);
    setVersionReloadProgress(null);
    setVersionReloadNotice(null);
    store.clearAllSources();
    timetable.clearAllTimetable();
    rosterStore.clearRoster();
    void clearAllRawSourceFiles();
    setDetailJobId(null);
    setScheduleDateTarget(null);
    if (uiSnapshotRef.current.detailJobId !== null) {
      uiSnapshotRef.current = { ...uiSnapshotRef.current, detailJobId: null };
      popCurrentOverlays();
    }
    setOvertimeViewState(DEFAULT_OVERTIME_VIEW_STATE);
  }, [store.clearAllSources, timetable.clearAllTimetable, rosterStore.clearRoster, popCurrentOverlays]);

  const handleReloadAllUploads = useCallback(
    async (
      onProgress?: (progress: VersionReloadProgress) => void
    ): Promise<VersionReloadResult | null> => {
      if (versionReloadRunningRef.current) return null;
      versionReloadRunningRef.current = true;
      setIsManualReloading(true);
      setVersionReloadNotice(null);
      const startEpoch = versionReloadEpochRef.current;

      try {
        const result = await reloadAllFilesForNewVersion({
          isAborted: () => versionReloadEpochRef.current !== startEpoch,
          importSourceJobs: (...args) =>
            versionReloadContextRef.current.importSourceJobs(...args),
          importTimetable: (...args) =>
            versionReloadContextRef.current.importTimetable(...args),
          mergeBulletin: (...args) =>
            versionReloadContextRef.current.mergeBulletin(...args),
          saveRoster: (...args) =>
            versionReloadContextRef.current.saveRoster(...args),
          reprocessCrewBoardEntries: () =>
            versionReloadContextRef.current.reprocessCrewBoardEntries(),
          reprocessTimetableEntries: () =>
            versionReloadContextRef.current.reprocessTimetableEntries(),
          onProgress: (progress) => {
            if (versionReloadEpochRef.current === startEpoch) {
              onProgress?.(progress);
            }
          },
        });
        if (versionReloadEpochRef.current === startEpoch) {
          versionReloadDoneRef.current = true;
        }
        return result;
      } finally {
        versionReloadRunningRef.current = false;
        setIsManualReloading(false);
      }
    },
    []
  );

  const versionReloadContextRef = useRef({
    hasLoadedFiles: false,
    importSourceJobs: store.importSourceJobs,
    importTimetable: timetable.importTimetable,
    mergeBulletin: store.mergeBulletin,
    saveRoster: rosterStore.setRoster,
    reprocessCrewBoardEntries: store.reprocessAllEntries,
    reprocessTimetableEntries: timetable.reprocessAllEntries,
  });
  versionReloadContextRef.current = {
    hasLoadedFiles:
      store.sources.hoboken.files.length > 0 ||
      store.sources.newark.files.length > 0 ||
      store.scheduledCrewBoards.hoboken.length > 0 ||
      store.scheduledCrewBoards.newark.length > 0 ||
      timetable.sources.hoboken.files.length > 0 ||
      timetable.sources.newark.files.length > 0 ||
      timetable.scheduledTimetables.hoboken.length > 0 ||
      timetable.scheduledTimetables.newark.length > 0 ||
      store.bulletins.length > 0 ||
      Boolean(rosterStore.roster),
    importSourceJobs: store.importSourceJobs,
    importTimetable: timetable.importTimetable,
    mergeBulletin: store.mergeBulletin,
    saveRoster: rosterStore.setRoster,
    reprocessCrewBoardEntries: store.reprocessAllEntries,
    reprocessTimetableEntries: timetable.reprocessAllEntries,
  };

  useEffect(() => {
    return () => {
      versionReloadEpochRef.current += 1;
      versionReloadRunningRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (store.isLoading || timetable.isLoading || rosterStore.isLoading) return;
    if (versionReloadDoneRef.current || versionReloadRunningRef.current) return;

    const versionCheck = checkNeedsVersionFileReload(
      versionReloadContextRef.current.hasLoadedFiles
    );
    if (!versionCheck.needsReload) {
      versionReloadDoneRef.current = true;
      return;
    }

    versionReloadRunningRef.current = true;
    const startEpoch = versionReloadEpochRef.current;

    void reloadAllFilesForNewVersion({
      isAborted: () => versionReloadEpochRef.current !== startEpoch,
      importSourceJobs: (...args) => versionReloadContextRef.current.importSourceJobs(...args),
      importTimetable: (...args) => versionReloadContextRef.current.importTimetable(...args),
      mergeBulletin: (...args) => versionReloadContextRef.current.mergeBulletin(...args),
      saveRoster: (...args) => versionReloadContextRef.current.saveRoster(...args),
      reprocessCrewBoardEntries: () =>
        versionReloadContextRef.current.reprocessCrewBoardEntries(),
      reprocessTimetableEntries: () =>
        versionReloadContextRef.current.reprocessTimetableEntries(),
      onProgress: (progress) => {
        if (versionReloadEpochRef.current === startEpoch) {
          setVersionReloadProgress(progress);
        }
      },
    })
      .then((result) => {
        versionReloadRunningRef.current = false;
        if (versionReloadEpochRef.current !== startEpoch) return;
        versionReloadDoneRef.current = true;
        setVersionReloadProgress(null);
        if (!result.aborted && result.reloadedCount > 0) {
          setVersionReloadNotice(
            `Updated to Version ${CURRENT_APP_VERSION} — reloaded ${result.reloadedCount} ${
              result.reloadedCount === 1 ? 'file' : 'files'
            }.`
          );
        }
      })
      .catch(() => {
        versionReloadRunningRef.current = false;
        if (versionReloadEpochRef.current !== startEpoch) return;
        versionReloadDoneRef.current = true;
        setVersionReloadProgress(null);
        markCurrentAppBuildId();
      });
  }, [store.isLoading, timetable.isLoading, rosterStore.isLoading]);

  useEffect(() => {
    if (!versionReloadNotice) return;
    const timer = window.setTimeout(() => setVersionReloadNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [versionReloadNotice]);

  const [appUpdateState, setAppUpdateState] = useState<AppUpdateState>(() => getAppUpdateState());
  const [dismissedUpdateKey, setDismissedUpdateKey] = useState<string | null>(null);

  useEffect(() => {
    setAppUpdateState(getAppUpdateState());
    return subscribeToAppUpdateState(setAppUpdateState);
  }, []);

  const handleApplyAppUpdate = useCallback(() => applyAppUpdate(), []);
  const handleCheckAppUpdate = useCallback(() => checkForAppUpdate({ force: true }), []);

  const currentUpdateKey =
    appUpdateState.remoteBuildId || (appUpdateState.updateAvailable ? 'waiting' : null);
  const showUpdateNotice =
    appUpdateState.updateAvailable && dismissedUpdateKey !== currentUpdateKey;

  useLayoutEffect(() => {
    const targetY = scrollPositionsRef.current[activeTab] ?? 0;
    isRestoringScrollRef.current = true;
    scrollWindowInstant(targetY);
    let raf2: number | null = null;
    const raf1 = window.requestAnimationFrame(() => {
      scrollWindowInstant(targetY);
      raf2 = window.requestAnimationFrame(() => {
        scrollWindowInstant(targetY);
        isRestoringScrollRef.current = false;
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
      isRestoringScrollRef.current = false;
    };
  }, [activeTab]);

  useEffect(() => {
    let persistTimer: number | null = null;

    const saveCurrentScroll = (immediate: boolean) => {
      if (isRestoringScrollRef.current) return;
      scrollPositionsRef.current[activeTab] = getWindowScrollY();
      if (immediate) {
        if (persistTimer !== null) {
          window.clearTimeout(persistTimer);
          persistTimer = null;
        }
        persistTabScrollState(activeTab, scrollPositionsRef.current);
        return;
      }
      if (persistTimer !== null) {
        window.clearTimeout(persistTimer);
      }
      persistTimer = window.setTimeout(() => {
        persistTimer = null;
        persistTabScrollState(activeTab, scrollPositionsRef.current);
      }, 150);
    };

    const handleScroll = () => saveCurrentScroll(false);
    const handlePageHide = () => saveCurrentScroll(true);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        saveCurrentScroll(true);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (persistTimer !== null) {
        window.clearTimeout(persistTimer);
      }
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeTab]);

  useEffect(() => {
    if (detailJobId && !detailJob) {
      setDetailJobId(null);
      if (uiSnapshotRef.current.detailJobId !== null) {
        uiSnapshotRef.current = { ...uiSnapshotRef.current, detailJobId: null };
        popCurrentOverlays();
      }
    }
  }, [detailJobId, detailJob, popCurrentOverlays]);

  useEffect(() => {
    if (!store.isLoading && store.pooledJobs.length === 0) {
      scrollPositionsRef.current.schedule = 0;
      scrollPositionsRef.current.overtime = 0;
      persistTabScrollState(activeTab, scrollPositionsRef.current);
      setOvertimeViewState((prev) =>
        prev.search === '' &&
        prev.terminalFilter === '' &&
        prev.roleFilter === '' &&
        prev.weekStartIso === null &&
        prev.page === 1 &&
        prev.lastSelectedJobId === null
          ? prev
          : {
              ...prev,
              search: '',
              terminalFilter: '',
              roleFilter: '',
              weekStartIso: null,
              page: 1,
              lastSelectedJobId: null,
            }
      );
    }
  }, [store.isLoading, store.pooledJobs.length, activeTab]);

  useEffect(() => {
    if (!timetable.isLoading && timetable.trains.length === 0) {
      scrollPositionsRef.current.trains = 0;
      persistTabScrollState(activeTab, scrollPositionsRef.current);
    }
  }, [timetable.isLoading, timetable.trains.length, activeTab]);

  useEffect(() => {
    if (!rosterStore.isLoading && !rosterStore.roster) {
      scrollPositionsRef.current.roster = 0;
      persistTabScrollState(activeTab, scrollPositionsRef.current);
    }
  }, [rosterStore.isLoading, rosterStore.roster, activeTab]);

  const currentTabLabel = TAB_LABELS[activeTab];

  return (
    <div className="flex min-h-screen min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={closeSidebar}
        />
      )}

      {/* Left Operational Sidebar */}
      <aside
        className={`no-print pt-safe pb-safe pl-safe fixed inset-y-0 left-0 z-40 flex h-screen h-dvh w-64 shrink-0 flex-col border-r border-slate-200 bg-white transition-transform duration-150 dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-0 lg:h-screen lg:h-dvh lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="relative flex flex-col items-center justify-center border-b border-slate-200 px-4 py-3 text-center dark:border-slate-800">
          <div className="flex items-center justify-center gap-2">
            <img
              src={APP_ICON_DATA_URI}
              alt="Garden State Rail"
              width={28}
              height={28}
              className="h-7 w-7 shrink-0 rounded-md object-cover shadow-xs ring-1 ring-slate-200/80 dark:ring-slate-700/80"
            />
            <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white">
              Garden State Rail
            </span>
          </div>
          <p className="mt-1.5 max-w-[200px] text-[10px] leading-tight text-slate-400 dark:text-slate-500">
            Not affiliated with, endorsed by, or connected to NJ Transit
          </p>
          <button
            type="button"
            onClick={closeSidebar}
            aria-label="Close navigation"
            className="absolute right-2.5 top-2.5 rounded p-1 text-slate-400 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-4">
          {/* Saved My Job Shortcut above Jobs & Trains */}
          <div className="mb-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            {store.pinnedMyJob ? (
              <button
                type="button"
                onClick={() => {
                  if (!store.pinnedMyJob) return;
                  const targetDiv = store.pinnedMyJob.division || 'hoboken';
                  handleSelectDivision(targetDiv);
                  store.setSelectedJobId(store.pinnedMyJob.id, targetDiv);
                  navigateToTab('schedule', { resetTargetScroll: true });
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left transition-colors ${
                  activeTab === 'schedule' && store.activeJob?.id === store.pinnedMyJob.id
                    ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Star className="h-4 w-4 shrink-0 fill-current text-blue-600 dark:text-blue-400" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      My Job
                    </div>
                    <div className="flex items-center gap-1.5 truncate font-mono text-sm font-semibold">
                      <span className="truncate">{store.pinnedMyJob.symbol} {store.pinnedMyJob.role}</span>
                      {isCrewJobFlagman(store.pinnedMyJob) && (
                        <Flag
                          className="h-3.5 w-3.5 shrink-0 fill-amber-500/20 text-amber-600 dark:text-amber-400"
                          aria-label="Flagman"
                        />
                      )}
                    </div>
                  </div>
                </div>
                <div className="min-w-0 max-w-[104px] text-right">
                  <div
                    title={pinnedWorkingDays}
                    className="truncate font-mono text-[11px] text-slate-400 dark:text-slate-500"
                  >
                    {pinnedWorkingDays}
                  </div>
                  <div
                    title={`Overtime: ${pinnedWeeklyOvertime}`}
                    className={`truncate font-mono text-[11px] tabular-nums ${
                      pinnedWeeklyOvertime === 'Flag'
                        ? 'font-semibold text-amber-700 dark:text-amber-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {pinnedWeeklyOvertime === '—' ||
                    pinnedWeeklyOvertime === 'Flag' ||
                    pinnedWeeklyOvertime === 'Drill'
                      ? pinnedWeeklyOvertime
                      : `${pinnedWeeklyOvertime} OT`}
                  </div>
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  navigateToTab('schedule');
                }}
                className="flex w-full items-center gap-2.5 rounded-md border border-dashed border-slate-200 px-3 py-2 text-left text-slate-500 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/50"
              >
                <Star className="h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-medium">My Job</div>
                  <div className="text-[11px] text-slate-400 dark:text-slate-500">
                    None saved
                  </div>
                </div>
              </button>
            )}
          </div>

          {/* Primary Navigation: Jobs, then Trains */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                navigateToTab('schedule');
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === 'schedule'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
              }`}
            >
              <Calendar className="h-4 w-4 shrink-0" />
              <span>Jobs</span>
            </button>

            <button
              type="button"
              onClick={() => {
                navigateToTab('trains');
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === 'trains'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
              }`}
            >
              <TrainFront className="h-4 w-4 shrink-0" />
              <span>Trains</span>
            </button>

            <button
              type="button"
              onClick={() => {
                navigateToTab('overtime');
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === 'overtime'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
              }`}
            >
              <DollarSign className="h-4 w-4 shrink-0" />
              <span>Overtime</span>
            </button>

            <button
              type="button"
              onClick={() => {
                navigateToTab('roster');
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === 'roster'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              <span>Roster</span>
            </button>

            <button
              type="button"
              onClick={() => {
                navigateToTab('deadhead');
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === 'deadhead'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
              }`}
            >
              <Route className="h-4 w-4 shrink-0" />
              <span>Optionals</span>
            </button>

            {SHOW_STATION_CODES_TAB && (
              <button
                type="button"
                onClick={() => {
                  navigateToTab('stations');
                }}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'stations'
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                }`}
              >
                <MapPin className="h-4 w-4 shrink-0" />
                <span>Station Codes</span>
              </button>
            )}
          </div>
        </nav>

        {/* Bottom Utility Navigation (always visible) */}
        <div className="space-y-1 border-t border-slate-200 px-3 py-2.5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              navigateToTab('instructions');
            }}
            className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
              activeTab === 'instructions'
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
            }`}
          >
            <BookOpen className="h-4 w-4 shrink-0" />
            <span>Instructions</span>
          </button>

          <button
            type="button"
            onClick={() => {
              navigateToTab('import');
            }}
            className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
              activeTab === 'import'
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
            }`}
          >
            <FolderSync className="h-4 w-4 shrink-0" />
            <span>Config</span>
          </button>

          <div className="pt-1.5 text-center">
            <button
              type="button"
              onClick={handleOpenChangelog}
              aria-haspopup="dialog"
              className="rounded px-2 py-0.5 font-mono text-[11px] text-slate-400 underline-offset-2 transition-colors hover:text-slate-700 hover:underline dark:text-slate-500 dark:hover:text-slate-300"
            >
              Version {CURRENT_APP_VERSION} · Changelogs
            </button>
            <p className="mt-1 px-1 text-[10px] leading-tight text-slate-400 dark:text-slate-500">
              Not affiliated with, endorsed by, or connected to NJ Transit
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar: Breadcrumb Left — Install & My Job Right */}
        <header className="no-print pt-safe pl-safe pr-safe sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex h-13 items-center justify-between gap-3 px-4 sm:h-14 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={openSidebar}
                aria-label="Open navigation"
                className="flex h-10 w-10 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex min-w-0 items-center gap-2.5 text-sm">
                <h1 className="truncate font-semibold text-slate-900 dark:text-white">
                  {activeTab === 'deadhead'
                    ? 'Optionals (Pulled from utulocal60)'
                    : currentTabLabel}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton />
              {(activeTab === 'schedule' ||
                activeTab === 'trains' ||
                activeTab === 'overtime' ||
                activeTab === 'roster' ||
                activeTab === 'deadhead') && (
                <button
                  type="button"
                  disabled={!store.pinnedMyJob}
                  onClick={() => {
                    if (!store.pinnedMyJob) return;
                    const targetDiv: DivisionId =
                      store.pinnedMyJob.division === 'newark' ? 'newark' : 'hoboken';
                    handleSelectMyJob(store.pinnedMyJob.id, targetDiv);
                    if (activeTab !== 'schedule') {
                      navigateToTab('schedule', { resetTargetScroll: true });
                    }
                  }}
                  title={
                    store.pinnedMyJob
                      ? `Go to My Job (${store.pinnedMyJob.symbol} ${store.pinnedMyJob.role})`
                      : 'No saved My Job yet — use Save Job to save one'
                  }
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:h-9 sm:px-3 sm:text-sm ${
                    !store.pinnedMyJob
                      ? 'border-slate-300 bg-white text-slate-400 opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-500'
                      : activeTab === 'schedule' && store.activeJob?.id === store.pinnedMyJob.id
                        ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <Star
                    className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${
                      activeTab === 'schedule' &&
                      store.pinnedMyJob &&
                      store.activeJob?.id === store.pinnedMyJob.id
                        ? 'fill-current'
                        : ''
                    }`}
                  />
                  <span>My Job</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Active View Canvas */}
        <main className="pl-safe pr-safe mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:pt-6 lg:pb-6">
          {showUpdateNotice && (
            <div
              role="alert"
              aria-live="polite"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="font-semibold">
                  Please Update Version
                  {appUpdateState.remoteVersion &&
                  appUpdateState.remoteVersion !== CURRENT_APP_VERSION
                    ? ` (v${appUpdateState.remoteVersion} available)`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {activeTab !== 'import' && (
                  <button
                    type="button"
                    onClick={handleOpenImport}
                    className="rounded-md border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-100 dark:hover:bg-amber-900"
                  >
                    Go to Config
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDismissedUpdateKey(currentUpdateKey)}
                  aria-label="Dismiss update version notice"
                  className="rounded p-0.5 text-amber-800 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {versionReloadProgress && (
            <div
              role="status"
              aria-live="polite"
              className="mb-4 flex items-center gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200"
            >
              <RefreshCw className="h-4 w-4 shrink-0 animate-spin" />
              <span className="truncate">
                Updating to Version {CURRENT_APP_VERSION} — reloading file{' '}
                {versionReloadProgress.current} of {versionReloadProgress.total} (
                {versionReloadProgress.fileName})...
              </span>
            </div>
          )}

          {!versionReloadProgress && versionReloadNotice && (
            <div
              role="status"
              aria-live="polite"
              className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
            >
              <div className="flex min-w-0 items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="truncate">{versionReloadNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setVersionReloadNotice(null)}
                aria-label="Dismiss version update notice"
                className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {visitedTabs.schedule && (
            <div className={activeTab === 'schedule' ? 'block' : 'hidden'}>
              <MyScheduleView
                allJobs={store.pooledJobs}
                myJob={store.activeJob}
                pinnedMyJobId={store.pinnedMyJobId}
                resolveAssignmentCode={timetable.resolveAssignmentCode}
                getOffDutyTime={timetable.getOffDutyTime}
                onSelectMyJob={handleSelectMyJob}
                onTogglePinMyJob={store.togglePinMyJob}
                onSelectJobDetail={handleSelectJobDetail}
                onOpenImport={handleOpenImport}
                getJobForDate={store.getJobForDate}
                externalDateTarget={scheduleDateTarget}
                isLoading={store.isLoading}
              />
            </div>
          )}

          {visitedTabs.trains && (
            <div className={activeTab === 'trains' ? 'block' : 'hidden'}>
              <TimetableDirectoryView
                trains={timetable.trains}
                yardMoves={timetable.yardMoves}
                jobs={store.pooledJobs}
                getTrainsForDate={timetable.getTrainsForDate}
                getJobsForDate={store.getJobsForDate}
                resolveAssignmentCode={timetable.resolveAssignmentCode}
                onSelectJobInSchedule={handleSelectJobInSchedule}
                onOpenImport={handleOpenImport}
                isLoading={timetable.isLoading}
              />
            </div>
          )}

          {visitedTabs.overtime && (
            <div className={activeTab === 'overtime' ? 'block' : 'hidden'}>
              <OvertimeDirectoryView
                allJobs={store.pooledJobs}
                todayIso={store.todayIso}
                getOffDutyTime={timetable.getOffDutyTime}
                resolveAssignmentCode={timetable.resolveAssignmentCode}
                getJobForDate={store.getJobForDate}
                precomputedRows={precomputedOvertimeRows}
                viewState={overtimeViewState}
                onChangeViewState={setOvertimeViewState}
                onSelectJobInSchedule={handleSelectJobInSchedule}
                onOpenImport={handleOpenImport}
                isLoading={store.isLoading}
              />
            </div>
          )}

          {visitedTabs.roster && (
            <div className={activeTab === 'roster' ? 'block' : 'hidden'}>
              <RosterView
                roster={rosterStore.roster}
                isLoading={rosterStore.isLoading}
                onOpenImport={handleOpenImport}
              />
            </div>
          )}

          {visitedTabs.deadhead && (
            <div className={activeTab === 'deadhead' ? 'block' : 'hidden'}>
              <OptionalsView />
            </div>
          )}

          {visitedTabs.stations && (
            <div className={activeTab === 'stations' ? 'block' : 'hidden'}>
              <StationCodesView />
            </div>
          )}

          {visitedTabs.instructions && (
            <div className={activeTab === 'instructions' ? 'block' : 'hidden'}>
              <InstructionsView />
            </div>
          )}

          {visitedTabs.import && (
            <div className={activeTab === 'import' ? 'block' : 'hidden'}>
              <ImportExportView
                sources={store.sources}
                scheduledCrewBoards={store.scheduledCrewBoards}
                inactiveCrewBoards={store.inactiveCrewBoards}
                timetableSources={timetable.sources}
                scheduledTimetables={timetable.scheduledTimetables}
                inactiveTimetables={timetable.inactiveTimetables}
                bulletins={store.bulletins}
                inactiveBulletins={store.inactiveBulletins}
                roster={rosterStore.roster}
                todayIso={store.todayIso}
                onImportSourceJobs={store.importSourceJobs}
                onImportTimetable={timetable.importTimetable}
                onMergeBulletin={store.mergeBulletin}
                onRemoveBulletin={store.removeBulletin}
                onMarkBulletinFilenameIfInactive={store.markBulletinFilenameIfInactive}
                onRemoveInactiveBulletin={store.removeInactiveBulletin}
                onRemoveSourceFile={store.removeSourceFile}
                onRemoveScheduledSourceFile={store.removeScheduledSourceFile}
                onRemoveInactiveSourceFile={store.removeInactiveSourceFile}
                onRemoveTimetableFile={timetable.removeTimetableFile}
                onRemoveScheduledTimetableFile={timetable.removeScheduledTimetableFile}
                onRemoveInactiveTimetableFile={timetable.removeInactiveTimetableFile}
                onSaveRoster={rosterStore.setRoster}
                onRemoveRoster={rosterStore.clearRoster}
                onReloadAllUploads={handleReloadAllUploads}
                isReloadingAllUploads={isManualReloading || Boolean(versionReloadProgress)}
                onClearAllUploads={handleClearAllUploads}
                themeColorPrefs={themeColorPrefs}
                darkMode={darkMode}
                onChangeThemeColorPrefs={setThemeColorPrefs}
                onChangeDarkMode={setDarkMode}
                colorModalOpen={colorModalOpen}
                onColorModalOpenChange={handleColorModalOpenChange}
                updateAvailable={appUpdateState.updateAvailable}
                remoteVersion={appUpdateState.remoteVersion}
                isCheckingUpdate={appUpdateState.isChecking}
                isUpdatingApp={appUpdateState.isUpdating}
                onCheckAppUpdate={handleCheckAppUpdate}
                onApplyAppUpdate={handleApplyAppUpdate}
              />
            </div>
          )}

          <footer className="mt-8 border-t border-slate-200/80 pt-4 text-center text-xs text-slate-400 dark:border-slate-800 dark:text-slate-500">
            <p>Not affiliated with, endorsed by, or connected to NJ Transit</p>
            <p className="mt-1 font-mono text-[11px] text-slate-400 dark:text-slate-500">
              viasacra89
            </p>
          </footer>
        </main>
      </div>

      {/* Job Detail Slide-Over */}
      {detailJob && (
        <JobDetailDrawer
          job={detailJob}
          allJobs={store.pooledJobs}
          isMyJob={detailJob.id === store.pinnedMyJobId}
          resolveAssignmentCode={timetable.resolveAssignmentCode}
          getOffDutyTime={timetable.getOffDutyTime}
          onClose={handleCloseJobDetail}
          onTogglePinMyJob={store.togglePinMyJob}
          onViewInSchedule={handleViewJobInSchedule}
          onSelectJobDetail={handleSelectJobDetail}
        />
      )}

      {/* Mobile Bottom Navigation Bar (Apple iOS & Android thumb-zone nav) */}
      <nav
        aria-label="Primary mobile navigation"
        className="no-print pb-safe pl-safe pr-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 lg:hidden"
      >
        <div ref={mobileNavRef} className="no-scrollbar flex h-14 items-center overflow-x-auto">
          {(
            [
              { id: 'schedule' as ActiveTab, label: 'Jobs', Icon: Calendar },
              { id: 'trains' as ActiveTab, label: 'Trains', Icon: TrainFront },
              { id: 'overtime' as ActiveTab, label: 'Overtime', Icon: DollarSign },
              { id: 'roster' as ActiveTab, label: 'Roster', Icon: Users },
              { id: 'deadhead' as ActiveTab, label: 'Optionals', Icon: Route },
              ...(SHOW_STATION_CODES_TAB
                ? [{ id: 'stations' as ActiveTab, label: 'Stations', Icon: MapPin }]
                : []),
              { id: 'instructions' as ActiveTab, label: 'Instructions', Icon: BookOpen },
              { id: 'import' as ActiveTab, label: 'Config', Icon: FolderSync },
            ] as const
          ).map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  navigateToTab(id);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex h-full min-h-[44px] min-w-[60px] flex-1 flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                  isActive
                    ? 'text-blue-700 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="text-[10px] font-medium leading-none tracking-tight whitespace-nowrap">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <ChangelogModal open={changelogOpen} onClose={handleCloseChangelog} />
      <OfflineIndicator />
    </div>
  );
}
