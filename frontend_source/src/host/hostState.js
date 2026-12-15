/**
 * Host (מארחת) floor state. LOCAL ONLY for now (localStorage on this device) until a table_sessions migration is approved
 * (see supabase/migrations-proposed/20261204190000_host_table_sessions.sql). Pure helpers + a tiny storage layer.
 *
 *   tables[tableId] = { status: 'seated' | 'bill' | 'dirty', guests, seatedAt, waiter: {id,name} | null,
 *                       guest?: {name, phone, reservationId} (seated from a reservation), member?: {id, phone, name, via} (club) }
 *   waitlist[]      = { id, name, size, phone, quotedMin, addedAt }
 *
 * Display status of a table = f(host entry, open-order link from waiterTables):
 *   dirty > bill > eating (a dish already left the kitchen) > ordered (open order, nothing out yet) > seated (no order yet) > free
 */
const KEY = (biz) => `icaffeos.host.v1.${biz}`;
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

/**
 * Live table state, derived from the host entry + the table's open order in the KDS (no physical signs needed):
 *  free → seated (הושבו, menus) → ordered (הוזמן: order placed, waiting for food, table set) → eating (אוכלים: a dish left the kitchen)
 *       → bill (בתשלום: bill requested / printed / a guest started paying) → dirty (פונה: waiter bussed it) → free.
 * Keys stay stable for the LAN sync protocol; only the meaning/labels are refined.
 */
export const STATUS_META = {
  free: { label: 'פנוי', fill: '#dcfce7' },
  seated: { label: 'הושבו', fill: '#fef08a' },
  ordered: { label: 'הוזמן', fill: '#bfdbfe' },
  eating: { label: 'אוכלים', fill: '#bbf7d0' },
  bill: { label: 'בתשלום', fill: '#e9d5ff' },
  dirty: { label: 'פונה', fill: '#d1d5db' },
};
export const STATUS_ORDER = ['free', 'seated', 'ordered', 'eating', 'bill', 'dirty'];
export const MAX_GUESTS = 30;
/** A free table is marked "held" when a booked reservation for it starts within this many minutes (or is already due/late and not yet seated). */
export const HOLD_WINDOW_MIN = 90;
/**
 * The soonest booked reservation that is holding `tableId` right now, or null.
 * Window: `at <= now + windowMin` (upcoming within the window, due now, or late). Seated/cancelled/other tables are ignored.
 */
export function reservationHoldingTable(reservations, tableId, now = Date.now(), windowMin = HOLD_WINDOW_MIN) {
  if (!tableId) return null;
  const until = now + Math.max(0, Number(windowMin) || 0) * 60000;
  const hits = (reservations || []).filter((r) => r && r.tableId === tableId && r.status === 'booked' && r.at != null && Number(r.at) <= until);
  if (!hits.length) return null;
  return hits.slice().sort((a, b) => Number(a.at) - Number(b.at))[0];
}


export const emptyHost = () => ({ tables: {}, waitlist: [], reservations: [], ts: {} });

export function loadHost(businessId, { storage = store() } = {}) {
  try {
    const v = JSON.parse(storage?.getItem(KEY(businessId)) || 'null');
    return { tables: v?.tables && typeof v.tables === 'object' ? v.tables : {}, waitlist: Array.isArray(v?.waitlist) ? v.waitlist : [], reservations: Array.isArray(v?.reservations) ? v.reservations : [], ts: v?.ts && typeof v.ts === 'object' ? v.ts : {} };
  } catch { return emptyHost(); }
}
export function saveHost(businessId, state, { storage = store() } = {}) { storage?.setItem(KEY(businessId), JSON.stringify(state)); return state; }

export const clampGuests = (n) => Math.min(MAX_GUESTS, Math.max(1, Math.round(Number(n) || 1)));

/**
 * kds (optional) = what the KDS/orders say about the table's open order: { total, active, paid, paying }.
 *  - payment started: host marked bill / bill printed / guest paid part of it / the order is paid in the POS
 *  - eating: an order is linked and the KDS has (or had) items on it; an order whose items were all cancelled is not "eating"
 */
export function tableStatus(entry, link, kds = null) {
  if (entry?.status === 'dirty') return 'dirty';
  if (entry?.status === 'bill' || entry?.billPrintAt || kds?.paying || (link && kds?.paid)) return 'bill';
  if (link && !(kds && kds.total === 0)) return kds && kds.done > 0 ? 'eating' : 'ordered';
  if (entry) return 'seated';
  if (link) return 'seated';
  return 'free';
}

/**
 * Meal stage = what the table scene shows (props). ONE prop set per stage, never mixed (Ran's flow):
 *   free / dirty → empty table · seated → menus · ordered → set table (cutlery, napkins, glasses; no food, no menus)
 *   eating → dishes (a dish left the KDS) · bill → only the bill tray.
 */
export const STAGE_PROPS = { free: null, dirty: null, seated: 'menu', ordered: 'set', eating: 'food', bill: 'bill' };
export function stageOf(entry, link, kds = null) { return tableStatus(entry, link, kds); }

