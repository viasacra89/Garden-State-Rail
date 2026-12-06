import './utils/pwaPromptCapture';
import { applyThemeColorPrefs, loadThemeColorPrefs } from './utils/themeColors';
import { awaitStartupPreloadWithBudget } from './utils/startupPreload';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

applyThemeColorPrefs(loadThemeColorPrefs());
const startupPreloadReady = awaitStartupPreloadWithBudget(150);

if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
  navigator.storage.persist().catch(() => {});
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h1 className="text-base font-semibold">Garden State Rail failed to load</h1>
            <p className="mt-2 break-words font-mono text-xs text-rose-600 dark:text-rose-400">
              {this.state.error.message || 'Unexpected runtime error'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      const devRegs = registrations.filter((reg) => {
        const scriptUrl =
          reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
        return scriptUrl.includes('dev-sw.js');
      });
      if (devRegs.length === 0) return;
      return Promise.all(devRegs.map((reg) => reg.unregister())).then(() => {
        if (typeof caches !== 'undefined') {
          return caches
            .keys()
            .then((keys) => Promise.all(keys.map((key) => caches.delete(key))));
        }
      });
    })
    .catch(() => {});
}

if (import.meta.env.PROD) {
  if (typeof caches !== 'undefined') {
    caches.delete('gs-rail-static-assets').catch(() => {});
  }
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const hadInitialController = Boolean(navigator.serviceWorker.controller);
    let reloadingForSwUpdate = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadInitialController || reloadingForSwUpdate) return;
      try {
        const lastReloadAt = Number(sessionStorage.getItem('gs_rail_sw_reload_at') || '0');
        if (Date.now() - lastReloadAt < 8000) return;
        sessionStorage.setItem('gs_rail_sw_reload_at', String(Date.now()));
      } catch {
        // ignore sessionStorage access errors
      }
      reloadingForSwUpdate = true;
      window.location.reload();
    });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('vite:preloadError', () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const lastReloadAt = Number(sessionStorage.getItem('gs_rail_preload_reload_at') || '0');
        if (Date.now() - lastReloadAt < 8000) return;
        sessionStorage.setItem('gs_rail_preload_reload_at', String(Date.now()));
      } catch {
        // ignore
      }
      window.location.reload();
    });
  }

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration || typeof window === 'undefined') return;
      let lastCheckedAt = Date.now();
      const UPDATE_THROTTLE_MS = 10 * 60 * 1000;

      const checkForUpdateIfOnline = (force = false) => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        const now = Date.now();
        if (!force && now - lastCheckedAt < UPDATE_THROTTLE_MS) return;
        lastCheckedAt = now;
        registration.update().catch(() => {
          // Ignore offline/network errors during background SW update checks
        });
      };

      window.addEventListener('online', () => checkForUpdateIfOnline(true));
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdateIfOnline(false);
        }
      });
    },
    onRegisterError() {
      // App continues operating with localStorage / IndexedDB in environments without SW support
    },
  });
}

void startupPreloadReady.finally(() => {
  (window as Window & { __GS_RAIL_MOUNTED__?: boolean }).__GS_RAIL_MOUNTED__ = true;
  createRoot(document.getElementById('root')!).render(
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  );
});
