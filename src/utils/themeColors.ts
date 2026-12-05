export type AccentPresetId =
  | 'blue'
  | 'emerald'
  | 'crimson'
  | 'amber'
  | 'violet'
  | 'teal'
  | 'rose'
  | 'indigo'
  | 'custom';

export type SurfacePresetId =
  | 'slate'
  | 'neutral'
  | 'stone'
  | 'midnight'
  | 'sage'
  | 'oled';

export interface ThemeColorPrefs {
  accent: AccentPresetId;
  customAccentHex: string;
  surface: SurfacePresetId;
}

export type ShadeKey =
  | '50'
  | '100'
  | '200'
  | '300'
  | '400'
  | '500'
  | '600'
  | '700'
  | '800'
  | '900'
  | '950';

export type ColorScale = Record<ShadeKey, string>;

export interface AccentPresetOption {
  id: Exclude<AccentPresetId, 'custom'>;
  label: string;
  swatch: string;
  scale: ColorScale;
}

export interface SurfacePresetOption {
  id: SurfacePresetId;
  label: string;
  lightLabel?: string;
  lightSwatch: string;
  darkSwatch: string;
  lightCardColor: string;
  lightThemeColor: string;
  darkThemeColor: string;
  scale: ColorScale;
}

export const THEME_PREFS_STORAGE_KEY = 'gs_rail_theme_prefs_v1';

export const DEFAULT_THEME_COLOR_PREFS: ThemeColorPrefs = {
  accent: 'blue',
  customAccentHex: '#2563eb',
  surface: 'slate',
};

const SHADE_KEYS: ShadeKey[] = [
  '50',
  '100',
  '200',
  '300',
  '400',
  '500',
  '600',
  '700',
  '800',
  '900',
  '950',
];

export const ACCENT_PRESETS: AccentPresetOption[] = [
  {
    id: 'blue',
    label: 'Rail Blue',
    swatch: '#2563eb',
    scale: {
      '50': '#eff6ff',
      '100': '#dbeafe',
      '200': '#bfdbfe',
      '300': '#93c5fd',
      '400': '#60a5fa',
      '500': '#3b82f6',
      '600': '#2563eb',
      '700': '#1d4ed8',
      '800': '#1e40af',
      '900': '#1e3a8a',
      '950': '#172554',
    },
  },
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: '#059669',
    scale: {
      '50': '#ecfdf5',
      '100': '#d1fae5',
      '200': '#a7f3d0',
      '300': '#6ee7b7',
      '400': '#34d399',
      '500': '#10b981',
      '600': '#059669',
      '700': '#047857',
      '800': '#065f46',
      '900': '#064e3b',
      '950': '#022c22',
    },
  },
  {
    id: 'crimson',
    label: 'Crimson',
    swatch: '#dc2626',
    scale: {
      '50': '#fef2f2',
      '100': '#fee2e2',
      '200': '#fecaca',
      '300': '#fca5a5',
      '400': '#f87171',
      '500': '#ef4444',
      '600': '#dc2626',
      '700': '#b91c1c',
      '800': '#991b1b',
      '900': '#7f1d1d',
      '950': '#450a0a',
    },
  },
  {
    id: 'amber',
    label: 'Amber',
    swatch: '#d97706',
    scale: {
      '50': '#fffbeb',
      '100': '#fef3c7',
      '200': '#fde68a',
      '300': '#fcd34d',
      '400': '#fbbf24',
      '500': '#f59e0b',
      '600': '#d97706',
      '700': '#b45309',
      '800': '#92400e',
      '900': '#78350f',
      '950': '#451a03',
    },
  },
  {
    id: 'teal',
    label: 'Teal',
    swatch: '#0d9488',
    scale: {
      '50': '#f0fdfa',
      '100': '#ccfbf1',
      '200': '#99f6e4',
      '300': '#5eead4',
      '400': '#2dd4bf',
      '500': '#14b8a6',
      '600': '#0d9488',
      '700': '#0f766e',
      '800': '#115e59',
      '900': '#134e4a',
      '950': '#042f2e',
    },
  },
  {
    id: 'indigo',
    label: 'Indigo',
    swatch: '#4f46e5',
    scale: {
      '50': '#eef2ff',
      '100': '#e0e7ff',
      '200': '#c7d2fe',
      '300': '#a5b4fc',
      '400': '#818cf8',
      '500': '#6366f1',
      '600': '#4f46e5',
      '700': '#4338ca',
      '800': '#3730a3',
      '900': '#312e81',
      '950': '#1e1b4b',
    },
  },
  {
    id: 'violet',
    label: 'Violet',
    swatch: '#7c3aed',
    scale: {
      '50': '#f5f3ff',
      '100': '#ede9fe',
      '200': '#ddd6fe',
      '300': '#c4b5fd',
      '400': '#a78bfa',
      '500': '#8b5cf6',
      '600': '#7c3aed',
      '700': '#6d28d9',
      '800': '#5b21b6',
      '900': '#4c1d95',
      '950': '#2e1065',
    },
  },
  {
    id: 'rose',
    label: 'Rose',
    swatch: '#e11d48',
    scale: {
      '50': '#fff1f2',
      '100': '#ffe4e6',
      '200': '#fecdd3',
      '300': '#fda4af',
      '400': '#fb7185',
      '500': '#f43f5e',
      '600': '#e11d48',
      '700': '#be123c',
      '800': '#9f1239',
      '900': '#881337',
      '950': '#4c0519',
    },
  },
];

