import { describe, it, expect } from 'vitest';
import {
  HOT_DRINKS, LOYALTY_DEFAULTS, applyPunchPurchase, birthdayWindow, cashbackEarned, cashbackRedeem, clubActive, computeOverview,
  isIncludedItem, isMemberPhone, normalizeLoyaltySettings, normalizePhone, punchProgress, redeemPunch, samePhone,
  cashbackMethodOk, isOthMethod, isVoucherMethod, planCashbackSettlement,
  autoRedeemAmount, billBreakdown, planCashbackReversal, refundKey, reversalShares, queueAdd, queueDue, queueDone,
  netRefundOf, cappedEarnReversal,
} from '../loyaltyLogic';

// 12:00 Jerusalem on a given date
const jlm = (y, m, d, h = 12) => Date.UTC(y, m - 1, d, h - 2);

describe('settings', () => {
  it('defaults = 9+1 on hot drinks, cashback off, automations off', () => {
    const s = normalizeLoyaltySettings(null);
    expect(s.punch).toEqual({ enabled: true, category: HOT_DRINKS, paid: 9 });
    expect(s.cashback.enabled).toBe(false);
    expect(s.cashback.percent).toBe(5);
    expect(s.joinGift.enabled).toBe(false);
    expect(s.birthday.daysBefore).toBe(3);
    expect(LOYALTY_DEFAULTS.punch.paid).toBe(9);
  });
  it('clamps bad values', () => {
    const s = normalizeLoyaltySettings({ punch: { paid: 99 }, cashback: { enabled: 1, percent: 80 }, birthday: { daysBefore: -4, itemId: 7 } });
    expect(s.punch.paid).toBe(30);
    expect(s.cashback).toEqual({ enabled: true, percent: 50 });
    expect(s.birthday.daysBefore).toBe(0);
    expect(s.birthday.itemId).toBe('7');
  });
  it('club active when any part is on', () => {
    expect(clubActive(normalizeLoyaltySettings({ punch: { enabled: false } }))).toBe(false);
    expect(clubActive(normalizeLoyaltySettings({ punch: { enabled: false }, cashback: { enabled: true } }))).toBe(true);
  });

  it('missing settings = club on (POS strip default)', () => {
    expect(clubActive(normalizeLoyaltySettings(null))).toBe(true);
    expect(clubActive(normalizeLoyaltySettings({}))).toBe(true);
    expect(clubActive(normalizeLoyaltySettings({ punch: {} }))).toBe(true);
  });
  it('explicit all-off still disables the club (and the POS strip)', () => {
    expect(clubActive(normalizeLoyaltySettings({ punch: { enabled: false }, cashback: { enabled: false } }))).toBe(false);
    expect(clubActive(normalizeLoyaltySettings({ punch: { enabled: false }, cashback: { enabled: true } }))).toBe(true);
  });

});

describe('phones', () => {
  it('normalizes like lib/loyalty', () => {
    expect(normalizePhone('+972-54-123-4567')).toBe('0541234567');
    expect(isMemberPhone('054 123 4567')).toBe(true);
    expect(isMemberPhone('03-1234567')).toBe(false);
    expect(samePhone('972541234567', '054-1234567')).toBe(true);
    expect(samePhone('', '')).toBe(false);
  });
});

describe('punch card (existing 9+1 rule)', () => {
  it('7 punches = 7/9, not ready', () => {
    expect(punchProgress(7)).toEqual({ paid: 9, filled: 7, ready: false, remaining: 2 });
  });
  it('9 punches = 10th circle ready', () => {
    expect(punchProgress(9).ready).toBe(true);
    expect(punchProgress(9).filled).toBe(9);
  });
  it('cycles on the stored running balance (points % 10)', () => {
    expect(punchProgress(10).filled).toBe(0);
    expect(punchProgress(27).filled).toBe(7);
    expect(punchProgress(39).ready).toBe(true);
  });
  it('old stored credits also make it ready', () => {
    expect(punchProgress(3, { freeCredits: 1 }).ready).toBe(true);
  });
  it('purchase walk matches the POS: the drink landing on slot 10 is free', () => {
    expect(applyPunchPurchase(7, 2)).toEqual({ points: 9, free: 0 });
    expect(applyPunchPurchase(8, 2)).toEqual({ points: 10, free: 1 });
    expect(applyPunchPurchase(0, 20)).toEqual({ points: 20, free: 2 });
  });
  it('custom count (e.g. 5+1)', () => {
    expect(punchProgress(5, { paid: 5 }).ready).toBe(true);
    expect(applyPunchPurchase(0, 6, { paid: 5 }).free).toBe(1);
  });
  it('redeem only when ready, then the card restarts', () => {
    expect(redeemPunch(7)).toEqual({ ok: false, reason: 'not_ready', points: 7 });
    const r = redeemPunch(9);
    expect(r).toEqual({ ok: true, points: 10 });
    expect(punchProgress(r.points).filled).toBe(0);
  });
  it('included items: hot-drink flag or a menu category', () => {
    expect(isIncludedItem({ is_hot_drink: true })).toBe(true);
    expect(isIncludedItem({ is_hot_drink: false, category: 'מאפים' })).toBe(false);
    expect(isIncludedItem({ category: 'מאפים' }, 'מאפים')).toBe(true);
  });
});

