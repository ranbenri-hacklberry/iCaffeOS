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
import { createElement, Fragment } from 'react';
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

const lookup = (text) => {
  if (current === 'he' || typeof text !== 'string') return text;
  const d = DICTS[current];
  const hit = d && Object.prototype.hasOwnProperty.call(d, text) ? d[text] : undefined;
  return typeof hit === 'string' && hit ? hit : text;
};

/** Translate a UI string. Non-strings (numbers, null, elements) pass through unchanged. */
export function tr(text, ...args) {
  if (typeof text !== 'string') return text;
  let out = lookup(text);
  if (args.length) out = out.replace(/\{(\d+)\}/g, (m, i) => (args[+i] ?? ''));
  return out;
}

/**
 * Translate a whole JSX sentence whose placeholders are React nodes or values:
 *   trJsx("ההזמנה {0} מוכנה", <b>{num}</b>)
 * Returns an array of nodes in the translated order, so sentences are never
 * split into separately-translated fragments. In Hebrew the output sequence is
 * identical to the original children.
 */
export function trJsx(text, ...args) {
  const out = lookup(text);
  const parts = out.split(/\{(\d+)\}/);
  const nodes = [];
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) { if (parts[i]) nodes.push(parts[i]); continue; }
    const v = args[+parts[i]];
    if (v === undefined || v === null || v === false || v === true) continue;
    nodes.push(typeof v === 'object' ? createElement(Fragment, { key: 'p' + i }, v) : v);
  }
  return nodes;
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
