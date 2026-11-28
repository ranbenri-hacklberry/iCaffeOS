// Import plan + execution using the EXISTING tables only (item_category, menu_items, optiongroups,
// optionvalues, menuitemoptions). No schema change: fields without a column (nameAr, sku, vat) are not written.
import { clean, normName, round2 } from './text.js';
import { isImportable } from './rows.js';

export const uuid = () =>
  (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));

export const DEFAULT_CATEGORY = { he: 'כללי', en: 'General', ar: 'عام' };
const CHUNK = 25;

/** Fields we cannot persist without a migration. Shown to the user in the preview. */
/** Wizard fields that need the optional columns added by migration 20261128090000_menu_items_ar_sku_vat.sql */
export const EXTRA_FIELDS = ['nameAr', 'sku', 'vat'];
export const EXTRA_COLUMNS = { nameAr: 'name_ar', sku: 'sku', vat: 'vat_rate' };
/** Kept for older callers: the fields that are NOT stored when the columns are missing. */
export const UNSTORED_FIELDS = EXTRA_FIELDS;

const isMissingColumn = (e) => !!e && (['42703', 'PGRST204', 'PGRST200'].includes(e.code) || /column .* does not exist|could not find the .* column/i.test(e.message || ''));

/**
 * Feature-detect which optional menu_items columns exist (read-only, one `select ... limit 1` per column).
 * Never throws: on any other error the column is treated as missing, so the importer keeps working.
 * @returns {Promise<{nameAr:boolean, sku:boolean, vat:boolean}>}
 */
export async function detectExtraColumns(db) {
  const out = { nameAr: false, sku: false, vat: false };
  if (!db) return out;
  for (const f of EXTRA_FIELDS) {
    try {
      const res = await db.from('menu_items').select(EXTRA_COLUMNS[f]).limit(1);
      out[f] = !res?.error;
    } catch { out[f] = false; }
  }
  return out;
}

/** VAT as a percentage 0..100 (accepts 17, "17%", 0.17). Anything else -> null. */
export function normalizeVat(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  const pct = n > 0 && n < 1 ? n * 100 : n;
  return pct <= 100 ? Math.round(pct * 100) / 100 : null;
}

