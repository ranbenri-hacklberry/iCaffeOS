// Column mapping: heuristic proposal (headers + content), validation/merge of an AI proposal.
import { normHeader, clean, parsePrice, toWesternDigits } from './text.js';

/** Target fields. `multi` fields can only be used by one column; 'ignore' can be used many times. */
export const FIELDS = ['name', 'price', 'category', 'description', 'options', 'sizes', 'imageUrl', 'sku', 'vat', 'cost', 'nameEn', 'nameAr'];
export const FIELD_LABELS_HE = {
  name: 'שם המוצר', price: 'מחיר', category: 'קטגוריה', description: 'תיאור', options: 'תוספות / אפשרויות',
  sizes: 'גדלים', imageUrl: 'קישור לתמונה', sku: 'מק"ט', vat: 'מע"מ', cost: 'עלות', nameEn: 'שם באנגלית', nameAr: 'שם בערבית',
};
export const REQUIRED_FIELDS = ['name'];
export const RECOMMENDED_FIELDS = ['price'];

// keyword fragments (normalized) per field. Order matters inside scoreHeader (specific fields first).
const HEADER_KEYS = {
  nameEn: ['english name', 'name english', 'name in english', 'name en', 'שם באנגלית', 'שם אנגלי', 'אנגלית', 'english', 'الاسم بالانجليزي', 'بالانجليزية'],
  nameAr: ['arabic name', 'name arabic', 'name in arabic', 'name ar', 'שם בערבית', 'ערבית', 'arabic', 'الاسم بالعربي', 'بالعربية'],
  imageUrl: ['image url', 'image link', 'photo', 'picture', 'image', 'img', 'תמונה', 'קישור לתמונה', 'צילום', 'صورة'],
  sku: ['sku', 'barcode', 'ברקוד', 'מקט', 'מק ט', 'קוד פריט', 'קוד מוצר', 'item code', 'product code', 'code', 'קוד', 'رمز', 'باركود'],
  vat: ['vat', 'tax', 'מעמ', 'מע מ', 'מס', 'ضريبة'],
  cost: ['cost', 'עלות', 'מחיר עלות', 'מחיר קנייה', 'تكلفة'],
  sizes: ['sizes', 'size', 'גדלים', 'גודל', 'מידות', 'מידה', 'حجم', 'احجام'],
  options: ['add ons', 'addons', 'add on', 'extras', 'extra', 'toppings', 'options', 'modifiers', 'modifier', 'תוספות', 'תוספת', 'אפשרויות', 'מודיפיירס', 'اضافات', 'إضافات', 'خيارات'],
  description: ['description', 'details', 'desc', 'about', 'ingredients', 'notes', 'תיאור', 'פירוט', 'פרטים', 'מרכיבים', 'הערות', 'وصف', 'تفاصيل', 'مكونات'],
  category: ['category', 'section', 'menu section', 'group', 'type', 'department', 'קטגוריה', 'קטגוריות', 'סוג', 'מחלקה', 'קבוצה', 'פרק', 'סעיף', 'فئة', 'قسم', 'تصنيف', 'نوع'],
  price: ['price', 'cost usd', 'amount', 'prices', 'מחיר', 'מחיר ש ח', 'מחיר לצרכן', 'עלות ללקוח', 'סכום', 'سعر', 'السعر'],
  name: ['item name', 'product name', 'dish name', 'menu item', 'item', 'product', 'dish', 'name', 'title', 'שם מוצר', 'שם מנה', 'שם פריט', 'שם', 'מוצר', 'מנה', 'פריט', 'כותרת', 'الاسم', 'اسم', 'المنتج', 'الصنف', 'الوجبة', 'منتج'],
};

const exactOrWord = (h, key) => h === key || h.split(' ').includes(key) || (key.includes(' ') && h.includes(key));

/** 0..1 score of how well a header names a field. */
export function scoreHeader(header, field) {
  const h = normHeader(header);
  if (!h) return 0;
  let best = 0;
  for (const key of HEADER_KEYS[field] || []) {
    if (h === key) best = Math.max(best, 0.95);
    else if (exactOrWord(h, key)) best = Math.max(best, key.length >= 4 ? 0.8 : 0.6);
    else if (key.length >= 5 && h.includes(key)) best = Math.max(best, 0.55);
  }
  // name-ish headers that actually denote another field (e.g. "שם באנגלית") must not score for 'name'
  if (field === 'name' && (scoreHeaderRaw(h, 'nameEn') > 0.5 || scoreHeaderRaw(h, 'nameAr') > 0.5)) return 0;
  if (field === 'price' && scoreHeaderRaw(h, 'cost') > 0.9) return 0;
  return best;
}
function scoreHeaderRaw(h, field) {
  let best = 0;
  for (const key of HEADER_KEYS[field] || []) if (h === key || exactOrWord(h, key)) best = Math.max(best, 0.9);
  return best;
}

