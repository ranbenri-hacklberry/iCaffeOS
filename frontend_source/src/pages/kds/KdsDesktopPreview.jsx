import React, { useMemo } from 'react';
import { applyDocumentLang, getLang, setLang, tr, uiDir } from '@/lib/i18n/tr';
import { useSearchParams } from 'react-router-dom';
import OrderCard from '@/pages/kds/components/OrderCard';
import { buildRefinedKdsMockOrders } from '@/pages/kds/lib/kdsDesignMocks';

export default function KdsDesktopPreview() {
  const [params] = useSearchParams();
  const requestedLang = (params.get('lang') || '').split('-')[0];
  if (requestedLang && requestedLang !== getLang()) {
    setLang(requestedLang, { reload: false });
    applyDocumentLang();
  }

  const { currentOrders, completedOrders } = useMemo(() => buildRefinedKdsMockOrders(), []);

  return (
    <div className="h-screen w-screen bg-[#F8FAFC] flex flex-col font-heebo overflow-hidden" dir={uiDir()} data-testid="kds-desktop-preview">
      <div className="h-16 shrink-0 bg-white border-b border-[#E2E8F0] grid grid-cols-3 items-center px-5">
        <div className="text-sm font-bold text-slate-500">{tr("מבט-על למנהל")}</div>
        <div className="text-center">
          <div className="text-2xl font-bold text-slate-900 tabular-nums">12:04</div>
        </div>
        <div className="justify-self-end text-sm font-medium text-slate-500">{tr("צ׳קר")} · {tr("פעיל")}</div>
      </div>
      <div className="flex-1 min-h-0 flex flex-col">
        <section className="flex-1 min-h-0 bg-[#F1F5F9] border-b border-[#E2E8F0] p-5 overflow-hidden" data-testid="kds-desktop-zone-preparing">
          <div className="flex items-center gap-2 mb-3 text-[15px] font-bold text-slate-700">
            {tr("בטיפול")}
            <span className="bg-white border border-[#E2E8F0] rounded-full px-2.5 text-sm tabular-nums">{currentOrders.length}</span>
          </div>
          <div className="grid grid-cols-[repeat(4,310px)] auto-rows-[368px] gap-3.5 justify-start">
            {currentOrders.map((order) => (
              <OrderCard key={order.id} order={order} onOrderStatusUpdate={async () => {}} />
            ))}
          </div>
        </section>
        <section className="flex-1 min-h-0 bg-white p-5 overflow-hidden" data-testid="kds-desktop-zone-ready">
          <div className="flex items-center gap-2 mb-3 text-[15px] font-bold text-slate-700">
            {tr("מוכן למסירה")}
            <span className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#16A34A] rounded-full px-2.5 text-sm tabular-nums">{completedOrders.length}</span>
          </div>
          <div className="grid grid-cols-[repeat(4,310px)] auto-rows-[368px] gap-3.5 justify-start">
            {completedOrders.map((order) => (
              <OrderCard key={order.id} order={order} isReady onOrderStatusUpdate={async () => {}} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
