import React, { useMemo } from 'react';
import { buildTokens } from './tokens';
import { FONTS } from './presets';

/** Renders children with the tokens of `theme` scoped to this subtree only (CSS variables cascade), so a draft can be previewed without touching the app. */
export function ThemeScope({ theme, deviceKind, className = '', children, ...rest }) {
  const info = useMemo(() => buildTokens(theme, { deviceKind, prefersDark: false }), [theme, deviceKind]);
  return (
    <div {...rest} data-theme={info.mode} data-brand-fg={info.brandFg} dir="rtl" className={`bg-background text-foreground ${className}`}
      style={{ ...info.vars, colorScheme: info.mode, fontFamily: (FONTS[info.theme.font] || FONTS.heebo).stack }}>
      {children}
    </div>
  );
}

const Logo = ({ theme, mode, name }) => {
  const src = (mode === 'dark' && theme.logo_dark_url) || theme.logo_url;
  return src ? <img src={src} alt="" className="h-5 w-auto max-w-[56px] object-contain" /> : <span className="grid h-5 w-5 place-items-center rounded-lg bg-primary text-[9px] font-black text-primary-foreground">{name.slice(0, 1)}</span>;
};

const ITEMS = [['אספרסו', '12'], ['קפוצ׳ינו', '16'], ['קרואסון', '14'], ['שקשוקה', '42']];

export function PosMock({ theme, name = 'iCaffe' }) {
  return (
    <ThemeScope theme={theme} deviceKind="pos" className="overflow-hidden rounded-2xl border border-slate-200 text-[10px]" data-testid="mock-pos">
      <div className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-2.5 py-1.5"><Logo theme={theme} mode={buildTokens(theme, { deviceKind: 'pos' }).mode} name={name} /><b className="text-[11px]">{name}</b><span className="ms-auto text-slate-500">קופה</span></div>
      <div className="flex gap-1 px-2.5 pt-2">
        {['חם', 'קר', 'מאפים'].map((c, i) => <span key={c} className={`rounded-full px-2 py-0.5 font-bold ${i === 0 ? 'bg-orange-500 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}>{c}</span>)}
      </div>
      <div className="grid grid-cols-2 gap-1.5 p-2.5">
        {ITEMS.map(([n, p], i) => (
          <div key={n} className={`rounded-2xl border bg-white p-2 ${i === 1 ? 'border-orange-200 bg-orange-50' : 'border-slate-200'}`}>
            <div className="mb-1 h-6 rounded-lg bg-slate-100" /><div className="font-bold text-slate-900">{n}</div><div className="text-slate-500">₪{p}</div>
          </div>
        ))}
      </div>
      <div className="m-2.5 mt-0 flex items-center justify-between rounded-xl bg-primary px-3 py-2 font-extrabold text-primary-foreground"><span>לתשלום</span><span>₪28</span></div>
    </ThemeScope>
  );
}

export function KdsMock({ theme, name = 'iCaffe' }) {
  const cards = [['#104', 'בזמן', 'text-kds-ontime border-kds-ontime'], ['#103', 'מתעכב', 'text-kds-delayed border-kds-delayed'], ['#101', 'באיחור', 'text-kds-late border-kds-late'], ['#099', 'מוכן', 'text-kds-ready border-kds-ready']];
  return (
    <ThemeScope theme={theme} deviceKind="kds" className="overflow-hidden rounded-2xl border border-slate-200 text-[10px]" data-testid="mock-kds">
      <div className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-2.5 py-1.5"><Logo theme={theme} mode={buildTokens(theme, { deviceKind: 'kds' }).mode} name={name} /><b className="text-[11px]">מטבח</b><span className="ms-auto rounded-full bg-primary px-2 py-0.5 font-bold text-primary-foreground">4 פעילות</span></div>
      <div className="grid grid-cols-2 gap-1.5 p-2.5">
        {cards.map(([id, label, cls]) => (
          <div key={id} className={`rounded-xl border-2 bg-white p-2 ${cls.split(' ')[1]}`}>
            <div className="flex items-center justify-between"><b className="text-slate-900">{id}</b><span className={`font-extrabold ${cls.split(' ')[0]}`}>{label}</span></div>
            <div className="mt-1 text-slate-700">2× אספרסו</div><div className="text-slate-500">1× קרואסון</div>
          </div>
        ))}
      </div>
    </ThemeScope>
  );
}

export function GuestMock({ theme, name = 'iCaffe' }) {
  return (
    <ThemeScope theme={theme} deviceKind="guest" className="mx-auto w-[150px] overflow-hidden rounded-[22px] border-4 border-slate-300 text-[9px]" data-testid="mock-guest">
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-2 py-1.5"><span className="flex items-center gap-1"><Logo theme={theme} mode={buildTokens(theme, { deviceKind: 'guest' }).mode} name={name} /><b>{name}</b></span><span className="rounded-full bg-primary px-1.5 py-0.5 font-extrabold text-primary-foreground">שולחן 4</span></div>
      <div className="space-y-1 p-2">
        {ITEMS.slice(0, 3).map(([n, p]) => <div key={n} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-2 py-1.5"><span className="font-bold text-slate-900">{n}</span><span className="text-slate-500">₪{p}</span></div>)}
      </div>
      <div className="m-2 rounded-full bg-primary py-1.5 text-center font-extrabold text-primary-foreground">הזמנה · 2 פריטים</div>
    </ThemeScope>
  );
}
