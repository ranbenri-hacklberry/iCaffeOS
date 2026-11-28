// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMenuBuffer, parseCsv, detectDelimiter, decodeText, MenuFileError, LIMITS } from '../parse.js';
import { heuristicMapping, mergeMappings, setColumnField, mappingProblems, scoreHeader } from '../mapping.js';
import { buildRows, validateRows, parseOptions, parseSizes, isImportable, summarize, excludeExactDuplicates, resetIds, updateRow } from '../rows.js';
import { parsePrice, normName } from '../text.js';
import { addSuggestions, resolveSuggestion, resolveAll, sanitizeSuggestionValue, heuristicEnrich, guessCategory, pendingCount, addFlags } from '../enrichment.js';
import { planImport, executeImport, undoImport, buildModifiers } from '../importer.js';
import { createMemoryDb } from '../memoryDb.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../__fixtures__');
const fx = (n) => new Uint8Array(fs.readFileSync(path.join(dir, n)));
const load = (n) => { const p = parseMenuBuffer(fx(n), n); return p.sheets[0]; };
const fieldOf = (map, header) => map.find((m) => m.header === header)?.field;

beforeEach(() => resetIds());

describe('parsePrice', () => {
  it.each([
    [14, 14], ['14', 14], ['₪10', 10], ['12 ש"ח', 12], ['12.5', 12.5], ['12,5', 12.5], ['1,200', 1200], ['$4.50', 4.5], ['١٢', 12], ['  9  ', 9],
  ])('%j -> %j', (raw, v) => expect(parsePrice(raw).value).toBe(v));
  it.each([['לפי משקל'], [''], ['14 / 16'], ['חינם'], [null], [-3]])('does not guess %j', (raw) => expect(parsePrice(raw).value).toBeNull());
});

describe('file parsing', () => {
  it('Hebrew messy xlsx: skips title row, finds headers', () => {
    const s = load('hebrew-coffee-shop-messy.xlsx');
    expect(s.headers).toEqual(['המוצר', 'מחיר ₪', 'סוג', 'פירוט', 'תוספות', 'גדלים', 'מק"ט']);
    expect(s.skippedRows).toBe(1);
    expect(s.rows.length).toBe(24);
  });
  it('English csv', () => {
    const s = load('english-cafe.csv');
    expect(s.headers[0]).toBe('Item');
    expect(s.rows.length).toBe(16);
  });
  it('English xlsx matches csv', () => {
    expect(load('english-cafe.xlsx').rows.length).toBe(load('english-cafe.csv').rows.length);
  });
  it('semicolon csv + arabic', () => {
    const s = load('arabic-sweets.csv');
    expect(detectDelimiter(decodeText(fx('arabic-sweets.csv')))).toBe(';');
    expect(s.headers).toEqual(['الصنف', 'السعر', 'القسم', 'الوصف']);
  });
  it('windows-1255 csv decodes to Hebrew', () => {
    const s = load('hebrew-windows-1255.csv');
    expect(s.headers.join(' ')).toMatch(/המוצר/);
    expect(s.rows[0][0]).toBe('אספרסו קצר');
  });
  it('csv parser handles quotes, embedded commas/newlines', () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\n"l1\nl2",3', ',')).toEqual([['a', 'b'], ['x, y', 'he said "hi"'], ['l1\nl2', '3']]);
  });
  it('rejects empty / too large / unsupported', () => {
    expect(() => parseMenuBuffer(new Uint8Array(0), 'a.csv')).toThrow(MenuFileError);
    expect(() => parseMenuBuffer(new Uint8Array(LIMITS.maxBytes + 1), 'a.csv')).toThrow(/larger/);
    expect(() => parseMenuBuffer(new Uint8Array([1, 2, 3]), 'menu.pdf')).toThrow(/Unsupported/);
    expect(() => parseMenuBuffer(new TextEncoder().encode('just one line'), 'a.csv')).toThrow(MenuFileError);
  });
});

