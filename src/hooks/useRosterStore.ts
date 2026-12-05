import { useCallback, useEffect, useRef, useState } from 'react';
import { RosterDocument, RosterEntry } from '../types/roster';
import {
  deleteStoredRoster,
  isRosterMarkedEmpty,
  saveStoredRoster,
} from '../utils/rosterStorage';
import {
  deleteRawSourceFile,
  makeRawFileKey,
  ROSTER_RAW_ENTRY_ID,
} from '../utils/rawFileStorage';
import {
  awaitPreloadedRoster,
  clearPreloadedRoster,
  getPreloadedRoster,
} from '../utils/startupPreload';

export const MAX_ROSTER_FILES = 1;

export interface SaveRosterPayload {
  sourceFile: string;
  title?: string;
  totalPages: number;
  entries: RosterEntry[];
}

function getInitialRosterState(): { doc: RosterDocument | null; needsAsyncLoad: boolean } {
  if (isRosterMarkedEmpty()) {
    return { doc: null, needsAsyncLoad: false };
  }
  const preloaded = getPreloadedRoster();
  if (preloaded.resolved) {
    return { doc: preloaded.data, needsAsyncLoad: false };
  }
  return { doc: null, needsAsyncLoad: true };
}

export function useRosterStore() {
  const initialRef = useRef<{ doc: RosterDocument | null; needsAsyncLoad: boolean } | null>(null);
  if (!initialRef.current) {
    initialRef.current = getInitialRosterState();
  }

  const [roster, setRosterState] = useState<RosterDocument | null>(() => initialRef.current!.doc);
  const [isLoading, setIsLoading] = useState<boolean>(() => initialRef.current!.needsAsyncLoad);
  const mutationSeqRef = useRef(0);

  useEffect(() => {
    if (!initialRef.current!.needsAsyncLoad) return;

    let active = true;
    const loadSeq = mutationSeqRef.current;

    awaitPreloadedRoster()
      .then((stored) => {
        if (!active || mutationSeqRef.current !== loadSeq) return;
        setRosterState(stored);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const setRoster = useCallback((payload: SaveRosterPayload) => {
    mutationSeqRef.current += 1;
    clearPreloadedRoster();
    const doc: RosterDocument = {
      id: `roster-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sourceFile: payload.sourceFile,
      title: payload.title?.trim() || '',
      uploadedAt: new Date().toISOString(),
      totalPages: payload.totalPages,
      entries: payload.entries,
    };
    setRosterState(doc);
    setIsLoading(false);
    void saveStoredRoster(doc);
  }, []);

  const clearRoster = useCallback(() => {
    mutationSeqRef.current += 1;
    clearPreloadedRoster();
    setRosterState(null);
    setIsLoading(false);
    void deleteStoredRoster();
    void deleteRawSourceFile(makeRawFileKey('roster', ROSTER_RAW_ENTRY_ID));
  }, []);

  return {
    roster,
    entries: roster?.entries ?? [],
    isLoading,
    setRoster,
    clearRoster,
  };
}
