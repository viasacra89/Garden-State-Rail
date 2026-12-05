import { useCallback, useEffect, useState } from 'react';
import {
  getDeferredInstallPrompt,
  subscribePWAInstall,
  triggerNativePWAInstall,
  wasAppInstalledEventFired,
} from '../utils/pwaPromptCapture';

export function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const hasMatchMedia = typeof window.matchMedia === 'function';
  const displayModeInstalled =
    hasMatchMedia &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches);
  const androidAppReferrer =
    typeof document !== 'undefined' &&
    typeof document.referrer === 'string' &&
    document.referrer.startsWith('android-app://');
  return (
    displayModeInstalled ||
    nav.standalone === true ||
    androidAppReferrer ||
    wasAppInstalledEventFired()
  );
}

export function usePWAInstall() {
  const [isInstallable, setIsInstallable] = useState<boolean>(
    () => Boolean(getDeferredInstallPrompt())
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandalone());
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const [isWindows, setIsWindows] = useState(false);
  const [isLinux, setIsLinux] = useState(false);
  const [isSafari, setIsSafari] = useState(false);

  useEffect(() => {
    const standaloneMedia =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;

    const syncPromptState = () => {
      setIsInstallable(Boolean(getDeferredInstallPrompt()));
      setIsInstalled(detectStandalone());
    };

    syncPromptState();

    const ua = window.navigator.userAgent.toLowerCase();
    const platform = (window.navigator.platform || '').toLowerCase();
    const isAppleTouchDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (platform === 'macintel' && window.navigator.maxTouchPoints > 1);
    const isAndroidDevice = /android/.test(ua);
    const isMacDesktop =
      !isAppleTouchDevice && (/macintosh|mac os x/.test(ua) || platform.includes('mac'));
    const isWindowsDesktop = /windows|win32|win64/.test(ua) || platform.includes('win');
    const isLinuxDesktop =
      !isAndroidDevice && (/linux|x11/.test(ua) || platform.includes('linux'));
    const isSafariBrowser =
      /safari/.test(ua) && !/chrome|crios|chromium|edg|fxios|firefox|opr|opera/.test(ua);

    setIsIOS(isAppleTouchDevice);
    setIsAndroid(isAndroidDevice);
    setIsMac(isMacDesktop);
    setIsWindows(isWindowsDesktop);
    setIsLinux(isLinuxDesktop);
    setIsSafari(isSafariBrowser);

    if (standaloneMedia) {
      if (typeof standaloneMedia.addEventListener === 'function') {
        standaloneMedia.addEventListener('change', syncPromptState);
      } else if (typeof standaloneMedia.addListener === 'function') {
        standaloneMedia.addListener(syncPromptState);
      }
    }

    const unsubscribe = subscribePWAInstall(syncPromptState);

    return () => {
      unsubscribe();
      if (standaloneMedia) {
        if (typeof standaloneMedia.removeEventListener === 'function') {
          standaloneMedia.removeEventListener('change', syncPromptState);
        } else if (typeof standaloneMedia.removeListener === 'function') {
          standaloneMedia.removeListener(syncPromptState);
        }
      }
    };
  }, []);

  const install = useCallback(async () => {
    const outcome = await triggerNativePWAInstall();
    setIsInstallable(Boolean(getDeferredInstallPrompt()));
    if (outcome === 'accepted') {
      setIsInstalled(true);
    }
    return outcome;
  }, []);

  return {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isMac,
    isWindows,
    isLinux,
    isSafari,
    install,
  };
}
