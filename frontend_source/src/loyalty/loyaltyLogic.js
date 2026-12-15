/**
 * iCaffeOS Loyalty (מועדון לקוחות) — PURE logic, no I/O. Built on the existing club data:
 *   customers (phone_number, name) + loyalty_cards (points_balance per phone per business) + loyalty_transactions.
 *
 * Punch card = the existing 9+1 rule already used by the POS (menu-ordering-interface: "Buy 9, get 10th free"):
 *   every included drink adds one point (the free one counts too), the cycle is paid+1 long, and the free drink is the
 *   last slot of the cycle. points_balance keeps growing; the card shows points % cycle.
 * Cashback = one flat % of what the guest actually paid, straight into a shekel balance (no points, no conversion).
 * Settings live in businesses.settings.loyalty (same read-modify-write key pattern as guest_ordering).
 */

export const LOYALTY_KEY = 'loyalty';
/** Category token meaning "every item flagged is_hot_drink" = what the POS counts for the 9+1 card today. */
export const HOT_DRINKS = '__hot_drinks__';

export const LOYALTY_DEFAULTS = Object.freeze({
  punch: { enabled: true, category: HOT_DRINKS, paid: 9 },
  cashback: { enabled: false, percent: 5 },
  joinGift: { enabled: false, itemId: null, itemName: '' },
  birthday: { enabled: false, itemId: null, itemName: '', daysBefore: 3 },
});

const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const gift = (g = {}, d) => ({
  enabled: !!g.enabled,
  itemId: g.itemId == null || g.itemId === '' ? null : String(g.itemId),
  itemName: String(g.itemName || '').slice(0, 80),
  ...(d.daysBefore != null ? { daysBefore: clampInt(g.daysBefore, 0, 30, d.daysBefore) } : {}),
});

export function normalizeLoyaltySettings(v) {
  const s = v && typeof v === 'object' ? v : {};
  const p = s.punch || {};
  const c = s.cashback || {};
  return {
    punch: { enabled: p.enabled == null ? LOYALTY_DEFAULTS.punch.enabled : !!p.enabled, category: p.category ? String(p.category) : HOT_DRINKS, paid: clampInt(p.paid, 2, 30, 9) },
    cashback: { enabled: !!c.enabled, percent: Math.min(50, Math.max(0.5, round2(c.percent ?? 5) || 5)) },
    joinGift: gift(s.joinGift, LOYALTY_DEFAULTS.joinGift),
    birthday: gift(s.birthday, LOYALTY_DEFAULTS.birthday),
  };
}

/** Is any part of the club on? (the POS badge only appears then) */
export const clubActive = (s) => !!(s && (s.punch?.enabled || s.cashback?.enabled || s.joinGift?.enabled || s.birthday?.enabled));

