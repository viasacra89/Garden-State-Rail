import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MoreVertical, PlusSquare, Share, WifiOff, X } from 'lucide-react';
import { APP_ICON_DATA_URI } from '../assets/appIcon';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

type InstallPlatformTab = 'ios' | 'android' | 'desktop';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isMac, isWindows, isLinux, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [guideTab, setGuideTab] = useState<InstallPlatformTab>('android');

  useEffect(() => {
    if (isIOS) {
      setGuideTab('ios');
    } else if (isAndroid) {
      setGuideTab('android');
    } else if (isMac || isWindows || isLinux) {
      setGuideTab('desktop');
    }
  }, [isIOS, isAndroid, isMac, isWindows, isLinux]);

  useEffect(() => {
    if (!showGuide) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showGuide]);

  // Automatically suppress once launched in installed standalone mode
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const guideModal =
    showGuide && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4"
            onClick={() => setShowGuide(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-install-guide-title"
              onClick={(e) => e.stopPropagation()}
              className="pb-safe-modal max-h-[90vh] max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-xl sm:pb-6"
            >
              <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />

              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <img
                    src={APP_ICON_DATA_URI}
                    alt="Garden State Rail"
                    width={36}
                    height={36}
                    className="h-9 w-9 shrink-0 rounded-lg object-cover shadow-xs ring-1 ring-slate-200/80 dark:ring-slate-700/80"
                  />
                  <div>
                    <h2
                      id="pwa-install-guide-title"
                      className="text-base font-semibold text-slate-900 dark:text-white"
                    >
                      Install Garden State Rail
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Works offline on Android, iOS, Mac, Windows, and Linux
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close install instructions"
                  className="flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Platform Switcher */}
              <div
                role="tablist"
                aria-label="Device platform"
                className="mt-4 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={guideTab === 'ios'}
                  onClick={() => setGuideTab('ios')}
                  className={`min-h-[38px] rounded-md px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    guideTab === 'ios'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  iPhone / iPad
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={guideTab === 'android'}
                  onClick={() => setGuideTab('android')}
                  className={`min-h-[38px] rounded-md px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    guideTab === 'android'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  Android
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={guideTab === 'desktop'}
                  onClick={() => setGuideTab('desktop')}
                  className={`min-h-[38px] rounded-md px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    guideTab === 'desktop'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  Mac / Win / Linux
                </button>
              </div>

              {guideTab === 'ios' ? (
                <ol className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      1
                    </span>
                    <span className="pt-0.5">
                      Open this page in <strong>Safari</strong> and tap the{' '}
                      <Share className="mx-0.5 inline h-4 w-4 text-blue-600 dark:text-blue-400" />{' '}
                      <strong>Share</strong> button in the toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      2
                    </span>
                    <span className="pt-0.5">
                      Scroll down and tap{' '}
                      <PlusSquare className="mx-0.5 inline h-4 w-4 text-blue-600 dark:text-blue-400" />{' '}
                      <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      3
                    </span>
                    <span className="pt-0.5">
                      Tap <strong>Add</strong> to launch Garden State Rail directly from your Home
                      Screen.
                    </span>
                  </li>
                </ol>
              ) : guideTab === 'android' ? (
                <ol className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      1
                    </span>
                    <span className="pt-0.5">
                      Open this link directly in <strong>Chrome</strong> (not an in-app browser) and
                      tap the{' '}
                      <MoreVertical className="mx-0.5 inline h-4 w-4 text-blue-600 dark:text-blue-400" />{' '}
                      <strong>Menu</strong> button at the top right.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      2
                    </span>
                    <span className="pt-0.5">
                      Tap <strong>Add to Home screen</strong>, then choose{' '}
                      <strong>Install</strong> (or tap <strong>Install app</strong> if shown).
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      3
                    </span>
                    <span className="pt-0.5">
                      Confirm <strong>Install</strong> to add Garden State Rail to your Android home
                      screen and app drawer.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      1
                    </span>
                    <span className="pt-0.5">
                      <strong>Apple Mac (Safari):</strong> Open <strong>File → Add to Dock…</strong>{' '}
                      (macOS Sonoma or newer) to run as a standalone desktop app.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      2
                    </span>
                    <span className="pt-0.5">
                      <strong>Windows / Linux / Mac (Chrome or Edge):</strong> Click the{' '}
                      <strong>Install</strong> icon in the address bar or open browser menu →{' '}
                      <strong>Install Garden State Rail</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      3
                    </span>
                    <span className="pt-0.5">
                      Once installed, uploaded Crew Boards, Bulletins, Employee Schedules, and
                      Roster work offline across launches.
                    </span>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 flex min-h-[44px] w-full items-center justify-center rounded-lg bg-slate-900 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                Done
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-0 sm:h-9"
      >
        <Download className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
        <span>Install App</span>
      </button>

      {guideModal}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (isOnline) {
      setDismissed(false);
    }
  }, [isOnline]);

  if (isOnline || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] left-4 right-4 z-40 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-md dark:border-amber-900/60 dark:bg-amber-950 dark:text-amber-200 sm:right-auto lg:bottom-4"
    >
      <div className="flex items-center gap-2">
        <WifiOff className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>Offline mode — Saved schedules, roster, and Optionals remain available.</span>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss offline notice"
        className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/60"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
