/**
 * Loyalty data access. Two backends with ONE shape:
 *  - real: existing tables/RPCs only (businesses.settings.loyalty, lookup_customer, get_exact_loyalty_balance via
 *    lib/loyalty.getLoyaltyCount, create_or_update_customer, loyalty_cards + loyalty_transactions for the top cards).
 *    Cashback lives in the strict ledger from supabase/migrations/20261205200000_loyalty_club.sql: every earn/redeem row is tied
 *    to the paying order + the card (loyalty_cashback_apply RPC); the balance shown is loyalty_cards.cashback_balance (= SUM of the
 *    ledger, kept in sync by a trigger). Not migrated yet => cashback reported as unavailable (null), never faked.
 *  - demo (?demo=1 / sessionStorage flag): a labelled local seed on this device only. Nothing is written to any DB.
 * No SMS is ever sent from here (the birthday SMS is configuration only).
 */
import { supabase } from '@/lib/supabase';
import { getLoyaltyCount } from '@/lib/loyalty';
import { createSettingsRemote } from '@/lib/devices/deviceRegistry';
import {
  HOT_DRINKS, LOYALTY_KEY, applyPunchPurchase, cashbackEarned, cashbackMethodOk, computeOverview, normalizeLoyaltySettings, normalizePhone, queueAdd, queueDone, redeemPunch, reversalShares, cappedEarnReversal,
} from './loyaltyLogic';

const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const SETTINGS_LOCAL = (biz) => `icaffeos.loyalty.settings.v1.${biz || 'none'}`;
const DEMO_KEY = 'icaffeos.loyalty.demo.v1';
const DEMO_FLAG = 'icaffeos.loyalty.demo';

/** Demo only when explicitly asked (?demo=1 once per tab, ?demo=0 turns it off). */
export function isLoyaltyDemo(search = (typeof location !== 'undefined' ? location.search : '')) {
  const q = new URLSearchParams(search).get('demo');
  try {
    if (q === '1') sessionStorage.setItem(DEMO_FLAG, '1');
    if (q === '0') sessionStorage.removeItem(DEMO_FLAG);
    return sessionStorage.getItem(DEMO_FLAG) === '1';
  } catch { return q === '1'; }
}

// ─── demo seed (labelled "דמו" in every screen that shows it) ─────────────────────────────────────────────────────
export const DEMO_MENU = [
  { id: 'd-esp', name: 'אספרסו', category: 'קפה חם', is_hot_drink: true, price: 9 },
  { id: 'd-cap', name: 'הפוך', category: 'קפה חם', is_hot_drink: true, price: 14 },
  { id: 'd-amr', name: 'אמריקנו', category: 'קפה חם', is_hot_drink: true, price: 12 },
  { id: 'd-ice', name: 'אייס קפה', category: 'קפה קר', is_hot_drink: false, price: 16 },
  { id: 'd-cro', name: 'קרואסון חמאה', category: 'מאפים', is_hot_drink: false, price: 14 },
  { id: 'd-coo', name: 'עוגיית שוקולד צ׳יפס', category: 'מאפים', is_hot_drink: false, price: 10 },
  { id: 'd-sha', name: 'שקשוקה', category: 'ארוחות', is_hot_drink: false, price: 52 },
];
const DAY = 86400000;
function demoSeed(now = Date.now()) {
  const members = [
    { id: 'm1', phone: '0541234567', name: 'נועה כהן', points: 7, cashback: 18.5, birthday: '1992-12-08', since: now - 120 * DAY },
    { id: 'm2', phone: '0527654321', name: 'יואב לוי', points: 19, cashback: 32, birthday: '1988-04-14', since: now - 300 * DAY },
    { id: 'm3', phone: '0525550188', name: 'מיכל אברהם', points: 3, cashback: 6.2, birthday: '1995-07-02', since: now - 40 * DAY },
  ];
  // a few transaction rows so the top cards are COMPUTED from rows (same function as production), not typed numbers
  const txs = [];
  const add = (card, daysAgo, type, extra = {}) => txs.push({ id: `t${txs.length}`, card_id: card, order_id: `o${txs.length}`, transaction_type: type, created_at: new Date(now - daysAgo * DAY).toISOString(), ...extra });
  add('m1', 1, 'purchase'); add('m1', 3, 'purchase'); add('m2', 2, 'purchase', { points_redeemed: 1 }); add('m2', 4, 'purchase');
  add('m3', 2, 'purchase'); add('m2', 40, 'purchase', { points_redeemed: 1 }); add('m3', 38, 'join_gift');
  return { members, txs };
}
function loadDemo() {
  try { const v = JSON.parse(store()?.getItem(DEMO_KEY) || 'null'); if (v?.members) return v; } catch { /* reseed */ }
  const v = demoSeed(); store()?.setItem(DEMO_KEY, JSON.stringify(v)); return v;
}
const saveDemo = (v) => { store()?.setItem(DEMO_KEY, JSON.stringify(v)); return v; };
export const resetLoyaltyDemo = () => saveDemo(demoSeed());

