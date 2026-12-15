/**
 * Guest phone page, opened by the printed table QR on a phone that is NOT a paired staff device.
 *  menu (read-only) → optional draft order → live status (received / preparing / ready / served + queue) → optional pay.
 * Everything goes through the guest RPCs (guestApi.js); the page never touches staff tables.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CashbackBillLines } from '@/loyalty/CashbackBillLines';
import { tr } from '@/lib/i18n/tr';
import { ORDER_STAGES, draftTotal, fetchGuestMenu, fetchTableState, joinTable, lockUnits, recordPayment, releaseUnits, stageIndex, submitDraft } from './guestApi';
import { loadGuestToken, loadPayerId, saveGuestToken } from './guestConfig';
import PayPanel from './PayPanel';
import { cachedVerdict, checkLocation, saveVerdict } from './guestGeo';
import { supabase } from '@/lib/supabase';
import { syncBusinessTheme } from '@/theme/themeStore';
import BusinessLogo from '@/theme/BusinessLogo';

const money = (n) => `₪${Number(n || 0).toLocaleString('he-IL', { maximumFractionDigits: 2 })}`;
const ERRORS = {
  unknown_table: 'קוד השולחן לא מוכר. סרקו שוב את ה-QR שעל השולחן.',
  session_closed: 'השולחן נסגר או עוד לא נפתח, ולכן אי אפשר להזמין. פנו למלצר.',
  items_locked: 'חלק מהפריטים כבר שולמו או שמישהו משלם עליהם עכשיו. בחרו שוב.',
  lock_expired: 'ההמתנה לתשלום פגה (60 שניות). בחרו שוב ונסו שוב.',
  exceeds_balance: 'הסכום גבוה מהיתרה. רעננו ונסו שוב.',
  mode_locked: 'סוג החלוקה כבר נבחר בשולחן הזה.',
  amount_mismatch: 'הסכום השתנה. רעננו ונסו שוב.',
  ordering_disabled: 'ההזמנה מהטלפון לא פעילה בעסק הזה. אפשר להזמין אצל המלצר.',
  open_draft_exists: 'כבר נשלחה הזמנה לשולחן הזה והיא ממתינה למלצר.',
  rate_limited: 'נשלחו יותר מדי בקשות. נסו שוב בעוד דקה.',
  empty: 'הוסיפו לפחות מנה אחת.',
};

export default function GuestPage({ businessId, code, tableLabel, urlToken = '', pollMs = 2000, geoCheck = checkLocation, api = { fetchGuestMenu, fetchTableState, joinTable, submitDraft, lockUnits, releaseUnits, recordPayment } }) {
  const [menu, setMenu] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [cat, setCat] = useState(null);
  const [cart, setCart] = useState({}); // itemId -> qty
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [state, setState] = useState(null);
  const [thanks, setThanks] = useState(false); // the visit ended (paid & closed) while this page was open
  // the waiter's per-visit bill QR carries ?s=<session_token>: keep it on this phone (it dies with the visit)
  const [initialToken] = useState(() => { if (urlToken) { saveGuestToken(code, urlToken); return urlToken; } return loadGuestToken(code); }); // once, not every render
  const tokenRef = useRef(initialToken);
  const [geo, setGeo] = useState(() => cachedVerdict(tokenRef.current)?.state || 'idle'); // idle|checking|inside|outside|denied|unavailable
  const payer = useMemo(() => loadPayerId(), []);
  const lastRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // the business's own look (colours, logo) — guests are anonymous, get_business_theme is public by design
  useEffect(() => { if (businessId) syncBusinessTheme(supabase, businessId).catch(() => {}); }, [businessId]);

  useEffect(() => {
    api.fetchGuestMenu(businessId).then((m) => { if (alive.current) { setMenu(m); setCat(m?.categories?.[0] || null); } }).catch(() => setLoadErr(tr('לא הצלחנו לטעון את התפריט. נסו לרענן.')));
  }, [businessId]);

  // session_token of the open table_session: kept on this phone; when the visit is closed it stops working and the page falls back to menu-only
  const poll = useCallback(async () => {
    try {
      let s = await api.fetchTableState({ code, token: tokenRef.current, payer });
      if (s?.closed) {
        const prev = lastRef.current;
        const j = await api.joinTable(code);
        if (j?.state === 'open' && j.session_token && j.session_token !== tokenRef.current) { tokenRef.current = j.session_token; saveGuestToken(code, j.session_token); s = await api.fetchTableState({ code, token: j.session_token, payer }); setThanks(false); }
        else { if (prev?.draft?.status === 'confirmed') setThanks(true); saveGuestToken(code, ''); tokenRef.current = ''; }
      }
      lastRef.current = s?.open ? s : lastRef.current;
      if (alive.current) setState(s);
    } catch { /* keep last */ }
  }, [code, payer]);
  useEffect(() => { poll(); const t = setInterval(poll, pollMs); return () => clearInterval(t); }, [poll, pollMs]);

  const items = menu?.items || [];
  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const lines = Object.entries(cart).filter(([, q]) => q > 0).map(([id, q]) => ({ id, name: byId[id]?.name, price: byId[id]?.price, quantity: q, image_url: byId[id]?.image_url, category: byId[id]?.category })).filter((l) => l.name);
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const total = draftTotal(lines);
  const enabled = (state?.enabled ?? menu?.enabled) === true;
  const sessionOpen = state?.open === true;
  const fence = state?.geofence?.enabled ? state.geofence : null;
  const geoOk = !fence || geo === 'inside';
  const canOrder = enabled && sessionOpen && state?.can_order !== false && geoOk;
  const askLocation = async () => {
    setGeo('checking');
    const r = await geoCheck(fence);
    if (!alive.current) return;
    setGeo(r.state);
    if (r.state === 'inside' || r.state === 'outside') saveVerdict(tokenRef.current, r);
  };
  const payEnabled = sessionOpen && state?.payment_enabled === true;
  const draft = state?.draft;
  const order = state?.order;
  const hasDraft = !!draft && draft.status === 'draft';
  const setQty = (id, d) => setCart((c) => ({ ...c, [id]: Math.max(0, (c[id] || 0) + d) }));

  const send = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await api.submitDraft({ code, token: tokenRef.current, items: lines, note });
      if (!r?.ok) setMsg(tr(ERRORS[r?.error] || 'לא הצלחנו לשלוח. פנו למלצר.'));
      else { setCart({}); setOpen(false); setNote(''); await poll(); }
    } catch { setMsg(tr('לא הצלחנו לשלוח. פנו למלצר.')); } finally { setBusy(false); }
  };

  const doLock = async (units) => {
    try { const r = await api.lockUnits({ code, token: tokenRef.current, payer, units }); await poll(); return r; } catch { return { ok: false }; }
  };
  const doRelease = async (attemptId, reason) => { try { await api.releaseUnits({ code, token: tokenRef.current, payer, attemptId, reason }); } catch { /* the 60 s hold frees itself */ } await poll(); };
  const doPay = async ({ plan, tip, provider, providerRef, status, attemptId }) => {
    setBusy(true); setMsg('');
    try {
      if (status !== 'succeeded') { setMsg(tr('התשלום לא הושלם.')); return; }
      const r = await api.recordPayment({ code, token: tokenRef.current, payer, attemptId, plan, tip, provider, providerRef });
      if (!r?.ok) setMsg(tr(ERRORS[r?.error] || 'התשלום לא נרשם.'));
      else if (r.closed) setThanks(true);
      await poll();
    } catch { setMsg(tr('התשלום לא הושלם.')); } finally { setBusy(false); }
  };

  const shown = items.filter((i) => !cat || i.category === cat);
  return (
    <div dir="rtl" lang="he" className="min-h-[100svh] bg-background pb-28 font-heebo text-slate-900" data-testid="guest-page">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex min-w-0 items-center gap-2"><BusinessLogo /><h1 className="truncate text-lg font-extrabold">{menu?.business?.name || ' '}</h1></div>
        <span data-testid="guest-table" className="rounded-full bg-primary px-3 py-1 text-sm font-extrabold text-primary-foreground">{tr('שולחן')} {tableLabel}</span>
      </header>

      {state?.error && <p data-testid="guest-error" className="m-4 rounded-2xl bg-amber-50 p-4 text-sm font-bold text-amber-900">{tr(ERRORS[state.error] || 'משהו השתבש.')}</p>}
      {loadErr && <p className="m-4 rounded-2xl bg-red-50 p-4 text-sm font-bold text-red-700">{loadErr}</p>}

      {/* live status of an existing draft / order — the same URL shows it again after a refresh */}
      {thanks && (
        <section className="m-4 rounded-3xl bg-emerald-600 p-5 text-center text-white" data-testid="paid-done">
          <p className="text-xl font-extrabold">✓ {tr('שולם. תודה רבה!')}</p>
          <p className="mt-1 text-sm">{tr('השולחן נסגר. הקישור הזה כבר לא מאפשר הזמנה או תשלום.')}</p>
        </section>
      )}
      {sessionOpen && draft && (
        <section className="m-4 rounded-3xl bg-white p-4 shadow-sm" data-testid="guest-status" data-draft-status={draft.status} data-order-stage={order?.stage || ''}>
          {draft.items?.length > 0 && (
            <ul data-testid="draft-lines" className="mb-3 divide-y divide-slate-100 text-sm">
              {draft.items.map((l) => <li key={l.id} className="flex justify-between py-1"><span>{l.quantity} × {l.name}</span><b>{money(l.price * l.quantity)}</b></li>)}
              <li className="flex justify-between py-1 font-extrabold"><span>{tr('סה״כ')}</span><span>{money(draft.total)}</span></li>
            </ul>
          )}
          {hasDraft && (
            <div data-testid="status-draft">
              <p className="text-base font-extrabold text-brand-700">{tr('ההזמנה שלכם נשלחה למלצר')}</p>
              <p className="mt-1 text-sm text-slate-600">{tr('היא עדיין לא הועברה למטבח ולא שולמה. המלצר יגיע לאשר איתכם.')}</p>
            </div>
          )}
          {draft.status === 'confirmed' && order && (
            <div data-testid="status-order">
              <p className="text-base font-extrabold">{tr('הזמנה')} #{order.number}</p>
              <ol className="mt-3 flex items-center gap-1" data-testid="stage-stepper">
                {ORDER_STAGES.map((s, i) => {
                  const on = i <= stageIndex(order.stage);
                  return (
                    <li key={s.id} data-testid={`stage-${s.id}`} data-on={on ? 'true' : 'false'} className="flex flex-1 flex-col items-center gap-1">
                      <span className={`h-2 w-full rounded-full ${on ? 'bg-emerald-500' : 'bg-slate-200'}`} />
                      <span className={`text-xs font-bold ${i === stageIndex(order.stage) ? 'text-emerald-700' : 'text-slate-400'}`}>{tr(s.label)}</span>
                    </li>
                  );
                })}
              </ol>
              {order.stage !== 'served' && order.stage !== 'ready' && (
                <p data-testid="queue-ahead" className="mt-3 rounded-2xl bg-amber-50 p-3 text-sm font-bold text-amber-900">
                  {order.ahead > 0 ? `${tr('לפני ההזמנה שלכם במטבח')}: ${order.ahead}` : tr('ההזמנה שלכם הבאה בתור במטבח')}
                </p>
              )}
              {order.stage === 'ready' && <p className="mt-3 rounded-2xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800">{tr('ההזמנה מוכנה! היא בדרך אליכם.')}</p>}
            </div>
          )}
          {draft.status === 'confirmed' && !order && <p className="text-sm font-bold text-slate-600">{tr('המלצר אישר את ההזמנה. מעדכנים סטטוס...')}</p>}

          {msg && <p className="mt-2 text-sm font-bold text-red-600">{msg}</p>}
        </section>
      )}

      {sessionOpen && state?.pay && (
        <section className="mx-4 mb-3 rounded-3xl bg-white p-4 shadow-sm" data-testid="guest-bill">
          <p className="text-sm font-extrabold">{tr('החשבון של השולחן')}</p>
          {(Number(state.pay.cashback) || 0) > 0 ? (
            <div className="mt-2" data-testid="guest-cashback-bill">
              <CashbackBillLines gross={state.pay.total} cashback={state.pay.cashback} netLabel={tr('נטו לתשלום')} />
            </div>
          ) : (
            <p className="mt-1 text-sm font-extrabold">· {money(state.pay.total)}</p>
          )}
          {payEnabled && state.pay.balance > 0 && (
            <PayPanel pay={state.pay} providerId={state.payment_provider} reference={`t${tableLabel}`} onLock={doLock} onRelease={doRelease} onPay={doPay} busy={busy} />
          )}
          {state.pay.balance <= 0 && <p className="mt-3 rounded-2xl bg-emerald-50 p-3 text-center text-sm font-bold text-emerald-800">✓ {tr('החשבון שולם במלואו')}</p>}
          {msg && !draft && <p className="mt-2 text-sm font-bold text-red-600">{msg}</p>}
        </section>
      )}
      {menu && !thanks && !sessionOpen && enabled && <p data-testid="table-closed" className="mx-4 mt-3 rounded-2xl bg-amber-50 p-3 text-sm font-bold text-amber-900">{tr('השולחן עדיין לא נפתח. התפריט להצגה בלבד · פנו למארחת או למלצר.')}</p>}
      {menu && !thanks && sessionOpen && enabled && fence && !geoOk && (
        <section data-testid="geo-gate" data-geo={geo} className="mx-4 mt-3 rounded-3xl bg-white p-4 shadow-sm">
          {(geo === 'idle' || geo === 'checking') && (
            <>
              <p className="text-base font-extrabold">📍 {tr('כדי להזמין מהטלפון צריך לאשר מיקום')}</p>
              <p className="mt-1 text-sm text-slate-600">{tr('אנחנו רק בודקים שאתם במסעדה, פעם אחת. המיקום לא נשמר. בלי אישור התפריט להצגה בלבד, ואפשר להזמין אצל המלצר.')}</p>
              <button type="button" data-testid="geo-allow" disabled={geo === 'checking'} onClick={askLocation} className="mt-3 h-12 w-full rounded-2xl bg-slate-900 text-base font-extrabold text-white disabled:opacity-60">{geo === 'checking' ? tr('בודקים מיקום...') : tr('אישור מיקום')}</button>
            </>
          )}
          {geo === 'denied' && <p data-testid="geo-viewonly" className="text-sm font-bold text-slate-700">{tr('לא אושר מיקום, לכן התפריט להצגה בלבד. אפשר להזמין אצל המלצר.')} <button type="button" onClick={askLocation} className="underline">{tr('לנסות שוב')}</button></p>}
          {geo === 'unavailable' && <p data-testid="geo-viewonly" className="text-sm font-bold text-slate-700">{tr('לא הצלחנו לקבל מיקום (קליטה חלשה בפנים). התפריט להצגה בלבד · אפשר להזמין אצל המלצר.')} <button type="button" onClick={askLocation} className="underline">{tr('לנסות שוב')}</button></p>}
          {geo === 'outside' && <p data-testid="geo-viewonly" className="text-sm font-bold text-slate-700">{tr('נראה שאתם לא במסעדה, לכן התפריט להצגה בלבד. אם אתם בשולחן, בקשו מהמלצר.')} <button type="button" onClick={askLocation} className="underline">{tr('לבדוק שוב')}</button></p>}
        </section>
      )}
      {!enabled && menu && <p data-testid="menu-only" className="mx-4 mt-3 rounded-2xl bg-slate-100 p-3 text-sm font-bold text-slate-600">{tr('התפריט להצגה בלבד. להזמנה פנו למלצר.')}</p>}

      <nav className="sticky top-[57px] z-10 flex gap-2 overflow-x-auto bg-slate-50 px-4 py-3" role="tablist">
        {(menu?.categories || []).map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} data-testid={`guest-cat-${c}`} onClick={() => setCat(c)}
            className={`min-h-[40px] shrink-0 rounded-full px-4 text-sm font-bold ${cat === c ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 shadow-sm'}`}>{c}</button>
        ))}
      </nav>

      <ul className="flex flex-col gap-3 px-4" data-testid="guest-menu">
        {shown.map((i) => (
          <li key={i.id} data-testid={`guest-item-${i.id}`} className="flex gap-3 rounded-3xl bg-white p-3 shadow-sm">
            {i.image_url ? <img src={i.image_url} alt="" className="h-24 w-24 shrink-0 rounded-2xl object-cover" loading="lazy" /> : <div className="h-24 w-24 shrink-0 rounded-2xl bg-slate-100" />}
            <div className="flex min-w-0 flex-1 flex-col">
              <h3 className="text-base font-extrabold leading-tight">{i.name}</h3>
              {i.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{i.description}</p>}
              <div className="mt-auto flex items-center justify-between pt-2">
                <span className="text-base font-extrabold">{money(i.price)}</span>
                {canOrder && !hasDraft && draft?.status !== 'confirmed' && (
                  (cart[i.id] || 0) > 0
                    ? (
                      <span className="flex items-center gap-2">
                        <button type="button" aria-label="-" data-testid={`dec-${i.id}`} onClick={() => setQty(i.id, -1)} className="h-9 w-9 rounded-full bg-slate-100 text-lg font-bold">−</button>
                        <b data-testid={`qty-${i.id}`} className="w-5 text-center">{cart[i.id]}</b>
                        <button type="button" aria-label="+" data-testid={`inc-${i.id}`} onClick={() => setQty(i.id, 1)} className="h-9 w-9 rounded-full bg-slate-900 text-lg font-bold text-white">+</button>
                      </span>
                    )
                    : <button type="button" data-testid={`add-${i.id}`} onClick={() => setQty(i.id, 1)} className="h-9 rounded-full bg-slate-900 px-4 text-sm font-extrabold text-white">{tr('הוספה')}</button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {canOrder && count > 0 && !open && (
        <button type="button" data-testid="cart-bar" onClick={() => setOpen(true)} className="fixed inset-x-4 bottom-4 z-30 flex h-14 items-center justify-between rounded-2xl bg-brand-600 px-5 text-base font-extrabold text-white shadow-2xl">
          <span>{tr('הזמנה')} ({count})</span><span>{money(total)}</span>
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={() => setOpen(false)}>
          <div className="max-h-[85svh] w-full overflow-y-auto rounded-t-3xl bg-white p-5" onClick={(e) => e.stopPropagation()} data-testid="cart-sheet">
            <h2 className="text-lg font-extrabold">{tr('ההזמנה שלכם')}</h2>
            <ul className="mt-3 divide-y divide-slate-100">
              {lines.map((l) => <li key={l.id} className="flex items-center justify-between py-2 text-sm"><span>{l.quantity} × {l.name}</span><b>{money(l.price * l.quantity)}</b></li>)}
            </ul>
            <p className="mt-2 flex justify-between text-base font-extrabold"><span>{tr('סה״כ')}</span><span>{money(total)}</span></p>
            <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder={tr('הערה למלצר (לא חובה)')} className="mt-3 h-16 w-full rounded-2xl border border-slate-200 p-3 text-sm" />
            <p className="mt-2 rounded-2xl bg-brand-50 p-3 text-xs font-bold text-brand-900">{tr('זו טיוטה: היא נשלחת למלצר ולא למטבח, ולא משלמים עכשיו. המלצר יגיע לאשר איתכם.')}</p>
            {msg && <p className="mt-2 text-sm font-bold text-red-600">{msg}</p>}
            <button type="button" data-testid="submit-draft" disabled={busy || !count} onClick={send} className="mt-3 h-14 w-full rounded-2xl bg-brand-600 text-base font-extrabold text-white disabled:opacity-50">{tr('שליחה למלצר')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
