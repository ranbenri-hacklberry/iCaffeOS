import React, { useMemo } from 'react';
import { Search, ShoppingCart, Plus } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { useAuth } from '@/context/AuthContext';
import { useMenuItems } from '@/pages/menu-ordering-interface/hooks/useMenuItems';

function categoryLabel(cat) {
    return (cat?.name_he || cat?.name || '').trim();
}

function lookupCategory(item, categories) {
    const match = categories.find((cat) =>
        String(cat.id) === String(item.category) ||
        String(cat.id) === String(item.category_id) ||
        cat.name === item.db_category ||
        cat.name_he === item.db_category,
    );
    return categoryLabel(match) || item.db_category || '';
}

export default function PosLivePreview() {
    const { currentUser } = useAuth();
    const businessId = currentUser?.business_id
        || (typeof localStorage !== 'undefined' && (localStorage.getItem('business_id') || localStorage.getItem('businessId')))
        || null;
    const { menuItems, categories, isHydrated } = useMenuItems(undefined, businessId);

    const chips = useMemo(() => categories.slice(0, 6), [categories]);
    const items = useMemo(() => (menuItems || []).slice(0, 12), [menuItems]);

    return (
        <div className="h-full w-full bg-[#F8FAFC] flex flex-col font-heebo overflow-hidden" dir={uiDir()} data-testid="pos-live-preview">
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
                        <span className="px-3 py-1.5 rounded-full text-sm font-bold border bg-slate-900 text-white border-slate-900">
                            {tr('הכל')}
                        </span>
                        {chips.map((cat) => (
                            <span key={cat.id || categoryLabel(cat)} className="px-3 py-1.5 rounded-full text-sm font-bold border bg-white text-slate-600 border-[#E2E8F0]">
                                {categoryLabel(cat)}
                            </span>
                        ))}
                    </div>
                    <div className="grid grid-cols-4 gap-3 overflow-hidden">
                        {items.map((item) => (
                            <div
                                key={item.id || item.name}
                                className={`bg-white border border-[#E2E8F0] rounded-2xl p-3 shadow-[0_1px_2px_rgba(15,23,42,.04)] min-h-[120px] flex flex-col ${item.available === false ? 'opacity-50' : ''}`}
                            >
                                <div className="text-base font-extrabold text-slate-900 leading-tight">{item.name}</div>
                                <div className="text-xs font-medium text-slate-400 mt-1">{lookupCategory(item, categories)}</div>
                                <div className="mt-auto flex items-center justify-between pt-2">
                                    <span className="text-sm font-black text-slate-800">₪{item.price ?? ''}</span>
                                    <span className="w-8 h-8 rounded-xl bg-[#16A34A] text-white flex items-center justify-center">
                                        <Plus size={16} />
                                    </span>
                                </div>
                            </div>
                        ))}
                        {isHydrated && items.length === 0 ? (
                            <div className="col-span-4 text-sm font-medium text-slate-400 pt-8">{tr('אין פריטים בתפריט')}</div>
                        ) : null}
                    </div>
                </main>
                <aside className="w-[320px] shrink-0 bg-white border-s border-[#E2E8F0] flex flex-col">
                    <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center gap-2">
                        <ShoppingCart size={18} className="text-slate-500" />
                        <h2 className="text-lg font-black text-slate-900">{tr('ההזמנה')}</h2>
                    </div>
                    <div className="flex-1 p-4 flex items-center justify-center">
                        <div className="text-sm font-medium text-slate-400">{tr('העגלה ריקה')}</div>
                    </div>
                    <div className="p-4 border-t border-[#E2E8F0]">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-sm font-bold text-slate-500">{tr('סה״כ')}</span>
                            <span className="text-xl font-black text-slate-900">₪0</span>
                        </div>
                        <div className="w-full h-[52px] rounded-xl bg-[#16A34A] text-white text-lg font-bold flex items-center justify-center">
                            {tr('תשלום')}
                        </div>
                    </div>
                </aside>
            </div>
        </div>
    );
}
