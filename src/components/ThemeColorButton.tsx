import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Moon, Palette, RotateCcw, Sun, X } from 'lucide-react';
import {
  ACCENT_PRESETS,
  DEFAULT_THEME_COLOR_PREFS,
  getActiveAccentSwatch,
  SURFACE_PRESETS,
  ThemeColorPrefs,
} from '../utils/themeColors';

interface ThemeColorButtonProps {
  prefs: ThemeColorPrefs;
  darkMode: boolean;
  onChangePrefs: (next: ThemeColorPrefs) => void;
  onChangeDarkMode: (next: boolean) => void;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
}

export const ThemeColorButton: React.FC<ThemeColorButtonProps> = ({
  prefs,
  darkMode,
  onChangePrefs,
  onChangeDarkMode,
  open: controlledOpen,
  onOpenChange,
}) => {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeAccentSwatch = getActiveAccentSwatch(prefs);
  const isDefaultColors =
    prefs.accent === DEFAULT_THEME_COLOR_PREFS.accent &&
    prefs.surface === DEFAULT_THEME_COLOR_PREFS.surface;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Customize app colors"
        title="Customize colors"
        className="relative flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <Palette className="h-4 w-4" />
        <span
          aria-hidden="true"
          className="absolute right-1.5 bottom-1.5 h-2 w-2 rounded-full ring-1 ring-white dark:ring-slate-900"
          style={{ backgroundColor: activeAccentSwatch }}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            onClick={() => setOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="theme-colors-modal-title"
          >
            <div
              className="pb-safe-modal max-h-[90vh] max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-xl sm:pb-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto mb-3.5 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <h2
                    id="theme-colors-modal-title"
                    className="text-base font-semibold text-slate-900 dark:text-white"
                  >
                    Appearance &amp; Colors
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close color settings"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-5">
                {/* Light / Dark Mode */}
                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Mode
                  </span>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeDarkMode(false)}
                      className={`flex h-11 items-center justify-center gap-2 rounded-md border text-xs font-medium transition-colors sm:h-9 ${
                        !darkMode
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Sun className="h-3.5 w-3.5" />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeDarkMode(true)}
                      className={`flex h-11 items-center justify-center gap-2 rounded-md border text-xs font-medium transition-colors sm:h-9 ${
                        darkMode
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Moon className="h-3.5 w-3.5" />
                      <span>Dark</span>
                    </button>
                  </div>
                </div>

                {/* Accent Color Presets + Custom Picker */}
                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Accent Color
                  </span>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {ACCENT_PRESETS.map((preset) => {
                      const isSelected = prefs.accent === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            onChangePrefs({
                              ...prefs,
                              accent: preset.id,
                            })
                          }
                          className={`flex flex-col items-center gap-1.5 rounded-md border px-2 py-2 text-[11px] font-medium transition-colors ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span
                            className="flex h-6 w-6 items-center justify-center rounded-full shadow-xs ring-1 ring-black/10 dark:ring-white/15"
                            style={{ backgroundColor: preset.swatch }}
                          >
                            {isSelected && <Check className="h-3.5 w-3.5 text-white" />}
                          </span>
                          <span className="truncate">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom Accent Color Picker */}
                  <div className="mt-2.5 flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                    <label
                      htmlFor="custom-accent-color-input"
                      className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      <input
                        id="custom-accent-color-input"
                        type="color"
                        value={prefs.customAccentHex}
                        onChange={(e) =>
                          onChangePrefs({
                            ...prefs,
                            accent: 'custom',
                            customAccentHex: e.target.value,
                          })
                        }
                        className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-transparent p-0.5 dark:border-slate-700"
                      />
                      <span>Custom Accent</span>
                    </label>
                    <span className="font-mono text-xs uppercase text-slate-500 dark:text-slate-400">
                      {prefs.accent === 'custom' ? prefs.customAccentHex : 'Pick any'}
                    </span>
                  </div>
                </div>

                {/* Background / Surface Tone */}
                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Background Tone
                  </span>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {SURFACE_PRESETS.map((preset) => {
                      const isSelected = prefs.surface === preset.id;
                      const displayLabel =
                        !darkMode && preset.lightLabel ? preset.lightLabel : preset.label;
                      const previewSwatch = darkMode
                        ? `linear-gradient(135deg, ${preset.scale['900']} 50%, ${preset.darkSwatch} 50%)`
                        : `linear-gradient(135deg, ${preset.lightCardColor} 50%, ${preset.lightSwatch} 50%)`;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            onChangePrefs({
                              ...prefs,
                              surface: preset.id,
                            })
                          }
                          className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs font-medium transition-colors ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span
                            className="h-4 w-4 shrink-0 rounded-full border border-slate-300 dark:border-slate-600"
                            style={{ background: previewSwatch }}
                          />
                          <span className="truncate">{displayLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-200 pt-3.5 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isDefaultColors}
                  onClick={() => onChangePrefs(DEFAULT_THEME_COLOR_PREFS)}
                  className="inline-flex h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 sm:h-9"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Colors</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="h-11 rounded-md bg-blue-700 px-5 text-xs font-medium text-white transition-colors hover:bg-blue-800 sm:h-9 sm:px-4"
                >
                  Done
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
