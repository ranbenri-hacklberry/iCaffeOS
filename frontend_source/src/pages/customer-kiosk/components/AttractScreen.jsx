import React from 'react';
import { Utensils, ShoppingBag } from 'lucide-react';
import LanguageSwitcher from './LanguageSwitcher';
import KioskImage from './KioskImage';

/** Idle / attract screen: brand, rotating dish mosaic, order-type choice, language. */
const AttractScreen = ({ t, lang, setLang, businessName, heroItems = [], onStart, isLandscape }) => {
  const tiles = heroItems.slice(0, isLandscape ? 6 : 4);
  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-slate-900 text-white">
      <div className={`grid flex-1 gap-3 p-6 ${isLandscape ? 'grid-cols-[1.1fr_1fr]' : 'grid-rows-[1fr_auto]'}`}>
        {/* Mosaic */}
        <div className={`grid gap-3 ${isLandscape ? 'grid-cols-3 content-center' : 'grid-cols-2 content-center px-6'}`}>
          {tiles.map((it, i) => (
            <div key={it.id} className="kiosk-float" style={{ animationDelay: `${i * 0.6}s` }}>
              <KioskImage src={it.image_url} alt={it.name} rounded="rounded-3xl" className="ring-1 ring-white/10" />
            </div>
          ))}
        </div>

        {/* Call to action */}
        <div className={`flex flex-col justify-center gap-6 ${isLandscape ? 'px-8' : 'items-center px-6 pb-4 text-center'}`}>
          <div>
            <p className="text-lg font-bold text-orange-400">{t('welcome')}</p>
            <h1 className="mt-1 text-[44px] font-extrabold leading-tight tracking-tight">{businessName}</h1>
            <p className="mt-2 text-xl font-medium text-white/70">{t('orderHereSub')}</p>
          </div>

          <div className={`grid w-full max-w-[520px] grid-cols-2 gap-4`}>
            <button
              type="button"
              onClick={() => onStart('dine_in')}
              className="flex min-h-[132px] flex-col items-center justify-center gap-3 rounded-3xl bg-orange-500 px-4 text-white transition-colors active:bg-orange-600"
            >
              <Utensils size={34} strokeWidth={2.2} />
              <span className="text-2xl font-extrabold">{t('dineIn')}</span>
            </button>
            <button
              type="button"
              onClick={() => onStart('takeaway')}
              className="flex min-h-[132px] flex-col items-center justify-center gap-3 rounded-3xl bg-white px-4 text-slate-900 transition-colors active:bg-slate-200"
            >
              <ShoppingBag size={34} strokeWidth={2.2} />
              <span className="text-2xl font-extrabold">{t('takeaway')}</span>
            </button>
          </div>
          <p className="kiosk-pulse text-lg font-bold text-white/80">{t('tapToOrder')}</p>
        </div>
      </div>

      <div className="flex items-center justify-center pb-6">
        <LanguageSwitcher lang={lang} onChange={setLang} dark />
      </div>
    </div>
  );
};

export default AttractScreen;
