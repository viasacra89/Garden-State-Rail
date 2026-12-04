const PASSCODE_STORAGE_KEY = 'gs_rail_passcode_v1';
const PASSCODE_LOCKOUT_KEY = 'gs_rail_passcode_lockout_v1';

export const MIN_PASSCODE_LENGTH = 4;
export const MAX_PASSCODE_LENGTH = 64;
const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTE_LENGTH = 16;
const DERIVED_KEY_BITS = 256;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 30_000;

interface StoredPasscodeRecord {
  version: 1;
  iterations: number;
  salt: string;
  hash: string;
}

interface LockoutRecord {
  attempts: number;
  lockedUntil: number;
}

export function isWebCryptoAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.crypto !== 'undefined' &&
    typeof window.crypto.subtle !== 'undefined' &&
    typeof window.crypto.getRandomValues === 'function'
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePasscodeHash(
  passcode: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Secure cryptography is unavailable in this browser context.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const derivedBits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    DERIVED_KEY_BITS
  );
  return new Uint8Array(derivedBits);
}

function readStoredRecord(): StoredPasscodeRecord | null {
  try {
    const raw = localStorage.getItem(PASSCODE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPasscodeRecord>;
    if (
      parsed &&
      parsed.version === 1 &&
      typeof parsed.iterations === 'number' &&
      Number.isInteger(parsed.iterations) &&
      parsed.iterations >= 10_000 &&
      typeof parsed.salt === 'string' &&
      parsed.salt.length > 0 &&
      typeof parsed.hash === 'string' &&
      parsed.hash.length > 0
    ) {
      return parsed as StoredPasscodeRecord;
    }
    return null;
  } catch {
    return null;
  }
}

export function hasStoredPasscode(): boolean {
  return readStoredRecord() !== null;
}

export function validatePasscodeInput(passcode: string): string | null {
  if (passcode.length < MIN_PASSCODE_LENGTH) {
    return `Passcode must be at least ${MIN_PASSCODE_LENGTH} characters.`;
  }
  if (passcode.length > MAX_PASSCODE_LENGTH) {
    return `Passcode must be ${MAX_PASSCODE_LENGTH} characters or fewer.`;
  }
  return null;
}

export function getLockoutState(): LockoutRecord {
  try {
    const raw = localStorage.getItem(PASSCODE_LOCKOUT_KEY);
    if (!raw) return { attempts: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<LockoutRecord>;
    const attempts =
      typeof parsed.attempts === 'number' && Number.isFinite(parsed.attempts) && parsed.attempts >= 0
        ? Math.floor(parsed.attempts)
        : 0;
    const lockedUntil =
      typeof parsed.lockedUntil === 'number' && Number.isFinite(parsed.lockedUntil)
        ? parsed.lockedUntil
        : 0;
    if (lockedUntil > 0 && Date.now() >= lockedUntil) {
      clearLockoutState();
      return { attempts: 0, lockedUntil: 0 };
    }
    return { attempts, lockedUntil };
  } catch {
    return { attempts: 0, lockedUntil: 0 };
  }
}

function saveLockoutState(record: LockoutRecord): void {
  try {
    localStorage.setItem(PASSCODE_LOCKOUT_KEY, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

function clearLockoutState(): void {
  try {
    localStorage.removeItem(PASSCODE_LOCKOUT_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function setStoredPasscode(passcode: string): Promise<void> {
  const validationError = validatePasscodeInput(passcode);
  if (validationError) {
    throw new Error(validationError);
  }
  if (!isWebCryptoAvailable()) {
    throw new Error('Secure cryptography is unavailable in this browser context.');
  }
  const salt = new Uint8Array(SALT_BYTE_LENGTH);
  window.crypto.getRandomValues(salt);
  const hashBytes = await derivePasscodeHash(passcode, salt, PBKDF2_ITERATIONS);
  const record: StoredPasscodeRecord = {
    version: 1,
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    hash: bytesToBase64(hashBytes),
  };
  localStorage.setItem(PASSCODE_STORAGE_KEY, JSON.stringify(record));
  clearLockoutState();
}

export interface VerifyPasscodeResult {
  ok: boolean;
  lockedUntil?: number;
  remainingAttempts?: number;
  error?: string;
}

export async function verifyStoredPasscode(passcode: string): Promise<VerifyPasscodeResult> {
  const record = readStoredRecord();
  if (!record) {
    return { ok: false, error: 'No passcode is configured on this browser.' };
  }

  const lockout = getLockoutState();
  const now = Date.now();
  if (lockout.lockedUntil > now) {
    return { ok: false, lockedUntil: lockout.lockedUntil };
  }

  try {
    const saltBytes = base64ToBytes(record.salt);
    const expectedHashBytes = base64ToBytes(record.hash);
    const candidateHashBytes = await derivePasscodeHash(passcode, saltBytes, record.iterations);

    if (constantTimeEqual(candidateHashBytes, expectedHashBytes)) {
      clearLockoutState();
      return { ok: true };
    }

    const nextAttempts = lockout.attempts + 1;
    if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
      const lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
      saveLockoutState({ attempts: nextAttempts, lockedUntil });
      return { ok: false, lockedUntil, remainingAttempts: 0 };
    }

    saveLockoutState({ attempts: nextAttempts, lockedUntil: 0 });
    return { ok: false, remainingAttempts: MAX_FAILED_ATTEMPTS - nextAttempts };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to verify passcode.',
    };
  }
}

export function clearStoredPasscode(): void {
  try {
    localStorage.removeItem(PASSCODE_STORAGE_KEY);
    localStorage.removeItem(PASSCODE_LOCKOUT_KEY);
  } catch {
    // ignore storage errors
  }
}
