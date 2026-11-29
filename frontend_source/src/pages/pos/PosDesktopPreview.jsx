import React from 'react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { Search, ShoppingCart, Plus } from 'lucide-react';

const CATEGORIES = ['הכל', 'קפה', 'מאפים', 'כריכים', 'קינוחים'];
const ITEMS = [
  { name: 'הפוך גדול', price: 18, cat: 'קפה' },
  { name: 'קפה קר', price: 16, cat: 'קפה' },
  { name: 'קרואסון שקדים', price: 14, cat: 'מאפים' },
  { name: 'מאפה שוקולד', price: 15, cat: 'מאפים' },
  { name: 'כריך אבוקדו', price: 32, cat: 'כריכים' },
  { name: 'סלט ישראלי', price: 28, cat: 'כריכים' },
  { name: 'עוגת גבינה', price: 22, cat: 'קינוחים' },
  { name: 'מילקשייק וניל', price: 24, cat: 'קפה' },
];
const CART = [
  { name: 'הפוך גדול', mods: 'סויה · רותח', qty: 2, price: 36 },
  { name: 'קרואסון שקדים', mods: '', qty: 1, price: 14 },
  { name: 'סלט ישראלי', mods: 'פטריות', qty: 1, price: 28 },
];

export default function PosDesktopPreview() {
  return (
    <div className="h-screen w-screen bg-[#F8FAFC] flex flex-col font-heebo overflow-hidden" dir={uiDir()} data-testid="pos-desktop-preview">
      <header className="h-16 shrink-0 bg-white border-b border-[#E2E8F0] flex items-center justify-between px-5">
        <div className="text-sm font-bold text-slate-500">POS</div>
        <div className="flex-1 max-w-md mx-6">
          <div className="flex items-center gap-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl px-3 py-2 text-slate-400">
            <Search size={16} />
            <span className="text-sm font-medium">{tr('חיפוש מנה...')}</span>
          </div>
        </div>
        <div className="text-sm font-bold text-slate-800">{tr('עמדה')} · {tr('פתוח')}</div>
      </header>
      <div className="flex-1 min-h-0 flex">
        <main className="flex-1 min-w-0 p-5 overflow-hidden flex flex-col">
          <div className="flex gap-2 mb-4 shrink-0">
            {CATEGORIES.map((cat, i) => (
              <span
                key={cat}
                className={`px-3 py-1.5 rounded-full text-sm font-bold border ${i === 0 ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-[#E2E8F0]'}`}
              >
                {tr(cat)}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-3 overflow-hidden">
            {ITEMS.map((item) => (
              <div key={item.name} className="bg-white border border-[#E2E8F0] rounded-2xl p-3 shadow-[0_1px_2px_rgba(15,23,42,.04)] min-h-[120px] flex flex-col">
                <div className="text-base font-extrabold text-slate-900 leading-tight">{item.name}</div>
                <div className="text-xs font-medium text-slate-400 mt-1">{item.cat}</div>
                <div className="mt-auto flex items-center justify-between pt-2">
                  <span className="text-sm font-black text-slate-800">₪{item.price}</span>
                  <span className="w-8 h-8 rounded-xl bg-[#16A34A] text-white flex items-center justify-center">
                    <Plus size={16} />
                  </span>
                </div>
              </div>
            ))}
          </div>
        </main>
        <aside className="w-[320px] shrink-0 bg-white border-s border-[#E2E8F0] flex flex-col">
          <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center gap-2">
            <ShoppingCart size={18} className="text-slate-500" />
            <h2 className="text-lg font-black text-slate-900">{tr('ההזמנה')}</h2>
            <span className="ms-auto text-sm font-bold text-slate-500">#142</span>
          </div>
          <div className="flex-1 p-4 space-y-3">
            {CART.map((row) => (
              <div key={row.name} className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-900">{row.name}</div>
                  {row.mods ? <div className="text-xs text-slate-500 mt-0.5">{row.mods}</div> : null}
                </div>
                <div className="text-end shrink-0">
                  <div className="text-xs font-bold text-slate-500">×{row.qty}</div>
                  <div className="text-sm font-black text-slate-800">₪{row.price}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="p-4 border-t border-[#E2E8F0]">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-bold text-slate-500">{tr('סה״כ')}</span>
              <span className="text-xl font-black text-slate-900">₪78</span>
            </div>
            <button type="button" className="w-full h-[52px] rounded-xl bg-[#16A34A] text-white text-lg font-bold">
              {tr('תשלום')}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