/** Content statistics per column used for header-less / messy-header guessing. */
export function columnStats(rows, c) {
  const vals = rows.map((r) => r[c]).filter((v) => v !== '' && v !== null && v !== undefined);
  const n = vals.length || 1;
  const strs = vals.map((v) => clean(typeof v === 'number' ? String(v) : v));
  const prices = strs.map((s) => parsePrice(s).value);
  const numeric = prices.filter((p) => p !== null);
  const nonInt = numeric.filter((p) => !Number.isInteger(p)).length;
  const unique = new Set(strs.map((s) => s.toLowerCase())).size;
  const urls = strs.filter((s) => /^(https?:\/\/|data:image\/|\/)\S+\.(png|jpe?g|webp|gif|svg)|^https?:\/\/\S+/i.test(s)).length;
  const avgLen = strs.reduce((a, s) => a + s.length, 0) / n;
  const hasPlusPrice = strs.filter((s) => /[+＋]\s*\d|\[\s*-?\d|\(\s*[+]?\d/.test(toWesternDigits(s))).length;
  const listy = strs.filter((s) => /[,;|/]/.test(s)).length;
  return {
    filled: vals.length, fillRatio: vals.length / (rows.length || 1), numericRatio: numeric.length / n,
    nonIntRatio: numeric.length ? nonInt / numeric.length : 0, uniqueRatio: unique / n, unique, avgLen,
    urlRatio: urls / n, plusPriceRatio: hasPlusPrice / n, listRatio: listy / n,
    min: numeric.length ? Math.min(...numeric) : null, max: numeric.length ? Math.max(...numeric) : null,
    allSmallInts: numeric.length > 0 && numeric.every((p) => Number.isInteger(p) && p >= 0 && p <= 30),
  };
}

function scoreContent(st, field, nRows) {
  switch (field) {
    case 'price': return st.numericRatio >= 0.6 ? 0.45 + 0.2 * st.numericRatio + (st.nonIntRatio > 0 ? 0.05 : 0) + (st.max !== null && st.max <= 600 ? 0.05 : -0.2) : 0;
    case 'cost': return 0;
    case 'vat': return st.numericRatio >= 0.8 && st.max !== null && st.max <= 30 && st.unique <= 3 ? 0.4 : 0;
    case 'sku': return st.uniqueRatio > 0.95 && st.avgLen <= 16 && st.numericRatio > 0.5 && st.min > 99 ? 0.4 : 0;
    case 'imageUrl': return st.urlRatio >= 0.5 ? 0.9 : 0;
    case 'category': return st.numericRatio < 0.2 && st.unique >= 2 && st.unique <= Math.max(3, nRows * 0.4) && st.avgLen <= 30 && st.fillRatio > 0.3 ? 0.45 : 0;
    case 'description': return st.numericRatio < 0.2 && st.avgLen >= 22 && st.uniqueRatio > 0.7 ? 0.5 : 0;
    case 'options': return st.plusPriceRatio >= 0.4 ? 0.6 : (st.listRatio >= 0.5 && st.avgLen > 12 ? 0.3 : 0);
    case 'name': return st.numericRatio < 0.2 && st.uniqueRatio > 0.8 && st.avgLen >= 3 && st.avgLen <= 40 && st.fillRatio > 0.8 ? 0.5 : 0;
    default: return 0;
  }
}

/**
 * Heuristic mapping.
 * @returns {Array<{col:number, header:string, field:string, confidence:number, source:'heuristic'}>} one entry per column
 */
export function heuristicMapping(headers, rows) {
  const cols = headers.length;
  const stats = headers.map((_, c) => columnStats(rows, c));
  const cand = [];
  for (let c = 0; c < cols; c++) {
    for (const f of FIELDS) {
      const hs = scoreHeader(headers[c], f);
      const cs = scoreContent(stats[c], f, rows.length);
      // header evidence dominates; content confirms it (or rescues empty/unknown headers)
      let s = hs > 0 ? Math.min(0.99, hs * 0.8 + 0.2 * (cs > 0 ? 1 : 0.3) ) : cs * 0.9;
      // a "price" header with non-numeric content is suspicious
      if (hs > 0 && (f === 'price' || f === 'cost' || f === 'vat') && stats[c].numericRatio < 0.3) s *= 0.4;
      if (s >= 0.3) cand.push({ c, f, s });
    }
  }
  cand.sort((a, b) => b.s - a.s);
  const usedCols = new Set();
  const usedFields = new Set();
  const out = headers.map((h, c) => ({ col: c, header: h, field: 'ignore', confidence: 0, source: 'heuristic' }));
  for (const { c, f, s } of cand) {
    if (usedCols.has(c) || usedFields.has(f)) continue;
    usedCols.add(c); usedFields.add(f);
    out[c] = { col: c, header: headers[c], field: f, confidence: Math.round(s * 100) / 100, source: 'heuristic' };
  }
  // numeric columns left over and still unclaimed: second price-like column near "cost"
  return out;
}

/**
 * Validate an AI proposal against the real table and merge it with the heuristic one.
 * `ai` = [{col, field, confidence}] (anything else is dropped). Fields can be used once; low-confidence AI
 * answers don't override a confident heuristic. Returns an array shaped like heuristicMapping().
 */
export function mergeMappings(headers, heuristic, ai) {
  if (!Array.isArray(ai) || !ai.length) return heuristic;
  const valid = [];
  for (const a of ai) {
    const col = Number(a?.col);
    if (!Number.isInteger(col) || col < 0 || col >= headers.length) continue;
    const field = a?.field === 'ignore' || FIELDS.includes(a?.field) ? a.field : null;
    if (!field) continue;
    const confidence = Math.max(0, Math.min(1, Number(a.confidence)));
    valid.push({ col, field, confidence: Number.isFinite(confidence) ? confidence : 0.5 });
  }
  const aiByCol = new Map();
  valid.sort((x, y) => y.confidence - x.confidence).forEach((v) => { if (!aiByCol.has(v.col)) aiByCol.set(v.col, v); });
  const out = heuristic.map((h) => ({ ...h }));
  const claim = (field, col) => out.some((o) => o.field === field && o.col !== col && field !== 'ignore');
  // 1. take AI where it is at least moderately confident and either agrees or beats the heuristic
  const order = [...aiByCol.values()].sort((x, y) => y.confidence - x.confidence);
  const result = out.map((o) => ({ ...o, field: 'ignore', confidence: 0 }));
  const used = new Set();
  for (const a of order) {
    const h = heuristic[a.col];
    if (a.field === 'ignore') continue;
    if (used.has(a.field)) continue;
    const agrees = h.field === a.field;
    if (a.confidence >= 0.5 || (h.field === 'ignore' && a.confidence >= 0.4)) {
      if (!agrees && h.field !== 'ignore' && h.confidence > a.confidence + 0.15) continue;
      result[a.col] = { col: a.col, header: headers[a.col], field: a.field, confidence: agrees ? Math.min(0.99, (a.confidence + h.confidence) / 2 + 0.1) : a.confidence, source: agrees ? 'ai+heuristic' : 'ai' };
      used.add(a.field);
    }
  }
  // 2. fill the rest from the heuristic where its field is still free
  for (const h of heuristic) {
    if (result[h.col].field !== 'ignore' || h.field === 'ignore') continue;
    if (used.has(h.field)) continue;
    const aiSaid = aiByCol.get(h.col);
    if (aiSaid && aiSaid.field === 'ignore' && aiSaid.confidence >= 0.7 && h.confidence < 0.6) continue;
    result[h.col] = { ...h };
    used.add(h.field);
  }
  void claim;
  return result;
}

/** After the user changes one dropdown, keep "one column per field" (the previous owner becomes ignored). */
export function setColumnField(mapping, col, field) {
  return mapping.map((m) => {
    if (m.col === col) return { ...m, field, confidence: 1, source: 'user' };
    if (field !== 'ignore' && m.field === field) return { ...m, field: 'ignore', confidence: 0, source: 'user' };
    return m;
  });
}

export const mappingProblems = (mapping) => REQUIRED_FIELDS.filter((f) => !mapping.some((m) => m.field === f));
export const mappingWarnings = (mapping) => RECOMMENDED_FIELDS.filter((f) => !mapping.some((m) => m.field === f));
