import { DivisionId } from '../types/schedule';

export type RawFileCategory = 'crewboard' | 'timetable' | 'bulletin' | 'roster';

export interface StoredRawFileRecord {
  id: string;
  category: RawFileCategory;
  division?: DivisionId;
  entryId: string;
  fileName: string;
  mimeType: string;
  lastModified: number;
  size: number;
  data: ArrayBuffer;
  uploadedAt: string;
}

const RAW_DB_NAME = 'gs_rail_raw_files_db';
const RAW_STORE_NAME = 'raw_files_store';
const RAW_DB_VERSION = 1;
const IDB_OP_TIMEOUT_MS = 5000;

export const ROSTER_RAW_ENTRY_ID = 'active_roster';

export function makeRawFileKey(
  category: RawFileCategory,
  entryId: string,
  division?: DivisionId
): string {
  if (category === 'crewboard' || category === 'timetable') {
    return `${category}:${division || 'hoboken'}:${entryId}`;
  }
  return `${category}:${entryId}`;
}

let storageQueue: Promise<unknown> = Promise.resolve();

function enqueueOp<T>(op: () => Promise<T>): Promise<T> {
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

function openRawDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  const openPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(RAW_DB_NAME, RAW_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(RAW_STORE_NAME)) {
          db.createObjectStore(RAW_STORE_NAME, { keyPath: 'id' });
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

async function readFileBytes(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('Failed to read file bytes.'));
    reader.readAsArrayBuffer(file);
  });
}

export function storedRecordToFile(record: StoredRawFileRecord): File {
  const bytes = record.data instanceof ArrayBuffer ? record.data : new ArrayBuffer(0);
  const type = record.mimeType || 'application/octet-stream';
  if (typeof File === 'function') {
    return new File([bytes], record.fileName, {
      type,
      lastModified: record.lastModified || Date.now(),
    });
  }
  // Minimal fallback for non-DOM test runtimes
  const fallbackBlob = new Blob([bytes], { type }) as Blob & {
    name: string;
    lastModified: number;
  };
  Object.defineProperty(fallbackBlob, 'name', { value: record.fileName });
  Object.defineProperty(fallbackBlob, 'lastModified', {
    value: record.lastModified || Date.now(),
  });
  return fallbackBlob as unknown as File;
}

export async function saveRawSourceFile(params: {
  category: RawFileCategory;
  division?: DivisionId;
  entryId: string;
  file: File;
}): Promise<boolean> {
  let bytes: ArrayBuffer;
  try {
    bytes = await readFileBytes(params.file);
  } catch {
    return false;
  }

  const record: StoredRawFileRecord = {
    id: makeRawFileKey(params.category, params.entryId, params.division),
    category: params.category,
    division: params.division,
    entryId: params.entryId,
    fileName: params.file.name,
    mimeType: params.file.type || '',
    lastModified: params.file.lastModified || Date.now(),
    size: bytes.byteLength,
    data: bytes,
    uploadedAt: new Date().toISOString(),
  };

  return enqueueOp(async () => {
    const db = await openRawDb();
    if (!db) return false;
    try {
      return await withTimeout(
        new Promise<boolean>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(RAW_STORE_NAME)) {
              resolve(false);
              return;
            }
            const tx = db.transaction(RAW_STORE_NAME, 'readwrite');
            const store = tx.objectStore(RAW_STORE_NAME);
            store.put(record);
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

export async function deleteRawSourceFile(key: string): Promise<boolean> {
  return enqueueOp(async () => {
    const db = await openRawDb();
    if (!db) return false;
    try {
      return await withTimeout(
        new Promise<boolean>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(RAW_STORE_NAME)) {
              resolve(true);
              return;
            }
            const tx = db.transaction(RAW_STORE_NAME, 'readwrite');
            const store = tx.objectStore(RAW_STORE_NAME);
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

export async function deleteRawSourceFilesByPrefix(prefix: string): Promise<boolean> {
  return enqueueOp(async () => {
    const db = await openRawDb();
    if (!db) return false;
    try {
      return await withTimeout(
        new Promise<boolean>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(RAW_STORE_NAME)) {
              resolve(true);
              return;
            }
            const tx = db.transaction(RAW_STORE_NAME, 'readwrite');
            const store = tx.objectStore(RAW_STORE_NAME);
            const req = store.openKeyCursor();
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) return;
              if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
                store.delete(cursor.key);
              }
              cursor.continue();
            };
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

export async function pruneRawSourceFilesByCategories(
  categories: RawFileCategory[],
  activeKeys: Set<string>
): Promise<boolean> {
  if (categories.length === 0) return true;
  const prefixes = categories.map((c) => `${c}:`);

  return enqueueOp(async () => {
    const db = await openRawDb();
    if (!db) return false;
    try {
      return await withTimeout(
        new Promise<boolean>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(RAW_STORE_NAME)) {
              resolve(true);
              return;
            }
            const tx = db.transaction(RAW_STORE_NAME, 'readwrite');
            const store = tx.objectStore(RAW_STORE_NAME);
            const req = store.openKeyCursor();
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) return;
              const key = typeof cursor.key === 'string' ? cursor.key : '';
              if (prefixes.some((p) => key.startsWith(p)) && !activeKeys.has(key)) {
                store.delete(key);
              }
              cursor.continue();
            };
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

export async function clearAllRawSourceFiles(): Promise<boolean> {
  return enqueueOp(async () => {
    const db = await openRawDb();
    if (!db) return false;
    try {
      return await withTimeout(
        new Promise<boolean>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(RAW_STORE_NAME)) {
              resolve(true);
              return;
            }
            const tx = db.transaction(RAW_STORE_NAME, 'readwrite');
            const store = tx.objectStore(RAW_STORE_NAME);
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

export async function getAllRawSourceFiles(): Promise<StoredRawFileRecord[]> {
  return enqueueOp(async () => {
    const db = await openRawDb();
    if (!db) return [];
    try {
      return await withTimeout(
        new Promise<StoredRawFileRecord[]>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(RAW_STORE_NAME)) {
              resolve([]);
              return;
            }
            const tx = db.transaction(RAW_STORE_NAME, 'readonly');
            const store = tx.objectStore(RAW_STORE_NAME);
            const req = store.getAll();
            req.onsuccess = () => {
              const list = Array.isArray(req.result) ? (req.result as StoredRawFileRecord[]) : [];
              resolve(list);
            };
            req.onerror = () => resolve([]);
            tx.onabort = () => resolve([]);
          } catch {
            resolve([]);
          }
        }),
        []
      );
    } finally {
      closeDbSafely(db);
    }
  });
}
