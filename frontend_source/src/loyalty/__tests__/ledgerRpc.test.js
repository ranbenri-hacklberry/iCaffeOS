import { describe, it, expect, vi } from 'vitest';
import { createLoyaltyBackend } from '../loyaltyData';

// Real backend -> the loyalty_cashback_apply RPC contract (the order id, the normalised phone and the redeem go to the DB;
// the DB, not the client, decides method/amount/duplicate rules — see ledgerDb.test.js).
const fake = (data, error = null) => ({ rpc: vi.fn(async () => ({ data, error })), from: vi.fn() });

describe('real backend → ledger RPC', () => {
  it('applyCashback sends order id + normalised phone + redeem to loyalty_cashback_apply', async () => {
    const client = fake({ success: true, earned: 4.2, balance: 4.2 });
    const be = createLoyaltyBackend({ user: { business_id: 'b1' }, demo: false, client, remote: {} });
    const r = await be.applyCashback({ orderId: 'o-1', phone: '054-123-4567', redeem: 3, voucherPart: 0 });
    expect(client.rpc).toHaveBeenCalledWith('loyalty_cashback_apply', { p_order_id: 'o-1', p_phone: '0541234567', p_redeem: 3, p_voucher_part: 0 });
    expect(r.success).toBe(true);
  });
  it('a DB refusal (voucher/OTH/duplicate/…) is surfaced, never swallowed as success', async () => {
    const be = createLoyaltyBackend({ user: { business_id: 'b1' }, demo: false, client: fake({ success: true, earned: 0, earn_skipped: 'method_not_eligible' }), remote: {} });
    const r = await be.applyCashback({ orderId: 'o-2', phone: '0541234567' });
    expect(r.earned).toBe(0); expect(r.earn_skipped).toBe('method_not_eligible');
    const bad = createLoyaltyBackend({ user: { business_id: 'b1' }, demo: false, client: fake(null, { message: 'permission denied' }), remote: {} });
    expect(await bad.applyCashback({ orderId: 'o-3', phone: '0541234567' })).toEqual({ success: false, error: 'permission denied' });
  });
  it('the redeem goes to the DB with the apply call (no client-side balance write); the DB refuses voucher/OTH redeems', async () => {
    const client = fake({ success: false, error: 'redeem_not_allowed_on_voucher' });
    const be = createLoyaltyBackend({ user: { business_id: 'b1' }, demo: false, client, remote: {} });
    const r = await be.applyCashback({ orderId: 'o-4', phone: '0541234567', redeem: 5 });
    expect(client.rpc).toHaveBeenCalledWith('loyalty_cashback_apply', { p_order_id: 'o-4', p_phone: '0541234567', p_redeem: 5, p_voucher_part: 0 });
    expect(r.success).toBe(false); expect(r.error).toBe('redeem_not_allowed_on_voucher');
    expect(be.redeemCashback).toBeUndefined(); // the old tap-to-redeem API is gone (auto-redeem instead)
  });
  it('a refund sends order + amount + idempotency key to loyalty_cashback_reverse', async () => {
    const client = fake({ success: true, reversed_earn: 2.75, restored_redeem: 5 });
    const be = createLoyaltyBackend({ user: { business_id: 'b1' }, demo: false, client, remote: {} });
    const r = await be.reverseCashback({ orderId: 'o-5', refundAmount: 60, refundKey: 'refund:o-5:60>0' });
    expect(client.rpc).toHaveBeenCalledWith('loyalty_cashback_reverse', { p_order_id: 'o-5', p_refund_amount: 60, p_refund_key: 'refund:o-5:60>0' });
    expect(r).toMatchObject({ success: true, reversed_earn: 2.75, restored_redeem: 5 });
  });
});
