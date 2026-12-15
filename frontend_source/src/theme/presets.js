/**
 * Theme model + curated presets. The DEFAULT theme is black-accent (#131314), slate neutrals, Heebo, radius scale 1
 * (Ran: no orange in the UI), so a business that never opens the theme screen gets the clean black look.
 *
 * Stored shape (one JSON per business — see supabase/migrations/20261206170000_business_theme.sql):
 *   { v:1, preset:'default'|…|'custom', mode:'light'|'dark'|'auto', brand:'#rrggbb', neutral:'slate'|'stone'|'ocean',
 *     font:'heebo'|'assistant'|'rubik'|'varela'|'system', radius:'sharp'|'soft'|'default'|'round',
 *     logo_url:string|null, logo_dark_url:string|null,
 *     device_overrides:{ pos|kds|waiter|guest|kiosk|host|display|login : { mode?, preset?, brand? } } }
 */
import { normHex } from './colorMath.js';

export const THEME_VERSION = 1;
export const MODES = ['light', 'dark', 'auto'];
export const DEVICE_KINDS = ['pos', 'kds', 'waiter', 'guest', 'kiosk', 'host', 'display', 'login'];
export const DEVICE_LABEL = { pos: 'קופה', kds: 'מטבח (KDS)', waiter: 'מלצרים', guest: 'אורחים (QR)', kiosk: 'קיוסק', host: 'מארחת', display: 'מסך לקוח', login: 'כניסה' };

/** Ran's rule: no orange anywhere in iCaffeOS. The default accent is graphite black (Google-button black). */
export const DEFAULT_BRAND = '#131314';

/** Neutral families: light + dark value for every neutral token. `slate` == today's Tailwind slate. */
export const NEUTRALS = Object.freeze({
  slate: {
    label: 'פלדה',
    light: { bg: '#f8fafc', surface: '#ffffff', surface2: '#f1f5f9', surface3: '#e2e8f0', borderSoft: '#f1f5f9', border: '#e2e8f0', borderStrong: '#cbd5e1', ink: '#0f172a', t900: '#0f172a', t800: '#1e293b', t700: '#334155', t600: '#475569', t500: '#64748b' },
    dark: { bg: '#0b1220', surface: '#131c2e', surface2: '#1b2740', surface3: '#26334d', borderSoft: '#1b2740', border: '#2a3750', borderStrong: '#3b4a66', ink: '#131c2e', t900: '#f8fafc', t800: '#f1f5f9', t700: '#e2e8f0', t600: '#cbd5e1', t500: '#94a3b8' },
  },
  stone: {
    label: 'חול חם',
    light: { bg: '#faf7f2', surface: '#ffffff', surface2: '#f3eee6', surface3: '#e7dfd3', borderSoft: '#f1ebe1', border: '#e7dfd3', borderStrong: '#d3c8b8', ink: '#1c1917', t900: '#1c1917', t800: '#292524', t700: '#44403c', t600: '#57534e', t500: '#78716c' },
    dark: { bg: '#12100e', surface: '#1c1917', surface2: '#26211e', surface3: '#342d29', borderSoft: '#26211e', border: '#38302b', borderStrong: '#4d423b', ink: '#1c1917', t900: '#fafaf9', t800: '#f5f5f4', t700: '#e7e5e4', t600: '#d6d3d1', t500: '#a8a29e' },
  },
  ocean: {
    label: 'כחול-אפור',
    light: { bg: '#f4f8fb', surface: '#ffffff', surface2: '#eaf1f6', surface3: '#d9e5ee', borderSoft: '#eaf1f6', border: '#d9e5ee', borderStrong: '#bfd0de', ink: '#0b2536', t900: '#0b2536', t800: '#123349', t700: '#2a4a60', t600: '#46657b', t500: '#5f7c91' },
    dark: { bg: '#08141d', surface: '#0f1f2b', surface2: '#162b3a', surface3: '#1f3a4d', borderSoft: '#162b3a', border: '#234053', borderStrong: '#31566f', ink: '#0f1f2b', t900: '#f1f8fc', t800: '#e8f2f8', t700: '#d3e3ee', t600: '#b3cbdb', t500: '#8da9bc' },
  },
});

/** Status colours are SEMANTIC and never follow the brand (KDS must stay readable). Light / dark variants. */
export const STATUS = Object.freeze({
  light: { success: '#16a34a', warning: '#d97706', error: '#dc2626', info: '#2563eb', kdsOntime: '#2563eb', kdsDelayed: '#d97706', kdsLate: '#dc2626', kdsReady: '#16a34a' },
  dark: { success: '#22c55e', warning: '#f59e0b', error: '#f87171', info: '#60a5fa', kdsOntime: '#60a5fa', kdsDelayed: '#f59e0b', kdsLate: '#f87171', kdsReady: '#22c55e' },
});
export const STATUS_HUES = ['#16a34a', '#d97706', '#dc2626', '#2563eb'];

