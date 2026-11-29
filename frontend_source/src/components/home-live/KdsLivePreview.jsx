import React, { useEffect, useState } from 'react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { useAuth } from '@/context/AuthContext';
import { useKdsLiveOrders } from '@/hooks/useKdsLiveOrders';
import OrderCard from '@/pages/kds/components/OrderCard';
import '@/pages/kds/kds-ticket-grid.css';

const noop = async () => {};

function useClock(paused) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        if (paused) return undefined;
        const id = setInterval(() => setNow(new Date()), 30000);
        return () => clearInterval(id);
    }, [paused]);
    return now.toLocaleTimeString('he-IL', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Jerusalem',
    });
}

export default function KdsLivePreview({ paused = false, enabled = true }) {
    const { currentUser } = useAuth();
    const businessId = currentUser?.business_id
        || (typeof localStorage !== 'undefined' && (localStorage.getItem('business_id') || localStorage.getItem('businessId')))
        || null;
    const { currentOrders, completedOrders } = useKdsLiveOrders({
        businessId,
        enabled,
        paused,
    });
    const clock = useClock(paused);

    return (
        <div className="h-full w-full bg-[#F8FAFC] flex flex-col font-heebo overflow-hidden" dir={uiDir()} data-testid="kds-live-preview">
            <div className="h-16 shrink-0 bg-white border-b border-[#E2E8F0] grid grid-cols-3 items-center px-5">
                <div className="text-sm font-bold text-slate-500">KDS</div>
                <div className="text-center">
                    <div className="text-2xl font-bold text-slate-900 tabular-nums">{clock}</div>
                </div>
                <div className="justify-self-end text-sm font-medium text-slate-500">{tr("צ׳קר")} · {tr("פעיל")}</div>
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
                <section className="flex-1 min-h-0 bg-[#F1F5F9] border-b border-[#E2E8F0] p-5 overflow-hidden flex flex-col" data-testid="kds-live-zone-preparing">
                    <div className="flex items-center gap-2 mb-3 text-[15px] font-bold text-slate-700 shrink-0">
                        {tr('בטיפול')}
                        <span className="bg-white border border-[#E2E8F0] rounded-full px-2.5 text-sm tabular-nums">{currentOrders.length}</span>
                    </div>
                    <div className="kds-ticket-scroll flex-1 min-h-0 overflow-hidden">
                        <div className="kds-ticket-grid">
                            {currentOrders.slice(0, 8).map((order) => (
                                <div key={order.id} className="kds-card-item flex-shrink-0">
                                    <OrderCard order={order} onOrderStatusUpdate={noop} />
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
                <section className="flex-1 min-h-0 bg-white p-5 overflow-hidden flex flex-col" data-testid="kds-live-zone-ready">
                    <div className="flex items-center gap-2 mb-3 text-[15px] font-bold text-slate-700 shrink-0">
                        {tr('מוכן למסירה')}
                        <span className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#16A34A] rounded-full px-2.5 text-sm tabular-nums">{completedOrders.length}</span>
                    </div>
                    <div className="kds-ticket-scroll flex-1 min-h-0 overflow-hidden">
                        <div className="kds-ticket-grid">
                            {completedOrders.slice(0, 6).map((order) => (
                                <div key={order.id} className="kds-card-item flex-shrink-0">
                                    <OrderCard order={order} isReady onOrderStatusUpdate={noop} />
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
}
