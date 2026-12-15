/**
 * Owner club settings (/loyalty, also the "מועדון" tab in owner settings). iPad 11" first.
 * Top: 3 stat cards from REAL rows only (loyalty_cards / loyalty_transactions) — "—" when there is no data source.
 * Below: 3 switch cards — punch card (9+1), cashback (one %), quick automations (join gift, birthday gift + SMS days).
 * The birthday SMS is configuration only: nothing is sent from this screen or by this module.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Cake, Coffee, Gift, Minus, Plus, Repeat, Sparkles, Users, Wallet, MessageSquare, Monitor } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import UnifiedHeader from '@/components/UnifiedHeader';
import { categoryOptions, resetLoyaltyDemo } from './loyaltyData';
import { HOT_DRINKS, cashbackEarned, formatShekel } from './loyaltyLogic';
import { PunchCircles } from './MemberBadge';
import { useClub } from './useClub';
import './loyalty.css';

export function Switch({ on, onChange, id, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} data-testid={id} onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-slate-900' : 'bg-slate-200'}`}>
      <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'start-[22px]' : 'start-0.5'}`} />
    </button>
  );
}

function Stepper({ value, onChange, min, max, step = 1, id, suffix = '', render }) {
  return (
    <div className="flex h-11 items-center rounded-xl border border-slate-200 bg-white" data-testid={id}>
      <button type="button" data-testid={`${id}-minus`} onClick={() => onChange(Math.max(min, +(value - step).toFixed(2)))} disabled={value <= min} className="flex h-full w-10 items-center justify-center text-slate-500 disabled:text-slate-200" aria-label="-"><Minus size={16} /></button>
      <span dir="ltr" className="club-num min-w-[3.25rem] text-center text-[16px] font-extrabold text-slate-900" data-testid={`${id}-value`}>{render ? render(value) : `${value}${suffix}`}</span>
      <button type="button" data-testid={`${id}-plus`} onClick={() => onChange(Math.min(max, +(value + step).toFixed(2)))} disabled={value >= max} className="flex h-full w-10 items-center justify-center text-slate-500 disabled:text-slate-200" aria-label="+"><Plus size={16} /></button>
    </div>
  );
}

function ItemPicker({ value, menu, onChange, id, placeholder }) {
  return (
    <select data-testid={id} value={value || ''} onChange={(e) => { const m = menu.find((x) => x.id === e.target.value); onChange(m ? { itemId: m.id, itemName: m.name } : { itemId: null, itemName: '' }); }}
      className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-[14px] font-semibold text-slate-800 outline-none focus:border-slate-900">
      <option value="">{placeholder}</option>
      {menu.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>
  );
}

function Stat({ icon: Icon, value, label, id, loading }) {
  return (
    <div data-testid={id} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><Icon size={19} strokeWidth={2.2} /></span>
      <div className="min-w-0">
        <b className="club-num block text-[26px] font-black leading-none text-slate-900" data-testid={`${id}-value`}>{loading ? '·' : value == null ? '—' : value.toLocaleString('he-IL')}</b>
        <span className="mt-1 block truncate text-[12px] font-medium text-slate-500">{label}</span>
      </div>
    </div>
  );
}

function Card({ icon: Icon, title, on, onToggle, id, children }) {
  return (
    <section data-testid={id} data-on={on ? '1' : '0'} className={`flex flex-col rounded-2xl border bg-white p-4 transition-colors ${on ? 'border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,.06)]' : 'border-slate-200'}`}>
      <header className="flex items-center gap-2.5">
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${on ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-400'}`}><Icon size={18} strokeWidth={2.2} /></span>
        <h3 className="flex-1 text-[15px] font-extrabold text-slate-900">{title}</h3>
        {onToggle && <Switch id={`${id}-switch`} on={on} onChange={onToggle} label={title} />}
      </header>
      <div className={`mt-4 flex flex-1 flex-col gap-3 transition-opacity ${on || !onToggle ? '' : 'pointer-events-none opacity-35'}`}>{children}</div>
    </section>
  );
}

function AutoRow({ icon: Icon, label, on, onToggle, id, children }) {
  return (
    <div data-testid={id} data-on={on ? '1' : '0'} className="rounded-xl bg-slate-50 p-3">
      <div className="flex items-center gap-2">
        <Icon size={16} className={on ? 'text-slate-900' : 'text-slate-400'} />
        <b className="flex-1 text-[13px] font-bold text-slate-800">{label}</b>
        <Switch id={`${id}-switch`} on={on} onChange={onToggle} label={label} />
      </div>
      <div className={`mt-2.5 flex flex-col gap-2 ${on ? '' : 'pointer-events-none opacity-35'}`}>{children}</div>
    </div>
  );
}

export default function LoyaltySettings({ embedded = false, club: clubProp }) {
  const navigate = useNavigate();
  const own = useClub();
  const club = clubProp || own;
  const { backend, businessId, demo, settings: s, save } = club;
  const [menu, setMenu] = useState([]);
  const [stats, setStats] = useState(undefined); // undefined = loading, null = no data source
  useEffect(() => { let a = true; backend.menu(businessId).then((m) => a && setMenu(m || [])).catch(() => a && setMenu([])); return () => { a = false; }; }, [backend, businessId]);
  useEffect(() => { let a = true; backend.overview(businessId).then((v) => a && setStats(v)).catch(() => a && setStats(null)); return () => { a = false; }; }, [backend, businessId]);
  const cats = useMemo(() => categoryOptions(menu), [menu]);
  const set = (path, patch) => save({ ...s, [path]: { ...s[path], ...patch } });
  const exampleTotal = 100;

  const body = (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 p-4" data-testid="loyalty-settings" dir={uiDir()}>
      <div className="flex items-center gap-2">
        <h1 className="text-[20px] font-black text-slate-900">{tr('מועדון לקוחות')}</h1>
        {demo && <span data-testid="demo-label" className="rounded-full border border-slate-300 px-2 py-0.5 text-[11px] font-bold text-slate-500">{tr('דמו · נתוני דוגמה במכשיר הזה')}</span>}
        <div className="ms-auto flex items-center gap-2">
          {demo && <button type="button" data-testid="reset-demo" onClick={() => { resetLoyaltyDemo(); backend.overview(businessId).then(setStats); }} className="h-9 rounded-xl px-3 text-[12px] font-semibold text-slate-500 hover:bg-slate-100">{tr('איפוס דמו')}</button>}
          <button type="button" data-testid="open-pos" onClick={() => navigate('/')} className="flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[12px] font-bold text-slate-700"><Monitor size={14} />{tr('לקופה')}</button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3" data-testid="loyalty-stats" data-source={stats?.source || 'none'}>
        <Stat id="stat-members" icon={Users} value={stats?.members ?? null} loading={stats === undefined} label={tr('חברי מועדון')} />
        <Stat id="stat-returning" icon={Repeat} value={stats?.returning ?? null} loading={stats === undefined} label={tr('חוזרים החודש')} />
        <Stat id="stat-rewards" icon={Gift} value={stats?.rewards ?? null} loading={stats === undefined} label={tr('הטבות שמומשו')} />
      </div>
      {stats === null && <p data-testid="stats-empty" className="-mt-2 px-1 text-[11px] text-slate-400">{tr('אין עדיין נתוני מועדון מהקופה')}</p>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Card id="card-punch" icon={Coffee} title={tr('כרטיסייה')} on={s.punch.enabled} onToggle={(v) => set('punch', { enabled: v })}>
          <div className="flex items-center justify-center rounded-xl bg-slate-50 py-3" data-testid="punch-preview">
            <PunchCircles filled={Math.min(7, s.punch.paid)} paid={s.punch.paid} ready={false} size={s.punch.paid > 12 ? 'sm' : 'md'} />
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-slate-500">{tr('נספר בכרטיסייה')}</span>
            <select data-testid="punch-category" value={s.punch.category} onChange={(e) => set('punch', { category: e.target.value })}
              className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-[14px] font-semibold text-slate-800 outline-none focus:border-slate-900">
              {cats.map((c) => <option key={c.id} value={c.id}>{c.id === HOT_DRINKS ? tr(c.label) : c.label}</option>)}
            </select>
          </label>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500">{tr('ניקובים')}</span>
            <Stepper id="punch-paid" value={s.punch.paid} min={2} max={20} onChange={(v) => set('punch', { paid: v })} render={(v) => `${v}+1`} />
          </div>
        </Card>

        <Card id="card-cashback" icon={Wallet} title={tr('קאשבק')} on={s.cashback.enabled} onToggle={(v) => set('cashback', { enabled: v })}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500">{tr('מכל הזמנה')}</span>
            <Stepper id="cashback-pct" value={s.cashback.percent} min={0.5} max={30} step={0.5} onChange={(v) => set('cashback', { percent: v })} suffix="%" />
          </div>
          <div className="flex gap-1.5" data-testid="cashback-presets">
            {[3, 5, 10].map((p) => (
              <button key={p} type="button" data-testid={`cashback-preset-${p}`} onClick={() => set('cashback', { percent: p })}
                className={`h-9 flex-1 rounded-xl text-[13px] font-bold ${s.cashback.percent === p ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}><span dir="ltr">{p}%</span></button>
            ))}
          </div>
          <div className="mt-auto flex items-center justify-center gap-2 rounded-xl bg-slate-50 py-3 text-[14px] font-bold text-slate-700" data-testid="cashback-example">
            <span className="club-num">{formatShekel(exampleTotal)}</span><span className="text-slate-300">{uiDir() === 'rtl' ? '←' : '→'}</span>
            <span className="club-num text-slate-900">{formatShekel(cashbackEarned(exampleTotal, s.cashback.percent))}</span>
            <span className="text-[11px] font-medium text-slate-400">{tr('לביקור הבא')}</span>
          </div>
        </Card>

        <Card id="card-auto" icon={Sparkles} title={tr('אוטומציות')} on={s.joinGift.enabled || s.birthday.enabled}>
          <AutoRow id="auto-join" icon={Gift} label={tr('מתנת הצטרפות')} on={s.joinGift.enabled} onToggle={(v) => set('joinGift', { enabled: v })}>
            <ItemPicker id="join-item" value={s.joinGift.itemId} menu={menu} placeholder={tr('בחירת פריט')} onChange={(x) => set('joinGift', x)} />
          </AutoRow>
          <AutoRow id="auto-birthday" icon={Cake} label={tr('יום הולדת')} on={s.birthday.enabled} onToggle={(v) => set('birthday', { enabled: v })}>
            <ItemPicker id="birthday-item" value={s.birthday.itemId} menu={menu} placeholder={tr('בחירת פריט')} onChange={(x) => set('birthday', x)} />
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-500"><MessageSquare size={12} />{tr('SMS לפני')}</span>
              <Stepper id="birthday-days" value={s.birthday.daysBefore} min={0} max={14} onChange={(v) => set('birthday', { daysBefore: v })} render={(v) => <span dir="rtl">{v} {tr('ימים')}</span>} />
            </div>
          </AutoRow>
        </Card>
      </div>
    </div>
  );
  if (embedded) return body;
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 font-heebo text-slate-900" dir={uiDir()} data-testid="loyalty-shell">
      <UnifiedHeader onHome={() => navigate('/mode-selection')} />
      <main className="flex-1 overflow-y-auto">{body}</main>
    </div>
  );
}
