import { RosterDocument, RosterEntry } from '../types/roster';

const ROSTER_DB_NAME = 'gs_rail_roster_db';
const ROSTER_STORE_NAME = 'roster_store';
const ROSTER_DB_VERSION = 1;
const ROSTER_RECORD_KEY = 'active_roster_v1';
const ROSTER_LS_FALLBACK_KEY = 'gs_rail_roster_doc_v1';
const ROSTER_EMPTY_FLAG_KEY = 'gs_rail_roster_empty_v1';
const IDB_OP_TIMEOUT_MS = 2500;

export function isRosterMarkedEmpty(): boolean {
  try {
    return localStorage.getItem(ROSTER_EMPTY_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

// Serialize reads/writes/deletes so an earlier save can never complete after a delete.
let storageQueue: Promise<unknown> = Promise.resolve();

function enqueueStorageOp<T>(op: () => Promise<T>): Promise<T> {
  const next = storageQueue.then(op, op);
  storageQueue = next.catch(() => {});
  return next;
}

function withTimeout<T>(promise: Promise<T>, fallback: T, ms = IDB_OP_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);

    promise.then(
      (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

function openRosterDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  const openPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(ROSTER_DB_NAME, ROSTER_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ROSTER_STORE_NAME)) {
          db.createObjectStore(ROSTER_STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Close immediately if another op requests deleteDatabase or upgrade
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
        };
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return withTimeout(openPromise, null);
}

function sanitizeRosterDocument(value: unknown): RosterDocument | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<RosterDocument>;
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.sourceFile !== 'string' ||
    !Array.isArray(candidate.entries)
  ) {
    return null;
  }

  const entries: RosterEntry[] = [];
  for (const item of candidate.entries) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<RosterEntry>;
    const rank = typeof e.rank === 'number' && Number.isFinite(e.rank) ? e.rank : NaN;
    const name = typeof e.name === 'string' ? e.name.trim() : '';
    const employeeNumber =
      typeof e.employeeNumber === 'string'
        ? e.employeeNumber.trim()
        : typeof e.employeeNumber === 'number'
          ? String(e.employeeNumber)
          : '';
    const seniorityDate =
      typeof e.seniorityDate === 'string' && e.seniorityDate.trim()
        ? e.seniorityDate.trim()
        : undefined;
    if (rank > 0 && name && employeeNumber) {
      entries.push(
        seniorityDate
          ? { rank, name, employeeNumber, seniorityDate }
          : { rank, name, employeeNumber }
      );
    }
  }

  return {
    id: candidate.id,
    sourceFile: candidate.sourceFile,
    title: typeof candidate.title === 'string' ? candidate.title : '',
    uploadedAt: typeof candidate.uploadedAt === 'string' ? candidate.uploadedAt : '',
    totalPages:
      typeof candidate.totalPages === 'number' && Number.isFinite(candidate.totalPages)
        ? candidate.totalPages
        : 0,
    entries,
  };
}

function purgeRosterLocalStorage(markEmpty = false): void {
  try {
    localStorage.removeItem(ROSTER_LS_FALLBACK_KEY);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith('gs_rail_roster_')) {
        localStorage.removeItem(key);
      }
    }
    if (markEmpty) {
      localStorage.setItem(ROSTER_EMPTY_FLAG_KEY, '1');
    }
  } catch {
    // ignore storage access errors
  }
}