describe('heuristic mapping', () => {
  it('Hebrew messy headers', () => {
    const s = load('hebrew-coffee-shop-messy.xlsx');
    const m = heuristicMapping(s.headers, s.rows);
    expect(fieldOf(m, 'המוצר')).toBe('name');
    expect(fieldOf(m, 'מחיר ₪')).toBe('price');
    expect(fieldOf(m, 'סוג')).toBe('category');
    expect(fieldOf(m, 'פירוט')).toBe('description');
    expect(fieldOf(m, 'תוספות')).toBe('options');
    expect(fieldOf(m, 'גדלים')).toBe('sizes');
    expect(fieldOf(m, 'מק"ט')).toBe('sku');
    expect(mappingProblems(m)).toEqual([]);
  });
  it('English headers', () => {
    const s = load('english-cafe.csv');
    const m = heuristicMapping(s.headers, s.rows);
    expect(fieldOf(m, 'Item')).toBe('name');
    expect(fieldOf(m, 'Cost (USD)')).toBe('price');
    expect(fieldOf(m, 'Menu Section')).toBe('category');
    expect(fieldOf(m, 'Details')).toBe('description');
    expect(fieldOf(m, 'Add-ons')).toBe('options');
    expect(fieldOf(m, 'SKU')).toBe('sku');
    expect(fieldOf(m, 'VAT %')).toBe('vat');
    expect(fieldOf(m, 'Photo')).toBe('imageUrl');
  });
  it('Arabic headers', () => {
    const s = load('arabic-sweets.csv');
    const m = heuristicMapping(s.headers, s.rows);
    expect(fieldOf(m, 'الصنف')).toBe('name');
    expect(fieldOf(m, 'السعر')).toBe('price');
    expect(fieldOf(m, 'القسم')).toBe('category');
  });
  it('unknown headers: guesses from content', () => {
    const headers = ['col1', 'col2', 'col3'];
    const rows = [['Latte', 12, 'Drinks'], ['Mocha', 14, 'Drinks'], ['Bagel', 9, 'Food'], ['Muffin', 7, 'Food'], ['Tea', 6, 'Drinks']];
    const m = heuristicMapping(headers, rows);
    expect(m.map((x) => x.field)).toEqual(['name', 'price', 'category']);
  });
  it('"שם באנגלית" is nameEn, not name', () => {
    expect(scoreHeader('שם באנגלית', 'name')).toBe(0);
    expect(scoreHeader('שם באנגלית', 'nameEn')).toBeGreaterThan(0.5);
  });
  it('each field is used by at most one column', () => {
    const s = load('hebrew-coffee-shop-messy.xlsx');
    const used = heuristicMapping(s.headers, s.rows).filter((m) => m.field !== 'ignore').map((m) => m.field);
    expect(new Set(used).size).toBe(used.length);
  });
  it('user override keeps one-column-per-field', () => {
    const s = load('english-cafe.csv');
    let m = heuristicMapping(s.headers, s.rows);
    m = setColumnField(m, 3, 'name');
    expect(m.filter((x) => x.field === 'name').length).toBe(1);
    expect(m[0].field).toBe('ignore');
    expect(m[3].source).toBe('user');
  });
});

describe('AI mapping merge', () => {
  const s = load('english-cafe.csv');
  const h = heuristicMapping(s.headers, s.rows);
  it('drops invalid cols / fields / garbage, falls back to heuristic', () => {
    const merged = mergeMappings(s.headers, h, [{ col: 99, field: 'name', confidence: 1 }, { col: 0, field: 'price; DROP TABLE', confidence: 1 }, 'x', null]);
    expect(merged.map((m) => m.field)).toEqual(h.map((m) => m.field));
  });
  it('accepts a confident AI answer and boosts agreement', () => {
    const merged = mergeMappings(s.headers, h, [{ col: 0, field: 'name', confidence: 0.9 }, { col: 3, field: 'description', confidence: 0.9 }]);
    expect(merged[0].field).toBe('name');
    expect(merged[0].source).toBe('ai+heuristic');
  });
  it('a weak AI answer does not override a strong heuristic', () => {
    const merged = mergeMappings(s.headers, h, [{ col: 1, field: 'cost', confidence: 0.3 }]);
    expect(merged[1].field).toBe('price');
  });
  it('never maps two columns to the same field', () => {
    const merged = mergeMappings(s.headers, h, [{ col: 0, field: 'name', confidence: 0.9 }, { col: 2, field: 'name', confidence: 0.8 }]);
    expect(merged.filter((m) => m.field === 'name').length).toBe(1);
  });
});