export const FONTS = Object.freeze({
  heebo: { label: 'Heebo (ברירת מחדל)', stack: "'Heebo', sans-serif", google: 'Heebo:wght@400;500;700;800' },
  assistant: { label: 'Assistant', stack: "'Assistant', 'Heebo', sans-serif", google: 'Assistant:wght@400;500;700;800' },
  rubik: { label: 'Rubik', stack: "'Rubik', 'Heebo', sans-serif", google: 'Rubik:wght@400;500;700;800' },
  varela: { label: 'Varela Round (מעוגל)', stack: "'Varela Round', 'Heebo', sans-serif", google: 'Varela+Round' },
  system: { label: 'גופן המערכת (ללא טעינה)', stack: "system-ui, -apple-system, 'Segoe UI', 'Arial Hebrew', Arial, sans-serif", google: null },
});

/** Multiplies every rounded-* step (full/pill stay full). */
export const RADII = Object.freeze({ sharp: { label: 'חד', scale: 0.3 }, soft: { label: 'רך', scale: 0.65 }, default: { label: 'רגיל', scale: 1 }, round: { label: 'עגול', scale: 1.4 } });

export const PRESETS = Object.freeze({
  default: { label: 'iCaffe שחור', hint: 'ברירת המחדל: שחור נקי, בלי צבע בולט', mode: 'light', brand: DEFAULT_BRAND, neutral: 'slate', font: 'heebo', radius: 'default' },
  espresso: { label: 'אספרסו', hint: 'כהה וחם עם קרם, מתאים לבית קפה בערב', mode: 'dark', brand: '#e8d9c0', neutral: 'stone', font: 'heebo', radius: 'default' },
  ocean: { label: 'ים', hint: 'נקי, כחול בהיר', mode: 'light', brand: '#0ea5e9', neutral: 'ocean', font: 'rubik', radius: 'round' },
  forest: { label: 'יער', hint: 'ירוק רגוע', mode: 'light', brand: '#16a34a', neutral: 'slate', font: 'assistant', radius: 'default' },
  midnight: { label: 'לילה סגול', hint: 'כהה עם סגול, בר וקוקטיילים', mode: 'dark', brand: '#8b5cf6', neutral: 'slate', font: 'rubik', radius: 'round' },
  rose: { label: 'ורד וחול', hint: 'חם ועדין, קונדיטוריה', mode: 'light', brand: '#e11d48', neutral: 'stone', font: 'varela', radius: 'soft' },
});

export const DEFAULT_THEME = Object.freeze({
  v: THEME_VERSION, preset: 'default', mode: 'light', brand: DEFAULT_BRAND, neutral: 'slate', font: 'heebo', radius: 'default',
  logo_url: null, logo_dark_url: null, device_overrides: {},
});

const LOGO_MAX = 400 * 1024; // keep in sync with the SQL validator
const safeLogo = (v) => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s.length > LOGO_MAX) return null;
  if (/^https?:\/\//i.test(s) || /^\/[^/]/.test(s) || /^data:image\/(png|jpeg|webp|svg\+xml|gif);base64,[a-z0-9+/=]+$/i.test(s)) return s;
  return null;
};

/** Whitelist + clamp — the only way a stored/untrusted theme reaches the DOM. Never throws. */
export function normalizeTheme(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const preset = t.preset === 'custom' || PRESETS[t.preset] ? t.preset : 'default';
  const base = PRESETS[preset] || PRESETS.default;
  const pick = (v, ok, dflt) => (ok(v) ? v : dflt);
  const overrides = {};
  const dev = t.device_overrides && typeof t.device_overrides === 'object' ? t.device_overrides : {};
  for (const k of DEVICE_KINDS) {
    const o = dev[k]; if (!o || typeof o !== 'object') continue;
    const e = {};
    if (MODES.includes(o.mode)) e.mode = o.mode;
    if (PRESETS[o.preset]) e.preset = o.preset;
    if (normHex(o.brand)) e.brand = normHex(o.brand);
    if (Object.keys(e).length) overrides[k] = e;
  }
  return {
    v: THEME_VERSION,
    preset,
    mode: pick(t.mode, (v) => MODES.includes(v), base.mode),
    brand: normHex(t.brand) || base.brand,
    neutral: pick(t.neutral, (v) => !!NEUTRALS[v], base.neutral),
    font: pick(t.font, (v) => !!FONTS[v], base.font),
    radius: pick(t.radius, (v) => !!RADII[v], base.radius),
    logo_url: safeLogo(t.logo_url),
    logo_dark_url: safeLogo(t.logo_dark_url),
    device_overrides: overrides,
  };
}

/** Apply a preset on top of a theme: keeps logo + device overrides, replaces the look. */
export function applyPreset(theme, presetId) {
  const p = PRESETS[presetId]; if (!p) return normalizeTheme(theme);
  const t = normalizeTheme(theme);
  return normalizeTheme({ ...t, preset: presetId, mode: p.mode, brand: p.brand, neutral: p.neutral, font: p.font, radius: p.radius });
}

export const isDefaultTheme = (t) => JSON.stringify(normalizeTheme(t)) === JSON.stringify(normalizeTheme(DEFAULT_THEME));
