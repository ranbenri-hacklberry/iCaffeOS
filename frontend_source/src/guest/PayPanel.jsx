import React, { useState } from 'react';
import { tr } from '@/lib/i18n/tr';
import { TIP_PRESETS, planFor, tipAmount } from './paymentPlan';
import { getProvider } from './paymentProviders';

const money = (n) => `₪${Number(n || 0).toLocaleString('he-IL', { maximumFractionDigits: 2 })}`;
const MODES = [['full', 'הכל'], ['equal', 'חלוקה שווה'], ['items', 'לפי פריטים']];

/** Guest payment: full / split equally / split by items (paid items locked) + tip. Provider-agnostic. */
export default function PayPanel({ pay, providerId = 'stub', reference, onLock, onRelease, onPay, busy }) {
  const [mode, setMode] = useState('full');
  const [equalN, setEqualN] = useState(2);
  const [selected, setSelected] = useState([]);
  const [tip, setTip] = useState({ kind: 'pct', value: 10 });
  const [custom, setCustom] = useState('');
  const provider = getProvider(providerId);
  const lockedNow = new Set(pay.units.filter((u) => u.locked || u.paid).map((u) => u.key));
  const plan = planFor(pay, mode, { equalN, selected: selected.filter((k) => !lockedNow.has(k)) });
  const tipV = tipAmount(plan.amount, tip);
  const toggle = (k) => setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const can = (m) => pay.modes[m];
  const [note, setNote] = useState('');
  const go = async () => {
    setNote('');
    // split by items: hold ONLY the ticked units for 60 s (other phones see them greyed), then charge, then write the ledger row
    let attemptId = null;
    if (plan.mode === 'items') {
      const lk = onLock ? await onLock(plan.units) : { ok: true };
      if (!lk?.ok) { setNote(tr('מישהו אחר משלם על חלק מהפריטים האלה. בחרו שוב.')); setSelected([]); return; }
      attemptId = lk.attempt_id || null;
    }
    const res = await provider.pay({ amount: plan.amount, tip: tipV, currency: 'ILS', reference: reference || attemptId, mode: plan.mode, units: plan.units });
    if (res.status !== 'succeeded') { if (attemptId) await onRelease?.(attemptId, 'failed'); setNote(tr('התשלום נכשל. הפריטים שוחררו.')); return; }
    await onPay({ plan, tip: tipV, provider: provider.id, providerRef: res.providerRef, status: res.status, attemptId });
    setSelected([]);
  };
  return (
    <div className="mt-3 rounded-2xl border border-slate-200 p-3" data-testid="pay-box">
      <p className="text-sm font-extrabold">{tr('תשלום')} · {tr('יתרה')} <span data-testid="pay-balance">{money(pay.balance)}</span></p>
      <div className="mt-2 flex gap-1 rounded-full bg-slate-100 p-1" role="tablist">
        {MODES.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} disabled={!can(id)} data-testid={`pay-mode-${id}`} onClick={() => setMode(id)}
            className={`min-h-[38px] flex-1 rounded-full text-xs font-extrabold disabled:opacity-30 ${mode === id ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{tr(label)}</button>
        ))}
      </div>

      {mode === 'equal' && (
        <div className="mt-3 flex items-center justify-between text-sm" data-testid="equal-box">
          <span>{pay.equal ? `${tr('חלוקה ל')}-${pay.equal.n} · ${tr('שולמו')} ${pay.equal.paid}` : tr('כמה אנשים משלמים?')}</span>
          {!pay.equal && (
            <span className="flex items-center gap-3">
              <button type="button" data-testid="equal-minus" onClick={() => setEqualN((n) => Math.max(2, n - 1))} className="h-9 w-9 rounded-full bg-slate-100 text-lg font-bold">−</button>
              <b data-testid="equal-n" className="w-5 text-center">{equalN}</b>
              <button type="button" data-testid="equal-plus" onClick={() => setEqualN((n) => Math.min(12, n + 1))} className="h-9 w-9 rounded-full bg-slate-900 text-lg font-bold text-white">+</button>
            </span>
          )}
        </div>
      )}

      {mode === 'items' && (
        <ul className="mt-3 divide-y divide-slate-100 text-sm" data-testid="items-box">
          {pay.units.map((u) => {
            const off = u.paid || u.locked;
            return (
              <li key={u.key} data-testid={`urow-${u.key}`} data-locked={u.locked ? 'true' : 'false'}>
                <label className={`flex items-center gap-3 py-2 ${off ? 'opacity-50' : ''}`}>
                  <input type="checkbox" data-testid={`unit-${u.key}`} data-paid={u.paid ? 'true' : 'false'} disabled={off} checked={u.paid || selected.includes(u.key)} onChange={() => toggle(u.key)} className="h-5 w-5" />
                  <span className="flex-1">{u.name}{u.paid && <b className="ms-2 text-xs text-emerald-700">✓ {tr('שולם')}</b>}{u.locked && !u.paid && <b data-testid={`ulocked-${u.key}`} className="ms-2 text-xs text-amber-700">⏳ {tr('מישהו משלם עכשיו')}</b>}</span>
                  <b>{money(u.price)}</b>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-3" data-testid="tip-box">
        <p className="text-xs font-bold text-slate-500">{tr('טיפ')}</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {TIP_PRESETS.map((p) => (
            <button key={p} type="button" data-testid={`tip-${p}`} aria-pressed={tip.kind === (p ? 'pct' : 'none') && (p === 0 || tip.value === p)} onClick={() => { setTip(p ? { kind: 'pct', value: p } : { kind: 'none', value: 0 }); setCustom(''); }}
              className={`min-h-[38px] rounded-full px-4 text-sm font-extrabold ${(p === 0 ? tip.kind === 'none' : tip.kind === 'pct' && tip.value === p) ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700'}`}>{p ? `${p}%` : tr('בלי')}</button>
          ))}
          <input inputMode="decimal" dir="ltr" data-testid="tip-custom" value={custom} placeholder="₪" onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, '').slice(0, 6); setCustom(v); setTip(v ? { kind: 'custom', value: Number(v) } : { kind: 'none', value: 0 }); }}
            className={`h-[38px] w-20 rounded-full border px-3 text-center text-sm font-bold ${tip.kind === 'custom' ? 'border-brand-600' : 'border-slate-200'}`} />
        </div>
      </div>

      <p className="mt-3 flex justify-between text-xs text-slate-500"><span>{tr('חלק מהחשבון')}</span><span data-testid="pay-amount">{money(plan.amount)}</span></p>
      <p className="flex justify-between text-xs text-slate-500"><span>{tr('טיפ')}</span><span data-testid="pay-tip">{money(tipV)}</span></p>
      <button type="button" data-testid="pay-btn" disabled={busy || !(plan.amount > 0)} onClick={go} className="mt-2 h-12 w-full rounded-2xl bg-slate-900 text-base font-extrabold text-white disabled:opacity-40">
        {tr('לתשלום')} {money(plan.amount + tipV)}
      </button>
      {note && <p data-testid="pay-note" className="mt-2 text-center text-xs font-bold text-red-600">{note}</p>}
      {provider.testMode && <p className="mt-1 text-center text-xs text-slate-400">{tr('מצב בדיקה · ללא חיוב אמיתי')}</p>}
    </div>
  );
}