/** Minutes since the table was seated (host entry first, else the open order's time). Null when free/unknown. */
export function seatedSince(entry, link) { return entry?.seatedAt ?? link?.at ?? null; }
export const elapsedMin = (since, now = Date.now()) => (since == null ? null : Math.max(0, Math.floor((now - Number(since)) / 60000)));
export function formatElapsed(min) {
  if (min == null) return '';
  if (min < 60) return `${min}ד׳`;
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}ש׳`;
}

const withTable = (state, tableId, entry) => ({ ...state, tables: { ...state.tables, [tableId]: entry } });
const waiterRef = (w) => (w?.id ? { id: String(w.id), name: String(w.name || '').slice(0, 40) } : null);

export function seatTable(state, tableId, { guests = 2, waiter = null, now = Date.now() } = {}) {
  return withTable(state, tableId, { status: 'seated', guests: guests == null ? null : clampGuests(guests), seatedAt: now, waiter: waiterRef(waiter) });
}
export function assignWaiter(state, tableId, waiter, now = Date.now()) {
  const cur = state.tables[tableId] || { status: 'seated', guests: 0, seatedAt: now };
  return withTable(state, tableId, { ...cur, waiter: waiterRef(waiter) });
}
export function setGuests(state, tableId, guests, now = Date.now()) {
  const cur = state.tables[tableId] || { status: 'seated', seatedAt: now, waiter: null };
  return withTable(state, tableId, { ...cur, guests: clampGuests(guests) });
}
export function requestBill(state, tableId, on = true, now = Date.now()) {
  const cur = state.tables[tableId] || { guests: 0, seatedAt: now, waiter: null };
  if (on) return withTable(state, tableId, { ...cur, status: 'bill', billAt: cur.billAt || now });
  const { billPrintAt: _p, billAt: _b, ...rest } = cur;
  return withTable(state, tableId, { ...rest, status: 'seated' });
}
/** 'הדפס חשבון': payment started + a print request every device sees (the POS/printer station prints it). */
export function printBill(state, tableId, now = Date.now()) {
  const cur = state.tables[tableId] || { guests: 0, seatedAt: now, waiter: null };
  return withTable(state, tableId, { ...cur, status: 'bill', billAt: cur.billAt || now, billPrintAt: now, billPrints: (cur.billPrints || 0) + 1 });
}
export function markDirty(state, tableId, now = Date.now()) {
  const cur = state.tables[tableId] || {};
  return withTable(state, tableId, { ...cur, status: 'dirty', dirtyAt: now });
}
export function clearTable(state, tableId) {
  const { [tableId]: _gone, ...rest } = state.tables;
  return { ...state, tables: rest };
}
/** Move the whole entry (guests, time, waiter, status) to another table. No-op when the target is taken. */
export function transferTable(state, fromId, toId) {
  const e = state.tables[fromId];
  if (!e || fromId === toId || state.tables[toId]) return state;
  const { [fromId]: _gone, ...rest } = state.tables;
  return { ...state, tables: { ...rest, [toId]: e } };
}

export function addWaiting(state, { name, size, phone = '', quotedMin = 15 } = {}, { now = Date.now(), id } = {}) {
  const nm = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!nm) return state;
  const entry = {
    id: id || `w_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: nm, size: clampGuests(size), phone: String(phone || '').replace(/[^\d+\-\s]/g, '').slice(0, 20),
    quotedMin: Math.min(240, Math.max(0, Math.round(Number(quotedMin) || 0))), addedAt: now,
  };
  return { ...state, waitlist: [...state.waitlist, entry] };
}
export const removeWaiting = (state, id) => ({ ...state, waitlist: state.waitlist.filter((w) => w.id !== id) });