const toMember = (m) => (m ? { id: m.id, phone: m.phone, name: m.name || '', points: m.points || 0, freeCredits: 0, cashback: m.cashback ?? null, birthday: m.birthday || null, demo: !!m.demo } : null);

function demoBackend() {
  return {
    demo: true,
    async loadSettings(biz) { return { ...loadSettingsLocal(biz, true), saved: true }; },
    async saveSettings(biz, next) { return saveSettingsLocal(biz, next, true); }, // demo: this device only
    async overview() { const d = loadDemo(); return { ...computeOverview({ cards: d.members.map((m) => ({ id: m.id, customer_phone: m.phone })), txs: d.txs }), source: 'demo' }; },
    async menu() { return DEMO_MENU; },
    async lookup(phone) { const p = normalizePhone(phone); const m = loadDemo().members.find((x) => x.phone === p); return m ? toMember({ ...m, demo: true }) : null; },
    async signup({ phone, name = '' }) {
      const d = loadDemo(); const p = normalizePhone(phone);
      const existing = d.members.find((x) => x.phone === p);
      if (existing) return toMember({ ...existing, demo: true });
      const m = { id: `m${Date.now().toString(36)}`, phone: p, name: String(name || '').trim().slice(0, 40), points: 0, cashback: 0, since: Date.now() };
      saveDemo({ ...d, members: [...d.members, m], txs: [...d.txs, { id: `t${d.txs.length}`, card_id: m.id, transaction_type: 'join', created_at: new Date().toISOString() }] });
      return toMember({ ...m, demo: true });
    },
    async redeemPunch(member, settings) {
      const r = redeemPunch(member.points, { paid: settings.punch.paid });
      if (!r.ok) return { ok: false, reason: r.reason };
      const d = loadDemo();
      saveDemo({ ...d, members: d.members.map((x) => (x.phone === member.phone ? { ...x, points: r.points } : x)), txs: [...d.txs, { id: `t${d.txs.length}`, card_id: member.id, order_id: `o${d.txs.length}`, transaction_type: 'purchase', points_redeemed: 1, created_at: new Date().toISOString() }] });
      return { ok: true, member: { ...member, points: r.points } };
    },
    /**
     * Same contract as the real ledger RPC, on this device only: redeem + earn rows tied to the order, voucher/OTH none,
     * one earn and one redeem per order, reversals on refund. The order's total is never reduced.
     */
    async applyCashback({ orderId, phone, redeem = 0, paymentMethod, total, settings }) {
      const d = loadDemo(); const p = normalizePhone(phone);
      const m = d.members.find((x) => x.phone === p);
      if (!m || !orderId) return { success: false, error: 'no_member_or_order' };
      const led = d.ledger || [];
      let bal = m.cashback || 0; let redeemed = 0; let earned = 0; let skip = null;
      const rows = [];
      const gross = Math.max(0, Number(total) || 0);
      if (redeem > 0 && !led.some((l) => l.order_id === orderId && l.entry_type === 'redeem')) {
        if (!cashbackMethodOk(paymentMethod)) return { success: false, error: 'redeem_not_allowed' };
        if (redeem > gross) return { success: false, error: 'redeem_exceeds_total' };
        if (redeem > bal) return { success: false, error: 'insufficient_balance' };
        redeemed = redeem; bal = Math.round((bal - redeem) * 100) / 100;
        rows.push({ order_id: orderId, entry_type: 'redeem', amount: redeemed, gross_total: gross });
      }
      const redeemOnOrder = [...led, ...rows].filter((l) => l.order_id === orderId && l.entry_type === 'redeem').reduce((a, l) => a + l.amount, 0);
      if (led.some((l) => l.order_id === orderId && l.entry_type === 'earn')) skip = 'already_recorded';
      else if (!settings?.cashback?.enabled) skip = 'cashback_off';
      else {
        earned = cashbackEarned(gross, settings.cashback.percent, { paymentMethod, redeemed: redeemOnOrder });
        if (earned <= 0) { skip = cashbackMethodOk(paymentMethod) ? 'zero_amount' : 'method_not_eligible'; earned = 0; }
        else { bal = Math.round((bal + earned) * 100) / 100; rows.push({ order_id: orderId, entry_type: 'earn', amount: earned, gross_total: gross }); }
      }
      saveDemo({ ...d, members: d.members.map((x) => (x.phone === p ? { ...x, cashback: bal } : x)), ledger: [...led, ...rows], orderOwner: { ...(d.orderOwner || {}), [orderId]: p } });
      return { success: true, earned, redeemed, redeemed_on_order: redeemOnOrder, earn_skipped: skip, gross_total: gross, net_paid: Math.round((gross - redeemOnOrder) * 100) / 100, balance: bal };
    },
    /** Refund → reversal rows (demo mirror of loyalty_cashback_reverse). */
    async reverseCashback({ orderId, refundAmount, refundKey }) {
      const d = loadDemo(); const led = d.ledger || []; const refunds = d.refunds || [];
      if (refunds.some((r) => r.order_id === orderId && r.key === refundKey)) return { success: true, existing: true, reversed_earn: 0, restored_redeem: 0 };
      const earn = led.find((l) => l.order_id === orderId && l.entry_type === 'earn');
      const red = led.find((l) => l.order_id === orderId && l.entry_type === 'redeem');
      if (!earn && !red) return { success: true, reversed_earn: 0, restored_redeem: 0, note: 'nothing_to_reverse' };
      const gross = (earn || red).gross_total;
      const done = (t) => led.filter((l) => l.order_id === orderId && l.entry_type === t).reduce((a, l) => a + l.amount, 0);
      const before = refunds.filter((r) => r.order_id === orderId).reduce((a, r) => a + r.amount, 0);
      const sh = reversalShares({ earn: earn?.amount, redeem: red?.amount, gross, refundedBefore: before, refund: refundAmount, reversedBefore: { earn: done('earn_reversal'), redeem: done('redeem_reversal') } });
      const owner = d.members.find((x) => (d.orderOwner || {})[orderId] === x.phone);
      const bal0 = owner?.cashback || 0;
      // restore redeem first, then cap the earn reversal so the balance never goes negative
      const earnCapped = cappedEarnReversal({ earnShare: sh.earn, redeemShare: sh.redeem, balance: bal0 });
      const rows = [];
      if (sh.redeem > 0) rows.push({ order_id: orderId, entry_type: 'redeem_reversal', amount: sh.redeem });
      if (earnCapped > 0) rows.push({ order_id: orderId, entry_type: 'earn_reversal', amount: earnCapped });
      const balance = owner ? Math.round((bal0 + sh.redeem - earnCapped) * 100) / 100 : undefined;
      saveDemo({ ...d, ledger: [...led, ...rows], refunds: [...refunds, { order_id: orderId, key: refundKey, amount: refundAmount }],
        members: d.members.map((x) => (owner && x.phone === owner.phone ? { ...x, cashback: balance } : x)) });
      return { success: true, reversed_earn: earnCapped, restored_redeem: sh.redeem, earn_capped: earnCapped < sh.earn, refunded_to_customer: Math.round((refundAmount * ((gross || 0) - (red?.amount || 0)) / (gross || 1)) * 100) / 100, balance };
    },
    /** Per-order cashback for bills/history/reports: { [orderId]: { gross, redeemed, earned, redeemedNet, earnedNet } } */
    async orderCashback(orderIds = []) { return summarizeLedger((loadDemo().ledger || []).filter((l) => orderIds.includes(l.order_id))); },
    /** demo helper for screenshots: add punches as if drinks were bought */
    async addPunches(member, count, settings) {
      const r = applyPunchPurchase(member.points, count, { paid: settings.punch.paid });
      const d = loadDemo();
      saveDemo({ ...d, members: d.members.map((x) => (x.phone === member.phone ? { ...x, points: r.points } : x)) });
      return { ...member, points: r.points };
    },
  };
}

