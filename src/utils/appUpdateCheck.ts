import { CURRENT_APP_BUILD_ID, CURRENT_APP_VERSION } from './versionReload';

const SW_RELOAD_GUARD_KEY = 'gs_rail_sw_reload_at';
const LAST_UPDATE_CHECK_KEY = 'gs_rail_last_update_check_v1';
const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FAILED_CHECK_COOLDOWN_MS = 60_000;
const RELOAD_COOLDOWN_MS = 8_000;

interface StoredUpdateCheckMeta {
  checkedAt: number;
  remoteVersion: string | null;
  remoteBuildId: string | null;
}

export interface AppUpdateState {
  updateAvailable: boolean;
  remoteVersion: string | null;
  remoteBuildId: string | null;
  isChecking: boolean;
  isUpdating: boolean;
}

export interface ApplyAppUpdateResult {
  updated: boolean;
  reason?: 'offline' | 'up-to-date' | 'failed';
}

type AppUpdateListener = (state: AppUpdateState) => void;

let activeRegistration: ServiceWorkerRegistration | null = null;
let registeredUpdateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
let listenersStarted = false;
let reloadingForUpdate = false;
let userInitiatedUpdate = false;
let lastAttemptAt = 0;
let lastSuccessfulCheckAt = 0;
let inFlightCheck: Promise<boolean> | null = null;

function readStoredUpdateCheckMeta(): StoredUpdateCheckMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_UPDATE_CHECK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredUpdateCheckMeta>;
    const checkedAt = typeof parsed?.checkedAt === 'number' && Number.isFinite(parsed.checkedAt)
      ? parsed.checkedAt
      : 0;
    if (checkedAt <= 0 || checkedAt > Date.now() + 60_000) {
      return null;
    }
    return {
      checkedAt,
      remoteVersion: typeof parsed.remoteVersion === 'string' && parsed.remoteVersion.trim()
        ? parsed.remoteVersion.trim()
        : null,
      remoteBuildId: typeof parsed.remoteBuildId === 'string' && parsed.remoteBuildId.trim()
        ? parsed.remoteBuildId.trim()
        : null,
    };
  } catch {
    return null;
  }
}

function writeStoredUpdateCheckMeta(meta: StoredUpdateCheckMeta): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_UPDATE_CHECK_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage access errors
  }
}

function getEffectiveLastSuccessfulCheckAt(): number {
  const stored = readStoredUpdateCheckMeta();
  if (stored && stored.checkedAt > lastSuccessfulCheckAt) {
    lastSuccessfulCheckAt = stored.checkedAt;
  }
  return lastSuccessfulCheckAt;
}

function hydrateStateFromStoredCheck(): void {
  const stored = readStoredUpdateCheckMeta();
  if (!stored) return;
  if (stored.checkedAt > lastSuccessfulCheckAt) {
    lastSuccessfulCheckAt = stored.checkedAt;
  }
  if (stored.remoteVersion && stored.remoteBuildId) {
    const isBehind =
      stored.remoteBuildId !== CURRENT_APP_BUILD_ID ||
      stored.remoteVersion !== CURRENT_APP_VERSION;
    emitUpdateState({
      updateAvailable: currentState.updateAvailable || isBehind,
      remoteVersion: stored.remoteVersion,
      remoteBuildId: stored.remoteBuildId,
    });
  }
}

let currentState: AppUpdateState = {
  updateAvailable: false,
  remoteVersion: null,
  remoteBuildId: null,
  isChecking: false,
  isUpdating: false,
};

const stateListeners = new Set<AppUpdateListener>();

function emitUpdateState(partial: Partial<AppUpdateState>): void {
  const next: AppUpdateState = {
    ...currentState,
    ...partial,
  };
  if (
    next.updateAvailable === currentState.updateAvailable &&
    next.remoteVersion === currentState.remoteVersion &&
    next.remoteBuildId === currentState.remoteBuildId &&
    next.isChecking === currentState.isChecking &&
    next.isUpdating === currentState.isUpdating
  ) {
    return;
  }
  currentState = next;
  stateListeners.forEach((listener) => {
    try {
      listener(currentState);
    } catch {
      // ignore listener errors
    }
  });
}

export function getAppUpdateState(): AppUpdateState {
  return currentState;
}

export function subscribeToAppUpdateState(listener: AppUpdateListener): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function isUserInitiatedUpdateInProgress(): boolean {
  return userInitiatedUpdate;
}

export function registerPwaUpdateHandler(
  handler: ((reloadPage?: boolean) => Promise<void>) | null
): void {
  registeredUpdateSW = handler;
}