describe('cashback', () => {
  it('5% of 84 = 4.20', () => { expect(cashbackEarned(84, 5)).toBe(4.2); });
  it('earns only on the paid part', () => { expect(cashbackEarned(100, 5, { redeemed: 20 })).toBe(4); });
  it('never negative, floors to agorot', () => {
    expect(cashbackEarned(-5, 5)).toBe(0);
    expect(cashbackEarned(33.33, 3)).toBe(0.99);
  });
  it('redeem caps at balance and order total', () => {
    expect(cashbackRedeem(18.5, 62)).toEqual({ amount: 18.5, balance: 0, total: 43.5 });
    expect(cashbackRedeem(50, 12)).toEqual({ amount: 12, balance: 38, total: 0 });
    expect(cashbackRedeem(50, 40, 10)).toEqual({ amount: 10, balance: 40, total: 30 });
    expect(cashbackRedeem(0, 40).amount).toBe(0);
  });
});

describe('birthday window', () => {
  it('3 days before = SMS day', () => {
    const w = birthdayWindow('1990-12-08', jlm(2026, 12, 5), 3);
    expect(w).toEqual({ valid: true, daysUntil: 3, inWindow: true, smsDue: true });
  });
  it('today counts, after it rolls to next year', () => {
    expect(birthdayWindow('12-05', jlm(2026, 12, 5), 3).daysUntil).toBe(0);
    expect(birthdayWindow('12-04', jlm(2026, 12, 5), 3).daysUntil).toBe(364);
  });
  it('outside window', () => {
    const w = birthdayWindow('2000-01-20', jlm(2026, 12, 5), 3);
    expect(w.inWindow).toBe(false);
    expect(w.smsDue).toBe(false);
  });
  it('uses the Jerusalem day (23:30 local is still the same day)', () => {
    const lateNight = Date.UTC(2026, 11, 4, 21, 30); // 23:30 Jerusalem on Dec 4
    expect(birthdayWindow('12-07', lateNight, 3).smsDue).toBe(true);
  });
  it('Feb 29 → Feb 28 in non-leap years', () => {
    expect(birthdayWindow('2000-02-29', jlm(2027, 2, 25), 3).daysUntil).toBe(3);
  });
  it('invalid birthday', () => { expect(birthdayWindow('soon').valid).toBe(false); });
});

describe('overview from real rows', () => {
  const now = jlm(2026, 12, 5);
  it('counts members, returning this month, rewards', () => {
    const cards = [{ id: 'a', customer_phone: '0541111111' }, { id: 'b', customer_phone: '0542222222' }, { id: 'c', customer_phone: '972541111111' }];
    const txs = [
      { card_id: 'a', order_id: 'o1', transaction_type: 'purchase', points_redeemed: 0, created_at: '2026-12-01T08:00:00Z' },
      { card_id: 'a', order_id: 'o2', transaction_type: 'purchase', points_redeemed: 1, created_at: '2026-12-03T08:00:00Z' },
      { card_id: 'b', order_id: 'o3', transaction_type: 'purchase', points_redeemed: 0, created_at: '2026-12-02T08:00:00Z' },
      { card_id: 'b', order_id: 'o4', transaction_type: 'purchase', points_redeemed: 0, created_at: '2026-11-20T08:00:00Z' },
      { card_id: 'b', order_id: 'o5', transaction_type: 'birthday_gift', created_at: '2026-12-02T08:00:00Z' },
    ];
    expect(computeOverview({ cards, txs, now })).toEqual({ members: 2, returning: 1, rewards: 2 });
  });
  it('empty data = zeros (never invented)', () => {
    expect(computeOverview({ now })).toEqual({ members: 0, returning: 0, rewards: 0 });
  });
});

