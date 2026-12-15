import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import LoyaltyCartStrip from '../MemberBadge';
import { CashbackBillLines } from '../CashbackBillLines';
import OrderConfirmationModal from '@/components/ui/OrderConfirmationModal';
import { createLoyaltyBackend } from '../loyaltyData';
import { normalizeLoyaltySettings } from '../loyaltyLogic';
import { aggregatePayments } from '@/components/manager/reports/reportAggregation';

vi.mock('../useClub', () => ({ useClub: () => ({ backend: { lookup: async () => null }, settings: {}, demo: false, ready: true }), businessIdOf: () => 'b' }));
vi.mock('@/lib/i18n/tr', () => ({ tr: (s) => s, uiDir: () => 'rtl', uiLocale: () => 'he-IL', trJsx: (s) => s }));

const settings = { ...normalizeLoyaltySettings({ cashback: { enabled: true, percent: 5 } }), saved: true };
const noa = { id: 'm1', phone: '0541234567', name: 'נועה כהן', points: 7, cashback: 18.5, freeCredits: 0 };
const clubOf = () => ({ backend: { lookup: vi.fn().mockResolvedValue(noa) }, settings, demo: false, ready: true });

describe('POS strip: automatic cashback with cashier undo', () => {
  it('applies the whole balance automatically (capped at the order total), reports it, and can be removed / re-applied', async () => {
    const onChange = vi.fn();
    render(<LoyaltyCartStrip customer={{ phone: '0541234567' }} orderTotal={12} club={clubOf()} onCashbackChange={onChange} />);
    await waitFor(() => expect(screen.getByTestId('cashback-used')).toBeTruthy());
    expect(screen.getByTestId('cashback-used').textContent).toContain('12'); // balance 18.5 capped at the 12 total
    expect(onChange).toHaveBeenLastCalledWith(12);
    fireEvent.click(screen.getByTestId('cashback-undo'));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(0));
    expect(screen.queryByTestId('cashback-used')).toBeNull();
    fireEvent.click(screen.getByTestId('cashback-reapply'));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(12));
  });
  it('uses the full balance when the order is bigger, never negative, and nothing on a zero total', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<LoyaltyCartStrip customer={{ phone: '0541234567' }} orderTotal={60} club={clubOf()} onCashbackChange={onChange} />);
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(18.5));
    rerender(<LoyaltyCartStrip customer={{ phone: '0541234567' }} orderTotal={0} club={clubOf()} onCashbackChange={onChange} />);
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(0));
  });
});

describe('bill lines: full total → קאשבק שמומש → net paid', () => {
  it('shows the three lines with the FULL total unchanged', () => {
    render(<CashbackBillLines gross={60} cashback={5} paymentMethod="credit_card" />);
    expect(screen.getByTestId('bill-gross').textContent).toContain('60');
    expect(screen.getByTestId('bill-cashback').textContent).toContain('5');
    expect(screen.getByTestId('bill-net').textContent).toContain('55');
  });
  it('renders nothing without cashback, and nothing for voucher / OTH (even if a number is passed)', () => {
    const { container, rerender } = render(<CashbackBillLines gross={60} cashback={0} />);
    expect(container.firstChild).toBeNull();
    rerender(<CashbackBillLines gross={60} cashback={5} paymentMethod="gift_card" />);
    expect(container.firstChild).toBeNull();
    rerender(<CashbackBillLines gross={60} cashback={5} paymentMethod="oth" />);
    expect(container.firstChild).toBeNull();
  });
});

