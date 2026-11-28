/**
 * Customer self-service kiosk (/kiosk).
 * Fullscreen touch flow: attract → menu → item (+ add-ons) → cart → summary → confirmation.
 * Orders go through submit_order_v3 (same pipeline as the POS → KDS), unpaid, "pay at the counter".
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RotateCcw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import PinCodeModal from '@/components/PinCodeModal';
import { makeT, getDir, localName } from './kioskI18n';
import { useKioskMenu } from './useKioskMenu';
import { addLine, cartTotal, submitKioskOrder } from './kioskOrder';
import AttractScreen from './components/AttractScreen';
import ItemCard from './components/ItemCard';
import ItemSheet from './components/ItemSheet';
import CartPanel, { CartBar } from './components/CartPanel';
import SummaryScreen from './components/SummaryScreen';
import ConfirmationScreen from './components/ConfirmationScreen';
import IdleModal from './components/IdleModal';
import LanguageSwitcher from './components/LanguageSwitcher';
import KioskImage from './components/KioskImage';
import './kiosk.css';

const IDLE_MS = 60_000;        // ask "still there?" after 60s without touch
const IDLE_EMPTY_MS = 40_000;  // empty cart on the menu → straight back to attract

const useViewport = () => {
  const get = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [vp, setVp] = useState(get);
  useEffect(() => {
    const on = () => setVp(get());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return vp;
};

const CustomerKiosk = () => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const businessId = currentUser?.business_id || localStorage.getItem('business_id') || localStorage.getItem('businessId');
  const businessName = currentUser?.business_name || localStorage.getItem('business_name') || 'iCaffeOS';

  const { w, h } = useViewport();
  const isLandscape = w >= h;

  const [lang, setLang] = useState('he');
  const t = useMemo(() => makeT(lang), [lang]);
  const dir = getDir(lang);

  const { categories, items, byCategory, status, reload } = useKioskMenu(businessId);

  const [screen, setScreen] = useState('attract'); // attract | menu | summary | done
  const [orderType, setOrderType] = useState('dine_in');
  const [activeCat, setActiveCat] = useState(null);
  const [openItem, setOpenItem] = useState(null);
  const [lines, setLines] = useState([]);
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null); // { orderNumber, total, name }
  const [idle, setIdle] = useState(false);
  const [showPin, setShowPin] = useState(false);

  useEffect(() => {
    if (!activeCat && categories.length) setActiveCat(String(categories[0].id));
  }, [categories, activeCat]);

  const resetSession = useCallback(() => {
    setLines([]); setName(''); setError(null); setOpenItem(null); setDone(null); setIdle(false);
    setActiveCat(categories.length ? String(categories[0].id) : null);
    setLang('he');
    setScreen('attract');
  }, [categories]);

  // ── Idle handling ──
  const lastTouch = useRef(Date.now());
  useEffect(() => {
    const bump = () => { lastTouch.current = Date.now(); };
    window.addEventListener('pointerdown', bump, true);
    window.addEventListener('keydown', bump, true);
    return () => { window.removeEventListener('pointerdown', bump, true); window.removeEventListener('keydown', bump, true); };
  }, []);
  useEffect(() => {
    if (screen !== 'menu' && screen !== 'summary') return undefined;
    lastTouch.current = Date.now();
    const id = setInterval(() => {
      if (idle || sending) return;
      const quiet = Date.now() - lastTouch.current;
      if (screen === 'menu' && !lines.length && !openItem && quiet > IDLE_EMPTY_MS) resetSession();
      else if (quiet > IDLE_MS) setIdle(true);
    }, 1000);
    return () => clearInterval(id);
  }, [screen, idle, sending, lines.length, openItem, resetSession]);

  // ── Staff exit: long-press the brand for 2s → admin PIN ──
  const pressTimer = useRef(null);
  const startPress = () => { pressTimer.current = setTimeout(() => setShowPin(true), 2000); };
  const endPress = () => { clearTimeout(pressTimer.current); };

  // ── Cart ops ──
  const qtyByItem = useMemo(() => {
    const m = {}; lines.forEach((l) => { m[l.item.id] = (m[l.item.id] || 0) + l.quantity; }); return m;
  }, [lines]);
  const handleAdd = (item, selectedOptions, qty) => { setLines((ls) => addLine(ls, item, selectedOptions, qty)); setOpenItem(null); };
  const setQty = (key, q) => setLines((ls) => (q <= 0 ? ls.filter((l) => l.key !== key) : ls.map((l) => (l.key === key ? { ...l, quantity: q } : l))));
  const remove = (key) => setLines((ls) => ls.filter((l) => l.key !== key));
  useEffect(() => { if (screen === 'summary' && !lines.length) setScreen('menu'); }, [screen, lines.length]);

  const submit = async () => {
    if (sending) return;
    setSending(true); setError(null);
    try {
      const res = await submitKioskOrder(supabase, { lines, businessId, customerName: name, orderType });
      if (!res.ok) { setError(res.error === 'offline' ? 'offline' : 'error'); return; }
      setDone({ orderNumber: res.orderNumber, total: cartTotal(lines), name: name.trim() });
      setLines([]);
      setScreen('done');
    } catch (e) {
      console.error('[kiosk] submit failed', e);
      setError('error');
    } finally {
      setSending(false);
    }
  };

  const heroItems = useMemo(() => items.filter((i) => i.image_url && i.is_in_stock !== false), [items]);
  const visibleItems = byCategory.get(String(activeCat)) || [];
  const activeCategory = categories.find((c) => String(c.id) === String(activeCat));
  const gridCols = (() => {
    const content = isLandscape ? w - 200 - 340 : w;
    return content >= 1000 ? 'grid-cols-4' : 'grid-cols-3';
  })();

  let body;
  if (screen === 'attract') {
    body = (
      <AttractScreen t={t} lang={lang} setLang={setLang} businessName={businessName} heroItems={heroItems}
        isLandscape={isLandscape} onStart={(type) => { setOrderType(type); setScreen('menu'); }} />
    );
  } else if (screen === 'summary') {
    body = (
      <SummaryScreen lines={lines} lang={lang} dir={dir} t={t} onQty={setQty} onRemove={remove}
        onBack={() => setScreen('menu')} onSubmit={submit} name={name} setName={setName}
        sending={sending} error={error} orderType={orderType} isLandscape={isLandscape} />
    );
  } else if (screen === 'done') {
    body = <ConfirmationScreen t={t} orderNumber={done?.orderNumber} total={done?.total} customerName={done?.name} onDone={resetSession} />;
  } else {
    body = (
      <div className="flex h-full flex-col bg-slate-50">
        {/* Header */}
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <button type="button" onPointerDown={startPress} onPointerUp={endPress} onPointerLeave={endPress}
            onContextMenu={(e) => e.preventDefault()} aria-label={businessName}
            className="flex min-w-0 items-center gap-3 rounded-2xl text-start">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-[18px] font-extrabold text-orange-400">
              {businessName.trim().charAt(0)}
            </span>
            <span className="truncate text-[19px] font-extrabold text-slate-900">{businessName}</span>
          </button>
          <div className="ms-auto flex items-center gap-2">
            <LanguageSwitcher lang={lang} onChange={setLang} />
            <button type="button" onClick={resetSession} aria-label={t('startOver')}
              className="flex h-[52px] items-center gap-2 rounded-2xl bg-slate-100 px-4 text-[15px] font-bold text-slate-700 active:bg-slate-200">
              <RotateCcw size={18} /> {isLandscape ? t('startOver') : null}
            </button>
          </div>
        </header>

        {/* Portrait: category chips */}
        {!isLandscape && (
          <nav className="kiosk-scroll-x flex gap-2 overflow-x-auto border-b border-slate-200 bg-white px-4 py-3">
            {categories.map((c) => {
              const on = String(c.id) === String(activeCat);
              return (
                <button key={c.id} type="button" onClick={() => setActiveCat(String(c.id))}
                  className={`h-12 shrink-0 rounded-2xl px-5 text-[16px] font-bold transition-colors ${on ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 active:bg-slate-200'}`}>
                  {localName(c, lang)}
                </button>
              );
            })}
          </nav>
        )}

        <div className="flex min-h-0 flex-1">
          {/* Landscape: category rail */}
          {isLandscape && (
            <nav className="w-[200px] shrink-0 overflow-y-auto border-e border-slate-200 bg-white p-3">
              {categories.map((c) => {
                const on = String(c.id) === String(activeCat);
                const thumb = (byCategory.get(String(c.id)) || []).find((i) => i.image_url)?.image_url;
                return (
                  <button key={c.id} type="button" onClick={() => setActiveCat(String(c.id))}
                    className={`mb-1.5 flex w-full items-center gap-2.5 rounded-2xl p-2 text-start transition-colors ${on ? 'bg-orange-50 ring-1 ring-orange-200' : 'active:bg-slate-100'}`}>
                    <span className="w-11 shrink-0"><KioskImage src={thumb} alt={localName(c, lang)} rounded="rounded-xl" /></span>
                    <span className={`text-[15px] font-bold leading-tight break-words ${on ? 'text-orange-700' : 'text-slate-700'}`}>{localName(c, lang)}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Grid */}
          <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
            {status === 'loading' && <p className="p-10 text-center text-[17px] font-bold text-slate-400">{t('loading')}</p>}
            {(status === 'empty' || status === 'error') && (
              <div className="p-10 text-center">
                <p className="text-[17px] font-bold text-slate-500">{t('noMenu')}</p>
                {status === 'error' && <button type="button" onClick={reload} className="mt-4 h-12 rounded-2xl bg-slate-900 px-6 font-bold text-white">{t('tryAgain')}</button>}
              </div>
            )}
            {status === 'ready' && (
              <>
                <h2 className="mb-4 text-[22px] font-extrabold text-slate-900">{localName(activeCategory, lang) || t('menu')}</h2>
                <div className={`grid gap-4 ${gridCols}`}>
                  {visibleItems.map((it) => (
                    <ItemCard key={it.id} item={it} lang={lang} t={t} onOpen={setOpenItem} qtyInCart={qtyByItem[it.id] || 0} />
                  ))}
                </div>
              </>
            )}
          </main>

          {isLandscape && (
            <CartPanel lines={lines} lang={lang} t={t} onQty={setQty} onRemove={remove} orderType={orderType} onReview={() => setScreen('summary')} />
          )}
        </div>

        {!isLandscape && <CartBar lines={lines} t={t} onReview={() => setScreen('summary')} />}

        {openItem && (
          <ItemSheet key={openItem.id} item={openItem} lang={lang} t={t} isLandscape={isLandscape}
            onClose={() => setOpenItem(null)} onAdd={handleAdd} />
        )}
      </div>
    );
  }

  return (
    <div className="customer-kiosk fixed inset-0 z-[60] bg-slate-50" dir={dir} lang={lang} data-kiosk-screen={screen}>
      {body}
      {idle && <IdleModal t={t} onContinue={() => { lastTouch.current = Date.now(); setIdle(false); }} onReset={resetSession} />}
      <PinCodeModal isOpen={showPin} onClose={() => setShowPin(false)} featureName={t('staffExit')}
        onSuccess={() => { setShowPin(false); navigate('/mode-selection'); }} />
    </div>
  );
};

export default CustomerKiosk;
