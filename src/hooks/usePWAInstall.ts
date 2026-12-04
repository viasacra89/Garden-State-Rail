import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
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
    const checkStandalone = () => {
      const nav = window.navigator as Navigator & { standalone?: boolean };
      setIsInstalled(Boolean(standaloneMedia?.matches) || nav.standalone === true);
    };
    checkStandalone();

    const ua = window.navigator.userAgent.toLowerCase();
    const platform = (window.navigator.platform || '').toLowerCase();
    const isAppleTouchDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (platform === 'macintel' && window.navigator.maxTouchPoints > 1);
    const isAndroidDevice = /android/.test(ua);
    const isMacDesktop = !isAppleTouchDevice && (/macintosh|mac os x/.test(ua) || platform.includes('mac'));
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

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    if (standaloneMedia) {
      if (typeof standaloneMedia.addEventListener === 'function') {
        standaloneMedia.addEventListener('change', checkStandalone);
      } else if (typeof standaloneMedia.addListener === 'function') {
        standaloneMedia.addListener(checkStandalone);
      }
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      if (standaloneMedia) {
        if (typeof standaloneMedia.removeEventListener === 'function') {
          standaloneMedia.removeEventListener('change', checkStandalone);
        } else if (typeof standaloneMedia.removeListener === 'function') {
          standaloneMedia.removeListener(checkStandalone);
        }
      }
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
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