describe('confirmation (digital receipt)', () => {
  const show = (extra) => render(<OrderConfirmationModal isOpen orderDetails={{ orderNumber: 7, total: 60, isPaid: true, paymentMethod: 'cash', cashbackRedeemed: 5, ...extra }} onStartNewOrder={() => {}} />);
  it('cash: full 60 → cashback 5 → net paid 55', () => {
    show();
    expect(screen.getByTestId('bill-gross').textContent).toContain('60');
    expect(screen.getByTestId('bill-cashback').textContent).toContain('5');
    expect(screen.getAllByText(/55/).length).toBeGreaterThan(0); // the big net-paid row (the lines component does not repeat it here)
  });
  it('voucher: no cashback line, the full total', () => {
    show({ paymentMethod: 'gift_card' });
    expect(screen.queryByTestId('cashback-bill')).toBeNull();
  });
  it('refund receipt labels the amount נטו לזיכוי (not סכום לזיכוי)', () => {
    show({ isRefund: true, refundAmount: 55, refundGross: 60, cashbackRestored: 5, cashbackRedeemed: 0 });
    expect(screen.getByText('זיכוי בוצע!')).toBeInTheDocument();
    expect(screen.getByText('נטו לזיכוי')).toBeInTheDocument();
    expect(screen.queryByText('סכום לזיכוי')).toBeNull();
    expect(screen.getAllByText(/55/).length).toBeGreaterThan(0);
  });
  it('replaces the yellow punch-card box with the compact member chip when there is a customer', () => {
    show({
      customerName: 'מיכל אברהם',
      customerPhone: '0525550188',
      loyaltyCoffeeCount: 0,
      cashbackBalance: 12.4,
      isRefund: true,
      refundAmount: 204.8,
      refundGross: 211,
      cashbackRestored: 6.2,
      cashbackRedeemed: 0,
    });
    expect(screen.queryByText('הכרטיסייה מתקדמת!')).toBeNull();
    expect(screen.queryByText(/לקפה מתנה/)).toBeNull();
    expect(screen.getByTestId('member-badge')).toBeTruthy();
    expect(screen.getByTestId('member-name').textContent).toContain('מיכל');
    expect(screen.getByTestId('punch-counter').textContent).toBe('0/9');
    expect(screen.getByTestId('cashback-balance').textContent).toContain('12.4');
    expect(screen.queryByRole('button', { name: 'הזמנה חדשה' })).toBeNull();
    expect(screen.queryByText('הזמנה חדשה')).toBeNull();
    expect(screen.getByText(/חוזרים למסך הראשי/)).toBeInTheDocument();
  });
  it('hides the chip when there is no real customer, and still has no yellow box', () => {
    show({ customerName: 'אורח', loyaltyCoffeeCount: 3, cashbackBalance: 5 });
    expect(screen.queryByTestId('member-badge')).toBeNull();
    expect(screen.queryByText('הכרטיסייה מתקדמת!')).toBeNull();
  });
});