describe('options / sizes parsing', () => {
  it('options with prices', () => {
    expect(parseOptions('חלב סויה +3, חלב שיבולת שועל +3, שוט נוסף +4')).toEqual([{ name: 'חלב סויה', price: 3 }, { name: 'חלב שיבולת שועל', price: 3 }, { name: 'שוט נוסף', price: 4 }]);
    expect(parseOptions('Oat milk (+0.5), Extra shot (+1)')).toEqual([{ name: 'Oat milk', price: 0.5 }, { name: 'Extra shot', price: 1 }]);
    expect(parseOptions('Soy[3]; Lemon')).toEqual([{ name: 'Soy', price: 3 }, { name: 'Lemon', price: 0 }]);
    expect(parseOptions('')).toEqual([]);
  });
  it('sizes', () => {
    expect(parseSizes('קטן 14 / גדול 17')).toEqual([{ name: 'קטן', price: 14, relative: false }, { name: 'גדול', price: 17, relative: false }]);
    expect(parseSizes('S:3, L:+1')).toEqual([{ name: 'S', price: 3, relative: false }, { name: 'L', price: 1, relative: true }]);
    expect(parseSizes('Small, Large')).toEqual([{ name: 'Small', price: null, relative: false }, { name: 'Large', price: null, relative: false }]);
  });
});

describe('rows + validation', () => {
  const build = (file) => { const s = load(file); const m = heuristicMapping(s.headers, s.rows); return buildRows(s, m); };
  it('missing price stays null and blocks the row (never invented)', () => {
    const { rows } = build('hebrew-coffee-shop-messy.xlsx');
    const soda = rows.find((r) => r.name === 'סודה');
    expect(soda.price).toBeNull();
    expect(soda.flags.map((f) => f.code)).toContain('missing_price');
    expect(isImportable(soda)).toBe(false);
    const wt = rows.find((r) => r.name === 'טוסט גבינה');
    expect(wt.price).toBeNull();
    expect(wt.flags.find((f) => f.code === 'price_unparsed').text).toBe('לפי משקל');
  });
  it('flags suspicious price, duplicates; parses text prices', () => {
    const { rows } = build('hebrew-coffee-shop-messy.xlsx');
    expect(rows.find((r) => r.name === 'בראוניז').flags.map((f) => f.code)).toContain('price_very_high');
    expect(rows.find((r) => r.name === 'אספרסו כפול').price).toBe(12);
    expect(rows.find((r) => r.name === 'בורקס גבינה').price).toBe(13.5);
    const caps = rows.filter((r) => r.name === "קפוצ'ינו");
    expect(caps).toHaveLength(2);
    expect(caps[1].flags.some((f) => f.code === 'duplicate_in_file' && f.samePrice)).toBe(true);
    expect(excludeExactDuplicates(rows).filter((r) => r.name === "קפוצ'ינו" && r.include)).toHaveLength(1);
  });
  it('outlier vs category median (English)', () => {
    const { rows } = build('english-cafe.csv');
    const brownie = rows.find((r) => r.name === 'Chocolate Brownie');
    expect(brownie.flags.some((f) => ['price_outlier', 'price_very_high'].includes(f.code))).toBe(true);
  });
  it('category from file; empty stays empty (AI/heuristic suggests later)', () => {
    const { rows } = build('hebrew-coffee-shop-messy.xlsx');
    expect(rows.find((r) => r.name === 'שוקו חם').category).toBe('');
    expect(rows.find((r) => r.name === 'אספרסו קצר').category).toBe('שתייה חמה');
  });
  it('sizes + options carried; summary counts', () => {
    const { rows } = build('hebrew-coffee-shop-messy.xlsx');
    const cap = rows.find((r) => r.name === "קפוצ'ינו");
    expect(cap.sizes).toHaveLength(2);
    expect(cap.options).toHaveLength(3);
    const sum = summarize(rows);
    expect(sum.total).toBe(24);
    expect(sum.missingPrice).toBe(3);
    expect(sum.importable).toBe(sum.total - sum.blocked - sum.excluded);
  });
  it('filling the price unblocks the row', () => {
    const { rows } = build('hebrew-coffee-shop-messy.xlsx');
    const soda = rows.find((r) => r.name === 'סודה');
    const next = updateRow(rows, soda.id, { price: 6 });
    const r2 = next.find((r) => r.id === soda.id);
    expect(r2.price).toBe(6);
    expect(isImportable(r2)).toBe(true);
    expect(r2.provenance.price).toBe('user');
  });
  it('section-heading rows become the category of following rows', () => {
    const table = { headers: ['Item', 'Price'], rows: [['Drinks', ''], ['Tea', 5], ['Latte', 7], ['Food', ''], ['Bagel', 9]] };
    const { rows, skipped } = buildRows(table, [{ col: 0, field: 'name' }, { col: 1, field: 'price' }]);
    expect(rows.map((r) => [r.name, r.category])).toEqual([['Tea', 'Drinks'], ['Latte', 'Drinks'], ['Bagel', 'Food']]);
    expect(skipped).toHaveLength(2);
  });
  it('duplicates against the existing menu', () => {
    const { rows } = build('english-cafe.csv');
    const v = validateRows(rows, { existingNames: ['latte'] });
    expect(v.find((r) => r.name === 'Latte').flags.map((f) => f.code)).toContain('duplicate_existing');
  });
  it('row without name is blocked', () => {
    const v = validateRows([{ id: 'x', name: ' ', price: 3, priceText: '3', include: true, category: '', options: [], sizes: [], suggestions: [], aiFlags: [], provenance: {} }]);
    expect(v[0].flags.map((f) => f.code)).toContain('missing_name');
  });
});