describe('cashback ledger guards (voucher / OTH / zero) — frontend side, mirrored by the DB', () => {
  const on = normalizeLoyaltySettings({ cashback: { enabled: true, percent: 5 } });
  const order = (o = {}) => ({ orderId: 'o1', phone: '054-123-4567', isPaid: true, isRefund: false, isEdit: false, paymentMethod: 'credit_card', total: 84, ...o });

  it('voucher (שובר = gift_card and aliases) never earns, whatever the amount', () => {
    for (const m of ['gift_card', 'GIFT_CARD', ' gift ', 'giftcard', 'voucher', 'coupon', 'שובר', 'שוברים']) {
      expect(isVoucherMethod(m)).toBe(true);
      expect(cashbackMethodOk(m)).toBe(false);
      expect(cashbackEarned(228, 5, { paymentMethod: m })).toBe(0);
      expect(planCashbackSettlement({ order: order({ paymentMethod: m }), settings: on })).toEqual({ call: false, reason: 'method_not_eligible' });
    }
  });
  it('OTH (on the house) never earns even though total_amount keeps the value (real data: oth total up to 228, paid_amount 0)', () => {
    for (const m of ['oth', 'OTH', 'on_the_house', 'על חשבון הבית']) {
      expect(isOthMethod(m)).toBe(true);
      expect(cashbackEarned(228, 5, { paymentMethod: m })).toBe(0);
      expect(planCashbackSettlement({ order: order({ paymentMethod: m, total: 228 }), settings: on }).call).toBe(false);
    }
  });
  it('voucher (שובר) and OTH can NEVER redeem cashback — same rule as earning (Ran, steering message)', () => {
    for (const m of ['oth', 'OTH', 'on_the_house', 'gift_card', 'GIFT_CARD', 'voucher', 'coupon', 'שובר']) {
      expect(planCashbackSettlement({ order: order({ paymentMethod: m }), staged: 5, settings: on })).toEqual({ call: false, reason: 'method_not_eligible' });
      expect(autoRedeemAmount({ balance: 20, orderTotal: 60, paymentMethod: m })).toBe(0);
      expect(billBreakdown({ gross: 60, cashback: 5, paymentMethod: m })).toMatchObject({ cashback: 0, net: 60, hasCashback: false });
    }
    // …also when cashback earning is switched off: a voucher order never settles a redeem
    const off = normalizeLoyaltySettings({ cashback: { enabled: false } });
    expect(planCashbackSettlement({ order: order({ paymentMethod: 'gift_card' }), staged: 5, settings: off }).call).toBe(false);
  });
  it('real payment methods still earn (cash, credit card, bit)', () => {
    for (const m of ['cash', 'credit_card', 'bit']) expect(cashbackEarned(84, 5, { paymentMethod: m })).toBe(4.2);
  });
  it('zero / negative / fully-redeemed amounts never earn', () => {
    expect(cashbackEarned(0, 5, { paymentMethod: 'cash' })).toBe(0);
    expect(cashbackEarned(-10, 5, { paymentMethod: 'cash' })).toBe(0);
    expect(cashbackEarned(20, 5, { paymentMethod: 'cash', redeemed: 20 })).toBe(0);
    expect(planCashbackSettlement({ order: order({ total: 0 }), settings: on })).toEqual({ call: false, reason: 'zero_amount' });
    expect(planCashbackSettlement({ order: order({ total: -3 }), settings: on }).call).toBe(false);
  });
  it('mixed payment: only the non-voucher part earns', () => {
    expect(cashbackEarned(100, 5, { paymentMethod: 'cash', voucherPart: 40 })).toBe(3);
    expect(cashbackEarned(100, 5, { paymentMethod: 'cash', voucherPart: 100 })).toBe(0);
    expect(cashbackEarned(100, 5, { paymentMethod: 'cash', voucherPart: 150 })).toBe(0);
  });
  it('the ledger is only called for a paid, new, non-refund order with a member phone', () => {
    const ok = planCashbackSettlement({ order: order(), settings: on });
    expect(ok).toEqual({ call: true, params: { orderId: 'o1', phone: '0541234567', redeem: 0, voucherPart: 0 } });
    expect(planCashbackSettlement({ order: order({ orderId: null }), settings: on }).reason).toBe('no_order');
    expect(planCashbackSettlement({ order: order({ phone: 'GUEST_123' }), settings: on }).reason).toBe('no_member_phone');
    expect(planCashbackSettlement({ order: order({ isPaid: false }), settings: on }).reason).toBe('not_paid');
    expect(planCashbackSettlement({ order: order({ isRefund: true }), settings: on }).reason).toBe('refund');
    expect(planCashbackSettlement({ order: order({ isEdit: true }), settings: on }).reason).toBe('edit_mode');
  });
  it('cashback switched off => no earn call, but a staged redeem still settles', () => {
    const off = normalizeLoyaltySettings({ cashback: { enabled: false } });
    expect(planCashbackSettlement({ order: order(), settings: off }).reason).toBe('cashback_off');
    expect(planCashbackSettlement({ order: order(), staged: 4, settings: off }).params.redeem).toBe(4);
  });
});