// ─── settings (real: businesses.settings.loyalty with a local cache, like guest_ordering) ──────────────────────────
function loadSettingsLocal(biz, demo = false) {
  try { return normalizeLoyaltySettings(JSON.parse(store()?.getItem(SETTINGS_LOCAL(demo ? `demo.${biz}` : biz)) || 'null')); } catch { return normalizeLoyaltySettings(null); }
}
function saveSettingsLocal(biz, next, demo = false) {
  const v = normalizeLoyaltySettings(next);
  try { store()?.setItem(SETTINGS_LOCAL(demo ? `demo.${biz}` : biz), JSON.stringify(v)); } catch { /* private mode */ }
  return v;
}

function realBackend({ user, client = supabase, remote = createSettingsRemote(supabase) } = {}) {
  const biz = user?.business_id || null;
  return {
    demo: false,
    /** saved=false until the owner saved the club screen once (the POS strip stays hidden until then). */
    async loadSettings(b = biz) {
      try { const v = await remote.loadKey(b, LOYALTY_KEY); if (v) return { ...saveSettingsLocal(b, v), saved: true }; } catch { /* offline: cache */ }
      const raw = store()?.getItem(SETTINGS_LOCAL(b));
      return { ...loadSettingsLocal(b), saved: !!raw };
    },
    async saveSettings(b = biz, next) {
      const v = saveSettingsLocal(b, next);
      try { await remote.saveKey(b, LOYALTY_KEY, v); } catch { /* kept locally; retried on next save */ }
      return v;
    },
    /** Top cards from the existing tables. null = no data source reachable (UI shows "—", never a number). */
    async overview(b = biz) {
      if (!b) return null;
      try {
        const [cards, txs, led] = await Promise.all([
          client.from('loyalty_cards').select('id, customer_phone').eq('business_id', b),
          client.from('loyalty_transactions').select('id, card_id, order_id, transaction_type, points_redeemed, created_at').eq('business_id', b),
          client.from('loyalty_cashback_ledger').select('id, card_id, order_id, created_at').eq('business_id', b).eq('entry_type', 'redeem'),
        ]);
        if (cards.error || txs.error) throw cards.error || txs.error;
        // cashback redeems come from the ledger (one row per order); a missing ledger (not migrated) just adds nothing
        const redeems = (led.error ? [] : led.data || []).map((r) => ({ ...r, transaction_type: 'cashback_redeem' }));
        return { ...computeOverview({ cards: cards.data || [], txs: [...(txs.data || []), ...redeems] }), source: 'db' };
      } catch { return null; }
    },
    async menu(b = biz) {
      try {
        const { db } = await import('@/db/database');
        const rows = await db.menu_items.where('business_id').equals(b).toArray();
        return rows.filter((r) => r.is_active !== false).map((r) => ({ id: String(r.id), name: r.name, category: r.category, is_hot_drink: !!r.is_hot_drink, price: Number(r.price) || 0 }));
      } catch { return []; }
    },
    async lookup(phone) {
      const p = normalizePhone(phone);
      if (p.length < 9 || !biz) return null;
      const { data } = await client.rpc('lookup_customer', { p_phone: p, p_business_id: biz });
      const c = data && !data.isNewCustomer ? data.customer : null;
      // get_exact_loyalty_balance's free_coffees is floor(running balance / 10), so it is not a live credit: the card uses points % cycle.
      const { points } = await getLoyaltyCount(p, user);
      if (!c && !points) return null;
      let cashback = null; // column exists only after the proposed migration
      try { const r = await client.from('loyalty_cards').select('cashback_balance').eq('customer_phone', p).eq('business_id', biz).maybeSingle(); if (!r.error && r.data) cashback = Number(r.data.cashback_balance) || 0; } catch { /* not migrated */ }
      return { id: c?.id || null, phone: p, name: c?.name || '', points, freeCredits: 0, cashback, birthday: null, demo: false };
    },
    async signup({ phone, name = '' }) {
      const p = normalizePhone(phone);
      const { data, error } = await client.rpc('create_or_update_customer', { p_business_id: biz, p_phone: p, p_name: String(name || '').trim() || null, p_id: null });
      if (error) throw error;
      return { id: data, phone: p, name: String(name || '').trim(), points: 0, freeCredits: 0, cashback: null, birthday: null, demo: false };
    },
    // In the real POS the earned drink is discounted by the existing 9+1 flow when the order is paid (useLoyalty / submit_order).
    async redeemPunch(member) { return { ok: true, viaPos: true, member }; },
    /**
     * Write the ledger rows for a PAID order: the automatic redeem (a SEPARATE amount, total_amount is never reduced) and the earn.
     * phone omitted = the order's own phone (post-paid / synced-later orders). The DB re-validates method (voucher/OTH: no earn, no
     * redeem), amount, phone, business and duplicates, and is idempotent per order.
     */
    async applyCashback({ orderId, phone, redeem = 0, voucherPart = 0 }) {
      const { data, error } = await client.rpc('loyalty_cashback_apply', {
        p_order_id: orderId, p_phone: phone ? normalizePhone(phone) : null, p_redeem: redeem, p_voucher_part: voucherPart,
      });
      if (error) return { success: false, error: error.message || 'rpc_failed' };
      return data || { success: false, error: 'empty_response' };
    },
    /** Refund → NEW reversal rows (full = everything, partial = proportional); same key never reverses twice. */
    async reverseCashback({ orderId, refundAmount, refundKey }) {
      const { data, error } = await client.rpc('loyalty_cashback_reverse', { p_order_id: orderId, p_refund_amount: refundAmount, p_refund_key: refundKey });
      if (error) return { success: false, error: error.message || 'rpc_failed' };
      return data || { success: false, error: 'empty_response' };
    },
    async orderCashback(orderIds = []) { return fetchOrderCashback(orderIds, client); },
  };
}