describe('enrichment suggestions', () => {
  const mk = () => { const s = load('hebrew-coffee-shop-messy.xlsx'); return buildRows(s, heuristicMapping(s.headers, s.rows)).rows; };
  it('suggestions are pending until accepted; accept writes value with AI provenance', () => {
    let rows = mk();
    const r = rows.find((x) => x.name === 'שוקו חם');
    rows = addSuggestions(rows, [{ rowId: r.id, field: 'category', value: 'שתייה חמה', reason: 'hot chocolate', source: 'ai' }]);
    let cur = rows.find((x) => x.id === r.id);
    expect(cur.category).toBe('');
    expect(cur.suggestions[0].status).toBe('pending');
    rows = resolveSuggestion(rows, r.id, cur.suggestions[0].id, 'accept');
    cur = rows.find((x) => x.id === r.id);
    expect(cur.category).toBe('שתייה חמה');
    expect(cur.provenance.category).toBe('ai');
  });
  it('reject leaves the field empty', () => {
    let rows = mk();
    const r = rows.find((x) => x.name === 'שוקו חם');
    rows = addSuggestions(rows, [{ rowId: r.id, field: 'category', value: 'משהו', source: 'ai' }]);
    const s = rows.find((x) => x.id === r.id).suggestions[0];
    rows = resolveSuggestion(rows, r.id, s.id, 'reject');
    expect(rows.find((x) => x.id === r.id).category).toBe('');
  });
  it('NEVER sets a price, even if the model returns one', () => {
    let rows = mk();
    const soda = rows.find((x) => x.name === 'סודה');
    rows = addSuggestions(rows, [{ rowId: soda.id, field: 'price', value: '9', source: 'ai' }, { rowId: soda.id, field: 'cost', value: '3', source: 'ai' }]);
    expect(rows.find((x) => x.id === soda.id).suggestions).toHaveLength(0);
    expect(rows.find((x) => x.id === soda.id).price).toBeNull();
  });
  it('never overwrites data that came from the file', () => {
    let rows = mk();
    const e = rows.find((x) => x.name === 'אספרסו קצר');
    rows = addSuggestions(rows, [{ rowId: e.id, field: 'description', value: 'new text', source: 'ai' }, { rowId: e.id, field: 'category', value: 'other', source: 'ai' }]);
    expect(rows.find((x) => x.id === e.id).suggestions.map((s) => s.field)).toEqual([]);
  });
  it('sanitizes values: html, long text, wrong script, urls', () => {
    expect(sanitizeSuggestionValue('description', '<b>Rich</b> espresso <script>alert(1)</script>')).not.toMatch(/</);
    expect(sanitizeSuggestionValue('description', 'x'.repeat(500)).length).toBeLessThanOrEqual(160);
    expect(sanitizeSuggestionValue('nameEn', 'קפה')).toBe('');
    expect(sanitizeSuggestionValue('nameAr', 'Coffee')).toBe('');
    expect(sanitizeSuggestionValue('nameAr', 'قهوة')).toBe('قهوة');
    expect(sanitizeSuggestionValue('description', 'see https://evil.example')).toBe('');
    expect(sanitizeSuggestionValue('price', '5')).toBe('');
    expect(sanitizeSuggestionValue('category', 'N/A')).toBe('');
  });
  it('bulk accept by field', () => {
    let rows = mk();
    const targets = rows.filter((x) => !x.category).slice(0, 3);
    rows = addSuggestions(rows, targets.flatMap((t) => [{ rowId: t.id, field: 'category', value: 'שונות', source: 'ai' }, { rowId: t.id, field: 'nameEn', value: 'Item', source: 'ai' }]));
    expect(pendingCount(rows)).toBe(6);
    rows = resolveAll(rows, 'accept', { fields: ['category'] });
    expect(pendingCount(rows, 'category')).toBe(0);
    expect(pendingCount(rows, 'nameEn')).toBe(3);
  });
  it('AI flags are stored separately and only for known codes', () => {
    let rows = mk();
    rows = addFlags(rows, [{ rowId: rows[0].id, code: 'price_suspicious', message: 'low' }, { rowId: rows[0].id, code: 'drop_table', message: 'x' }]);
    expect(rows[0].aiFlags.map((f) => f.code)).toEqual(['price_suspicious']);
  });
  it('offline keyword fallback guesses categories', () => {
    expect(guessCategory('שוקו חם', [])).toBe('שתייה חמה');
    expect(guessCategory('Iced Tea', [])).toBe('Cold drinks');
    expect(guessCategory('xyz', [])).toBeNull();
    const rows = mk();
    const s = heuristicEnrich(rows);
    expect(s.every((x) => x.field === 'category' && x.source === 'heuristic')).toBe(true);
    expect(s.length).toBeGreaterThan(0);
  });
});

