import { DivisionId } from '../types/schedule';

export type RawFileCategory =
  | 'crewboard'
  | 'scheduled_crewboard'
  | 'timetable'
  | 'scheduled_timetable'
  | 'bulletin'
  | 'roster';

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
  if (
    category === 'crewboard' ||
    category === 'scheduled_crewboard' ||
    category === 'timetable' ||
    category === 'scheduled_timetable'
  ) {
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

function normalizeToArrayBuffer(raw: unknown): ArrayBuffer {
  if (raw instanceof ArrayBuffer) {
    return raw.slice(0);
  }
  if (Object.prototype.toString.call(raw) === '[object ArrayBuffer]') {
    const view = new Uint8Array(raw as ArrayBuffer);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy.buffer;
  }
  if (ArrayBuffer.isView(raw)) {
    const view = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy.buffer;
  }
  return new ArrayBuffer(0);
}

function createInMemoryFile(
  bytes: ArrayBuffer,
  fileName: string,
  mimeType: string,
  lastModified: number
): File {
  const type = mimeType || 'application/octet-stream';
  if (typeof File === 'function') {
    return new File([bytes], fileName, {
      type,
      lastModified: lastModified || Date.now(),
    });
  }
  // Minimal fallback for non-DOM test runtimes
  const fallbackBlob = new Blob([bytes], { type }) as Blob & {
    name: string;
    lastModified: number;
    arrayBuffer: () => Promise<ArrayBuffer>;
  };
  Object.defineProperty(fallbackBlob, 'name', { value: fileName });
  Object.defineProperty(fallbackBlob, 'lastModified', {
    value: lastModified || Date.now(),
  });
  Object.defineProperty(fallbackBlob, 'arrayBuffer', {
    value: () => Promise.resolve(bytes.slice(0)),
  });
  return fallbackBlob as unknown as File;
}

/**
 * Reads an uploaded File into an immutable in-memory buffer immediately so
 * subsequent parsing and IndexedDB raw-file backup never depend on the
 * user's original local disk file staying present or accessible.
 */
export async function snapshotUploadFile(
  file: File
): Promise<{ file: File; bytes: ArrayBuffer }> {
  const bytes = await readFileBytes(file);
  const copy = normalizeToArrayBuffer(bytes);
  return {
    file: createInMemoryFile(
      copy,
      file.name,
      file.type || '',
      file.lastModified || Date.now()
    ),
    bytes: copy,
  };
}

export function storedRecordToFile(record: StoredRawFileRecord): File {
  const bytes = normalizeToArrayBuffer(record.data);
  return createInMemoryFile(
    bytes,
    record.fileName,
    record.mimeType || 'application/octet-stream',
    record.lastModified || Date.now()
  );
}

export async function saveRawSourceFile(params: {
  category: RawFileCategory;
  division?: DivisionId;
  entryId: string;
  file: File;
  bytes?: ArrayBuffer;
}): Promise<boolean> {
  let bytes: ArrayBuffer;
  try {
    bytes = params.bytes
      ? normalizeToArrayBuffer(params.bytes)
      : await readFileBytes(params.file);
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

export async function getRawSourceFile(key: string): Promise<StoredRawFileRecord | null> {
  return enqueueOp(async () => {
    const db = await openRawDb();
    if (!db) return null;
    try {
      return await withTimeout(
        new Promise<StoredRawFileRecord | null>((resolve) => {
          try {
            if (!db.objectStoreNames.contains(RAW_STORE_NAME)) {
              resolve(null);
              return;
            }
            const tx = db.transaction(RAW_STORE_NAME, 'readonly');
            const store = tx.objectStore(RAW_STORE_NAME);
            const req = store.get(key);
            req.onsuccess = () => {
              resolve((req.result as StoredRawFileRecord | undefined) || null);
            };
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
