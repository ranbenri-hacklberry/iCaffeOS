// Enrichment suggestions: data model, sanitising, accept/reject, offline keyword fallback.
// Hard rule: a suggestion can NEVER set a price.
import { clean, hasArabic, hasHebrew, hasLatin, normName } from './text.js';
import { validateRows } from './rows.js';

export const SUGGESTION_FIELDS = ['category', 'description', 'nameEn', 'nameAr'];
const MAX_LEN = { category: 40, description: 160, nameEn: 80, nameAr: 80 };

/** Strip tags / control chars / markdown noise and validate by field. Returns '' when unusable. */
export function sanitizeSuggestionValue(field, value) {
  if (!SUGGESTION_FIELDS.includes(field)) return '';
  let v = clean(String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/[`*_#>]{1,}/g, ' ').replace(/\p{Cc}/gu, ' '));
  v = v.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (!v) return '';
  if (v.length > MAX_LEN[field]) v = v.slice(0, MAX_LEN[field]).replace(/\s+\S*$/, '').trim();
  if (field === 'nameEn' && !hasLatin(v)) return '';
  if (field === 'nameAr' && !hasArabic(v)) return '';
  if (/^(n\/a|none|null|undefined|unknown|-)$/i.test(v)) return '';
  if (/https?:\/\//i.test(v)) return '';
  return v;
}

let sid = 0;
const nextSid = () => `s${++sid}`;

/**
 * Attach suggestions to rows (only into EMPTY fields). `incoming` = [{rowId, field, value, reason?, source}].
 * Returns new rows (not re-validated: suggestions don't change validity until accepted).
 */
export function addSuggestions(rows, incoming) {
  const byRow = new Map();
  incoming.forEach((s) => { if (!byRow.has(s.rowId)) byRow.set(s.rowId, []); byRow.get(s.rowId).push(s); });
  return rows.map((r) => {
    const list = byRow.get(r.id);
    if (!list) return r;
    const suggestions = r.suggestions.slice();
    for (const s of list) {
      if (!SUGGESTION_FIELDS.includes(s.field)) continue; // includes price -> dropped
      if (clean(r[s.field])) continue; // never overwrite data from the file or the user
      const value = sanitizeSuggestionValue(s.field, s.value);
      if (!value) continue;
      if (suggestions.some((x) => x.field === s.field && x.status !== 'rejected')) continue;
      suggestions.push({ id: nextSid(), field: s.field, value, reason: clean(s.reason || '').slice(0, 160), status: 'pending', source: s.source || 'ai' });
    }
    return { ...r, suggestions };
  });
}

export function addFlags(rows, incoming) {
  const by = new Map();
  incoming.forEach((f) => { if (!by.has(f.rowId)) by.set(f.rowId, []); by.get(f.rowId).push(f); });
  return rows.map((r) => {
    const l = by.get(r.id);
    if (!l) return r;
    const aiFlags = r.aiFlags.slice();
    l.forEach((f) => {
      if (!['price_suspicious', 'duplicate_suspect', 'name_suspicious'].includes(f.code)) return;
      if (aiFlags.some((x) => x.code === f.code)) return;
      aiFlags.push({ code: f.code, message: clean(f.message || '').slice(0, 160), severity: 'warn', source: 'ai' });
    });
    return { ...r, aiFlags };
  });
}

/** accept | reject one suggestion. Accepting writes the value + provenance 'ai'. */
export function resolveSuggestion(rows, rowId, suggestionId, decision, ctx = {}) {
  const next = rows.map((r) => {
    if (r.id !== rowId) return r;
    const s = r.suggestions.find((x) => x.id === suggestionId);
    if (!s || s.status !== 'pending') return r;
    const suggestions = r.suggestions.map((x) => (x.id === suggestionId ? { ...x, status: decision === 'accept' ? 'accepted' : 'rejected' } : x));
    if (decision !== 'accept') return { ...r, suggestions };
    return { ...r, [s.field]: s.value, suggestions, provenance: { ...r.provenance, [s.field]: s.source === 'heuristic' ? 'heuristic' : 'ai' } };
  });
  return validateRows(next, ctx);
}

/** Bulk accept/reject pending suggestions, optionally for a subset of fields. */
export function resolveAll(rows, decision, { fields = SUGGESTION_FIELDS, rowIds = null } = {}, ctx = {}) {
  let out = rows;
  rows.forEach((r) => {
    if (rowIds && !rowIds.includes(r.id)) return;
    r.suggestions.filter((s) => s.status === 'pending' && fields.includes(s.field)).forEach((s) => {
      out = resolveSuggestion(out, r.id, s.id, decision, ctx);
    });
  });
  return out;
}

export const pendingCount = (rows, field = null) =>
  rows.reduce((n, r) => n + r.suggestions.filter((s) => s.status === 'pending' && (!field || s.field === field)).length, 0);

// ---- offline fallback: keyword based category guess (used when the local model is unreachable) ----
const CATEGORY_RULES = [
  { re: /(לימונדה|קפה קר|אייס|ברד|סודה|קולה|מיץ|שייק|סמודי|קר(?:\s|$)|lemonade|iced|juice|smoothie|soda|cola|frappe|cold brew)/i, he: 'שתייה קרה', en: 'Cold drinks' },
  { re: /(אספרסו|קפה|קפוצ|לאטה|מקיאטו|הפוך|אמריקנו|נס |שוקו|תה |נענע|espresso|coffee|cappuc|latte|macchiato|americano|mocha|flat white|tea\b|chai)/i, he: 'שתייה חמה', en: 'Hot drinks' },
  { re: /(קרואסון|מאפה|בורקס|עוגה|עוגיה|עוגיות|סופגניה|מאפין|בראוניז|בראוני|קינוח|טארט|croissant|pastry|cake|cookie|muffin|brownie|dessert|tart|donut|scone)/i, he: 'מאפים וקינוחים', en: 'Pastries & desserts' },
  { re: /(סלט|שקשוקה|ביצ|טוסט|כריך|סנדוויץ|פיתה|פסטה|פיצה|המבורגר|טוסט|חביתה|לחם|בגט|salad|egg|toast|sandwich|pasta|pizza|burger|omelet|omelette|bagel|wrap|soup)/i, he: 'מנות ראשונות ועיקריות', en: 'Food' },
];

/** Suggest a category from the name. Prefers an existing category name of the same language. */
export function guessCategory(name, existingCategories = []) {
  const n = clean(name);
  if (!n) return null;
  const rule = CATEGORY_RULES.find((r) => r.re.test(n));
  if (!rule) return null;
  const preferEn = !hasHebrew(n) && !existingCategories.some(hasHebrew);
  const wanted = preferEn ? rule.en : rule.he;
  const hit = existingCategories.find((c) => normName(c) === normName(wanted));
  return hit || wanted;
}

export function heuristicEnrich(rows) {
  const cats = [...new Set(rows.map((r) => r.category).filter(Boolean))];
  const out = [];
  rows.forEach((r) => {
    if (!clean(r.category) && clean(r.name)) {
      const g = guessCategory(r.name, cats);
      if (g) out.push({ rowId: r.id, field: 'category', value: g, reason: 'keyword', source: 'heuristic' });
    }
  });
  return out;
}