// ─── phones ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Same normalisation as lib/loyalty addCoffeePurchase: digits only, 9725… → 05… */
export function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('972')) d = `0${d.slice(3)}`;
  return d;
}
export const isMemberPhone = (raw) => /^05\d{8}$/.test(normalizePhone(raw));
export const samePhone = (a, b) => { const x = normalizePhone(a); return x.length >= 9 && x === normalizePhone(b); };
export const formatPhone = (raw) => { const d = normalizePhone(raw); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3)}` : d; };

// ─── punch card (9+1) ─────────────────────────────────────────────────────────────────────────────────────────────
export const cycleOf = (paid = 9) => clampInt(paid, 2, 30, 9) + 1;

/**
 * What the card shows. filled = paid punches in the current cycle (0..paid). ready = the next included drink is free
 * (the last circle turns green and pulses). freeCredits = old stored credits (loyalty_cards.free_coffees), also ready.
 */
export function punchProgress(points, { paid = 9, freeCredits = 0 } = {}) {
  const cycle = cycleOf(paid);
  const p = Math.max(0, Math.floor(Number(points) || 0));
  const filled = p % cycle;
  const ready = filled === cycle - 1 || (Number(freeCredits) || 0) > 0;
  return { paid: cycle - 1, filled: Math.min(filled, cycle - 1), ready, remaining: ready ? 0 : cycle - 1 - filled };
}

/**
 * A purchase of `count` included drinks (same walk as the POS): each drink adds a point; a drink that lands on the last
 * slot of a cycle is free. Returns the new balance and how many of these drinks are free.
 */
export function applyPunchPurchase(points, count, { paid = 9 } = {}) {
  const cycle = cycleOf(paid);
  let p = Math.max(0, Math.floor(Number(points) || 0));
  let free = 0;
  for (let i = 0; i < Math.max(0, Math.floor(Number(count) || 0)); i++) { p += 1; if (p % cycle === 0) free += 1; }
  return { points: p, free };
}

/** One-tap redeem of the earned free drink: only when ready; the free drink is the cycle's last punch. */
export function redeemPunch(points, { paid = 9 } = {}) {
  const prog = punchProgress(points, { paid });
  if (!prog.ready) return { ok: false, reason: 'not_ready', points: Math.max(0, Math.floor(Number(points) || 0)) };
  return { ok: true, points: Math.max(0, Math.floor(Number(points) || 0)) + 1 };
}

/** Is a cart line included in the card? HOT_DRINKS = the POS's is_hot_drink flag; otherwise the menu category name. */
export function isIncludedItem(item, category = HOT_DRINKS) {
  if (!item) return false;
  if (category === HOT_DRINKS) return !!item.is_hot_drink;
  return String(item.category || '') === String(category);
}

// ─── cashback ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Mirrors public.loyalty_cashback_method_ok() / loyalty_is_oth_method() in the DB (same lists, same lower-case/trim).
// Voucher (שובר = gift_card) and on-the-house (OTH = oth) NEVER earn cashback. Their total_amount keeps the value, so we go by method.
const VOUCHER_METHODS = ['gift_card', 'gift', 'giftcard', 'voucher', 'coupon', 'שובר', 'שוברים'];
const OTH_METHODS = ['oth', 'on_the_house', 'on the house', 'על חשבון הבית'];
const methodKey = (m) => String(m ?? '').trim().toLowerCase();
export const isVoucherMethod = (m) => VOUCHER_METHODS.includes(methodKey(m));
export const isOthMethod = (m) => OTH_METHODS.includes(methodKey(m));
/** true when a payment with this method may earn cashback (empty = not a real payment either). */
export const cashbackMethodOk = (m) => methodKey(m) !== '' && !isVoucherMethod(m) && !isOthMethod(m);

/**
 * Earned on the part the guest actually paid in money (cashback used on this order earns nothing; a voucher/OTH part earns nothing).
 * paymentMethod given: voucher/OTH/empty => 0. voucherPart = the share of orderTotal settled by voucher/OTH (split payments).
 * Agorot precision. Zero or negative bases never earn.
 */
export function cashbackEarned(orderTotal, percent, { redeemed = 0, paymentMethod, voucherPart = 0 } = {}) {
  if (paymentMethod !== undefined && !cashbackMethodOk(paymentMethod)) return 0;
  const paid = Math.max(0, (Number(orderTotal) || 0) - Math.max(0, Number(redeemed) || 0) - Math.max(0, Number(voucherPart) || 0));
  if (paid <= 0) return 0;
  const pct = Math.max(0, Number(percent) || 0);
  return Math.floor(paid * pct + 1e-6) / 100;
}

/**
 * AUTOMATIC redeem on the next purchase: the whole available balance, capped at the order total (never below 0), and NEVER when the
 * payment method is OTH or a voucher (שובר). Without a method yet (cart stage) the amount is shown, the payment screen re-checks the method.
 * The order's total_amount is NOT reduced: cashback is a separate line (see billBreakdown).
 */
export function autoRedeemAmount({ balance, orderTotal, paymentMethod, declined = false } = {}) {
  if (declined) return 0;
  if (paymentMethod !== undefined && paymentMethod !== null && paymentMethod !== '' && !cashbackMethodOk(paymentMethod)) return 0;
  return cashbackRedeem(balance, orderTotal).amount;
}

/**
 * The customer-facing bill, in this order everywhere: full item prices → FULL total → "קאשבק שמומש" line (if any) → net paid.
 * gross = orders.total_amount (never reduced by cashback). cashback is clamped to [0, gross]; voucher/OTH show none.
 */
export function billBreakdown({ gross, cashback = 0, paymentMethod } = {}) {
  const g = Math.max(0, round2(gross));
  const methodBlocks = paymentMethod !== undefined && paymentMethod !== null && paymentMethod !== '' && !cashbackMethodOk(paymentMethod);
  const c = methodBlocks ? 0 : Math.min(g, Math.max(0, round2(cashback)));
  return { gross: g, cashback: c, net: round2(g - c), hasCashback: c > 0 };
}

/**
 * Decide whether the order needs a ledger call (loyalty_cashback_apply) and with what. Pure, so every guard is testable.
 * The DB re-checks everything (method, amount, order/phone/business, duplicates); this only avoids pointless calls.
 * order = { orderId, phone, isPaid, isRefund, isEdit, paymentMethod, total }.  total = orders.total_amount (FULL, cashback not subtracted).
 * staged = the automatic cashback line. Voucher/OTH: no earn AND no redeem.
 */
export function planCashbackSettlement({ order = {}, staged = 0, settings } = {}) {
  const no = (reason) => ({ call: false, reason });
  const phone = normalizePhone(order.phone);
  const total = Math.max(0, round2(order.total));
  if (!order.orderId) return no('no_order');
  if (!/^05\d{8}$/.test(phone)) return no('no_member_phone');
  if (order.isEdit) return no('edit_mode');
  if (order.isRefund) return no('refund');
  if (!order.isPaid) return no('not_paid');
  const methodOk = cashbackMethodOk(order.paymentMethod);
  const redeem = methodOk ? Math.min(total, round2(Math.max(0, Number(staged) || 0))) : 0;
  const earns = !!settings?.cashback?.enabled && methodOk && round2(total - redeem) > 0;
  if (!redeem && !earns) return no(!methodOk ? 'method_not_eligible' : total <= 0 ? 'zero_amount' : 'cashback_off');
  return { call: true, params: { orderId: order.orderId, phone, redeem, voucherPart: 0 } };
}

/** Idempotency key of one refund of an order (same change => same key; every later change => a new key). */
export const refundKey = (orderId, totalBefore, totalAfter) => `refund:${orderId}:${round2(totalBefore)}>${round2(totalAfter)}`;

/**
 * Money actually returned to the customer: the share of NET paid (gross − cashback redeemed), never the full gross.
 * Partial refunds use the same fraction of the original net. refundGross = total_amount before − after
 * (orders.total_amount stays the source of the fraction and is stored as the gross refund).
 */
export function netRefundOf({ grossBefore, grossAfter, redeemed = 0 } = {}) {
  const g = Math.max(0, round2(grossBefore));
  const after = Math.max(0, round2(grossAfter));
  const r = Math.min(g, Math.max(0, round2(redeemed)));
  const netBefore = round2(g - r);
  const grossRefund = round2(g - after);
  if (!(g > 0) || !(grossRefund > 0)) {
    return { grossRefund: Math.max(0, grossRefund), toCustomer: 0, restored: 0, fraction: 0, netBefore, netAfter: netBefore };
  }
  const fraction = Math.min(1, grossRefund / g);
  const toCustomer = round2(fraction * netBefore);
  const restored = round2(fraction * r);
  return { grossRefund, toCustomer, restored, fraction, netBefore, netAfter: round2(netBefore - toCustomer) };
}

/** After restoring redeemed cashback, never reverse more earn than the current balance (the balance must never go negative). */
export function cappedEarnReversal({ earnShare = 0, redeemShare = 0, balance = 0 } = {}) {
  const afterRestore = round2(Math.max(0, round2(balance)) + Math.max(0, round2(redeemShare)));
  return Math.max(0, Math.min(round2(earnShare), afterRestore));
}

/**
 * A refund (paid order, new total lower) → ledger reversal call. Full refund reverses everything, a partial one proportionally.
 * refundAmount in the RPC = gross value refunded now = totalBefore - totalAfter. The cashier-facing amount is net (see netRefundOf).
 */
export function planCashbackReversal({ orderId, totalBefore, totalAfter, isPaid = true, hadCashback = true } = {}) {
  const amount = round2(Number(totalBefore) - Number(totalAfter));
  if (!orderId) return { call: false, reason: 'no_order' };
  if (!isPaid) return { call: false, reason: 'not_paid' };
  if (!(amount > 0)) return { call: false, reason: 'no_refund' };
  if (!hadCashback) return { call: false, reason: 'no_cashback' };
  return { call: true, params: { orderId, refundAmount: amount, refundKey: refundKey(orderId, totalBefore, totalAfter) } };
}

/**
 * Mirror of loyalty_cashback_reverse (the DB is the authority): cumulative and proportional, rounding-safe, never above the original.
 * earn/redeem = original row amounts; gross = order's original total; refundedBefore = refunds already recorded;
 * reversedBefore = { earn, redeem } already reversed. Returns what NEW reversal rows to write.
 */
export function reversalShares({ earn = 0, redeem = 0, gross, refundedBefore = 0, refund, reversedBefore = {} } = {}) {
  const g = round2(gross);
  if (!(g > 0) || !(round2(refund) > 0)) return { earn: 0, redeem: 0, cumulative: round2(refundedBefore) };
  const cum = Math.min(g, round2(round2(refundedBefore) + round2(refund)));
  const share = (amount, done) => Math.max(0, round2(round2(round2(amount) * cum / g) - round2(done || 0)));
  return { earn: share(earn, reversedBefore.earn), redeem: share(redeem, reversedBefore.redeem), cumulative: cum };
}

// ─── offline / later-id queue ─────────────────────────────────────────────────────────────────────────────────────
/**
 * An order made offline has no server id yet: its cashback call waits in a queue keyed by the local order ref and is sent once the
 * order syncs and gets an id. Same call twice is harmless (UNIQUE(order_id, entry_type) in the DB), so the queue only needs
 * "at least once". These are pure helpers over a plain array (persisted by loyaltyData).
 */
export const queueAdd = (queue, item) => (queue.some((q) => q.ref === item.ref) ? queue : [...queue, { ...item, tries: 0 }]);
export const queueDue = (queue, resolveId) => queue.map((q) => ({ q, id: resolveId(q.ref) })).filter((x) => !!x.id);
export const queueDone = (queue, ref) => queue.filter((q) => q.ref !== ref);

/** Use the balance on this order: never more than the balance or the order total (or the requested amount). */
export function cashbackRedeem(balance, orderTotal, requested = null) {
  const bal = Math.max(0, round2(balance));
  const tot = Math.max(0, round2(orderTotal));
  const want = requested == null ? bal : Math.max(0, round2(requested));
  const amount = round2(Math.min(bal, tot, want));
  return { amount, balance: round2(bal - amount), total: round2(tot - amount) };
}
export const formatShekel = (n) => `₪${round2(n).toLocaleString('he-IL', { minimumFractionDigits: round2(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

// ─── birthday ─────────────────────────────────────────────────────────────────────────────────────────────────────
const JLM = 'Asia/Jerusalem';
/** Calendar Y/M/D of `now` in Jerusalem (the business's day), so SMS days don't drift at midnight UTC. */
export function jlmDate(now = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: JLM, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  const g = (t) => Number(parts.find((x) => x.type === t).value);
  return { y: g('year'), m: g('month'), d: g('day') };
}
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dayNum = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / 86400000);
/** birthday: 'YYYY-MM-DD' or 'MM-DD'. Feb 29 is celebrated on Feb 28 in non-leap years. */
export function parseBirthday(b) {
  const m = String(b || '').match(/^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const mo = Number(m[2]); const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { m: mo, d };
}
/**
 * Where we are relative to the next birthday: daysUntil (0 = today), inWindow = within daysBefore..0,
 * smsDue = today is exactly `daysBefore` days before (the one day the automation would send).
 */
export function birthdayWindow(birthday, now = Date.now(), daysBefore = 3) {
  const bd = parseBirthday(birthday);
  if (!bd) return { valid: false, daysUntil: null, inWindow: false, smsDue: false };
  const t = jlmDate(now);
  const at = (y) => (bd.m === 2 && bd.d === 29 && !isLeap(y) ? dayNum(y, 2, 28) : dayNum(y, bd.m, bd.d));
  const today = dayNum(t.y, t.m, t.d);
  let next = at(t.y);
  if (next < today) next = at(t.y + 1);
  const daysUntil = next - today;
  const db = clampInt(daysBefore, 0, 30, 3);
  return { valid: true, daysUntil, inWindow: daysUntil <= db, smsDue: daysUntil === db };
}

// ─── overview (top cards) from REAL rows ──────────────────────────────────────────────────────────────────────────
const monthStart = (now) => { const t = jlmDate(now); return { y: t.y, m: t.m }; };
const sameJlmMonth = (iso, ms) => { if (!iso) return false; const t = jlmDate(new Date(iso).getTime()); return t.y === ms.y && t.m === ms.m; };
export const REWARD_TYPES = ['redemption', 'reward', 'join_gift', 'birthday_gift', 'cashback_redeem'];

/**
 * cards: loyalty_cards rows (id, customer_phone); txs: loyalty_transactions rows (card_id, order_id, transaction_type,
 * points_redeemed, created_at). members = distinct phones; returning = members with 2+ separate purchase visits this
 * (Jerusalem) month; rewards = free drinks redeemed (points_redeemed on purchases) + reward/gift/cashback-use rows.
 */
export function computeOverview({ cards = [], txs = [], now = Date.now() } = {}) {
  const phones = new Set(cards.map((c) => normalizePhone(c.customer_phone)).filter((p) => p.length >= 9));
  const ms = monthStart(now);
  const visits = new Map();
  let rewards = 0;
  for (const t of txs) {
    const type = String(t.transaction_type || '');
    if (type === 'purchase') {
      rewards += Math.max(0, Number(t.points_redeemed) || 0);
      if (t.card_id && sameJlmMonth(t.created_at, ms)) {
        const set = visits.get(t.card_id) || new Set();
        set.add(t.order_id || t.id || t.created_at);
        visits.set(t.card_id, set);
      }
    } else if (REWARD_TYPES.includes(type)) rewards += 1;
  }
  let returning = 0;
  visits.forEach((s) => { if (s.size >= 2) returning += 1; });
  return { members: phones.size, returning, rewards };
}
