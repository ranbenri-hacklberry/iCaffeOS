import { db } from '@/db/database';

const SNAP_PREFIX = 'icaffeos_menu_snapshot_v1_';

function snapKey(businessId) {
  return `${SNAP_PREFIX}${businessId}`;
}

export function readMenuSnapshotSync(businessId) {
  const id = businessId || (typeof localStorage !== 'undefined' && (localStorage.getItem('business_id') || localStorage.getItem('businessId')));
  if (!id || typeof localStorage === 'undefined') return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(snapKey(id)) || 'null');
    if (parsed && parsed.businessId === id && Array.isArray(parsed.items) && parsed.items.length > 0) {
      return parsed;
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

export function writeMenuSnapshot(businessId, { items, categories }) {
  if (!businessId || !Array.isArray(items) || items.length === 0) return;
  const snapshot = {
    businessId,
    items,
    categories: categories || [],
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(snapKey(businessId), JSON.stringify(snapshot));
  } catch {
    // quota — Dexie still holds a copy
  }
  db.menu_cache?.put?.({
    business_id: businessId,
    items,
    categories: categories || [],
    updated_at: new Date().toISOString(),
  }).catch(() => {});
}

export function mapCategoryRows(rows, businessId) {
  return (rows || []).map((cat) => ({
    id: cat.id,
    name: cat.name_he || cat.name,
    name_he: cat.name_he,
    name_en: cat.name_en,
    name_ar: cat.name_ar,
    db_name: cat.name,
    icon: cat.icon || 'Folder',
    position: cat.position,
    is_hidden: cat.is_hidden,
    business_id: cat.business_id || businessId,
  }));
}

export async function readMenuSnapshotAsync(businessId) {
  const sync = readMenuSnapshotSync(businessId);
  if (sync) return sync;
  if (!businessId) return null;
  try {
    const cached = await db.menu_cache?.get?.(businessId);
    if (cached?.items?.length) {
      const snapshot = {
        businessId,
        items: cached.items,
        categories: cached.categories || [],
        updatedAt: cached.updated_at,
      };
      writeMenuSnapshot(businessId, snapshot);
      return snapshot;
    }
    const [items, categories] = await Promise.all([
      db.menu_items?.where?.('business_id')?.equals?.(businessId)?.toArray?.() ?? [],
      db.item_category?.where?.('business_id')?.equals?.(businessId)?.toArray?.() ?? [],
    ]);
    if (items?.length) {
      const snapshot = { businessId, items, categories: mapCategoryRows(categories, businessId), updatedAt: Date.now() };
      writeMenuSnapshot(businessId, snapshot);
      return snapshot;
    }
  } catch {
    // Dexie unavailable
  }
  return null;
}

export async function prefetchPosChunk() {
  return import('@/pages/menu-ordering-interface');
}

/**
 * Warm the menu snapshot in the background (home / login). Safe to call often.
 */
export async function prefetchMenuSnapshot(businessId, supabase) {
  const id = businessId || (typeof localStorage !== 'undefined' && (localStorage.getItem('business_id') || localStorage.getItem('businessId')));
  if (!id || !supabase) return { ok: false, reason: 'missing' };
  try {
    const [{ data: categories }, { data: items }, { data: inventory }] = await Promise.all([
      supabase.from('item_category').select('id, name, name_he, name_en, name_ar, icon, position, is_hidden, is_deleted, business_id').eq('business_id', id).or('is_deleted.is.null,is_deleted.eq.false').or('is_hidden.is.null,is_hidden.eq.false').order('position', { ascending: true, nullsFirst: false }),
      supabase.from('menu_items').select('id, name, english_name, name_ar, price, sale_price, category, category_id, is_hot_drink, kds_routing_logic, allow_notes, is_in_stock, description, modifiers, image_url, inventory_settings, is_deleted, kds_station, production_area, display_kds, business_id').eq('business_id', id).not('is_deleted', 'eq', true).order('id', { ascending: true }),
      supabase.from('prepared_items_inventory').select('item_id, current_stock, business_id').eq('business_id', id),
    ]);
    if (!items?.length) return { ok: false, reason: 'empty' };
    const invMap = new Map((inventory || []).map((row) => [row.item_id, row.current_stock]));
    const enriched = items.map((item) => ({ ...item, current_stock: invMap.get(item.id) ?? null }));
    const mappedCats = mapCategoryRows(categories || [], id);
    writeMenuSnapshot(id, { items: enriched, categories: mappedCats });
    db.menu_items?.bulkPut?.(items.map((row) => ({ ...row, business_id: id }))).catch(() => {});
    db.item_category?.bulkPut?.((categories || []).map((row) => ({ ...row, business_id: id }))).catch(() => {});
    if (inventory) db.prepared_items_inventory?.bulkPut?.(inventory).catch(() => {});
    return { ok: true, itemCount: enriched.length };
  } catch (error) {
    return { ok: false, reason: 'fetch_failed' };
  }
}
