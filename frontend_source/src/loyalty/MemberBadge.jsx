/**
 * POS side of the club (3-second, zero-friction): phone → clean member badge (name, punch circles, cashback ₪,
 * one-tap redeem) or one-tap quick signup for an unknown number. Pure presentational pieces + one strip that wires
 * them to the loyalty backend. Used in the POS cart panel and in host table details.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Cake, Check, Coffee, Gift, Link2, Phone, UserPlus, Wallet, X } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import { autoRedeemAmount, birthdayWindow, clubActive, formatPhone, formatShekel, isMemberPhone, normalizePhone, punchProgress } from './loyaltyLogic';
import { useClub } from './useClub';
import './loyalty.css';

const initials = (name, phone) => {
  const n = String(name || '').trim();
  if (!n) return String(phone || '').slice(-2);
  const parts = n.split(/\s+/);
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
};

/** paid circles + the reward circle (green, pulsing when the next included drink is free). */
export function PunchCircles({ filled = 0, paid = 9, ready = false, size = 'md' }) {
  const dot = size === 'sm' ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5';
  const big = size === 'sm' ? 'h-4 w-4' : 'h-6 w-6';
  return (
    <div className="flex items-center gap-1" data-testid="punch-circles" data-filled={filled} data-paid={paid} data-ready={ready ? '1' : '0'} aria-label={`${filled}/${paid}`}>
      {Array.from({ length: paid }, (_, i) => (
        <i key={i} data-testid="punch-dot" data-on={i < filled ? '1' : '0'}
          className={`${dot} shrink-0 rounded-full ${i < filled ? 'bg-slate-900' : 'border border-slate-300 bg-white'}`} />
      ))}
      <span data-testid="punch-reward"
        className={`${big} ms-0.5 flex shrink-0 items-center justify-center rounded-full ${ready ? 'club-ring-ready bg-emerald-500 text-white' : 'border border-dashed border-slate-300 text-slate-300'}`}>
        <Coffee size={size === 'sm' ? 9 : 13} strokeWidth={2.4} />
      </span>
    </div>
  );
}

