// Small text helpers shared by the menu-import modules (pure, no DOM).

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';

export const toWesternDigits = (s) =>
  String(s ?? '').replace(/[٠-٩۰-۹]/g, (ch) => {
    const a = ARABIC_INDIC.indexOf(ch);
    return String(a >= 0 ? a : PERSIAN.indexOf(ch));
  });

/** Collapse whitespace, strip zero-width / bidi control chars. */
export const clean = (s) =>
  String(s ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Name key for duplicate detection: lowercase, no niqqud/tashkeel, no quotes/punctuation. */
export const normName = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[\u0591-\u05C7\u064B-\u065F]/g, '')
    .replace(/["'`´׳״’‘“”]/g, '')
    .replace(/[.,;:!?()\[\]{}\-–—_/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Header key: like normName but also drops currency/percent signs. */
export const normHeader = (s) =>
  normName(s).replace(/[₪$€%*#]/g, ' ').replace(/\s+/g, ' ').trim();

export const hasHebrew = (s) => /[\u0590-\u05FF]/.test(String(s ?? ''));
export const hasArabic = (s) => /[\u0600-\u06FF]/.test(String(s ?? ''));
export const hasLatin = (s) => /[A-Za-z]/.test(String(s ?? ''));

export const median = (arr) => {
  const a = arr.filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/** Parse a price cell. Returns { value: number|null, text: string }. Never guesses: ranges / words give null. */
export function parsePrice(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? { value: round2(raw), text: String(raw) } : { value: null, text: String(raw) };
  }
  const text = clean(raw);
  if (!text) return { value: null, text: '' };
  let s = toWesternDigits(text)
    .replace(/(ש["״']?ח|שקלים?|שקל|nis|ils|usd|eur|nis\.|dollars?|ريال|شيكل|ش\.?ج)/gi, '')
    .replace(/[₪$€£]/g, '')
    .replace(/[,.]-\s*$/, '')
    .trim();
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); // 1,200 / 1,200.50
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.'); // 12,5
  else if (/^\d+٫\d+$/.test(s)) s = s.replace('٫', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return { value: null, text };
  return { value: round2(parseFloat(s)), text };
}

export const round2 = (n) => Math.round(n * 100) / 100;
