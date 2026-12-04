import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import {
  getLockoutState,
  MIN_PASSCODE_LENGTH,
  setStoredPasscode,
  validatePasscodeInput,
  verifyStoredPasscode,
} from '../utils/passcodeAuth';

interface PasscodeGateProps {
  hasPasscode: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUnlocked: () => void;
  onPasscodeCreated: () => void;
  onResetPasscodeAndData: () => void;
}

export const PasscodeGate: React.FC<PasscodeGateProps> = ({
  hasPasscode,
  darkMode,
  onToggleDarkMode,
  onUnlocked,
  onPasscodeCreated,
  onResetPasscodeAndData,
}) => {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number>(() => getLockoutState().lockedUntil);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= lockedUntil) {
        setLockedUntil(0);
        setError(null);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [lockedUntil]);

  const remainingLockSeconds =
    lockedUntil > nowMs ? Math.ceil((lockedUntil - nowMs) / 1000) : 0;
  const isLockedOut = remainingLockSeconds > 0;

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validationError = validatePasscodeInput(passcode);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (passcode !== confirmPasscode) {
      setError('Passcodes do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      await setStoredPasscode(passcode);
      setPasscode('');
      setConfirmPasscode('');
      onPasscodeCreated();
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save passcode.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut) return;
    setError(null);
    if (!passcode) {
      setError('Please enter your passcode.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await verifyStoredPasscode(passcode);
      if (result.ok) {
        setPasscode('');
        setLockedUntil(0);
        onUnlocked();
        return;
      }

      setPasscode('');
      if (result.lockedUntil && result.lockedUntil > Date.now()) {
        setLockedUntil(result.lockedUntil);
        setNowMs(Date.now());
        setError('Too many incorrect attempts. Please wait before trying again.');
      } else if (result.error) {
        setError(result.error);
      } else if (typeof result.remainingAttempts === 'number') {
        setError(
          `Incorrect passcode. ${result.remainingAttempts} ${
            result.remainingAttempts === 1 ? 'attempt' : 'attempts'
          } remaining.`
        );
      } else {
        setError('Incorrect passcode.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="pt-safe pb-safe pl-safe pr-safe flex min-h-screen min-h-dvh flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="flex justify-end p-4 sm:p-6">
        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-10">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              {hasPasscode ? <Lock className="h-6 w-6" /> : <ShieldCheck className="h-6 w-6" />}
            </div>
            <h1 className="font-display mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Garden State Rail
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {hasPasscode
                ? 'Enter your browser passcode to access the app.'
                : 'Create a browser-side passcode to lock access on this device.'}
            </p>
          </div>

          {hasPasscode ? (
            <form onSubmit={handleUnlockSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="app-passcode-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Passcode
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="app-passcode-input"
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoFocus
                    disabled={isSubmitting || isLockedOut}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter passcode"
                    className="w-full rounded-md border border-slate-300 bg-white py-2.5 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((prev) => !prev)}
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {isLockedOut && (
                <div
                  role="alert"
                  className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
                >
                  Locked for {remainingLockSeconds}s after too many failed attempts.
                </div>
              )}

              {error && !isLockedOut && (
                <div
                  role="alert"
                  className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || isLockedOut}
                className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? 'Checking...' : 'Unlock'}
              </button>

              <div className="border-t border-slate-200 pt-4 text-center dark:border-slate-800">
                {!showResetConfirm ? (
                  <button
                    type="button"
                    onClick={() => setShowResetConfirm(true)}
                    className="text-xs font-medium text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    Forgot passcode?
                  </button>
                ) : (
                  <div className="space-y-3 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-left dark:border-rose-900/60 dark:bg-rose-950/30">
                    <div className="flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <span>
                        Resetting your browser passcode will also clear all uploaded local files on
                        this device so private schedules remain protected.
                      </span>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowResetConfirm(false)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowResetConfirm(false);
                          setPasscode('');
                          setError(null);
                          setLockedUntil(0);
                          onResetPasscodeAndData();
                        }}
                        className="rounded-md bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        Reset Passcode &amp; Clear Data
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={handleSetupSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="setup-passcode-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  New Passcode
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="setup-passcode-input"
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete="new-password"
                    autoFocus
                    disabled={isSubmitting}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={`At least ${MIN_PASSCODE_LENGTH} characters`}
                    className="w-full rounded-md border border-slate-300 bg-white py-2.5 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((prev) => !prev)}
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-passcode-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Confirm Passcode
                </label>
                <input
                  id="confirm-passcode-input"
                  type={showPasscode ? 'text' : 'password'}
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Re-enter passcode"
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? 'Saving...' : 'Save Passcode & Continue'}
              </button>

              <p className="text-center text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
                Stored locally on this browser as a salted hash and works completely offline.
              </p>
            </form>
          )}
        </div>

        <footer className="mt-6 text-center text-xs text-slate-400 dark:text-slate-500">
          <p className="font-mono text-[11px]">Version 1.0.3 · viasacra89</p>
          <p className="mt-1">Not affiliated with, endorsed by, or connected to NJ Transit</p>
        </footer>
      </main>
    </div>
  );
};

interface PasscodeSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLockNow: () => void;
}

export const PasscodeSettingsModal: React.FC<PasscodeSettingsModalProps> = ({
  isOpen,
  onClose,
  onLockNow,
}) => {
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setShowPasscode(false);
      setError(null);
      setSuccessMessage(null);
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleChangePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (!currentPasscode) {
      setError('Enter your current passcode first.');
      return;
    }

    const validationError = validatePasscodeInput(newPasscode);
    if (validationError) {
      setError(validationError);
      return;
    }

    if (newPasscode !== confirmPasscode) {
      setError('New passcodes do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const check = await verifyStoredPasscode(currentPasscode);
      if (!check.ok) {
        if (check.lockedUntil && check.lockedUntil > Date.now()) {
          setError('Too many failed attempts. Please wait 30 seconds and try again.');
        } else {
          setError(check.error || 'Current passcode is incorrect.');
        }
        return;
      }

      await setStoredPasscode(newPasscode);
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setSuccessMessage('Browser passcode updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update passcode.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="passcode-settings-title"
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2
              id="passcode-settings-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              Browser Passcode
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close passcode settings"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleChangePasscode} className="mt-4 space-y-3.5">
          <div>
            <label
              htmlFor="current-passcode-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Current Passcode
            </label>
            <input
              id="current-passcode-input"
              type={showPasscode ? 'text' : 'password'}
              autoComplete="current-password"
              disabled={isSubmitting}
              value={currentPasscode}
              onChange={(e) => setCurrentPasscode(e.target.value)}
              placeholder="Enter current passcode"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="new-passcode-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              New Passcode
            </label>
            <input
              id="new-passcode-input"
              type={showPasscode ? 'text' : 'password'}
              autoComplete="new-password"
              disabled={isSubmitting}
              value={newPasscode}
              onChange={(e) => setNewPasscode(e.target.value)}
              placeholder={`At least ${MIN_PASSCODE_LENGTH} characters`}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="confirm-new-passcode-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Confirm New Passcode
            </label>
            <input
              id="confirm-new-passcode-input"
              type={showPasscode ? 'text' : 'password'}
              autoComplete="new-password"
              disabled={isSubmitting}
              value={confirmPasscode}
              onChange={(e) => setConfirmPasscode(e.target.value)}
              placeholder="Re-enter new passcode"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={showPasscode}
              onChange={(e) => setShowPasscode(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-700"
            />
            Show passcodes
          </label>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          {successMessage && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              {successMessage}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onLockNow();
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock Now
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Updating...' : 'Update Passcode'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