async function writeRosterToIdb(doc: RosterDocument): Promise<boolean> {
  const db = await openRosterDb();
  if (!db) return false;

  const ok = await withTimeout(
    new Promise<boolean>((resolve) => {
      try {
        if (!db.objectStoreNames.contains(ROSTER_STORE_NAME)) {
          resolve(false);
          return;
        }
        const tx = db.transaction(ROSTER_STORE_NAME, 'readwrite');
        const store = tx.objectStore(ROSTER_STORE_NAME);
        store.clear();
        store.put(doc, ROSTER_RECORD_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    }),
    false
  );

  try {
    db.close();
  } catch {
    // ignore
  }
  return ok;
}

export async function loadStoredRoster(): Promise<RosterDocument | null> {
  return enqueueStorageOp(async () => {
    const db = await openRosterDb();
    if (db) {
      const idbDoc = await withTimeout(
        new Promise<RosterDocument | null>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(ROSTER_STORE_NAME)) {
              resolve(null);
              return;
            }
            const tx = db.transaction(ROSTER_STORE_NAME, 'readonly');
            const store = tx.objectStore(ROSTER_STORE_NAME);
            const req = store.get(ROSTER_RECORD_KEY);
            req.onsuccess = () => resolve(sanitizeRosterDocument(req.result));
            req.onerror = () => resolve(null);
            tx.onabort = () => resolve(null);
          } catch {
            resolve(null);
          }
        }),
        null
      );
      try {
        db.close();
      } catch {
        // ignore
      }
      if (idbDoc) {
        return idbDoc;
      }
    }

    try {
      const raw = localStorage.getItem(ROSTER_LS_FALLBACK_KEY);
      if (!raw) {
        try {
          localStorage.setItem(ROSTER_EMPTY_FLAG_KEY, '1');
        } catch {
          // ignore
        }
        return null;
      }
      const parsed = sanitizeRosterDocument(JSON.parse(raw));
      if (!parsed) {
        try {
          localStorage.setItem(ROSTER_EMPTY_FLAG_KEY, '1');
        } catch {
          // ignore
        }
      }
      return parsed;
    } catch {
      return null;
    }
  });
}

export async function saveStoredRoster(doc: RosterDocument): Promise<boolean> {
  try {
    localStorage.setItem(ROSTER_EMPTY_FLAG_KEY, '0');
  } catch {
    // ignore
  }
  return enqueueStorageOp(async () => {
    let savedToIdb = await writeRosterToIdb(doc);

    // If an immediate deleteDatabase() was still finalizing, retry once after a brief pause
    if (!savedToIdb) {
      await new Promise((r) => setTimeout(r, 120));
      savedToIdb = await writeRosterToIdb(doc);
    }

    if (savedToIdb) {
      purgeRosterLocalStorage(false);
      try {
        localStorage.setItem(ROSTER_EMPTY_FLAG_KEY, '0');
      } catch {
        // ignore
      }
      return true;
    }

    try {
      localStorage.setItem(ROSTER_LS_FALLBACK_KEY, JSON.stringify(doc));
      localStorage.setItem(ROSTER_EMPTY_FLAG_KEY, '0');
      return true;
    } catch {
      return false;
    }
  });
}

export async function deleteStoredRoster(): Promise<void> {
  // Set empty flag immediately so a rapid reload knows synchronously that Roster is empty
  purgeRosterLocalStorage(true);
  return enqueueStorageOp(async () => {
    // 1. Ensure localStorage stays clean with empty flag set
    purgeRosterLocalStorage(true);

    // 2. Clear all records inside the dedicated Roster IndexedDB store and close connection
    const db = await openRosterDb();
    if (db) {
      await withTimeout(
        new Promise<void>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(ROSTER_STORE_NAME)) {
              resolve();
              return;
            }
            const tx = db.transaction(ROSTER_STORE_NAME, 'readwrite');
            const store = tx.objectStore(ROSTER_STORE_NAME);
            store.clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
          } catch {
            resolve();
          }
        }),
        undefined
      );
      try {
        db.close();
      } catch {
        // ignore
      }
    }

    // 3. Delete the dedicated Roster IndexedDB database with a timeout so subsequent uploads never deadlock
    if (typeof indexedDB !== 'undefined') {
      await withTimeout(
        new Promise<void>((resolve) => {
          try {
            const req = indexedDB.deleteDatabase(ROSTER_DB_NAME);
            req.onsuccess = () => resolve();
            req.onerror = () => resolve();
            req.onblocked = () => resolve();
          } catch {
            resolve();
          }
        }),
        undefined,
        1500
      );
    }
  });
}