export const SURFACE_PRESETS: SurfacePresetOption[] = [
  {
    id: 'slate',
    label: 'Slate',
    lightLabel: 'Slate',
    lightSwatch: '#f8fafc',
    darkSwatch: '#0f172a',
    lightCardColor: '#ffffff',
    lightThemeColor: '#ffffff',
    darkThemeColor: '#0f172a',
    scale: {
      '50': '#f8fafc',
      '100': '#f1f5f9',
      '200': '#e2e8f0',
      '300': '#cbd5e1',
      '400': '#94a3b8',
      '500': '#64748b',
      '600': '#475569',
      '700': '#334155',
      '800': '#1e293b',
      '900': '#0f172a',
      '950': '#020617',
    },
  },
  {
    id: 'neutral',
    label: 'Neutral',
    lightLabel: 'Soft Gray',
    lightSwatch: '#e4e4e7',
    darkSwatch: '#18181b',
    lightCardColor: '#f3f3f5',
    lightThemeColor: '#f3f3f5',
    darkThemeColor: '#18181b',
    scale: {
      '50': '#e4e4e7',
      '100': '#d7d7dc',
      '200': '#c7c7cf',
      '300': '#b2b2bc',
      '400': '#8e8e98',
      '500': '#62626d',
      '600': '#494952',
      '700': '#3a3a42',
      '800': '#27272a',
      '900': '#18181b',
      '950': '#09090b',
    },
  },
  {
    id: 'stone',
    label: 'Warm Stone',
    lightLabel: 'Warm Stone',
    lightSwatch: '#efe4d2',
    darkSwatch: '#1c1917',
    lightCardColor: '#faf4ea',
    lightThemeColor: '#faf4ea',
    darkThemeColor: '#1c1917',
    scale: {
      '50': '#efe4d2',
      '100': '#e4d5be',
      '200': '#d4c3aa',
      '300': '#beac92',
      '400': '#968773',
      '500': '#6b5e4e',
      '600': '#52473b',
      '700': '#413930',
      '800': '#292524',
      '900': '#1c1917',
      '950': '#0c0a09',
    },
  },
  {
    id: 'midnight',
    label: 'Midnight',
    lightLabel: 'Sky Blue',
    lightSwatch: '#dae6f8',
    darkSwatch: '#0c1326',
    lightCardColor: '#f2f6fc',
    lightThemeColor: '#f2f6fc',
    darkThemeColor: '#0c1326',
    scale: {
      '50': '#dae6f8',
      '100': '#c7daf6',
      '200': '#aec8ee',
      '300': '#8fafde',
      '400': '#6988ba',
      '500': '#496391',
      '600': '#354b75',
      '700': '#27395c',
      '800': '#192542',
      '900': '#0c1326',
      '950': '#050814',
    },
  },
  {
    id: 'sage',
    label: 'Deep Sage',
    lightLabel: 'Soft Sage',
    lightSwatch: '#d7ebe0',
    darkSwatch: '#0a1914',
    lightCardColor: '#eff8f3',
    lightThemeColor: '#eff8f3',
    darkThemeColor: '#0a1914',
    scale: {
      '50': '#d7ebe0',
      '100': '#c4e0d1',
      '200': '#abd0bc',
      '300': '#8bb8a0',
      '400': '#65917a',
      '500': '#466e59',
      '600': '#345544',
      '700': '#253f32',
      '800': '#152921',
      '900': '#0a1914',
      '950': '#040c09',
    },
  },
  {
    id: 'oled',
    label: 'OLED Black',
    lightLabel: 'High Contrast',
    lightSwatch: '#cfd6df',
    darkSwatch: '#000000',
    lightCardColor: '#ffffff',
    lightThemeColor: '#ffffff',
    darkThemeColor: '#000000',
    scale: {
      '50': '#dde2e8',
      '100': '#cfd6df',
      '200': '#b8c0cc',
      '300': '#94a0b2',
      '400': '#64748b',
      '500': '#475569',
      '600': '#374151',
      '700': '#1f2937',
      '800': '#1d2024',
      '900': '#0a0b0d',
      '950': '#000000',
    },
  },
];

function isValidHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }

  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToHex(h: number, s: number, l: number): string {
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lig = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lig - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  const toByte = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');

  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

/**
 * Generates an accessible 50..950 accent scale from any custom hex color so
 * buttons (700/800), dark-mode labels (300/400), and subtle tints (50/950)
 * maintain high readability in both Light and Dark mode.
 */
export function generateAccentScaleFromHex(hex: string): ColorScale {
  const safeHex = isValidHexColor(hex) ? hex : DEFAULT_THEME_COLOR_PREFS.customAccentHex;
  const { h, s } = hexToHsl(safeHex);
  const baseSat = Math.max(12, Math.min(92, s));

  return {
    '50': hslToHex(h, Math.min(100, baseSat + 8), 96),
    '100': hslToHex(h, Math.min(100, baseSat + 6), 91),
    '200': hslToHex(h, Math.min(98, baseSat + 4), 83),
    '300': hslToHex(h, Math.min(96, baseSat + 2), 73),
    '400': hslToHex(h, Math.min(94, baseSat), 62),
    '500': hslToHex(h, baseSat, 52),
    '600': hslToHex(h, Math.min(92, baseSat), 45),
    '700': hslToHex(h, Math.min(90, baseSat), 38),
    '800': hslToHex(h, Math.min(86, baseSat), 31),
    '900': hslToHex(h, Math.min(80, baseSat), 24),
    '950': hslToHex(h, Math.min(76, baseSat), 15),
  };
}

export function loadThemeColorPrefs(): ThemeColorPrefs {
  try {
    const raw = localStorage.getItem(THEME_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_COLOR_PREFS;
    const parsed = JSON.parse(raw) as Partial<ThemeColorPrefs>;
    const validAccent =
      parsed.accent === 'custom' ||
      ACCENT_PRESETS.some((preset) => preset.id === parsed.accent)
        ? parsed.accent!
        : DEFAULT_THEME_COLOR_PREFS.accent;
    const validSurface = SURFACE_PRESETS.some((preset) => preset.id === parsed.surface)
      ? parsed.surface!
      : DEFAULT_THEME_COLOR_PREFS.surface;
    const validCustomHex =
      typeof parsed.customAccentHex === 'string' && isValidHexColor(parsed.customAccentHex)
        ? parsed.customAccentHex
        : DEFAULT_THEME_COLOR_PREFS.customAccentHex;
    return {
      accent: validAccent,
      customAccentHex: validCustomHex,
      surface: validSurface,
    };
  } catch {
    return DEFAULT_THEME_COLOR_PREFS;
  }
}

export function saveThemeColorPrefs(prefs: ThemeColorPrefs): void {
  try {
    localStorage.setItem(THEME_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function getSurfaceThemeColor(surface: SurfacePresetId, darkMode: boolean): string {
  const preset = SURFACE_PRESETS.find((p) => p.id === surface) || SURFACE_PRESETS[0];
  return darkMode ? preset.darkThemeColor : preset.lightThemeColor;
}

export function getActiveAccentSwatch(prefs: ThemeColorPrefs): string {
  if (prefs.accent === 'custom') {
    return isValidHexColor(prefs.customAccentHex)
      ? prefs.customAccentHex
      : DEFAULT_THEME_COLOR_PREFS.customAccentHex;
  }
  const preset = ACCENT_PRESETS.find((p) => p.id === prefs.accent);
  return preset ? preset.swatch : ACCENT_PRESETS[0].swatch;
}

export function applyThemeColorPrefs(prefs: ThemeColorPrefs): void {
  if (typeof document === 'undefined') return;
  const rootStyle = document.documentElement.style;

  if (prefs.accent === 'blue') {
    for (const shade of SHADE_KEYS) {
      rootStyle.removeProperty(`--color-blue-${shade}`);
    }
  } else {
    const scale =
      prefs.accent === 'custom'
        ? generateAccentScaleFromHex(prefs.customAccentHex)
        : (ACCENT_PRESETS.find((p) => p.id === prefs.accent) || ACCENT_PRESETS[0]).scale;
    for (const shade of SHADE_KEYS) {
      rootStyle.setProperty(`--color-blue-${shade}`, scale[shade]);
    }
  }

  if (prefs.surface === 'slate') {
    for (const shade of SHADE_KEYS) {
      rootStyle.removeProperty(`--color-slate-${shade}`);
    }
    rootStyle.removeProperty('--surface-card');
  } else {
    const surfacePreset =
      SURFACE_PRESETS.find((p) => p.id === prefs.surface) || SURFACE_PRESETS[0];
    for (const shade of SHADE_KEYS) {
      rootStyle.setProperty(`--color-slate-${shade}`, surfacePreset.scale[shade]);
    }
    rootStyle.setProperty('--surface-card', surfacePreset.lightCardColor);
  }
}