/** loyalty_order_cashback rows (or demo ledger rows) → { [orderId]: { gross, earned, redeemed, earnedNet, redeemedNet } } */
export function summarizeLedger(rows = []) {
  const out = {};
  for (const r of rows) {
    const o = out[r.order_id] || (out[r.order_id] = { gross: Number(r.gross_total) || 0, earned: 0, redeemed: 0, earnedNet: 0, redeemedNet: 0 });
    if (r.gross_total) o.gross = Number(r.gross_total);
    const a = Number(r.amount) || 0;
    if (r.entry_type === 'earn') { o.earned += a; o.earnedNet += a; }
    else if (r.entry_type === 'earn_reversal') o.earnedNet -= a;
    else if (r.entry_type === 'redeem') { o.redeemed += a; o.redeemedNet += a; }
    else if (r.entry_type === 'redeem_reversal') o.redeemedNet -= a;
  }
  for (const k of Object.keys(out)) for (const f of ['earned', 'redeemed', 'earnedNet', 'redeemedNet']) out[k][f] = Math.round(out[k][f] * 100) / 100;
  return out;
}

/**
 * Per-order cashback for every place that shows a bill / history / report. Reads the view loyalty_order_cashback.
 * Missing view (not migrated) or any error => {} (the bill simply shows no cashback line), never a made-up number.
 */
