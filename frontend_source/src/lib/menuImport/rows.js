// Turning a parsed table + column mapping into editable menu rows, plus validation.
// Rule: prices are NEVER invented. A row without a parseable price stays price:null and is blocked from import.
import { clean, normName, parsePrice, median, round2, toWesternDigits } from './text.js';

let seq = 0;
const nextId = () => `r${++seq}`;
export const resetIds = () => { seq = 0; };

const PRICE_TAIL = /^(.*?)[\s]*[\[(]?\s*([+-]?)\s*(\d+(?:[.,]\d+)?)\s*(?:₪|ש["״']?ח|nis|ils|\$|€)?\s*[\])]?$/i;

/** Parse an options cell: "חלב סויה +3, חלב שיבולת +3; Extra shot (2)" -> [{name, price}] */
export function parseOptions(raw) {
  const text = toWesternDigits(clean(raw));
  if (!text) return [];
  const out = [];
  text
    .split(/[;|\n]|,(?!\d)/)
    .map((part) => clean(part))
    .filter(Boolean)
    .forEach((part) => {
      // explicit "Label:+delta" form (b2b exports): the delta is whatever follows ":" + sign
      const ex = part.match(/^(.*\S)\s*:\s*([+-])\s*(\d+(?:[.,]\d+)?)\s*(?:₪|ש["״']?ח|nis|ils|\$|€)?$/i);
      if (ex) {
        const v = parseFloat(ex[3].replace(',', '.'));
        const price = ex[2] === '-' ? -v : v;
        const label = clean(ex[1]);
        // "Group:choice / choice / choice:+0" -> one option per choice, sharing a group (slashes inside parentheses stay literal)
        const flat = label.replace(/\([^)]*\)/g, (m) => m.replace(/\//g, '\u0001'));
        const pieces = flat.split(/\s\/\s/).map((x) => x.replace(/\u0001/g, '/').trim()).filter(Boolean);
        const colon = pieces[0] ? pieces[0].indexOf(':') : -1;
        if (pieces.length >= 2 && colon > 0) {
          const group = clean(pieces[0].slice(0, colon));
          pieces[0] = clean(pieces[0].slice(colon + 1));
          pieces.filter(Boolean).forEach((c) => out.push({ name: c, price, group }));
        } else if (clean(label)) out.push({ name: label, price });
        return;
      }
      const m = part.match(PRICE_TAIL);
      if (m && clean(m[1]) && /[+\[(]|\s/.test(part.slice(clean(m[1]).length))) {
        const v = parseFloat(m[3].replace(',', '.'));
        out.push({ name: clean(m[1]).replace(/[:\-–]$/, '').trim(), price: m[2] === '-' ? -v : v });
        return;
      }
      out.push({ name: part, price: 0 });
    });
  return out.filter((o) => o.name);
}

/** Parse a sizes cell: "קטן 12 / גדול 16", "S:12, M:14", "קטן +0, גדול +4", "Small, Large" */
export function parseSizes(raw) {
  const text = toWesternDigits(clean(raw));
  if (!text) return [];
  return text
    .split(/[;|\n/]|,(?!\d)/)
    .map((p) => clean(p))
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^(.*?)[\s:=-]*([+]?)\s*(\d+(?:[.,]\d+)?)\s*(?:₪|ש["״']?ח|nis|\$|€)?$/i);
      if (m && clean(m[1])) return { name: clean(m[1]), price: parseFloat(m[3].replace(',', '.')), relative: m[2] === '+' };
      return { name: part, price: null, relative: false };
    });
}

const get = (row, mapping, field) => {
  const m = mapping.find((x) => x.field === field);
  if (!m) return '';
  const v = row[m.col];
  return v === undefined || v === null ? '' : v;
};

/**
 * @param {{headers:string[], rows:any[][]}} table
 * @param {Array<{col:number, field:string}>} mapping
 */
export function buildRows(table, mapping, { sectionRows = true } = {}) {
  const rows = [];
  const skipped = [];
  const nameCol = mapping.find((m) => m.field === 'name')?.col;
  const catMapped = mapping.some((m) => m.field === 'category');
  let sectionCategory = '';
  table.rows.forEach((r, i) => {
    const filled = r.filter((c) => c !== '' && c !== null && c !== undefined);
    if (!filled.length) return;
    const name = clean(get(r, mapping, 'name'));
    // "section heading" rows: only the first cell is filled -> becomes the category of the rows that follow
    if (sectionRows && filled.length === 1 && nameCol !== undefined && clean(r[nameCol]) && !catMapped) {
      sectionCategory = clean(r[nameCol]);
      skipped.push({ srcRow: i, reason: 'section', text: sectionCategory });
      return;
    }
    const priceRaw = get(r, mapping, 'price');
    const { value: price, text: priceText } = parsePrice(priceRaw);
    const sizes = parseSizes(get(r, mapping, 'sizes'));
    const options = parseOptions(get(r, mapping, 'options'));
    const cost = parsePrice(get(r, mapping, 'cost')).value;
    const vatRaw = parsePrice(get(r, mapping, 'vat')).value;
    const row = {
      id: nextId(), srcRow: i, include: true,
      name, price, priceText,
      category: clean(get(r, mapping, 'category')) || sectionCategory,
      description: clean(get(r, mapping, 'description')),
      nameEn: clean(get(r, mapping, 'nameEn')), nameAr: clean(get(r, mapping, 'nameAr')),
      imageUrl: clean(get(r, mapping, 'imageUrl')), sku: clean(get(r, mapping, 'sku')),
      vat: vatRaw, cost, options, sizes,
      provenance: {}, suggestions: [], aiFlags: [], flags: [],
      imageSuggestion: null,
    };
    // sizes with absolute prices can fill the base price ONLY from the file's own numbers (smallest size)
    if (row.price === null && !priceText) {
      const abs = sizes.filter((s) => s.price !== null && !s.relative).map((s) => s.price);
      if (abs.length) { row.price = Math.min(...abs); row.provenance.price = 'sizes'; }
    }
    ['category', 'description', 'nameEn', 'nameAr', 'imageUrl'].forEach((f) => { if (row[f]) row.provenance[f] = 'file'; });
    if (sectionCategory && row.category === sectionCategory) row.provenance.category = 'file';
    rows.push(row);
  });
  return { rows: validateRows(rows), skipped };
}

const isUrl = (s) => /^(https?:\/\/|data:image\/)/i.test(s);

/** Recompute `flags` for all rows (pure). severity 'error' blocks import. */
export function validateRows(rows, { existingNames = [] } = {}) {
  const existing = new Set(existingNames.map(normName));
  const seen = new Map();
  const byCat = new Map();
  rows.forEach((r) => {
    if (r.price !== null && r.price > 0 && r.include) {
      const k = normName(r.category) || '∅';
      if (!byCat.has(k)) byCat.set(k, []);
      byCat.get(k).push(r.price);
    }
  });
  const allMedian = median(rows.filter((r) => r.price > 0).map((r) => r.price));
  return rows.map((r) => {
    const flags = [];
    if (!clean(r.name)) flags.push({ code: 'missing_name', severity: 'error' });
    if (r.price === null || r.price === undefined) {
      flags.push(r.priceText ? { code: 'price_unparsed', severity: 'error', text: r.priceText } : { code: 'missing_price', severity: 'error' });
    } else {
      if (r.price === 0) flags.push({ code: 'price_zero', severity: 'warn' });
      const cat = byCat.get(normName(r.category) || '∅') || [];
      const med = cat.length >= 3 ? median(cat) : allMedian;
      if (r.price > 1000) flags.push({ code: 'price_very_high', severity: 'warn' });
      else if (med && r.price > 0 && (r.price > med * 4 || r.price < med / 5) && (cat.length >= 3 || (allMedian && rows.length >= 5))) flags.push({ code: 'price_outlier', severity: 'warn', median: round2(med) });
    }
    const key = normName(r.name);
    if (key) {
      if (seen.has(key)) {
        const first = seen.get(key);
        const same = first.price === r.price;
        flags.push({ code: 'duplicate_in_file', severity: 'warn', of: first.id, samePrice: same });
      } else seen.set(key, r);
      if (existing.has(key)) flags.push({ code: 'duplicate_existing', severity: 'warn' });
    }
    if (clean(r.name).length > 80) flags.push({ code: 'name_long', severity: 'warn' });
    if (r.imageUrl && !isUrl(r.imageUrl)) flags.push({ code: 'bad_image_url', severity: 'warn' });
    return { ...r, flags };
  });
}

/** Exact same name + same price repeated: default to excluded so the menu isn't doubled by accident. */
export function excludeExactDuplicates(rows) {
  return rows.map((r) => (r.flags.some((f) => f.code === 'duplicate_in_file' && f.samePrice) ? { ...r, include: false } : r));
}

export const hasError = (r) => r.flags.some((f) => f.severity === 'error');
export const isImportable = (r) => r.include && !hasError(r);
export const summarize = (rows) => ({
  total: rows.length,
  importable: rows.filter(isImportable).length,
  blocked: rows.filter((r) => r.include && hasError(r)).length,
  excluded: rows.filter((r) => !r.include).length,
  warnings: rows.filter((r) => r.include && !hasError(r) && r.flags.length).length,
  missingPrice: rows.filter((r) => r.include && r.price === null).length,
  withSuggestions: rows.filter((r) => r.suggestions.some((s) => s.status === 'pending') || r.imageSuggestion?.status === 'pending').length,
});

export function updateRow(rows, id, patch, source = 'user', ctx = {}) {
  return validateRows(rows.map((r) => {
    if (r.id !== id) return r;
    const next = { ...r, ...patch, provenance: { ...r.provenance } };
    Object.keys(patch).forEach((k) => { if (k in next.provenance || ['category', 'description', 'nameEn', 'nameAr', 'imageUrl', 'price'].includes(k)) next.provenance[k] = source; });
    if ('price' in patch) { next.priceText = patch.price === null ? '' : String(patch.price); }
    return next;
  }), ctx);
}
