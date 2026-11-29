import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { applyDocumentLang, getLang, setLang } from '@/lib/i18n/tr';
import KdsMobileManagerOverview from '@/pages/kds/components/KdsMobileManagerOverview';
import { KDS_STATION_STORAGE_KEY, persistStationView } from '@/pages/kds/lib/kdsMobileOverview';

function minutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

export const PREVIEW_STATIONS = ['Checker', 'Kitchen', 'Bar'];

export function buildPreviewOrders() {
  const currentOrders = [
    {
      id: 'ord-mix',
      originalOrderId: 'ord-mix',
      orderNumber: '1042',
      customerName: 'יוסי כהן',
      orderStatus: 'in_progress',
      created_at: minutesAgo(5),
      notes: 'לשולחן 4',
      items: [
        { id: 'i-k1', name: 'לאטה', quantity: 2, production_area: 'Kitchen', status: 'in_progress', modifiers: [{ text: 'שיבולת שועל' }] },
        { id: 'i-b1', name: 'אספרסו', quantity: 1, production_area: 'Bar', status: 'in_progress', modifiers: [{ text: 'בלי סוכר', isNote: true }] },
      ],
    },
    {
      id: 'ord-kit',
      originalOrderId: 'ord-kit',
      orderNumber: '1043',
      customerName: 'דנה לוי',
      orderStatus: 'in_progress',
      created_at: minutesAgo(18),
      items: [
        { id: 'i-k2', name: 'כריך אבוקדו', quantity: 3, production_area: 'Kitchen', status: 'in_progress', modifiers: [{ text: 'בלי בצל', isNote: true }] },
      ],
    },
    {
      id: 'ord-old',
      originalOrderId: 'ord-old',
      orderNumber: '1044',
      customerName: 'אורי מזרחי',
      orderStatus: 'in_progress',
      created_at: minutesAgo(35),
      items: [{ id: 'i-k3', name: 'פיצה מרגריטה', quantity: 1, production_area: 'Kitchen', status: 'in_progress' }],
    },
    {
      id: 'ord-bar',
      originalOrderId: 'ord-bar',
      orderNumber: '1045',
      customerName: 'מיכל אדרי',
      orderStatus: 'in_progress',
      created_at: minutesAgo(8),
      items: [
        { id: 'i-b2', name: 'קפה קר', quantity: 2, production_area: 'Bar', status: 'in_progress' },
        { id: 'i-b3', name: 'שייק תות', quantity: 1, production_area: 'Bar', status: 'in_progress' },
      ],
    },
  ];

  const completedOrders = [
    {
      id: 'ord-ready-k',
      originalOrderId: 'ord-ready-k',
      orderNumber: '1040',
      customerName: 'נועה שמש',
      orderStatus: 'ready',
      created_at: minutesAgo(12),
      items: [{ id: 'i-rk', name: 'שקשוקה', quantity: 1, production_area: 'Kitchen', status: 'ready' }],
    },
    {
      id: 'ord-ready-b',
      originalOrderId: 'ord-ready-b',
      orderNumber: '1041',
      customerName: 'עמית בר',
      orderStatus: 'ready',
      created_at: minutesAgo(22),
      items: [{ id: 'i-rb', name: 'קפוצ׳ינו', quantity: 2, production_area: 'Bar', status: 'ready' }],
    },
  ];

  return { currentOrders, completedOrders };
}

export default function KdsMobileOverviewPreview() {
  const [params] = useSearchParams();
  const requestedLang = (params.get('lang') || '').split('-')[0];
  if (requestedLang && requestedLang !== getLang()) {
    setLang(requestedLang, { reload: false });
    applyDocumentLang();
  }

  const requestedStation = params.get('station');
  const [stationView, setStationView] = useState(() => {
    if (requestedStation) {
      persistStationView(requestedStation);
      return requestedStation;
    }
    try {
      return localStorage.getItem(KDS_STATION_STORAGE_KEY) || 'Checker';
    } catch {
      return 'Checker';
    }
  });

  const { currentOrders, completedOrders } = useMemo(() => buildPreviewOrders(), []);
  const openId = params.get('sheet');

  return (
    <div className="h-screen w-screen bg-slate-50 flex flex-col font-heebo overflow-hidden">
      <KdsMobileManagerOverview
        currentOrders={currentOrders}
        completedOrders={completedOrders}
        availableStations={PREVIEW_STATIONS}
        stationView={stationView}
        setStationView={setStationView}
        onOrderStatusUpdate={async () => {}}
        onReadyItems={async () => {}}
        onDeliverItems={async () => {}}
        initialOpenOrderId={openId}
      />
    </div>
  );
}