describe('demo backend mirrors the ledger (offline-capable device ledger)', () => {
  beforeEach(() => {
    const mem = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() });
  });
  const be = () => createLoyaltyBackend({ demo: true, user: { business_id: 'b' } });
  const base = { phone: '0541234567', settings };

  it('redeem is separate: net = total - redeemed, earn on the net; replays are no-ops', async () => {
    const r = await be().applyCashback({ ...base, orderId: 'o1', total: 60, redeem: 5, paymentMethod: 'cash' });
    expect(r).toMatchObject({ success: true, redeemed: 5, earned: 2.75, gross_total: 60, net_paid: 55, balance: 16.25 });
    const again = await be().applyCashback({ ...base, orderId: 'o1', total: 60, redeem: 5, paymentMethod: 'cash' });
    expect(again.redeemed).toBe(0); expect(again.earned).toBe(0); expect(again.balance).toBe(16.25);
  });
  it('voucher: no earn, no redeem; OTH: no redeem', async () => {
    const v = await be().applyCashback({ ...base, orderId: 'o2', total: 50, redeem: 5, paymentMethod: 'gift_card' });
    expect(v.success).toBe(false);
    const v2 = await be().applyCashback({ ...base, orderId: 'o3', total: 50, paymentMethod: 'gift_card' });
    expect(v2).toMatchObject({ success: true, earned: 0, earn_skipped: 'method_not_eligible', balance: 18.5 });
    expect((await be().applyCashback({ ...base, orderId: 'o4', total: 50, redeem: 5, paymentMethod: 'oth' })).success).toBe(false);
  });
  it('post-paid / offline-later earn: the same call once the order exists earns exactly once', async () => {
    const a = await be().applyCashback({ ...base, orderId: 'later-1', total: 84, paymentMethod: 'credit_card' });
    expect(a.earned).toBe(4.2);
    expect((await be().applyCashback({ ...base, orderId: 'later-1', total: 84, paymentMethod: 'credit_card' })).earned).toBe(0);
  });
  it('full refund reverses the earn and restores the redeem; the same refund key never reverses twice', async () => {
    await be().applyCashback({ ...base, orderId: 'o5', total: 60, redeem: 5, paymentMethod: 'cash' }); // balance 16.25
    const r = await be().reverseCashback({ orderId: 'o5', refundAmount: 60, refundKey: 'k1' });
    expect(r).toMatchObject({ success: true, reversed_earn: 2.75, restored_redeem: 5 });
    expect(r.balance).toBe(18.5);
    const dup = await be().reverseCashback({ orderId: 'o5', refundAmount: 60, refundKey: 'k1' });
    expect(dup).toMatchObject({ existing: true, reversed_earn: 0, restored_redeem: 0 });
    const more = await be().reverseCashback({ orderId: 'o5', refundAmount: 10, refundKey: 'k2' }); // already fully refunded → nothing left to reverse
    expect(more.reversed_earn).toBe(0); expect(more.restored_redeem).toBe(0);
  });
  it('partial refund is proportional', async () => {
    await be().applyCashback({ ...base, orderId: 'o6', total: 100, paymentMethod: 'cash' }); // earn 5
    expect((await be().reverseCashback({ orderId: 'o6', refundAmount: 40, refundKey: 'a' })).reversed_earn).toBe(2);
    expect((await be().reverseCashback({ orderId: 'o6', refundAmount: 20, refundKey: 'b' })).reversed_earn).toBe(1);
  });
  it('earn reversal is capped so the balance never goes negative', async () => {
    const b = be();
    await b.applyCashback({ ...base, orderId: 'oa', total: 100, paymentMethod: 'cash' });
    const mid = await b.applyCashback({ ...base, orderId: 'ob', total: 60, redeem: 23.5, paymentMethod: 'cash' });
    expect(mid.balance).toBe(1.82);
    const r = await b.reverseCashback({ orderId: 'oa', refundAmount: 100, refundKey: 'cap' });
    expect(r.reversed_earn).toBe(1.82);
    expect(r.earn_capped).toBe(true);
    expect(r.balance).toBe(0);
  });
});

describe('reports: cashback is its own amount, revenue stays gross', () => {
  it('revenue = gross totals; cashback shown separately; net collected = received - cashback; still reconciles', () => {
    const orders = [
      { total_amount: 60, payment_method: 'cash', is_paid: true, cashback_redeemed: 5 },
      { total_amount: 40, payment_method: 'credit_card', is_paid: true },
      { total_amount: 50, payment_method: 'gift_card', is_paid: true, cashback_redeemed: 3 }, // never counted for voucher? (DB forbids it; report still caps at total)
    ];
    const agg = aggregatePayments(orders);
    expect(agg.revenue).toBe(150);
    expect(agg.received).toBe(150);
    expect(agg.isReconciled).toBe(true);
    expect(agg.cashback.amount).toBe(8);
    expect(agg.receivedNet).toBe(142);
  });
  it('no cashback → zero, and OTH / cancelled orders never count', () => {
    const agg = aggregatePayments([
      { total_amount: 30, payment_method: 'cash', is_paid: true },
      { total_amount: 30, payment_method: 'oth', is_paid: true, cashback_redeemed: 5 },
      { total_amount: 30, payment_method: 'cash', is_paid: true, order_status: 'cancelled', cashback_redeemed: 5 },
    ]);
    expect(agg.cashback).toEqual({ amount: 0, count: 0 }); expect(agg.receivedNet).toBe(30);
  });
});
