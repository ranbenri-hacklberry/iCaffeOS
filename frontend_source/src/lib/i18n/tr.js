/**
 * Lightweight UI translation layer for iCaffeOS.
 *
 * Hebrew is the source language: the Hebrew UI text itself is the lookup key,
 * so tr() is the identity function when the language is Hebrew (default) and
 * existing Hebrew behaviour is unchanged. English (LTR) and Arabic (RTL)
 * dictionaries live in src/locales/ui/{en,ar}.json. Missing keys fall back to
 * Hebrew. Placeholders: {0}, {1}, ... replaced by positional args.
 *
 * Language is per device (localStorage 'i18nextLng', shared with i18next).
 * Changing language reloads the app so module-level constants re-evaluate.
 */
import en from '@/locales/ui/en.json';
import ar from '@/locales/ui/ar.json';

export const LANGUAGES = [
  { code: 'he', label: 'עברית', dir: 'rtl', locale: 'he-IL' },
  { code: 'en', label: 'English', dir: 'ltr', locale: 'en-US' },
  { code: 'ar', label: 'العربية', dir: 'rtl', locale: 'ar-u-nu-latn' },
];
const DICTS = { en, ar };
export const STORAGE_KEY = 'i18nextLng';

function readLang() {
  try {
    const saved = (localStorage.getItem(STORAGE_KEY) || '').split('-')[0].toLowerCase();
    if (LANGUAGES.some(l => l.code === saved)) return saved;
  } catch { /* no storage */ }
  return 'he';
}

let current = typeof window !== 'undefined' ? readLang() : 'he';

export const getLang = () => current;
export const getLangMeta = () => LANGUAGES.find(l => l.code === current) || LANGUAGES[0];
export const uiDir = () => getLangMeta().dir;
export const uiLocale = () => getLangMeta().locale;
export const isRTL = () => uiDir() === 'rtl';

export function tr(text, ...args) {
  let out = text;
  if (current !== 'he') {
    const d = DICTS[current];
    const hit = d && d[text];
    if (typeof hit === 'string' && hit) out = hit;
  }
  if (args.length) out = out.replace(/\{(\d+)\}/g, (m, i) => (args[+i] ?? ''));
  return out;
}

export function applyDocumentLang() {
  if (typeof document === 'undefined') return;
  const meta = getLangMeta();
  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.dir;
  if (meta.code === 'ar' && !document.getElementById('i18n-ar-font')) {
    // Heebo/Inter have no Arabic glyphs: add an Arabic face as a per-glyph fallback.
    const link = document.createElement('link');
    link.id = 'i18n-ar-font';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;500;700;800&display=swap';
    document.head.appendChild(link);
    const style = document.createElement('style');
    style.textContent = `html[lang="ar"] body, html[lang="ar"] .font-heebo, html[lang="ar"] .font-inter, html[lang="ar"] .font-sans { font-family: 'Heebo', 'Inter', 'Noto Sans Arabic', system-ui, sans-serif; }`;
    document.head.appendChild(style);
  }
}

export function setLang(code, { reload = true } = {}) {
  if (!LANGUAGES.some(l => l.code === code)) return;
  try { localStorage.setItem(STORAGE_KEY, code); } catch { /* ignore */ }
  current = code;
  applyDocumentLang();
  if (reload && typeof window !== 'undefined') window.location.reload();
}

applyDocumentLang();
