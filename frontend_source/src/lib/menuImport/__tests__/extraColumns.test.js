// @vitest-environment node
// Arabic name / SKU / VAT: persisted only when the optional columns exist (migration 20261128090000), harmless otherwise.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach } from 'vitest';
import { planImport, executeImport, undoImport, detectExtraColumns, normalizeVat, EXTRA_COLUMNS } from '../importer.js';
import { createMemoryDb } from '../memoryDb.js';
import { resetIds } from '../rows.js';

beforeEach(() => resetIds());

const BASE_COLS = ['id', 'name', 'price', 'category', 'image_url', 'description', 'is_in_stock', 'business_id', 'category_id', 'is_deleted', 'modifiers', 'kds_station', 'production_area', 'english_name', 'cost'];
const ALL_COLS = [...BASE_COLS, 'name_ar', 'sku', 'vat_rate'];
const base = { include: true, price: 5, priceText: '5', category: 'x', options: [], sizes: [], flags: [], suggestions: [], aiFlags: [], provenance: {}, imageUrl: '', nameEn: '', cost: null };
const rows = () => [
  { ...base, id: 'a', name: 'קפה', nameAr: 'قهوة', sku: 'HD-01', vat: 17 },
  { ...base, id: 'b', name: 'תה', nameAr: '', sku: '', vat: null },
  { ...base, id: 'c', name: 'עוגה', nameAr: 'كعكة', sku: ' CK-9 ', vat: 0.17 },
  { ...base, id: 'd', name: 'מיץ', nameAr: '', sku: 'J', vat: 250 },
];

describe('normalizeVat', () => {
  it.each([[17, 17], ['17', 17], [0.17, 17], [0, 0], [100, 100], [17.456, 17.46], [null, null], ['', null], [-1, null], [250, null], ['abc', null], [undefined, null]])('%j -> %j', (i, o) => expect(normalizeVat(i)).toBe(o));
});

describe('detectExtraColumns', () => {
  it('all present / all missing / partial', async () => {
    expect(await detectExtraColumns(createMemoryDb({}, { schema: { menu_items: ALL_COLS } }))).toEqual({ nameAr: true, sku: true, vat: true });
    expect(await detectExtraColumns(createMemoryDb({}, { schema: { menu_items: BASE_COLS } }))).toEqual({ nameAr: false, sku: false, vat: false });
    expect(await detectExtraColumns(createMemoryDb({}, { schema: { menu_items: [...BASE_COLS, 'sku'] } }))).toEqual({ nameAr: false, sku: true, vat: false });
  });
  it('never throws, is read-only', async () => {
    expect(await detectExtraColumns(null)).toEqual({ nameAr: false, sku: false, vat: false });
    const boom = { from: () => { throw new Error('offline'); } };
    expect(await detectExtraColumns(boom)).toEqual({ nameAr: false, sku: false, vat: false });
    const db = createMemoryDb({}, { schema: { menu_items: ALL_COLS } });
    await detectExtraColumns(db);
    expect(db.log).toEqual([]);
  });
});

