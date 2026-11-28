import React, { useEffect, useState } from 'react';
import { CheckCircle2, Store } from 'lucide-react';
import { formatPrice } from '../kioskI18n';

const RESET_SECONDS = 20;

const ConfirmationScreen = ({ t, orderNumber, total, customerName, onDone }) => {
  const [left, setLeft] = useState(RESET_SECONDS);
  useEffect(() => {
    const id = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (left <= 0) onDone(); }, [left, onDone]);

  return (
    <div className="flex h-full flex-col items-center justify-center bg-slate-50 p-8 text-center">
      <div className="w-full max-w-[560px] rounded-[32px] border border-slate-200 bg-white p-10 shadow-sm">
        <CheckCircle2 size={72} className="mx-auto text-green-600" strokeWidth={2} />
        <h1 className="mt-4 text-[30px] font-extrabold leading-tight text-slate-900">{t('thanks')}</h1>
        {customerName ? <p className="mt-1 text-[18px] font-bold text-slate-500">{customerName}</p> : null}

        <div className="mt-6 rounded-3xl bg-slate-900 px-6 py-5 text-white">
          <p className="text-[16px] font-bold text-white/70">{t('orderNumber')}</p>
          <p className="mt-1 text-[64px] font-extrabold leading-none tabular-nums" data-testid="kiosk-order-number">{orderNumber ?? '—'}</p>
        </div>

        <div className="mt-5 flex items-center justify-center gap-3 rounded-3xl border border-orange-200 bg-orange-50 px-5 py-4">
          <Store className="shrink-0 text-orange-600" size={26} />
          <p className="text-[19px] font-extrabold text-slate-900">{t('goPay')} · <span className="tabular-nums">{formatPrice(total)}</span></p>
        </div>

        <button type="button" onClick={onDone}
          className="mt-7 h-14 w-full rounded-2xl bg-slate-100 text-[17px] font-extrabold text-slate-800 active:bg-slate-200">
          {t('newOrder')}
        </button>
        <p className="mt-3 text-[14px] font-medium text-slate-400">{t('backToStartIn', { n: Math.max(left, 0) })}</p>
      </div>
    </div>
  );
};

export default ConfirmationScreen;
