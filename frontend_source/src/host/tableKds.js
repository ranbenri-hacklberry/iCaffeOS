/**
 * What the KDS knows about a table's open order — read-only, no schema changes.
 *  source 'kds'  : the local Dexie mirror the KDS itself writes (db.orders + db.order_items + db.menu_items)
 *  source 'demo' : LAN demo fixture (localStorage icaffeos.demo.kds.v1.<biz>), only when the order is not in Dexie
 *  source 'none' : nothing known (fresh device / order not synced yet)
 *
 * Per-dish "left the kitchen" time: order_items has NO ready_at column today. We use
 *   item.ready_at (if a future migration adds it) → else item.updated_at when item_status is ready/completed/shipped
 *   (last status change ≈ the moment the kitchen marked it) flagged approx → else the order's ready_at when the whole
 *   order was bumped. See docs/host-table-live-state.md ("proposed migrations").
 */
import { useEffect, useRef, useState } from 'react';

export const DONE = ['ready', 'completed', 'shipped'];
export const ACTIVE_SKIP = ['cancelled'];
const ms = (v) => { if (v == null || v === '') return null; const n = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
const DEMO_KEY = (biz) => `icaffeos.demo.kds.v1.${biz}`;

export function loadDemoKds(biz, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  try { const v = JSON.parse(storage?.getItem(DEMO_KEY(biz)) || 'null'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

const modNames = (mods) => {
  let raw = mods;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = []; } }
  if (raw && !Array.isArray(raw) && typeof raw === 'object') raw = Object.values(raw);
  return (Array.isArray(raw) ? raw : []).map((m) => (typeof m === 'object' ? m?.valueName || m?.name : m)).filter(Boolean).map(String);
};

/** Normalize one order + its items (Dexie rows or the demo fixture) to the bar's shape. */
export function normalizeOrder(order, items = [], nameOf = () => '') {
  if (!order) return null;
  const orderReady = DONE.includes(order.order_status) ? ms(order.ready_at) : null;
  const rows = items.filter((i) => !ACTIVE_SKIP.includes(i.item_status)).map((i) => {
    const done = DONE.includes(i.item_status);
    const exact = ms(i.ready_at);
    const readyAt = exact ?? (done ? (ms(i.updated_at) ?? orderReady) : null);
    return {
      id: String(i.id), name: i.name || nameOf(i.menu_item_id) || '—', quantity: Number(i.quantity) || 1,
      price: Number(i.final_price ?? i.price) || 0, mods: modNames(i.mods), notes: i.notes || '',
      status: i.item_status || 'new', course: i.course_stage || 1,
      orderedAt: ms(i.created_at) ?? ms(order.created_at), firedAt: ms(i.item_fired_at),
      readyAt, readyApprox: readyAt != null && exact == null, held: i.item_status === 'held',
    };
  });
  const total = rows.reduce((s, r) => s + r.price * r.quantity, 0);
  const paidAmount = Number(order.paid_amount) || 0;
  return {
    id: String(order.id), number: order.order_number ?? null, status: order.order_status || 'new',
    createdAt: ms(order.created_at), readyAt: ms(order.ready_at), isPaid: order.is_paid === true || order.is_paid === 'true',
    paidAmount, total: Number(order.total_amount) || total, items: rows,
  };
}

/** Table summary used for the live status: { total, active, done, paid, paying }. */
export function summarizeOrder(o) {
  if (!o) return null;
  const total = o.items.length;
  const done = o.items.filter((i) => DONE.includes(i.status)).length;
  const outs = o.items.filter((i) => DONE.includes(i.status)).map((i) => i.readyAt ?? o.readyAt).filter((x) => x != null);
  return { total, done, active: total - done, paid: o.isPaid, paying: !o.isPaid && o.paidAmount > 0, lastOutAt: outs.length ? Math.max(...outs) : null };
}

async function readDexie(orderId) {
  try {
    const { default: db } = await import('@/db/database');
    const order = await db.orders.get(orderId) || await db.orders.where('order_number').equals(Number(orderId)).first().catch(() => null);
    if (!order) return null;
    const items = await db.order_items.where('order_id').equals(order.id).toArray();
    const ids = [...new Set(items.map((i) => i.menu_item_id).filter((x) => x != null))];
    const menu = ids.length ? await db.menu_items.bulkGet(ids) : [];
    const names = Object.fromEntries(menu.filter(Boolean).map((m) => [m.id, m.name]));
    return normalizeOrder(order, items, (id) => names[id]);
  } catch { return null; }
}

/** One table's open order. */
export async function loadTableOrder(biz, link, { dexie = readDexie, storage } = {}) {
  if (!link?.orderId) return { source: 'none', order: null };
  const real = await dexie(String(link.orderId));
  if (real) return { source: 'kds', order: real };
  const demo = loadDemoKds(biz, storage)[link.orderId];
  if (demo) return { source: 'demo', order: normalizeOrder(demo.order, demo.items) };
  return { source: 'none', order: null };
}

/** Poll the KDS for every linked table: { [tableId]: { source, order, kds } }. Cheap (Dexie, local). */
export function useTablesKds(biz, links, { pollMs = 10000, loader = loadTableOrder } = {}) {
  const [map, setMap] = useState({});
  const key = JSON.stringify(Object.entries(links || {}).map(([t, l]) => [t, l?.orderId]));
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    let stop = false;
    const run = async () => {
      const out = {};
      await Promise.all(Object.entries(links || {}).map(async ([tableId, link]) => {
        const r = await loader(biz, link);
        out[tableId] = { ...r, kds: summarizeOrder(r.order) };
      }));
      if (!stop && alive.current) setMap(out);
    };
    run();
    const id = setInterval(run, pollMs);
    return () => { stop = true; clearInterval(id); };
  }, [biz, key, pollMs]); // eslint-disable-line react-hooks/exhaustive-deps
  return map;
}