export function markAppUpdateAvailable(details?: {
  remoteVersion?: string | null;
  remoteBuildId?: string | null;
}): void {
  emitUpdateState({
    updateAvailable: true,
    remoteVersion: details?.remoteVersion ?? currentState.remoteVersion,
    remoteBuildId: details?.remoteBuildId ?? currentState.remoteBuildId,
  });
}

function postSkipWaiting(worker: ServiceWorker | null | undefined): void {
  if (!worker) return;
  try {
    worker.postMessage({ type: 'SKIP_WAITING' });
  } catch {
    // ignore postMessage errors
  }
}

export function triggerCoordinatedReload(): void {
  if (typeof window === 'undefined' || reloadingForUpdate) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    const lastReloadAt = Number(sessionStorage.getItem(SW_RELOAD_GUARD_KEY) || '0');
    if (Date.now() - lastReloadAt < RELOAD_COOLDOWN_MS) return;
    sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // ignore sessionStorage access errors
  }
  reloadingForUpdate = true;
  window.location.reload();
}

export function attachServiceWorkerUpdateHooks(
  swUrl: string,
  registration: ServiceWorkerRegistration | undefined
): void {
  if (!registration || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  activeRegistration = registration;

  if (registration.updateViaCache !== 'none') {
    void navigator.serviceWorker
      .register(swUrl, { scope: registration.scope, updateViaCache: 'none' })
      .then((updatedReg) => {
        activeRegistration = updatedReg;
        if (updatedReg.waiting) {
          markAppUpdateAvailable();
        }
      })
      .catch(() => {
        // ignore updateViaCache upgrade failure
      });
  }

  // Never auto-activate a waiting worker; notify the UI so the user can confirm Update in Config.
  if (registration.waiting) {
    markAppUpdateAvailable();
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        markAppUpdateAvailable();
      }
    });
  });
}

async function waitForInstallingOrWaiting(
  reg: ServiceWorkerRegistration,
  timeoutMs: number
): Promise<void> {
  if (reloadingForUpdate) return;

  const trackWorker = (worker: ServiceWorker | null): Promise<void> => {
    if (!worker) return Promise.resolve();
    if (worker.state === 'installed') {
      postSkipWaiting(worker);
    }
    if (worker.state === 'activated' || worker.state === 'redundant') {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const handleState = () => {
        if (worker.state === 'installed') {
          postSkipWaiting(worker);
        } else if (worker.state === 'activated' || worker.state === 'redundant') {
          worker.removeEventListener('statechange', handleState);
          resolve();
        }
      };
      worker.addEventListener('statechange', handleState);
    });
  };

  await Promise.race([
    Promise.all([trackWorker(reg.waiting), trackWorker(reg.installing)]).then(() => {}),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}

async function clearServiceWorkerCachesOnly(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  } catch {
    // ignore CacheStorage errors
  }
}

async function fetchRemoteVersionInfo(): Promise<{
  remoteVersion: string;
  remoteBuildId: string;
} | null> {
  if (typeof window === 'undefined') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? window.setTimeout(() => controller.abort(), 4000) : null;

  try {
    const versionUrl = `${import.meta.env.BASE_URL}version.json?t=${Date.now()}`;
    const response = await fetch(versionUrl, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      signal: controller?.signal,
    });
    if (!response.ok) return null;
    const remoteData = (await response.json()) as { version?: unknown; buildId?: unknown };
    const remoteBuildId =
      typeof remoteData?.buildId === 'string' ? remoteData.buildId.trim() : '';
    const remoteVersion =
      typeof remoteData?.version === 'string' ? remoteData.version.trim() : '';
    if (!remoteBuildId || !remoteVersion) return null;
    return { remoteVersion, remoteBuildId };
  } catch {
    return null;
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
}

/**
 * Checks whether a newer app version is available without automatically updating or reloading.
 * Automatic checks run at most once every 24 hours (persisted in localStorage); explicit user
 * checks in Config pass `{ force: true }` to check on demand.
 */