describe('import (in-memory DB only)', () => {
  const prep = (file, extra = (r) => r) => {
    const s = load(file);
    let rows = buildRows(s, heuristicMapping(s.headers, s.rows)).rows;
    rows = excludeExactDuplicates(rows);
    return extra(rows);
  };
  it('plans categories/items; blocked rows are skipped, not imported', () => {
    const rows = prep('hebrew-coffee-shop-messy.xlsx');
    const plan = planImport(rows, { existingCategories: [{ id: 'c1', name: 'מאפים' }], existingItemNames: [] });
    expect(plan.items.every((i) => i.row.price !== null)).toBe(true);
    expect(plan.categoriesToCreate.map((c) => c.name)).not.toContain('מאפים');
    expect(plan.categoriesToCreate.map((c) => c.name)).toContain('כללי');
    expect(plan.skipped.some((s) => s.name === 'סודה')).toBe(true);
  });
  it('writes categories, items, option groups; ids line up; undo reverses', async () => {
    const db = createMemoryDb({ item_category: [{ id: 'cat-existing', name: 'מאפים', business_id: 'biz-test', position: 4 }] });
    const rows = prep('hebrew-coffee-shop-messy.xlsx');
    const plan = planImport(rows, { existingCategories: db.tables.item_category, existingItemNames: [] });
    const progress = [];
    const res = await executeImport({ db, businessId: 'biz-test', plan, onProgress: (d, t) => progress.push([d, t]) });
    expect(res.errors).toEqual([]);
    expect(res.imported).toBe(plan.items.length);
    expect(db.tables.menu_items).toHaveLength(plan.items.length);
    expect(db.tables.menu_items.every((m) => m.business_id === 'biz-test' && m.price !== null && m.is_deleted === false)).toBe(true);
    const pastry = db.tables.menu_items.find((m) => m.name === 'קרואסון חמאה');
    expect(pastry.category_id).toBe('cat-existing');
    const cap = db.tables.menu_items.find((m) => m.name === "קפוצ'ינו");
    expect(cap.modifiers.map((g) => g.name)).toEqual(['גודל', 'תוספות']);
    expect(cap.modifiers[0].items.map((i) => i.price)).toEqual([0, 3]); // 14 -> 17 = +3
    const groups = db.tables.optiongroups.filter((g) => g.menu_item_id === cap.id);
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.id).sort()).toEqual(cap.modifiers.map((g) => g.id).sort());
    expect(db.tables.menuitemoptions.filter((l) => l.item_id === cap.id)).toHaveLength(2);
    expect(db.tables.item_category.find((c) => c.name === 'שתייה חמה').position).toBe(5);
    expect(progress.at(-1)).toEqual([plan.items.length, plan.items.length]);
    const undo = await undoImport({ db, businessId: 'biz-test', result: res });
    expect(undo.ok).toBe(true);
    expect(db.tables.menu_items.every((m) => m.is_deleted)).toBe(true);
    expect(db.tables.optiongroups).toHaveLength(0);
    expect(db.tables.optionvalues).toHaveLength(0);
  });
  it('skips items that already exist in the business menu', () => {
    const rows = prep('english-cafe.csv', (r) => r.map((x) => (x.price === null ? { ...x, price: 5, flags: [] } : x)));
    const plan = planImport(rows, { existingItemNames: ['latte', 'MOCHA'] });
    expect(plan.skipped.filter((s) => s.reason === 'exists').map((s) => s.name).sort()).toEqual(['Latte', 'Mocha']);
  });
  it('refuses protected / missing business, and does not touch the db', async () => {
    const db = createMemoryDb();
    const plan = planImport([]);
    await expect(executeImport({ db, businessId: '11111111-1111-1111-1111-111111111111', plan, blockedBusinessIds: ['11111111-1111-1111-1111-111111111111'] })).rejects.toThrow('business_blocked');
    await expect(executeImport({ db, businessId: '', plan })).rejects.toThrow('no_business');
    expect(db.log).toEqual([]);
  });
  it('only http(s) / data:image urls are stored', async () => {
    const db = createMemoryDb();
    const base = { id: 'a', include: true, price: 5, priceText: '5', category: 'x', options: [], sizes: [], flags: [], suggestions: [], aiFlags: [], provenance: {} };
    const rows = [{ ...base, id: 'a', name: 'A', imageUrl: 'javascript:alert(1)' }, { ...base, id: 'b', name: 'B', imageUrl: 'https://x.test/a.png' }, { ...base, id: 'c', name: 'C', imageUrl: 'data:image/webp;base64,AAAA' }];
    const res = await executeImport({ db, businessId: 'b1', plan: planImport(rows) });
    expect(db.tables.menu_items.map((m) => m.image_url)).toEqual([null, 'https://x.test/a.png', 'data:image/webp;base64,AAAA']);
    expect(res.errors).toEqual([]);
  });
  it('a failing item insert is reported, others continue', async () => {
    const db = createMemoryDb();
    let calls = 0;
    const orig = db.from;
    db.from = (t) => { const q = orig(t); if (t === 'menu_items') { const ins = q.insert; q.insert = (p) => { calls++; if (calls === 1) { const x = ins.call(q, p); x.then = (res) => Promise.resolve({ data: null, error: { message: 'boom' } }).then(res); return x; } return ins.call(q, p); }; } return q; };
    const mkRows = (n, p) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, include: true, name: `${p}${i}`, price: 3, priceText: '3', category: 'c', options: [], sizes: [], flags: [], suggestions: [], aiFlags: [], provenance: {} }));
    const res = await executeImport({ db, businessId: 'b1', plan: planImport(mkRows(30, 'n')) });
    expect(res.errors).toHaveLength(25);
    expect(res.createdItemIds).toHaveLength(5);
  });
  it('normName makes dupes comparable', () => { expect(normName('קפוצ\'ינו ')).toBe(normName('קפוצינו')); });
  it('buildModifiers: sizes need >= 2 entries; relative prices respected', () => {
    expect(buildModifiers({ price: 10, sizes: [{ name: 'S', price: 10 }], options: [] })).toEqual([]);
    const g = buildModifiers({ price: null, sizes: [{ name: 'S', price: 3 }, { name: 'L', price: 1, relative: true }], options: [{ name: 'x', price: 1 }] });
    expect(g[0].items.map((i) => i.price)).toEqual([0, 1]);
    expect(g[1].type).toBe('additive');
  });
});