describe('v2: auto-redeem, separate bill line, refunds, offline queue, post-paid', () => {
  const on = normalizeLoyaltySettings({ cashback: { enabled: true, percent: 5 } });
  const order = (o = {}) => ({ orderId: 'o1', phone: '054-123-4567', isPaid: true, isRefund: false, isEdit: false, paymentMethod: 'credit_card', total: 60, ...o });

  it('auto-redeem: the whole balance, capped at the order total, never below 0, nothing when declined', () => {
    expect(autoRedeemAmount({ balance: 18.5, orderTotal: 60 })).toBe(18.5);
    expect(autoRedeemAmount({ balance: 100, orderTotal: 60 })).toBe(60);
    expect(autoRedeemAmount({ balance: 0, orderTotal: 60 })).toBe(0);
    expect(autoRedeemAmount({ balance: -4, orderTotal: 60 })).toBe(0);
    expect(autoRedeemAmount({ balance: 10, orderTotal: 0 })).toBe(0);
    expect(autoRedeemAmount({ balance: 10, orderTotal: 60, declined: true })).toBe(0);
    expect(autoRedeemAmount({ balance: 10, orderTotal: 60, paymentMethod: 'cash' })).toBe(10);
  });
  it('separate line: total_amount stays FULL; bill = full total → cashback → net', () => {
    expect(billBreakdown({ gross: 60, cashback: 5 })).toEqual({ gross: 60, cashback: 5, net: 55, hasCashback: true });
    expect(billBreakdown({ gross: 60, cashback: 0 }).hasCashback).toBe(false);
    expect(billBreakdown({ gross: 60, cashback: 999 })).toMatchObject({ cashback: 60, net: 0 });
    const plan = planCashbackSettlement({ order: order({ total: 60 }), staged: 5, settings: on });
    // the plan never carries a reduced total: only the redeem amount, as its own parameter
    expect(plan).toEqual({ call: true, params: { orderId: 'o1', phone: '0541234567', redeem: 5, voucherPart: 0 } });
    expect(JSON.stringify(plan)).not.toContain('55');
  });
  it('a redeem is capped at the total; a fully-redeemed order earns nothing (earn is on net)', () => {
    const p = planCashbackSettlement({ order: order({ total: 12 }), staged: 50, settings: on });
    expect(p.params.redeem).toBe(12);
    const off = normalizeLoyaltySettings({ cashback: { enabled: true, percent: 5 } });
    expect(cashbackEarned(60, off.cashback.percent, { redeemed: 5, paymentMethod: 'cash' })).toBe(2.75);
    expect(cashbackEarned(12, off.cashback.percent, { redeemed: 12, paymentMethod: 'cash' })).toBe(0);
  });
  it('voucher: no earn on the voucher itself (already sold at a discount / with a commission)', () => {
    expect(cashbackEarned(100, 5, { paymentMethod: 'gift_card' })).toBe(0);
    expect(planCashbackSettlement({ order: order({ paymentMethod: 'gift_card' }), settings: on }).call).toBe(false);
  });
  it('post-paid: nothing while unpaid; the same call is planned once the payment is recorded (paid=true)', () => {
    expect(planCashbackSettlement({ order: order({ isPaid: false }), settings: on }).reason).toBe('not_paid');
    expect(planCashbackSettlement({ order: order({ isPaid: true }), settings: on }).call).toBe(true);
  });
  it('offline-later: the queue keeps one call per local order ref and releases it only when the order has a server id', () => {
    let q = queueAdd([], { ref: 'local-1', params: { phone: '0541234567', redeem: 0 } });
    q = queueAdd(q, { ref: 'local-1', params: { phone: '0541234567', redeem: 0 } }); // no double entry
    expect(q).toHaveLength(1);
    expect(queueDue(q, () => null)).toHaveLength(0); // not synced yet
    const due = queueDue(q, (ref) => (ref === 'local-1' ? 'srv-9' : null));
    expect(due).toHaveLength(1); expect(due[0].id).toBe('srv-9');
    expect(queueDone(q, 'local-1')).toEqual([]);
  });
  it('refund: full refund plans a reversal of everything; the key is stable per change (no double reversal on retry)', () => {
    const a = planCashbackReversal({ orderId: 'o1', totalBefore: 60, totalAfter: 0 });
    expect(a).toEqual({ call: true, params: { orderId: 'o1', refundAmount: 60, refundKey: 'refund:o1:60>0' } });
    expect(planCashbackReversal({ orderId: 'o1', totalBefore: 60, totalAfter: 0 }).params.refundKey).toBe(a.params.refundKey);
    expect(refundKey('o1', 60, 30)).not.toBe(refundKey('o1', 30, 0));
    expect(planCashbackReversal({ orderId: 'o1', totalBefore: 60, totalAfter: 60 }).reason).toBe('no_refund');
    expect(planCashbackReversal({ orderId: 'o1', totalBefore: 60, totalAfter: 0, isPaid: false }).reason).toBe('not_paid');
  });
  it('refund shares: partial is proportional, cumulative, rounding-safe, capped at the original (mirror of the DB)', () => {
    // order 100, earn 5.00: refund 40 → 2.00, +20 → 1.00 more, +100 → the remaining 2.00 only, +50 → 0
    let done = { earn: 0, redeem: 0 }; let before = 0; const out = [];
    for (const r of [40, 20, 100, 50]) {
      const sh = reversalShares({ earn: 5, redeem: 0, gross: 100, refundedBefore: before, refund: r, reversedBefore: done });
      out.push(sh.earn); done = { earn: done.earn + sh.earn, redeem: 0 }; before = sh.cumulative;
    }
    expect(out).toEqual([2, 1, 2, 0]);
    expect(done.earn).toBe(5); // never above the original
    // a redeem is restored proportionally with its own share
    expect(reversalShares({ earn: 2.75, redeem: 5, gross: 60, refundedBefore: 0, refund: 30 })).toMatchObject({ earn: 1.38, redeem: 2.5 });
    // full refund restores everything
    expect(reversalShares({ earn: 2.75, redeem: 5, gross: 60, refundedBefore: 0, refund: 60 })).toMatchObject({ earn: 2.75, redeem: 5 });
  });
  it('refund to the customer is the NET paid (gross minus cashback), partials stay proportional on the net', () => {
    // 60 gross, 5 redeemed, net 55: a full refund returns 55, not 60, and restores 5
    expect(netRefundOf({ grossBefore: 60, grossAfter: 0, redeemed: 5 })).toMatchObject({ grossRefund: 60, toCustomer: 55, restored: 5, netAfter: 0 });
    // 100 gross, 5 redeemed, net 95: refund 40 of the items → 38 to the customer, 2 cashback restored
    expect(netRefundOf({ grossBefore: 100, grossAfter: 60, redeemed: 5 })).toMatchObject({ grossRefund: 40, toCustomer: 38, restored: 2, netAfter: 57 });
    // no cashback: net refund = gross refund
    expect(netRefundOf({ grossBefore: 80, grossAfter: 30, redeemed: 0 })).toMatchObject({ toCustomer: 50, restored: 0 });
  });
  it('earn reversal is capped at the balance after restoring the redeem (never negative)', () => {
    expect(cappedEarnReversal({ earnShare: 5, redeemShare: 0, balance: 2.75 })).toBe(2.75);
    expect(cappedEarnReversal({ earnShare: 5, redeemShare: 5, balance: 0 })).toBe(5); // restore first, then reverse
    expect(cappedEarnReversal({ earnShare: 5, redeemShare: 0, balance: 0 })).toBe(0);
    expect(cappedEarnReversal({ earnShare: 2.75, redeemShare: 5, balance: 2.79 })).toBe(2.75);
  });

});
