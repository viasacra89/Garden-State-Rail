import { useCallback, useEffect, useRef, useState } from 'react';
import { RosterDocument, RosterEntry } from '../types/roster';
import {
  deleteStoredRoster,
  loadStoredRoster,
  saveStoredRoster,
} from '../utils/rosterStorage';

export const MAX_ROSTER_FILES = 1;

export interface SaveRosterPayload {
  sourceFile: string;
  title?: string;
  totalPages: number;
  entries: RosterEntry[];
}

export function useRosterStore() {
  const [roster, setRosterState] = useState<RosterDocument | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const mutationSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    const loadSeq = mutationSeqRef.current;

    loadStoredRoster()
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
    const doc: RosterDocument = {
      id: `roster-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sourceFile: payload.sourceFile,
      title: payload.title?.trim() || '',
      uploadedAt: new Date().toISOString(),
      totalPages: payload.totalPages,
      entries: payload.entries,
    };
    setRosterState(doc);
    void saveStoredRoster(doc);
  }, []);

  const clearRoster = useCallback(() => {
    mutationSeqRef.current += 1;
    setRosterState(null);
    void deleteStoredRoster();
  }, []);

  return {
    roster,
    entries: roster?.entries ?? [],
    isLoading,
    setRoster,
    clearRoster,
  };
}
