import React from 'react';
import { ArrowRight, ArrowLeft, Store, AlertCircle } from 'lucide-react';
import { CartLines } from './CartPanel';
import { formatPrice } from '../kioskI18n';
import { cartTotal, cartCount } from '../kioskOrder';

/** Order review: editable lines, optional name, pay-at-counter notice, submit. */
const SummaryScreen = ({ lines, lang, dir, t, onQty, onRemove, onBack, onSubmit, name, setName, sending, error, orderType, isLandscape }) => {
  const BackIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;
  const count = cartCount(lines);
  return (
    <div className="flex h-full flex-col bg-slate-50">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-3">
        <button type="button" onClick={onBack} className="flex h-12 items-center gap-2 rounded-2xl bg-slate-100 px-4 text-[16px] font-bold text-slate-800 active:bg-slate-200">
          <BackIcon size={20} /> {t('back')}
        </button>
        <h1 className="text-[22px] font-extrabold text-slate-900">{t('summaryTitle')}</h1>
        <span className="ms-auto rounded-full bg-slate-100 px-3 py-1.5 text-[14px] font-bold text-slate-600">{t(orderType === 'takeaway' ? 'takeaway' : 'dineIn')}</span>
      </header>

      <div className={`min-h-0 flex-1 gap-5 overflow-y-auto p-5 ${isLandscape ? 'grid grid-cols-[1fr_400px]' : 'flex flex-col'}`}>
        <section className="rounded-3xl border border-slate-200 bg-white px-5 py-2">
          <CartLines lines={lines} lang={lang} t={t} onQty={onQty} onRemove={onRemove} />
        </section>

        <section className="flex flex-col gap-4">
          <div className="rounded-3xl border border-slate-200 bg-white p-5">
            <label htmlFor="kiosk-name" className="block text-[17px] font-bold text-slate-900">{t('nameLabel')}</label>
            <p className="mt-0.5 text-[14px] font-medium text-slate-500">{t('nameHint')}</p>
            <input
              id="kiosk-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              autoComplete="off"
              placeholder={t('namePlaceholder')}
              className="mt-3 h-14 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-[18px] font-bold text-slate-900 outline-none focus:border-orange-400 focus:bg-white focus:ring-2 focus:ring-orange-100"
            />
          </div>

          <div className="flex items-start gap-3 rounded-3xl border border-orange-200 bg-orange-50 p-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-orange-500 text-white"><Store size={22} /></span>
            <div>
              <p className="text-[17px] font-extrabold text-slate-900">{t('payAtCounter')}</p>
              <p className="mt-0.5 text-[15px] font-medium text-slate-600">{t('payAtCounterNote')}</p>
            </div>
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-3 rounded-3xl border border-red-200 bg-red-50 p-5">
              <AlertCircle className="mt-0.5 shrink-0 text-red-600" size={22} />
              <div>
                <p className="text-[16px] font-extrabold text-red-700">{t('errorTitle')}</p>
                <p className="text-[15px] font-medium text-red-700/80">{error === 'offline' ? t('offline') : t('errorBody')}</p>
              </div>
            </div>
          )}

          <div className="rounded-3xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-[17px] font-bold text-slate-600">{t('total')} · {count === 1 ? t('oneItem') : t('items', { n: count })}</span>
              <span className="text-[26px] font-extrabold tabular-nums text-slate-900">{formatPrice(cartTotal(lines))}</span>
            </div>
            <button type="button" onClick={onSubmit} disabled={sending || !lines.length} data-testid="kiosk-submit"
              className="h-16 w-full rounded-2xl bg-orange-500 text-[19px] font-extrabold text-white transition-colors active:bg-orange-600 disabled:bg-slate-300">
              {sending ? t('sending') : (error ? t('tryAgain') : t('placeOrder'))}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};

export default SummaryScreen;