describe('executeImport with the optional columns', () => {
  it('writes name_ar / sku / vat_rate when the columns exist', async () => {
    const db = createMemoryDb({}, { schema: { menu_items: ALL_COLS, item_category: null } });
    const extraColumns = await detectExtraColumns(db);
    const res = await executeImport({ db, businessId: 'biz-test', plan: planImport(rows()), extraColumns });
    expect(res.errors).toEqual([]);
    expect(res.extrasDropped).toBe(false);
    expect(res.extrasStored.sort()).toEqual(['nameAr', 'sku', 'vat']);
    const byName = Object.fromEntries(db.tables.menu_items.map((m) => [m.name, m]));
    expect(byName['קפה']).toMatchObject({ name_ar: 'قهوة', sku: 'HD-01', vat_rate: 17 });
    expect(byName['תה']).toMatchObject({ name_ar: null, sku: null, vat_rate: null });
    expect(byName['עוגה']).toMatchObject({ name_ar: 'كعكة', sku: 'CK-9', vat_rate: 17 });
    expect(byName['מיץ'].vat_rate).toBeNull(); // out-of-range VAT is never stored
    expect(EXTRA_COLUMNS).toEqual({ nameAr: 'name_ar', sku: 'sku', vat: 'vat_rate' });
  });
  it('without the columns nothing extra is written and the import is unchanged', async () => {
    const db = createMemoryDb({}, { schema: { menu_items: BASE_COLS } });
    const extraColumns = await detectExtraColumns(db);
    const res = await executeImport({ db, businessId: 'biz-test', plan: planImport(rows()), extraColumns });
    expect(res.errors).toEqual([]);
    expect(res.imported).toBe(4);
    expect(res.extrasStored).toEqual([]);
    expect(db.tables.menu_items.every((m) => !('name_ar' in m) && !('sku' in m) && !('vat_rate' in m))).toBe(true);
  });
  it('default call (no extraColumns) behaves exactly as before', async () => {
    const db = createMemoryDb({}, { schema: { menu_items: BASE_COLS } });
    const res = await executeImport({ db, businessId: 'biz-test', plan: planImport(rows()) });
    expect(res.errors).toEqual([]);
    expect(res.extrasDropped).toBe(false);
  });
  it('if detection said yes but the insert is rejected for a missing column, it retries once without the extras', async () => {
    const db = createMemoryDb({}, { schema: { menu_items: BASE_COLS } });
    const res = await executeImport({ db, businessId: 'biz-test', plan: planImport(rows()), extraColumns: { nameAr: true, sku: true, vat: true } });
    expect(res.errors).toEqual([]);
    expect(res.extrasDropped).toBe(true);
    expect(res.extrasStored).toEqual([]);
    expect(db.tables.menu_items).toHaveLength(4);
  });
  it('partial columns: only the existing ones are written', async () => {
    const db = createMemoryDb({}, { schema: { menu_items: [...BASE_COLS, 'sku'] } });
    const extraColumns = await detectExtraColumns(db);
    await executeImport({ db, businessId: 'biz-test', plan: planImport(rows()), extraColumns });
    expect(db.tables.menu_items.find((m) => m.name === 'קפה')).toMatchObject({ sku: 'HD-01' });
    expect(db.tables.menu_items.every((m) => !('name_ar' in m) && !('vat_rate' in m))).toBe(true);
  });
  it('undo still removes what the import created', async () => {
    const db = createMemoryDb({}, { schema: { menu_items: ALL_COLS } });
    const res = await executeImport({ db, businessId: 'biz-test', plan: planImport(rows()), extraColumns: await detectExtraColumns(db) });
    const u = await undoImport({ db, businessId: 'biz-test', result: res });
    expect(u.errors || []).toEqual([]);
    expect(db.tables.menu_items.every((m) => m.is_deleted === true)).toBe(true);
  });
});

describe('migration files', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../../supabase');
  const up = fs.readFileSync(path.join(root, 'migrations/20261128090000_menu_items_ar_sku_vat.sql'), 'utf8');
  const down = fs.readFileSync(path.join(root, 'migrations_down/20261128090000_menu_items_ar_sku_vat.down.sql'), 'utf8');
  const code = (s) => s.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  it('up is additive only', () => {
    const u = code(up);
    expect(u).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE|RENAME)\b/i);
    expect(u).not.toMatch(/ADD COLUMN[^;]*NOT NULL/i);
    expect(u).not.toMatch(/ADD COLUMN[^;]*DEFAULT/i);
    for (const c of ['name_ar', 'sku', 'vat_rate']) expect(u).toMatch(new RegExp(`ADD COLUMN IF NOT EXISTS ${c}\\b`));
  });
  it('down drops exactly what up added', () => {
    const d = code(down);
    for (const c of ['name_ar', 'sku', 'vat_rate']) expect(d).toMatch(new RegExp(`DROP COLUMN IF EXISTS ${c};`));
    expect(d).toMatch(/DROP INDEX IF EXISTS public.menu_items_business_sku_idx/);
    expect(d).not.toMatch(/DROP TABLE|DELETE|TRUNCATE/i);
  });
});