export function MemberBadge({ member, settings, points, orderTotal = 0, autoLinked = false, freeApplied = 0, cashbackUsed = 0, cashbackDeclined = false, busy = false, onRedeemPunch, onUndoCashback, onApplyCashback, onClear, compact = false }) {
  const pts = points ?? member.points ?? 0;
  const prog = punchProgress(pts, { paid: settings.punch.paid, freeCredits: member.freeCredits });
  // the pill shows whenever the guest has a balance (even if earning was switched off later) or earning is on
  const cbOn = member.cashback != null && (settings.cashback.enabled || member.cashback > 0);
  const cbCan = cbOn && autoRedeemAmount({ balance: member.cashback, orderTotal }) > 0;
  const bday = settings.birthday.enabled && member.birthday ? birthdayWindow(member.birthday, Date.now(), settings.birthday.daysBefore) : null;

  // Compact / confirmation summary: one small row (name + cashback + 9+1), no action buttons, no big frame.
  if (compact) {
    return (
      <div data-testid="member-badge" data-ready={prog.ready ? '1' : '0'} data-compact="1"
        className="flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5 dark:bg-slate-800/80" dir="rtl">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white dark:bg-orange-50 dark:text-slate-900">{initials(member.name, member.phone)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <b className="truncate text-[13px] font-extrabold text-slate-900 dark:text-white" data-testid="member-name">{member.name || tr('חבר מועדון')}</b>
            {member.demo && <span className="rounded-full border border-slate-200 px-1 py-px text-[9px] font-bold text-slate-400 dark:border-slate-600 dark:text-slate-500">{tr('דמו')}</span>}
          </div>
          {member.phone && <span className="block text-[10px] text-slate-400 club-num dark:text-slate-500" dir="ltr" style={{ textAlign: 'right' }}>{formatPhone(member.phone)}</span>}
        </div>
        {cbOn && (
          <span data-testid="cashback-pill" className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-900 dark:bg-slate-900 dark:text-slate-100">
            <Wallet size={11} className="text-slate-500" />
            <span className="club-num" data-testid="cashback-balance">{formatShekel(member.cashback)}</span>
          </span>
        )}
        {settings.punch.enabled && (
          <div className="flex shrink-0 items-center gap-1">
            <PunchCircles filled={prog.filled} paid={prog.paid} ready={prog.ready} size="sm" />
            <span data-testid="punch-counter" className={`club-num text-[11px] font-extrabold ${prog.ready ? 'text-emerald-600' : 'text-slate-700 dark:text-slate-200'}`}>{prog.ready ? tr('חינם') : `${prog.filled}/${prog.paid}`}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="member-badge" data-ready={prog.ready ? '1' : '0'} className="club-pop rounded-2xl border border-slate-200 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,.05)] dark:border-slate-700 dark:bg-slate-900" dir="rtl">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[13px] font-bold text-white">{initials(member.name, member.phone)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <b className="truncate text-[15px] font-extrabold text-slate-900" data-testid="member-name">{member.name || tr('חבר מועדון')}</b>
            {autoLinked && <span data-testid="member-autolinked" title={tr('שויך אוטומטית מההזמנה')} className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-1.5 py-px text-[10px] font-semibold text-slate-600"><Link2 size={10} />{tr('מההזמנה')}</span>}
            {member.demo && <span className="rounded-full border border-slate-200 px-1.5 py-px text-[10px] font-bold text-slate-400">{tr('דמו')}</span>}
          </div>
          <span className="block text-[11px] text-slate-400 club-num" dir="ltr" style={{ textAlign: 'right' }}>{formatPhone(member.phone)}</span>
        </div>
        {onClear && <button type="button" data-testid="member-clear" onClick={onClear} aria-label={tr('ניתוק')} className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 hover:bg-slate-100 hover:text-slate-600"><X size={16} /></button>}
      </div>

      {settings.punch.enabled && (
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <PunchCircles filled={prog.filled} paid={prog.paid} ready={prog.ready} size={compact ? 'sm' : 'md'} />
          <span data-testid="punch-counter" className={`club-num text-[13px] font-extrabold ${prog.ready ? 'text-emerald-600' : 'text-slate-900'}`}>{prog.ready ? tr('חינם') : `${prog.filled}/${prog.paid}`}</span>
        </div>
      )}

      {!compact && (prog.ready && settings.punch.enabled || cbOn || bday?.inWindow) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {settings.punch.enabled && prog.ready && (
            freeApplied > 0
              ? <span data-testid="punch-applied" className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-50 px-3 text-[12px] font-bold text-emerald-700"><Check size={14} />{tr('משקה חינם הוחל')}</span>
              : <button type="button" data-testid="redeem-punch" disabled={busy} onClick={onRedeemPunch}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-[13px] font-bold text-white active:scale-95 disabled:opacity-50"><Gift size={15} />{tr('מימוש משקה חינם')}</button>
          )}
          {cbOn && (
            <span data-testid="cashback-pill" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 ps-2.5 pe-1 text-[13px] font-bold text-slate-900">
              <Wallet size={14} className="text-slate-500" />
              <span className="club-num" data-testid="cashback-balance">{formatShekel(member.cashback)}</span>
              {cashbackUsed > 0 && (
                <span data-testid="cashback-used" className="inline-flex h-7 items-center gap-1 rounded-lg bg-slate-900 ps-2 pe-1 text-[11px] text-white">
                  <Check size={12} /><span>{tr('מופחת אוטומטית')}</span><span dir="ltr" className="club-num">-{formatShekel(cashbackUsed)}</span>
                  {onUndoCashback && <button type="button" data-testid="cashback-undo" title={tr('הסרה מההזמנה הזו')} aria-label={tr('הסרה מההזמנה הזו')} onClick={onUndoCashback} className="flex h-5 w-5 items-center justify-center rounded-md bg-white/15 hover:bg-white/30"><X size={11} /></button>}
                </span>
              )}
              {cashbackUsed === 0 && cashbackDeclined && cbCan && onApplyCashback && (
                <button type="button" data-testid="cashback-reapply" onClick={onApplyCashback} className="h-7 rounded-lg bg-slate-900 px-2.5 text-[11px] font-bold text-white active:scale-95">{tr('החל קאשבק')}</button>
              )}
            </span>
          )}
          {bday?.inWindow && (
            <span data-testid="birthday-chip" className="inline-flex h-9 items-center gap-1 rounded-xl bg-slate-100 px-2.5 text-[12px] font-semibold text-slate-700"><Cake size={14} />{bday.daysUntil === 0 ? tr('יום הולדת היום') : `${tr('יום הולדת בעוד')} ${bday.daysUntil}`}{settings.birthday.itemName ? ` · ${settings.birthday.itemName}` : ''}</span>
          )}
        </div>
      )}
    </div>
  );
}

/** Phone field → lookup at 10 digits → member, or a one-tap signup (name optional). */
export function MemberLookup({ backend, settings, onMember, initialPhone = '' }) {
  const [phone, setPhone] = useState(initialPhone);
  const [state, setState] = useState('idle'); // idle | looking | new | error
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const asked = useRef('');
  const clean = normalizePhone(phone);
  useEffect(() => {
    if (!isMemberPhone(clean)) { if (state !== 'idle') setState('idle'); asked.current = ''; return; }
    if (asked.current === clean) return;
    asked.current = clean;
    setState('looking');
    backend.lookup(clean).then((m) => { if (asked.current !== clean) return; if (m) onMember(m, { via: 'lookup' }); else setState('new'); })
      .catch(() => setState('error'));
  }, [clean]); // eslint-disable-line react-hooks/exhaustive-deps
  const signup = async () => {
    setBusy(true);
    try { const m = await backend.signup({ phone: clean, name }); onMember(m, { via: 'signup' }); } catch { setState('error'); } finally { setBusy(false); }
  };
  return (
    <div data-testid="member-lookup" className="rounded-2xl border border-slate-200 bg-white p-2.5" dir="rtl">
      <label className="flex h-11 items-center gap-2 rounded-xl bg-slate-50 px-3 focus-within:ring-2 focus-within:ring-slate-900">
        <Phone size={16} className="shrink-0 text-slate-400" />
        <input data-testid="member-phone" dir="ltr" inputMode="numeric" autoComplete="off" value={phone} maxLength={14}
          onChange={(e) => setPhone(e.target.value.replace(/[^\d\-+ ]/g, ''))} placeholder="05X-XXXXXXX"
          className="club-num min-w-0 flex-1 border-0 bg-transparent p-0 text-right shadow-none outline-none ring-0 focus:border-0 focus:shadow-none focus:outline-none focus:ring-0 text-[16px] font-bold tracking-wide text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-300" />
        {state === 'looking' && <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />}
        {phone && <button type="button" onClick={() => { setPhone(''); setName(''); }} className="text-slate-300 hover:text-slate-600" aria-label={tr('ניקוי')}><X size={15} /></button>}
      </label>
      {state === 'new' && (
        <div data-testid="member-new" className="club-pop mt-2 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-slate-500"><UserPlus size={14} />{tr('מספר חדש')}
            {settings.joinGift.enabled && settings.joinGift.itemName && <span data-testid="join-gift-chip" className="ms-auto inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"><Gift size={11} />{settings.joinGift.itemName}</span>}
          </div>
          <div className="flex gap-2">
            <input data-testid="member-name-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('שם (לא חובה)')} maxLength={40}
              className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-[14px] outline-none focus:border-slate-900" />
            <button type="button" data-testid="member-signup" disabled={busy} onClick={signup}
              className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-[14px] font-bold text-white active:scale-95 disabled:opacity-50"><UserPlus size={16} />{tr('הצטרפות')}</button>
          </div>
        </div>
      )}
      {state === 'error' && <p className="mt-1.5 text-[11px] font-semibold text-rose-600">{tr('לא הצלחנו לבדוק עכשיו. נסו שוב.')}</p>}
    </div>
  );
}

/**
 * Cart strip: lookup when no member, badge when there is one. Shown by default (9+1 is already on for every
 * business); hidden only when the owner has turned every club toggle off. In the real POS the customer object and
 * the punch balance stay owned by the POS (setCurrentCustomer / useLoyalty); the strip only reads them and adds cashback.
 */
export default function LoyaltyCartStrip({ customer, onCustomer, points, orderTotal = 0, freeApplied = 0, onCashbackChange, club: clubProp, className = '' }) {
  const own = useClub();
  const club = clubProp || own;
  const { backend, settings } = club;
  const phone = normalizePhone(customer?.phone || customer?.phone_number || '');
  const [member, setMember] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cashbackDeclined, setCashbackDeclined] = useState(false); // the cashier removed the automatic cashback for THIS order
  const [note, setNote] = useState('');
  useEffect(() => {
    let alive = true;
    setCashbackDeclined(false); // a new/cleared customer never inherits a removed/applied cashback
    if (!isMemberPhone(phone)) { setMember(null); return undefined; }
    if (member?.phone === phone) return undefined;
    backend.lookup(phone).then((m) => { if (alive) setMember(m || { id: customer?.id || null, phone, name: customer?.name || '', points: points ?? 0, cashback: null, freeCredits: 0 }); }).catch(() => {});
    return () => { alive = false; };
  }, [phone, backend]); // eslint-disable-line react-hooks/exhaustive-deps
  // Default ON when businesses.settings.loyalty is missing (punch.enabled defaults to true). An explicit all-off hides it.
  const active = useMemo(() => clubActive(settings), [settings]);
  // AUTOMATIC redeem: the whole balance (capped at the order total, never below 0) is applied as a SEPARATE line; the POS keeps
  // total_amount whole. The cashier can remove it for this order (undo). Method (voucher/OTH) is re-checked on the payment screen.
  const cashbackUsed = active && member && !cashbackDeclined ? autoRedeemAmount({ balance: member.cashback, orderTotal }) : 0;
  useEffect(() => { onCashbackChange?.(cashbackUsed); }, [cashbackUsed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!active) return null;

  const attach = (m) => {
    setMember(m);
    onCustomer?.({ ...(customer || {}), id: m.id || customer?.id, name: m.name || customer?.name || '', phone: m.phone, phone_number: m.phone, loyalty_coffee_count: m.points });
  };
  const redeemPunch = async () => {
    setBusy(true);
    const r = await backend.redeemPunch(member, settings).catch(() => ({ ok: false }));
    setBusy(false);
    if (r.ok && r.member) { setMember(r.member); setNote(r.viaPos ? tr('המשקה החינמי יורד בתשלום') : tr('משקה חינם מומש')); }
  };
  const autoLinked = customer?.loyalty_source === 'reservation';
  const shownPoints = member?.demo ? member.points : (points ?? member?.points);
  return (
    <div className={`flex flex-col gap-1.5 ${className}`} data-testid="loyalty-strip">
      {member && isMemberPhone(phone)
        ? <MemberBadge member={member} settings={settings} points={shownPoints} orderTotal={orderTotal} autoLinked={autoLinked} freeApplied={member.demo ? 0 : freeApplied}
            cashbackUsed={cashbackUsed} cashbackDeclined={cashbackDeclined} busy={busy} onRedeemPunch={redeemPunch}
            onUndoCashback={() => setCashbackDeclined(true)} onApplyCashback={() => setCashbackDeclined(false)}
            onClear={() => { setMember(null); setNote(''); setCashbackDeclined(false); onCustomer?.(null); }} />
        : <MemberLookup backend={backend} settings={settings} onMember={(m) => attach(m)} />}
      {note && <p data-testid="loyalty-note" className="px-1 text-[11px] font-semibold text-slate-500">{note}</p>}
    </div>
  );
}
