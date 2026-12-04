import { useEffect, useState } from 'react';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const syncOnlineState = () => {
      if (typeof navigator !== 'undefined') {
        setIsOnline(navigator.onLine);
      }
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', syncOnlineState);
    window.addEventListener('pageshow', syncOnlineState);
    document.addEventListener('visibilitychange', syncOnlineState);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', syncOnlineState);
      window.removeEventListener('pageshow', syncOnlineState);
      document.removeEventListener('visibilitychange', syncOnlineState);
    };
  }, []);

  return isOnline;
}
