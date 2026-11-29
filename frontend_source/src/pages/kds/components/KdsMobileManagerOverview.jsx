import React, { useEffect, useMemo, useState } from 'react';
import { tr, uiDir } from '@/lib/i18n/tr';
import {
  KDS_CHECKER_STATION,
  collectOrderNotes,
  canAdvanceStage,
  formatElapsedTimer,
  getAdvanceAction,
  applyAdvanceAction,
  getCustomerName,
  getItemCount,
  getOrderDisplayNumber,
  getStationLabel,
  getWaitMinutes,
  getWaitSeconds,
  getWaitTone,
  persistStationView,
  resolveStationView,
  splitOrdersByZone,
  waitToneClasses,
} from '@/pages/kds/lib/kdsMobileOverview';

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function StationSwitcher({ stations, stationView, onChange }) {
  return (
    <div
      data-testid="kds-station-switcher"
      className="kds-mobile-no-scrollbar flex gap-1.5 overflow-x-auto px-3 py-2 snap-x snap-mandatory"
      role="tablist"
      aria-label={tr("מבט-על למנהל")}
    >
      {stations.map((station) => {
        const selected = station === stationView;
        return (
          <button
            key={station}
            type="button"
            role="tab"
            aria-selected={selected}
            data-testid={`kds-station-tab-${station}`}
            onClick={() => onChange(station)}
            className={`snap-start shrink-0 h-9 px-3.5 rounded-2xl text-xs font-bold border transition-all ${
              selected
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tr(getStationLabel(station))}
          </button>
        );
      })}
    </div>
  );
}

function OverviewTile({ order, zone, now, onOpen }) {
  const minutes = getWaitMinutes(order.created_at, now);
  const tone = getWaitTone(minutes);
  const timer = formatElapsedTimer(getWaitSeconds(order.created_at, now));
  const count = getItemCount(order);
  const number = getOrderDisplayNumber(order);
  const name = getCustomerName(order) || tr("אורח");

  return (
    <button
      type="button"
      data-testid={`kds-tile-${order.id}`}
      data-zone={zone}
      data-tone={tone}
      onClick={() => onOpen(order, zone)}
      className={`rounded-2xl border text-right p-1.5 min-h-[5.5rem] flex flex-col justify-between shadow-sm active:scale-[0.98] transition ${waitToneClasses(tone)}`}
    >
      <div className="min-w-0">
        <div className="text-[11px] font-black leading-tight truncate">
          {number} {name}
        </div>
      </div>
      <div className="flex items-end justify-between gap-1 mt-1">
        <span className="font-mono text-sm font-black tabular-nums leading-none" data-testid="kds-tile-timer">
          {timer}
        </span>
        <span className="text-[10px] font-bold opacity-80 leading-none">
          {tr("{0} פריטים", count)}
        </span>
      </div>
    </button>
  );
}

function ZoneSection({ zone, title, orders, now, onOpen, emptyLabel }) {
  return (
    <section data-testid={`kds-zone-${zone}`} className="px-3 pb-3">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-black text-slate-800">{title}</h2>
        <span className="text-[11px] font-bold text-slate-500 bg-white border border-slate-200 rounded-full px-2 py-0.5">
          {orders.length}
        </span>
      </div>
      {orders.length === 0 ? (
        <p className="text-xs text-slate-400 font-medium py-4 text-center">{emptyLabel}</p>
      ) : (
        <div className="grid grid-cols-3 gap-1.5">
          {orders.map((order) => (
            <OverviewTile key={`${zone}-${order.id}`} order={order} zone={zone} now={now} onOpen={onOpen} />
          ))}
        </div>
      )}
    </section>
  );
}

function OrderBottomSheet({
  order,
  zone,
  now,
  onClose,
  onOrderStatusUpdate,
  onReadyItems,
  onDeliverItems,
  stationView,
}) {
  const [allowAdvance, setAllowAdvance] = useState(false);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const notes = collectOrderNotes(order);
  const items = order.items || [];
  const number = getOrderDisplayNumber(order);
  const name = getCustomerName(order) || tr("אורח");
  const timer = formatElapsedTimer(getWaitSeconds(order.created_at, now));
  const tone = getWaitTone(getWaitMinutes(order.created_at, now));
  const nextLabel = zone === 'preparing' ? tr("העבר למוכן") : tr("סמן כנמסר");
  const gated = !canAdvanceStage({ readOnly: !allowAdvance, allowAdvance });

  const handleAdvance = async () => {
    if (gated || isAdvancing) return;
    setIsAdvancing(true);
    try {
      const action = getAdvanceAction({ zone, stationView, order });
      await applyAdvanceAction(action, {
        onOrderStatusUpdate,
        onReadyItems,
        onDeliverItems,
        readOnly: false,
        allowAdvance: true,
      });
      onClose();
    } finally {
      setIsAdvancing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80]" data-testid="kds-bottom-sheet" role="dialog" aria-modal="true">
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/40"
        aria-label={tr("סגור")}
        onClick={onClose}
      />
      <div className="absolute inset-x-0 bottom-0 max-h-[85vh] bg-white rounded-t-3xl shadow-2xl border-t border-slate-200 flex flex-col overflow-hidden">
        <div className="flex justify-center pt-2 pb-1">
          <div className="w-10 h-1.5 rounded-full bg-slate-200" />
        </div>
        <div className="px-4 pb-3 flex items-start justify-between gap-3 border-b border-slate-100">
          <div className="min-w-0">
            <div className="text-lg font-black text-slate-900 truncate">{name}</div>
            <div className="text-sm font-bold text-slate-500">{tr("הזמנה {0}", number)}</div>
          </div>
          <div className={`shrink-0 font-mono text-sm font-black px-2 py-1 rounded-xl border ${waitToneClasses(tone)}`}>
            {timer}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <div>
            <h3 className="text-xs font-black text-slate-500 mb-1.5">{tr("פריטי הזמנה")}</h3>
            <ul className="space-y-1.5">
              {items.map((item, idx) => (
                <li key={item.id || idx} className="flex items-start gap-2 bg-slate-50 rounded-xl px-2.5 py-2 border border-slate-100">
                  <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-xs font-black flex items-center justify-center shrink-0">
                    {item.quantity || 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 leading-snug">{item.name}</div>
                    {(item.modifiers || []).length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {(item.modifiers || []).map((mod, i) => {
                          const text = typeof mod === 'object' ? (mod.text || mod.name) : String(mod);
                          if (!text) return null;
                          const isNote = typeof mod === 'object' && (mod.isNote || mod.is_note);
                          return (
                            <span
                              key={i}
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${
                                isNote
                                  ? 'bg-purple-50 text-purple-700 border-purple-100 italic'
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              {text}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-black text-slate-500 mb-1.5">{tr("הערות")}</h3>
            {notes.length === 0 ? (
              <p className="text-xs text-slate-400 font-medium">{tr("אין הערות")}</p>
            ) : (
              <ul className="space-y-1">
                {notes.map((note) => (
                  <li key={note} className="text-sm font-medium text-purple-800 bg-purple-50 border border-purple-100 rounded-xl px-3 py-2">
                    {note}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50 space-y-2.5">
          <label className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-slate-700">{tr("אפשר עדכון שלב")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={allowAdvance}
              data-testid="kds-advance-toggle"
              onClick={() => setAllowAdvance((v) => !v)}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                allowAdvance ? 'bg-slate-900' : 'bg-slate-300'
              }`}
            >
              <span
                className="absolute top-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-all"
                style={{ insetInlineStart: allowAdvance ? '1.25rem' : '0.125rem' }}
              />
            </button>
          </label>
          {!allowAdvance && (
            <p className="text-[11px] text-slate-500 font-medium">{tr("צפייה בלבד")}</p>
          )}
          <button
            type="button"
            data-testid="kds-advance-button"
            disabled={gated || isAdvancing}
            onClick={handleAdvance}
            className={`w-full h-11 rounded-2xl text-sm font-black transition ${
              gated || isAdvancing
                ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                : 'bg-slate-900 text-white active:scale-[0.99]'
            }`}
          >
            {nextLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full h-10 rounded-2xl text-sm font-bold text-slate-500"
          >
            {tr("סגור")}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function KdsMobileManagerOverview({
  currentOrders = [],
  completedOrders = [],
  availableStations = [KDS_CHECKER_STATION],
  stationView,
  setStationView,
  onOrderStatusUpdate,
  onReadyItems,
  onDeliverItems,
  initialOpenOrderId = null,
}) {
  const now = useNow(1000);
  const stations = availableStations.length ? availableStations : [KDS_CHECKER_STATION];
  const activeStation = resolveStationView(stationView, stations);
  const { preparing, ready } = useMemo(
    () => splitOrdersByZone({ currentOrders, completedOrders, stationView: activeStation }),
    [currentOrders, completedOrders, activeStation],
  );
  const [sheet, setSheet] = useState(null);

  useEffect(() => {
    if (!initialOpenOrderId) return;
    const all = [...preparing.map((o) => ({ order: o, zone: 'preparing' })), ...ready.map((o) => ({ order: o, zone: 'ready' }))];
    const found = all.find((entry) => String(entry.order.id) === String(initialOpenOrderId) || String(entry.order.originalOrderId) === String(initialOpenOrderId));
    if (found) setSheet(found);
  }, [initialOpenOrderId, preparing, ready]);

  const handleStationChange = (station) => {
    persistStationView(station);
    if (setStationView) setStationView(station);
  };

  return (
    <div
      data-testid="kds-mobile-overview"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-50"
      dir={uiDir()}
    >
      <style>{`.kds-mobile-no-scrollbar::-webkit-scrollbar{display:none}.kds-mobile-no-scrollbar{-ms-overflow-style:none;scrollbar-width:none}`}</style>
      <div className="shrink-0 border-b border-slate-200 bg-white/90 backdrop-blur-sm">
        <div className="px-3 pt-2 flex items-baseline justify-between">
          <h1 className="text-sm font-black text-slate-800">{tr("מבט-על למנהל")}</h1>
        </div>
        <StationSwitcher stations={stations} stationView={activeStation} onChange={handleStationChange} />
      </div>

      <div className="flex-1 overflow-y-auto pt-3">
        <ZoneSection
          zone="preparing"
          title={tr("בהכנה")}
          orders={preparing}
          now={now}
          onOpen={(order, zone) => setSheet({ order, zone })}
          emptyLabel={tr("אין כרגע הזמנות בהכנה")}
        />
        <ZoneSection
          zone="ready"
          title={tr("מוכן למסירה")}
          orders={ready}
          now={now}
          onOpen={(order, zone) => setSheet({ order, zone })}
          emptyLabel={tr("אין הזמנות")}
        />
      </div>

      {sheet && (
        <OrderBottomSheet
          order={sheet.order}
          zone={sheet.zone}
          now={now}
          stationView={activeStation}
          onClose={() => setSheet(null)}
          onOrderStatusUpdate={onOrderStatusUpdate}
          onReadyItems={onReadyItems}
          onDeliverItems={onDeliverItems}
        />
      )}
    </div>
  );
}