export async function fetchOrderCashback(orderIds = [], client = supabase) {
  const ids = [...new Set((orderIds || []).filter(Boolean))];
  if (!ids.length) return {};
  try {
    const { data, error } = await client.from('loyalty_order_cashback').select('order_id, gross_total, earned, earn_reversed, redeemed, redeem_reversed, earned_net, redeemed_net').in('order_id', ids);
    if (error) return {};
    const out = {};
    for (const r of data || []) {
      out[r.order_id] = { gross: Number(r.gross_total) || 0, earned: Number(r.earned) || 0, redeemed: Number(r.redeemed) || 0, earnedNet: Number(r.earned_net) || 0, redeemedNet: Number(r.redeemed_net) || 0 };
    }
    return out;
  } catch { return {}; }
}

// ─── ledger calls that must survive "no order id yet" / "paid later" ──────────────────────────────────────────────
const QUEUE_KEY = 'icaffeos.loyalty.cashbackQueue.v1';
const readQueue = () => { try { return JSON.parse(store()?.getItem(QUEUE_KEY) || '[]'); } catch { return []; } };
const writeQueue = (q) => { try { store()?.setItem(QUEUE_KEY, JSON.stringify(q)); } catch { /* private mode */ } return q; };

/** Park a cashback call for an order that has no server id yet (offline). ref = the local order id/number used by the sync. */
export function enqueueCashback(item) { return writeQueue(queueAdd(readQueue(), item)); }
export const pendingCashback = () => readQueue();
/**
 * Send every parked call whose order now has a server id. resolveId(ref) → server order id | null.
 * Idempotent on the server (UNIQUE per order+type), so a retry after a crash is safe. Failed business answers are dropped
 * (nothing to retry); network/RPC errors stay in the queue (max 20 tries).
 */