const safeImage = (u) => (/^(https?:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(u || '') ? u : null);

export function buildModifiers(row) {
  const groups = [];
  const base = row.price ?? 0;
  const sizes = (row.sizes || []).filter((s) => clean(s.name));
  if (sizes.length >= 2) {
    const abs = sizes.filter((s) => s.price !== null && !s.relative).map((s) => s.price);
    const baseSize = abs.length ? Math.min(...abs) : base;
    groups.push({
      id: uuid(), name: 'גודל', icon: '', type: 'replacement', logic: 'R', requirement: 'M', show_default: true, minSelection: 1, maxSelection: 1,
      items: sizes.map((s, i) => ({
        id: uuid(), name: s.name, isDefault: i === 0, multiplier: 1,
        price: s.price === null ? 0 : round2(s.relative ? s.price : s.price - baseSize),
      })),
    });
  }
  const opts = (row.options || []).filter((o) => clean(o.name));
  const plain = opts.filter((o) => !clean(o.group));
  if (plain.length) {
    groups.push({
      id: uuid(), name: 'תוספות', icon: '', type: 'additive', logic: 'A', requirement: 'O', show_default: true, minSelection: 0, maxSelection: plain.length,
      items: plain.map((o) => ({ id: uuid(), name: o.name, price: round2(o.price || 0), isDefault: false, multiplier: 1 })),
    });
  }
  // "Group:a / b / c" options become an optional single-choice group named after the label
  const byGroup = new Map();
  opts.filter((o) => clean(o.group)).forEach((o) => { const g = clean(o.group); if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(o); });
  byGroup.forEach((list, g) => {
    groups.push({
      id: uuid(), name: g, icon: '', type: 'replacement', logic: 'R', requirement: 'O', show_default: true, minSelection: 0, maxSelection: 1,
      items: list.map((o) => ({ id: uuid(), name: o.name, price: round2(o.price || 0), isDefault: false, multiplier: 1 })),
    });
  });
  return groups;
}

/**
 * Pure planning step (also the "dry run"): decides categories to create and the rows to insert.
 * @param rows menu rows (only importable ones are used)
 * @param ctx { existingCategories:[{id,name,name_he}], existingItemNames:[string], skipExisting:boolean, defaultCategory:string }
 */
export function planImport(rows, { existingCategories = [], existingItemNames = [], skipExisting = true, defaultCategory = DEFAULT_CATEGORY.he } = {}) {
  const catKey = (c) => normName(c.name_he || c.name);
  const existingCat = new Map(existingCategories.map((c) => [catKey(c), c]));
  const existingNames = new Set(existingItemNames.map(normName));
  const toCreate = new Map(); // key -> display name
  const items = [];
  const skipped = [];
  rows.forEach((r) => {
    if (!isImportable(r)) { if (r.include) skipped.push({ rowId: r.id, name: r.name, reason: 'blocked' }); return; }
    if (skipExisting && existingNames.has(normName(r.name))) { skipped.push({ rowId: r.id, name: r.name, reason: 'exists' }); return; }
    const catName = clean(r.category) || defaultCategory;
    const key = normName(catName);
    if (!existingCat.has(key) && !toCreate.has(key)) toCreate.set(key, catName);
    items.push({ row: r, categoryKey: key, categoryName: catName });
  });
  const modifierCount = items.reduce((n, i) => n + buildModifiers(i.row).length, 0);
  return {
    categoriesToCreate: [...toCreate.entries()].map(([key, name]) => ({ key, name })),
    items, skipped, modifierGroups: modifierCount,
    counts: { items: items.length, categories: toCreate.size, skipped: skipped.length, modifierGroups: modifierCount },
  };
}

const must = (res, what) => { if (res?.error) throw new Error(`${what}: ${res.error.message || res.error}`); return res?.data; };

/**
 * Execute a plan against a supabase-like client. Never deletes. Continues past a failing row and reports it.
 * @param {{db:any, businessId:string, plan:any, onProgress?:(done:number,total:number)=>void, blockedBusinessIds?:string[], now?:()=>string}} o
 */
export async function executeImport({ db, businessId, plan, onProgress, blockedBusinessIds = [], extraColumns = {} }) {
  if (!db) throw new Error('no_db');
  if (!businessId) throw new Error('no_business');
  if (blockedBusinessIds.includes(businessId)) throw new Error('business_blocked');
  const result = { createdCategoryIds: [], createdItemIds: [], createdGroupIds: [], errors: [], imported: 0, extrasStored: [], extrasDropped: false };
  let extras = { nameAr: !!extraColumns.nameAr, sku: !!extraColumns.sku, vat: !!extraColumns.vat };
  const buildExtras = (row) => {
    const x = {};
    if (extras.nameAr) x.name_ar = clean(row.nameAr) || null;
    if (extras.sku) x.sku = clean(row.sku) || null;
    if (extras.vat) x.vat_rate = normalizeVat(row.vat);
    return x;
  };
  // categories ---------------------------------------------------------
  const catIdByKey = new Map();
  const existing = must(await db.from('item_category').select('id,name,name_he,position').eq('business_id', businessId), 'categories') || [];
  existing.forEach((c) => catIdByKey.set(normName(c.name_he || c.name), c.id));
  let pos = existing.reduce((m, c) => Math.max(m, Number(c.position) || 0), -1) + 1;
  for (const c of plan.categoriesToCreate) {
    if (catIdByKey.has(c.key)) continue;
    const res = await db.from('item_category').insert([{ name: c.name, name_he: c.name, business_id: businessId, position: pos++ }]).select('id');
    try {
      const data = must(res, 'create category');
      catIdByKey.set(c.key, data[0].id);
      result.createdCategoryIds.push(data[0].id);
    } catch (e) { result.errors.push({ stage: 'category', name: c.name, message: e.message }); }
  }
  // items --------------------------------------------------------------
  const total = plan.items.length;
  let done = 0;
  for (let i = 0; i < plan.items.length; i += CHUNK) {
    const chunk = plan.items.slice(i, i + CHUNK);
    const makePayloads = () => chunk.map(({ row, categoryKey, categoryName }) => {
      const modifiers = buildModifiers(row);
      return {
        payload: {
          ...buildExtras(row),
          business_id: businessId,
          name: clean(row.name), price: row.price, category: categoryName, category_id: catIdByKey.get(categoryKey) || null,
          description: clean(row.description) || null, english_name: clean(row.nameEn) || '',
          image_url: safeImage(row.imageUrl), cost: row.cost ?? 0, modifiers,
          production_area: 'Checker,Kitchen', kds_station: 'kitchen', is_in_stock: true, is_deleted: false,
        },
        modifiers, row,
      };
    });
    let payloads = makePayloads();
    let inserted;
    try {
      let res = await db.from('menu_items').insert(payloads.map((p) => p.payload)).select('id');
      if (res?.error && isMissingColumn(res.error) && (extras.nameAr || extras.sku || extras.vat)) {
        // the optional columns are not really there (migration not applied here): retry without them, once, for the whole import
        extras = { nameAr: false, sku: false, vat: false }; result.extrasDropped = true;
        payloads = makePayloads();
        res = await db.from('menu_items').insert(payloads.map((p) => p.payload)).select('id');
      }
      inserted = must(res, 'insert items');
      if (!inserted || inserted.length !== payloads.length) throw new Error('unexpected insert result');
    } catch (e) {
      payloads.forEach((p) => result.errors.push({ stage: 'item', rowId: p.row.id, name: p.row.name, message: e.message }));
      done += chunk.length; onProgress?.(done, total); continue;
    }
    for (let k = 0; k < payloads.length; k++) {
      const itemId = inserted[k].id;
      result.createdItemIds.push(itemId);
      try {
        for (const g of payloads[k].modifiers) {
          must(await db.from('optiongroups').insert([{ id: g.id, menu_item_id: itemId, name: g.name, is_required: g.requirement === 'M', is_multiple_select: g.type === 'additive' && g.items.length > 1, business_id: businessId }]).select('id'), 'optiongroup');
          result.createdGroupIds.push(g.id);
          must(await db.from('optionvalues').insert(g.items.map((it, n) => ({ id: it.id, group_id: g.id, value_name: it.name, price_adjustment: it.price, is_default: !!it.isDefault, display_order: n, business_id: businessId }))).select('id'), 'optionvalues');
          must(await db.from('menuitemoptions').insert([{ item_id: itemId, group_id: g.id, business_id: businessId }]).select(), 'menuitemoptions');
        }
        result.imported++;
      } catch (e) {
        result.errors.push({ stage: 'options', rowId: payloads[k].row.id, name: payloads[k].row.name, message: e.message });
        result.imported++; // the item itself exists
      }
    }
    done += chunk.length; onProgress?.(done, total);
  }
  result.extrasStored = Object.keys(extras).filter((k) => extras[k]);
  return result;
}

/** Undo an import by id (soft-delete items/categories created by it; remove their option rows). */
export async function undoImport({ db, businessId, result }) {
  if (!db || !businessId) throw new Error('no_db');
  const errors = [];
  const run = async (p, what) => { const r = await p; if (r?.error) errors.push(`${what}: ${r.error.message}`); };
  if (result.createdGroupIds.length) {
    await run(db.from('menuitemoptions').delete().in('group_id', result.createdGroupIds).eq('business_id', businessId), 'links');
    await run(db.from('optionvalues').delete().in('group_id', result.createdGroupIds).eq('business_id', businessId), 'values');
    await run(db.from('optiongroups').delete().in('id', result.createdGroupIds).eq('business_id', businessId), 'groups');
  }
  if (result.createdItemIds.length) await run(db.from('menu_items').update({ is_deleted: true }).in('id', result.createdItemIds).eq('business_id', businessId), 'items');
  if (result.createdCategoryIds.length) await run(db.from('item_category').update({ is_deleted: true }).in('id', result.createdCategoryIds).eq('business_id', businessId), 'categories');
  return { ok: errors.length === 0, errors };
}
