import React from 'react';
import { KIOSK_LANGS } from '../kioskI18n';

const LanguageSwitcher = ({ lang, onChange, dark = false }) => (
  <div className={`inline-flex items-center gap-1 rounded-2xl p-1 ${dark ? 'bg-white/10' : 'bg-slate-100'}`} role="group" aria-label="Language">
    {KIOSK_LANGS.map((l) => {
      const active = l.code === lang;
      return (
        <button
          key={l.code}
          type="button"
          lang={l.code}
          dir={l.dir}
          onClick={() => onChange(l.code)}
          aria-pressed={active}
          className={`min-h-[44px] min-w-[76px] rounded-xl px-3 text-[15px] font-bold transition-colors ${
            active
              ? (dark ? 'bg-white text-slate-900' : 'bg-white text-slate-900 shadow-sm')
              : (dark ? 'text-white/80 active:bg-white/10' : 'text-slate-600 active:bg-slate-200')
          }`}
        >
          {l.label}
        </button>
      );
    })}
  </div>
);

export default LanguageSwitcher;