export async function flushCashbackQueue({ backend, resolveId, settings } = {}) {
  let q = readQueue(); const results = [];
  for (const q1 of q) {
    const id = await resolveId?.(q1.ref);
    if (!id) continue;
    const res = await backend.applyCashback({ ...q1.params, orderId: id, paymentMethod: q1.paymentMethod, total: q1.total, settings }).catch(() => ({ success: false, error: 'network' }));
    results.push({ ref: q1.ref, res });
    const retry = !res?.success && /network|rpc_failed|fetch|timeout/i.test(String(res?.error || '')) && (q1.tries || 0) < 20;
    q = retry ? q.map((x) => (x.ref === q1.ref ? { ...x, tries: (x.tries || 0) + 1 } : x)) : queueDone(q, q1.ref);
  }
  writeQueue(q);
  return results;
}

/**
 * An order that was submitted UNPAID and is paid now (confirm_order_payment): earn once the payment is recorded.
 * The RPC reads method/total/phone from the order itself and is a no-op unless it is a paid order of a member.
 * Never throws; callers fire-and-forget.
 */
export async function settlePaidOrder(orderId, client = supabase) {
  if (!orderId) return { success: false, error: 'no_order' };
  try {
    const { data, error } = await client.rpc('loyalty_cashback_apply', { p_order_id: orderId, p_phone: null, p_redeem: 0, p_voucher_part: 0 });
    return error ? { success: false, error: error.message } : (data || { success: false });
  } catch (e) { return { success: false, error: String(e?.message || e) }; }
}

export function createLoyaltyBackend({ user, demo = isLoyaltyDemo(), ...rest } = {}) {
  return demo ? demoBackend() : realBackend({ user, ...rest });
}

/** Category options for the punch-card picker: the hot-drink flag first, then the menu's own categories. */
export function categoryOptions(menu = []) {
  const cats = [...new Set(menu.map((m) => m.category).filter(Boolean))];
  return [{ id: HOT_DRINKS, label: 'משקאות קפה' }, ...cats.map((c) => ({ id: c, label: c }))];
}