/** Booked guests (מוזמנים) — reserved for a date/time, optional table. Distinct from the walk-in waitlist. */
const cleanName = (n) => String(n || "").replace(/\s+/g, " ").trim().slice(0, 40);
const cleanPhone = (p) => String(p || "").replace(/[^\d+\-\s]/g, "").slice(0, 20);
export function formatWhen(ts, now = Date.now()) {
  if (ts == null) return "";
  const d = new Date(ts);
  return new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(d);
}
export function addReservation(state, { name, size, phone = "", notes = "", at, tableId = null } = {}, { now = Date.now(), id } = {}) {
  const nm = cleanName(name);
  if (!nm) return state;
  const entry = {
    id: id || `r_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: nm, size: clampGuests(size), phone: cleanPhone(phone),
    notes: String(notes || "").trim().slice(0, 200),
    at: Number(at) || now, tableId: tableId || null, status: "booked", createdAt: now,
  };
  return { ...state, reservations: [...(state.reservations || []), entry] };
}
export const removeReservation = (state, id) => ({ ...state, reservations: (state.reservations || []).filter((r) => r.id !== id) });
export const cancelReservation = (state, id) => ({
  ...state, reservations: (state.reservations || []).map((r) => (r.id === id ? { ...r, status: "cancelled" } : r)),
});
/** Seat a booked reservation onto a free table (same as seating a waitlist party). */
export function seatReservation(state, id, tableId, { now = Date.now() } = {}) {
  const r = (state.reservations || []).find((x) => x.id === id && x.status === "booked");
  if (!r || state.tables[tableId]) return state;
  const seated = seatTable(state, tableId, { guests: r.size, now });
  // keep who booked on the table entry, so the club can auto-attach a member by phone (loyalty auto-link)
  const guest = r.phone || r.name ? { name: r.name || '', phone: r.phone || '', reservationId: r.id } : null;
  const next = guest ? withTable(seated, tableId, { ...seated.tables[tableId], guest }) : seated;
  return { ...next, reservations: (next.reservations || []).map((x) => (x.id === id ? { ...x, status: "seated", tableId, seatedAt: now } : x)) };
}

/** Club member attached to the table (auto from the reservation phone, or by staff). Only id/phone/name: balances stay live. */
export function attachMember(state, tableId, member) {
  const cur = state.tables[tableId];
  if (!cur) return state;
  if (!member) { const { member: _m, ...rest } = cur; return withTable(state, tableId, rest); }
  const ref = { id: member.id ? String(member.id) : null, phone: String(member.phone || '').slice(0, 20), name: String(member.name || '').slice(0, 40), via: member.via || 'reservation' };
  if (cur.member && cur.member.phone === ref.phone && cur.member.name === ref.name) return state;
  return withTable(state, tableId, { ...cur, member: ref });
}

/** counts per display status (overall and per room), for the at-a-glance bar. */
export function summarize(layout, state, links, kdsByTable = {}, now = Date.now()) {
  const total = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
  const perRoom = {};
  (layout?.tables || []).forEach((t) => {
    const s = stageOf(state.tables[t.id], links[t.id], kdsByTable[t.id], now);
    total[s] += 1;
    perRoom[t.roomId] = perRoom[t.roomId] || Object.fromEntries(STATUS_ORDER.map((k) => [k, 0]));
    perRoom[t.roomId][s] += 1;
  });
  return { total, perRoom };
}

// ───────────── live sync (see src/floor/floorSync.js) ─────────────
/** Changes between two host states as sync messages. Each changed table / the waitlist gets a timestamp (last writer wins). */
export function diffHost(prev, next, now = Date.now()) {
  const msgs = [];
  const ts = { ...(next.ts || {}) };
  const ids = new Set([...Object.keys(prev.tables), ...Object.keys(next.tables)]);
  ids.forEach((id) => {
    const a = prev.tables[id]; const b = next.tables[id];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) { const at = Math.max(now, (prev.ts?.[`host:${id}`] || 0) + 1); ts[`host:${id}`] = at; msgs.push({ t: 'host', tableId: id, entry: b ?? null, ts: at }); }
  });
  if (JSON.stringify(prev.waitlist) !== JSON.stringify(next.waitlist)) { const at = Math.max(now, (prev.ts?.waitlist || 0) + 1); ts.waitlist = at; msgs.push({ t: 'waitlist', list: next.waitlist, ts: at }); }
  if (JSON.stringify(prev.reservations || []) !== JSON.stringify(next.reservations || [])) { const at = Math.max(now, (prev.ts?.reservations || 0) + 1); ts.reservations = at; msgs.push({ t: 'reservations', list: next.reservations || [], ts: at }); }
  return { next: { ...next, ts }, msgs };
}

/** Apply one incoming host/waitlist message (idempotent, last-writer-wins by ts). Returns the same object when ignored. */
export function applyHostMessage(state, msg) {
  if (msg.t === 'host') {
    const key = `host:${msg.tableId}`;
    if ((state.ts[key] || 0) >= msg.ts) return state;
    const tables = { ...state.tables };
    if (msg.entry) tables[msg.tableId] = msg.entry; else delete tables[msg.tableId];
    return { ...state, tables, ts: { ...state.ts, [key]: msg.ts } };
  }
  if (msg.t === 'waitlist') {
    if ((state.ts.waitlist || 0) >= msg.ts) return state;
    return { ...state, waitlist: Array.isArray(msg.list) ? msg.list : [], ts: { ...state.ts, waitlist: msg.ts } };
  }
  if (msg.t === 'reservations') {
    if ((state.ts.reservations || 0) >= msg.ts) return state;
    return { ...state, reservations: Array.isArray(msg.list) ? msg.list : [], ts: { ...state.ts, reservations: msg.ts } };
  }
  return state;
}

/** Fill-only merge of a peer snapshot (used on join); never deletes, never overwrites a newer local entry. */
export function mergeSnapshot(state, snap) {
  let cur = state;
  Object.entries(snap?.host?.tables || {}).forEach(([id, entry]) => {
    cur = applyHostMessage(cur, { t: 'host', tableId: id, entry, ts: snap.host.ts?.[`host:${id}`] || 0 });
  });
  if ((snap?.host?.ts?.waitlist || 0) > (cur.ts.waitlist || 0)) cur = applyHostMessage(cur, { t: 'waitlist', list: snap.host.waitlist, ts: snap.host.ts.waitlist });
  if ((snap?.host?.ts?.reservations || 0) > (cur.ts.reservations || 0)) cur = applyHostMessage(cur, { t: 'reservations', list: snap.host.reservations, ts: snap.host.ts.reservations });
  return cur;
}
