import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { applyDocumentLang, getLang, setLang } from '@/lib/i18n/tr';
import KdsMobileManagerOverview from '@/pages/kds/components/KdsMobileManagerOverview';
import { KDS_STATION_STORAGE_KEY, persistStationView } from '@/pages/kds/lib/kdsMobileOverview';
import { buildRefinedKdsMockOrders } from '@/pages/kds/lib/kdsDesignMocks';

export const PREVIEW_STATIONS = ['Checker', 'Kitchen', 'Bar'];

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

  const { currentOrders, completedOrders } = useMemo(() => buildRefinedKdsMockOrders(), []);
  const openId = params.get('sheet');

  return (
    <div className="h-screen w-screen bg-[#F8FAFC] flex flex-col font-heebo overflow-hidden">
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
