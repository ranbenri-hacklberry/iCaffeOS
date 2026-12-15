/**
 * The customer's bill breakdown with club cashback, ONE component for every place a bill/check is shown:
 *   full item prices (the caller's own list) → FULL total → "קאשבק שמומש" line (if redeemed) → net amount paid.
 * orders.total_amount is never reduced by cashback; the redeemed amount lives in the ledger (view loyalty_order_cashback).
 *  - <CashbackBillLines gross cashback />      : pure display from numbers (POS cart/payment screen/confirmation/receipt)
 *  - <OrderCashbackLines orderId gross />      : same, reading the ledger for a saved order (history/order details/customer card)
 * Renders nothing when no cashback was redeemed, so existing bills look exactly as before.
 */
import React, { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import { billBreakdown, formatShekel } from './loyaltyLogic';
import { fetchOrderCashback } from './loyaltyData';

export function CashbackBillLines({ gross, cashback = 0, paymentMethod, netLabel, grossLabel, cashbackLabel, showGross = true, showNet = true, className = '', tone = 'light' }) {
  const b = billBreakdown({ gross, cashback, paymentMethod });
  if (!b.hasCashback) return null;
  const dark = tone === 'dark';
  return (
    <div data-testid="cashback-bill" className={`space-y-1 text-sm ${dark ? 'text-slate-200' : 'text-slate-700'} ${className}`} dir="rtl">
      {showGross && (
        <div className="flex items-center justify-between">
          <span className={dark ? 'text-slate-400' : 'text-slate-500'}>{grossLabel || tr('סה״כ מלא')}</span>
          <span data-testid="bill-gross" className="club-num font-semibold">{formatShekel(b.gross)}</span>
        </div>
      )}
      <div className="flex items-center justify-between text-emerald-600">
        <span className="inline-flex items-center gap-1 font-semibold"><Wallet size={13} />{cashbackLabel || tr('קאשבק שמומש')}</span>
        <span data-testid="bill-cashback" dir="ltr" className="club-num font-bold">-{formatShekel(b.cashback)}</span>
      </div>
      {showNet && (
        <div className={`flex items-center justify-between border-t pt-1 ${dark ? 'border-white/10' : 'border-slate-200'}`}>
          <span className="font-bold">{netLabel || tr('נטו ששולם')}</span>
          <span data-testid="bill-net" className="club-num text-base font-black">{formatShekel(b.net)}</span>
        </div>
      )}
    </div>
  );
}

const cache = new Map(); // orderId → summary (a saved order's ledger rows never change except by a refund; short TTL)
export function OrderCashbackLines({ orderId, gross, paymentMethod, netLabel, className = '', client, ttlMs = 30000 }) {
  const [sum, setSum] = useState(() => cache.get(orderId)?.v || null);
  useEffect(() => {
    let alive = true;
    if (!orderId) return undefined;
    const hit = cache.get(orderId);
    if (hit && Date.now() - hit.t < ttlMs) { setSum(hit.v); return undefined; }
    fetchOrderCashback([orderId], client).then((m) => { const v = m[orderId] || null; cache.set(orderId, { t: Date.now(), v }); if (alive) setSum(v); });
    return () => { alive = false; };
  }, [orderId, client, ttlMs]);
  if (!sum || !(sum.redeemedNet > 0)) return null;
  return <CashbackBillLines gross={gross ?? sum.gross} cashback={sum.redeemedNet} paymentMethod={paymentMethod} netLabel={netLabel} className={className} />;
}
export const clearOrderCashbackCache = () => cache.clear();
