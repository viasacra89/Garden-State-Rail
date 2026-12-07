import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  formatClockTimesInText,
  formatDisplayTime,
  loadTimeFormatPreference,
  saveTimeFormatPreference,
  TIME_FORMAT_STORAGE_KEY,
  TimeFormatMode,
} from '../utils/timeFormat';

interface TimeFormatContextValue {
  timeFormat: TimeFormatMode;
  setTimeFormat: (mode: TimeFormatMode) => void;
  toggleTimeFormat: () => void;
  formatTime: (rawTime: string | null | undefined) => string;
  formatTextTimes: (text: string) => string;
}

const TimeFormatContext = createContext<TimeFormatContextValue>({
  timeFormat: '12h',
  setTimeFormat: () => {},
  toggleTimeFormat: () => {},
  formatTime: (rawTime) => (rawTime ? rawTime.trim() : ''),
  formatTextTimes: (text) => text,
});

export const TimeFormatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [timeFormat, setTimeFormatState] = useState<TimeFormatMode>(() =>
    loadTimeFormatPreference()
  );

  const setTimeFormat = useCallback((mode: TimeFormatMode) => {
    setTimeFormatState(mode);
    saveTimeFormatPreference(mode);
  }, []);

  const toggleTimeFormat = useCallback(() => {
    setTimeFormatState((prev) => {
      const next: TimeFormatMode = prev === '12h' ? '24h' : '12h';
      saveTimeFormatPreference(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === TIME_FORMAT_STORAGE_KEY) {
        setTimeFormatState(loadTimeFormatPreference());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const value = useMemo<TimeFormatContextValue>(
    () => ({
      timeFormat,
      setTimeFormat,
      toggleTimeFormat,
      formatTime: (rawTime) => formatDisplayTime(rawTime, timeFormat),
      formatTextTimes: (text) => formatClockTimesInText(text, timeFormat),
    }),
    [timeFormat, setTimeFormat, toggleTimeFormat]
  );

  return <TimeFormatContext.Provider value={value}>{children}</TimeFormatContext.Provider>;
};

export function useTimeFormat(): TimeFormatContextValue {
  return useContext(TimeFormatContext);
}
