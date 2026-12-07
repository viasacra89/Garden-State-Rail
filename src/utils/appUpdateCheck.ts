import { CURRENT_APP_BUILD_ID, CURRENT_APP_VERSION } from './versionReload';

const SW_RELOAD_GUARD_KEY = 'gs_rail_sw_reload_at';
const BUILD_RELOAD_TARGET_KEY = 'gs_rail_updating_build_id';
const BUILD_RELOAD_AT_KEY = 'gs_rail_updating_build_at';
const CHECK_THROTTLE_MS = 10_000;
const RELOAD_COOLDOWN_MS = 8_000;
const BUILD_LOOP_GUARD_MS = 30_000;

let activeRegistration: ServiceWorkerRegistration | null = null;
let listenersStarted = false;
let reloadingForUpdate = false;
let lastCheckAt = 0;
let inFlightCheck: Promise<void> | null = null;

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
      })
      .catch(() => {
        // ignore updateViaCache upgrade failure
      });
  }

  if (registration.waiting) {
    postSkipWaiting(registration.waiting);
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        postSkipWaiting(installing);
      }
    });
  });
}

async function waitForInstallingOrWaiting(reg: ServiceWorkerRegistration, timeoutMs: number): Promise<void> {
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

export function checkForAppUpdate(options?: { force?: boolean }): Promise<void> {
  if (typeof window === 'undefined' || reloadingForUpdate) {
    return Promise.resolve();
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.resolve();
  }
  if (inFlightCheck) {
    return inFlightCheck;
  }

  const force = Boolean(options?.force);
  const now = Date.now();
  if (!force && lastCheckAt > 0 && now - lastCheckAt < CHECK_THROTTLE_MS) {
    return Promise.resolve();
  }
  lastCheckAt = now;

  inFlightCheck = (async () => {
    try {
      if (import.meta.env.PROD && 'serviceWorker' in navigator) {
        const reg = activeRegistration || (await navigator.serviceWorker.getRegistration().catch(() => undefined));
        if (reg) {
          activeRegistration = reg;
          if (reg.waiting) {
            postSkipWaiting(reg.waiting);
          }
          await reg.update().catch(() => {});
          if (reg.waiting) {
            postSkipWaiting(reg.waiting);
          }
        }
      }

      if (reloadingForUpdate) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? window.setTimeout(() => controller.abort(), 4000) : null;

      let remoteData: { version?: unknown; buildId?: unknown } | null = null;
      try {
        const versionUrl = `${import.meta.env.BASE_URL}version.json?t=${Date.now()}`;
        const response = await fetch(versionUrl, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
          signal: controller?.signal,
        });
        if (!response.ok) return;
        remoteData = (await response.json()) as { version?: unknown; buildId?: unknown };
      } catch {
        return;
      } finally {
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
        }
      }

      const remoteBuildId =
        typeof remoteData?.buildId === 'string' ? remoteData.buildId.trim() : '';
      const remoteVersion =
        typeof remoteData?.version === 'string' ? remoteData.version.trim() : '';

      if (!remoteBuildId || !remoteVersion) return;

      if (remoteBuildId === CURRENT_APP_BUILD_ID) {
        try {
          if (sessionStorage.getItem(BUILD_RELOAD_TARGET_KEY) === remoteBuildId) {
            sessionStorage.removeItem(BUILD_RELOAD_TARGET_KEY);
            sessionStorage.removeItem(BUILD_RELOAD_AT_KEY);
          }
        } catch {
          // ignore
        }
        return;
      }

      if (remoteVersion === CURRENT_APP_VERSION && import.meta.env.DEV) {
        // In dev mode when files changed before a restart or buildId matches startup define,
        // still allow reloading only when buildId itself changed.
      }

      try {
        const lastTarget = sessionStorage.getItem(BUILD_RELOAD_TARGET_KEY);
        const lastTargetAt = Number(sessionStorage.getItem(BUILD_RELOAD_AT_KEY) || '0');
        if (lastTarget === remoteBuildId && Date.now() - lastTargetAt < BUILD_LOOP_GUARD_MS) {
          return;
        }
        sessionStorage.setItem(BUILD_RELOAD_TARGET_KEY, remoteBuildId);
        sessionStorage.setItem(BUILD_RELOAD_AT_KEY, String(Date.now()));
      } catch {
        // ignore sessionStorage errors
      }

      if (import.meta.env.DEV) {
        triggerCoordinatedReload();
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      if ('serviceWorker' in navigator) {
        const reg = activeRegistration || (await navigator.serviceWorker.getRegistration().catch(() => undefined));
        if (reg) {
          await reg.update().catch(() => {});
          if (reg.waiting || reg.installing) {
            await waitForInstallingOrWaiting(reg, 2500);
          }
          if (reloadingForUpdate) return;
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          // If an outdated SW still controls the page despite a newer build on the server,
          // unregister it and clear HTTP caches (IndexedDB/localStorage stay untouched) before reloading.
          await reg.unregister().catch(() => {});
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        await clearServiceWorkerCachesOnly();
      }

      triggerCoordinatedReload();
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export function startAppUpdateListeners(): void {
  if (typeof window === 'undefined' || listenersStarted) return;
  listenersStarted = true;

  window.addEventListener('online', () => {
    void checkForAppUpdate({ force: true });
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
    void checkForAppUpdate({ force: true });
  }, 250);
}
