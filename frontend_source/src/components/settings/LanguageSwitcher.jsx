import React from 'react';
import { Globe } from 'lucide-react';
import { LANGUAGES, getLang, setLang, tr } from '@/lib/i18n/tr';

/**
 * Per-device interface language picker (Hebrew / English / Arabic).
 * Saved in localStorage; the app reloads to apply direction and texts.
 * variant="card" for settings pages, "compact" for headers/login.
 */
const LanguageSwitcher = ({ variant = 'card', className = '' }) => {
    const current = getLang();
    if (variant === 'compact') {
        return (
            <div className={`inline-flex items-center gap-1 rounded-full bg-white/80 border border-slate-200 p-1 shadow-sm ${className}`} dir="ltr">
                <Globe size={14} className="text-slate-500 mx-1" />
                {LANGUAGES.map(l => (
                    <button key={l.code} type="button" onClick={() => l.code !== current && setLang(l.code)}
                        className={`px-2.5 py-1 rounded-full text-xs font-bold transition-colors ${l.code === current ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                        aria-pressed={l.code === current}>
                        {l.code === 'he' ? 'עב' : l.code === 'ar' ? 'عر' : 'EN'}
                    </button>
                ))}
            </div>
        );
    }
    return (
        <div className={`bg-white rounded-2xl shadow-sm border border-slate-100 p-6 ${className}`}>
            <div className="flex items-center gap-2 mb-1">
                <Globe className="w-5 h-5 text-orange-600" />
                <h2 className="text-xl font-black text-slate-900">{tr("שפת ממשק")}</h2>
            </div>
            <p className="text-slate-500 text-sm mb-4">{tr("השפה נשמרת במכשיר הזה בלבד. נתוני העסק, כמו שמות מוצרים, לא מתורגמים.")}</p>
            <div className="grid grid-cols-3 gap-3">
                {LANGUAGES.map(l => (
                    <button key={l.code} type="button" onClick={() => l.code !== current && setLang(l.code)}
                        className={`rounded-xl border-2 px-4 py-3 text-center font-bold transition-all ${l.code === current ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-slate-200 text-slate-700 hover:border-slate-300'}`}
                        aria-pressed={l.code === current} dir={l.dir}>
                        <div className="text-lg">{l.label}</div>
                        <div className="text-xs font-medium text-slate-400 mt-0.5">{l.dir === 'rtl' ? 'RTL' : 'LTR'}</div>
                    </button>
                ))}
            </div>
        </div>
    );
};

export default LanguageSwitcher;
