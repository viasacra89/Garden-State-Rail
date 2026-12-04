const DB_NAME = 'njt_crewboard_local_files_db';
const STORE_NAME = 'kv_store';
const DB_VERSION = 1;
const IDB_OP_TIMEOUT_MS = 3000;

// Serialize all IndexedDB operations in FIFO order so an earlier large write
// can never finish after a delete or clear and resurrect removed files.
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

function closeDbSafely(db: IDBDatabase | null): void {
  if (!db) return;
  try {
    db.close();
  } catch {
    // ignore close errors
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  const openPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          closeDbSafely(db);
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

async function writeKeyToIdb<T>(key: string, value: T): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  try {
    return await withTimeout(
      new Promise<boolean>((resolve) => {
        try {
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            resolve(false);
            return;
          }
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          store.put(value, key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      }),
      false
    );
  } finally {
    closeDbSafely(db);
  }
}

export async function idbGet<T>(key: string): Promise<T | null> {
  return enqueueStorageOp(async () => {
    const db = await openDb();
    if (!db) return null;
    try {
      return await withTimeout(
        new Promise<T | null>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              resolve(null);
              return;
            }
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.get(key);
            req.onsuccess = () => resolve((req.result as T) ?? null);
            req.onerror = () => resolve(null);
            tx.onabort = () => resolve(null);
          } catch {
            resolve(null);
          }
        }),
        null
      );
    } finally {
      closeDbSafely(db);
    }
  });
}

export async function idbGetMany(keys: string[]): Promise<Record<string, unknown>> {
  if (keys.length === 0) return {};
  return enqueueStorageOp(async () => {
    const db = await openDb();
    if (!db) return {};
    try {
      return await withTimeout(
        new Promise<Record<string, unknown>>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              resolve({});
              return;
            }
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const results: Record<string, unknown> = {};
            for (const key of keys) {
              const req = store.get(key);
              req.onsuccess = () => {
                results[key] = req.result ?? null;
              };
            }
            tx.oncomplete = () => resolve(results);
            tx.onerror = () => resolve(results);
            tx.onabort = () => resolve(results);
          } catch {
            resolve({});
          }
        }),
        {}
      );
    } finally {
      closeDbSafely(db);
    }
  });
}

export async function idbSet<T>(key: string, value: T): Promise<boolean> {
  return enqueueStorageOp(async () => {
    let ok = await writeKeyToIdb(key, value);
    // Retry once if a recent clear/delete was still finalizing in the browser engine
    if (!ok) {
      await new Promise((r) => setTimeout(r, 120));
      ok = await writeKeyToIdb(key, value);
    }
    return ok;
  });
}

export async function idbDelete(key: string): Promise<boolean> {
  return enqueueStorageOp(async () => {
    const db = await openDb();
    if (!db) return false;
    try {
      return await withTimeout(
        new Promise<boolean>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              resolve(true);
              return;
            }
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            store.delete(key);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
          } catch {
            resolve(false);
          }
        }),
        false
      );
    } finally {
      closeDbSafely(db);
    }
  });
}

export async function idbClear(): Promise<boolean> {
  return enqueueStorageOp(async () => {
    const db = await openDb();
    if (!db) return false;
    try {
      return await withTimeout(
        new Promise<boolean>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              resolve(true);
              return;
            }
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            store.clear();
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
          } catch {
            resolve(false);
          }
        }),
        false
      );
    } finally {
      closeDbSafely(db);
    }
  });
}
