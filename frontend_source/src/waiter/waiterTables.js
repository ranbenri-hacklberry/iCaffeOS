/**
 * Which tables currently have an open order, per business. UI-ONLY until orders.table_id / table_sessions exist
 * (see supabase/migrations-proposed). Stored in localStorage and shared LIVE with the other devices through
 * floorSync (Supabase Realtime broadcast on the LAN stack + BroadcastChannel for tabs of the same browser).
 *   { [tableId]: { orderId, orderNumber, code, at } }
 */
import { publishFloor } from '@/floor/floorSync';

const KEY = (biz) => `icaffeos.waiter.tableOrders.v1.${biz}`;
const TS_KEY = (biz) => `icaffeos.waiter.tableOrders.ts.v1.${biz}`; // last-writer-wins versions (releases included)
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function loadTableOrders(businessId, { storage = store() } = {}) {
  try { const v = JSON.parse(storage?.getItem(KEY(businessId)) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
const write = (biz, v, storage) => { storage?.setItem(KEY(biz), JSON.stringify(v)); return v; };
const readTs = (biz, storage) => { try { return JSON.parse(storage?.getItem(TS_KEY(biz)) || '{}') || {}; } catch { return {}; } };

/** Write (or remove, link=null) one table's link. `silent` = the change came from a peer (do not re-publish). */
export function setTableLink(businessId, tableId, link, { storage = store(), now = Date.now(), silent = false, ts } = {}) {
  const tsMap = readTs(businessId, storage);
  const at = ts ?? Math.max(now, (tsMap[tableId] || 0) + 1); // monotonic per table: a later local edit always beats the previous one
  if (silent && (tsMap[tableId] || 0) >= at) return loadTableOrders(businessId, { storage });
  const next = { ...loadTableOrders(businessId, { storage }) };
  if (link) next[tableId] = link; else delete next[tableId];
  write(businessId, next, storage);
  storage?.setItem(TS_KEY(businessId), JSON.stringify({ ...tsMap, [tableId]: at }));
  if (!silent) publishFloor(businessId, { t: 'link', tableId, link: link || null, ts: at });
  return next;
}

export function linkTableOrder(businessId, table, order, { storage = store(), now = Date.now() } = {}) {
  if (!table?.id || !order?.orderId) return loadTableOrders(businessId, { storage });
  return setTableLink(businessId, table.id, { orderId: String(order.orderId), orderNumber: order.orderNumber ?? null, code: String(table.code ?? ''), at: now }, { storage, now });
}

export function releaseTable(businessId, tableId, { storage = store(), now = Date.now() } = {}) {
  if (!(tableId in loadTableOrders(businessId, { storage }))) return loadTableOrders(businessId, { storage });
  return setTableLink(businessId, tableId, null, { storage, now });
}

/** Map for the table-map colouring: occupied tables are 'seated', the rest 'free'. */
export function tableStatesFrom(layout, links) {
  const out = {};
  (layout?.tables || []).forEach((t) => { out[t.id] = links[t.id] ? 'seated' : 'free'; });
  return out;
}

/**
 * What the POS confirmation means for the table: an unpaid (open) order keeps the table occupied,
 * a paid order frees it. Edits of an existing order keep the same link.
 */
export function applyOrderToTable(businessId, table, sent, opts) {
  if (sent?.isPaid === false || sent?.isPaid === 'false') return linkTableOrder(businessId, table, sent, opts);
  return releaseTable(businessId, table.id, opts);
}