export function checkForAppUpdate(options?: { force?: boolean }): Promise<boolean> {
  if (typeof window === 'undefined' || reloadingForUpdate) {
    return Promise.resolve(currentState.updateAvailable);
  }
  if (inFlightCheck) {
    return inFlightCheck;
  }

  const force = Boolean(options?.force);
  const now = Date.now();
  if (!force) {
    const lastSuccess = getEffectiveLastSuccessfulCheckAt();
    if (lastSuccess > 0 && now - lastSuccess < AUTO_CHECK_INTERVAL_MS) {
      hydrateStateFromStoredCheck();
      return Promise.resolve(currentState.updateAvailable);
    }
    if (lastAttemptAt > 0 && now - lastAttemptAt < FAILED_CHECK_COOLDOWN_MS) {
      return Promise.resolve(currentState.updateAvailable);
    }
  }
  lastAttemptAt = now;

  inFlightCheck = (async () => {
    emitUpdateState({ isChecking: true });
    try {
      let hasWaitingWorker = false;

      if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg =
          activeRegistration ||
          (await navigator.serviceWorker.getRegistration().catch(() => undefined));
        if (reg) {
          activeRegistration = reg;
          if (navigator.onLine !== false) {
            await reg.update().catch(() => {});
          }
          if (reg.waiting) {
            hasWaitingWorker = true;
          }
        }
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (hasWaitingWorker) {
          markAppUpdateAvailable();
          return true;
        }
        return currentState.updateAvailable;
      }

      const remoteInfo = await fetchRemoteVersionInfo();
      if (remoteInfo) {
        lastSuccessfulCheckAt = Date.now();
        writeStoredUpdateCheckMeta({
          checkedAt: lastSuccessfulCheckAt,
          remoteVersion: remoteInfo.remoteVersion,
          remoteBuildId: remoteInfo.remoteBuildId,
        });
        const isBehind =
          remoteInfo.remoteBuildId !== CURRENT_APP_BUILD_ID ||
          remoteInfo.remoteVersion !== CURRENT_APP_VERSION;
        if (isBehind || hasWaitingWorker) {
          emitUpdateState({
            updateAvailable: true,
            remoteVersion: remoteInfo.remoteVersion,
            remoteBuildId: remoteInfo.remoteBuildId,
          });
          return true;
        }
        emitUpdateState({
          updateAvailable: false,
          remoteVersion: remoteInfo.remoteVersion,
          remoteBuildId: remoteInfo.remoteBuildId,
        });
        return false;
      }

      if (hasWaitingWorker) {
        markAppUpdateAvailable();
        return true;
      }

      return currentState.updateAvailable;
    } finally {
      emitUpdateState({ isChecking: false });
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

/**
 * Explicitly applies a pending or newly discovered app version update after user confirmation.
 * Leaves IndexedDB and localStorage user data completely untouched.
 */
export async function applyAppUpdate(): Promise<ApplyAppUpdateResult> {
  if (typeof window === 'undefined') {
    return { updated: false, reason: 'failed' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { updated: false, reason: 'offline' };
  }

  emitUpdateState({ isUpdating: true });
  userInitiatedUpdate = true;

  try {
    const hasUpdate = await checkForAppUpdate({ force: true });

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      userInitiatedUpdate = false;
      emitUpdateState({ isUpdating: false });
      return { updated: false, reason: 'offline' };
    }

    if (!hasUpdate && !currentState.updateAvailable) {
      userInitiatedUpdate = false;
      emitUpdateState({ isUpdating: false });
      return { updated: false, reason: 'up-to-date' };
    }

    if (import.meta.env.DEV) {
      triggerCoordinatedReload();
      return { updated: true };
    }

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg =
        activeRegistration ||
        (await navigator.serviceWorker.getRegistration().catch(() => undefined));
      if (reg) {
        activeRegistration = reg;
        await reg.update().catch(() => {});
        if (reg.waiting || reg.installing) {
          if (registeredUpdateSW) {
            void registeredUpdateSW(true).catch(() => {});
          }
          await waitForInstallingOrWaiting(reg, 2500);
        }
        if (reloadingForUpdate) {
          return { updated: true };
        }
      }

      // Never unregister the Service Worker or clear offline caches unless we can actually
      // reach the server right now (protects against dead cellular / captive WiFi where navigator.onLine is true).
      const liveRemoteInfo = await fetchRemoteVersionInfo();
      if (!liveRemoteInfo || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        userInitiatedUpdate = false;
        emitUpdateState({ isUpdating: false });
        return { updated: false, reason: 'offline' };
      }

      if (reg) {
        await reg.unregister().catch(() => {});
      }
      await clearServiceWorkerCachesOnly();
    }

    triggerCoordinatedReload();
    return { updated: true };
  } catch {
    userInitiatedUpdate = false;
    emitUpdateState({ isUpdating: false });
    return { updated: false, reason: 'failed' };
  }
}

export function startAppUpdateListeners(): void {
  if (typeof window === 'undefined' || listenersStarted) return;
  listenersStarted = true;

  hydrateStateFromStoredCheck();

  window.addEventListener('online', () => {
    void checkForAppUpdate();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdate();
    }
  });

  window.addEventListener('pageshow', () => {
    void checkForAppUpdate();
  });

  window.addEventListener('focus', () => {
    void checkForAppUpdate();
  });

  window.setTimeout(() => {
    void checkForAppUpdate();
  }, 250);
}
