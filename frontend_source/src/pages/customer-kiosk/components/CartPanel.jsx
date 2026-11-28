import React from 'react';
import { Trash2, ShoppingBag } from 'lucide-react';
import QtyStepper from './QtyStepper';
import { localName, formatPrice } from '../kioskI18n';
import { cartTotal, cartCount } from '../kioskOrder';

const optionLabel = (o, lang) => (lang === 'en' ? (o._name_en || o.valueName) : lang === 'ar' ? (o._name_ar || o.valueName) : o.valueName);

export const CartLines = ({ lines, lang, t, onQty, onRemove, compact = false }) => (
  <ul className="divide-y divide-slate-100">
    {lines.map((l) => (
      <li key={l.key} className="flex gap-3 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[16px] font-bold leading-snug text-slate-900 break-words">{localName(l.item, lang)}</p>
            <p className="shrink-0 text-[16px] font-extrabold tabular-nums text-slate-900">{formatPrice(l.unitPrice * l.quantity)}</p>
          </div>
          {l.selectedOptions.length > 0 && (
            <p className="mt-0.5 text-[14px] font-medium leading-snug text-slate-500">
              {l.selectedOptions.map((o) => optionLabel(o, lang)).join(' · ')}
            </p>
          )}
          {!compact && (
            <div className="mt-2 flex items-center justify-between">
              <QtyStepper size="sm" value={l.quantity} onChange={(q) => onQty(l.key, q)} label={t('qty')} />
              <button type="button" onClick={() => onRemove(l.key)} aria-label={t('remove')}
                className="flex h-10 items-center gap-1.5 rounded-xl px-3 text-[14px] font-bold text-slate-500 active:bg-slate-100">
                <Trash2 size={16} /> {t('remove')}
              </button>
            </div>
          )}
          {compact && <p className="mt-0.5 text-[14px] font-bold text-slate-500">× {l.quantity}</p>}
        </div>
      </li>
    ))}
  </ul>
);

/** Side cart (landscape). */
const CartPanel = ({ lines, lang, t, onQty, onRemove, onReview, orderType }) => {
  const total = cartTotal(lines);
  const count = cartCount(lines);
  return (
    <aside className="flex h-full w-[340px] shrink-0 flex-col border-s border-slate-200 bg-white">
      <div className="flex items-center justify-between px-5 pb-2 pt-5">
        <h2 className="text-[20px] font-extrabold text-slate-900">{t('myOrder')}</h2>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-[13px] font-bold text-slate-600">{t(orderType === 'takeaway' ? 'takeaway' : 'dineIn')}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        {lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-slate-400">
            <ShoppingBag size={40} strokeWidth={1.6} />
            <p className="max-w-[220px] text-[15px] font-medium">{t('emptyCart')}</p>
          </div>
        ) : (
          <CartLines lines={lines} lang={lang} t={t} onQty={onQty} onRemove={onRemove} />
        )}
      </div>
      <div className="border-t border-slate-100 p-5">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[16px] font-bold text-slate-600">{t('total')}{count ? ` · ${count === 1 ? t('oneItem') : t('items', { n: count })}` : ''}</span>
          <span className="text-[22px] font-extrabold tabular-nums text-slate-900">{formatPrice(total)}</span>
        </div>
        <button type="button" disabled={!lines.length} onClick={onReview} data-testid="kiosk-review"
          className="h-14 w-full rounded-2xl bg-slate-900 text-[17px] font-extrabold text-white transition-colors active:bg-black disabled:bg-slate-200 disabled:text-slate-400">
          {t('review')}
        </button>
      </div>
    </aside>
  );
};

/** Bottom cart bar (portrait). */
export const CartBar = ({ lines, t, onReview }) => {
  const count = cartCount(lines);
  if (!count) return null;
  return (
    <div className="border-t border-slate-200 bg-white p-4">
      <button type="button" onClick={onReview} data-testid="kiosk-review"
        className="flex h-16 w-full items-center justify-between rounded-2xl bg-slate-900 px-5 text-white active:bg-black">
        <span className="flex items-center gap-3">
          <span className="flex h-9 min-w-9 items-center justify-center rounded-full bg-orange-500 px-2 text-[15px] font-extrabold">{count}</span>
          <span className="text-[18px] font-extrabold">{t('myOrder')}</span>
        </span>
        <span className="text-[19px] font-extrabold tabular-nums">{formatPrice(cartTotal(lines))}</span>
      </button>
    </div>
  );
};

export default CartPanel;
