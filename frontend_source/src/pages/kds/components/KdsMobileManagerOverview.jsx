import React, { useEffect, useMemo, useState } from 'react';
import { tr, uiDir } from '@/lib/i18n/tr';
import {
  KDS_CHECKER_STATION,
  KDS_FACELIFT,
  KDS_WAIT_STATE_META,
  collectOrderNotes,
  canAdvanceStage,
  formatElapsedTimer,
  getAdvanceAction,
  applyAdvanceAction,
  getCustomerName,
  getItemCount,
  getKdsWaitState,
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
      className="kds-mobile-no-scrollbar flex gap-1 overflow-x-auto mx-3 my-2 p-1 rounded-xl bg-[#F1F5F9] snap-x snap-mandatory"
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
            className={`snap-start shrink-0 h-9 px-3.5 rounded-xl text-xs font-bold transition-all ${
              selected
                ? 'bg-white text-[#0F172A] shadow-sm'
                : 'bg-transparent text-[#64748B]'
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
  const anchor = zone === 'ready' ? (order.ready_at || order.updated_at || order.created_at) : order.created_at;
  const minutes = getWaitMinutes(anchor, now);
  const tone = getWaitTone(minutes, { isReady: zone === 'ready' });
  const meta = KDS_WAIT_STATE_META[tone] || KDS_WAIT_STATE_META.ok;
  const timer = formatElapsedTimer(getWaitSeconds(anchor, now));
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
      className="rounded-[16px] border text-right p-2 min-h-[5.75rem] flex flex-col justify-between bg-white active:scale-[0.98] transition"
      style={{ borderColor: tone === 'late' ? KDS_FACELIFT.lateBorder : KDS_FACELIFT.border, boxShadow: KDS_FACELIFT.shadow }}
    >
      <div className="min-w-0">
        <div className="text-[12px] font-bold text-[#0F172A] leading-tight truncate">{name}</div>
        <div className="text-[10px] font-medium text-[#64748B] tabular-nums truncate">{number}</div>
      </div>
      <div className="flex items-end justify-between gap-1 mt-1">
        <span className="text-[10px] font-bold text-[#64748B] leading-none">
          {tr("{0} פריטים", count)}
        </span>
        <span className="text-left leading-none" data-testid="kds-tile-timer">
          <span className="block text-sm font-bold tabular-nums" style={{ color: meta.color }}>{timer}</span>
          <span className="block text-[10px] font-medium" style={{ color: meta.color }}>{tr(meta.label)}</span>
        </span>
      </div>
    </button>
  );
}

function ZoneSection({ zone, title, orders, now, onOpen, emptyLabel }) {
  return (
    <section data-testid={`kds-zone-${zone}`} className="px-3 pb-3">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-[15px] font-bold text-[#334155]">{title}</h2>
        <span className={`text-[13px] font-bold rounded-full px-2 py-0.5 tabular-nums ${
          zone === 'ready'
            ? 'bg-[#F0FDF4] border border-[#BBF7D0] text-[#16A34A]'
            : 'bg-white border border-[#E2E8F0] text-[#334155]'
        }`}>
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
  const sheetAnchor = zone === 'ready' ? (order.ready_at || order.updated_at || order.created_at) : order.created_at;
  const timer = formatElapsedTimer(getWaitSeconds(sheetAnchor, now));
  const tone = getWaitTone(getWaitMinutes(sheetAnchor, now), { isReady: zone === 'ready' });
  const meta = KDS_WAIT_STATE_META[tone] || KDS_WAIT_STATE_META.ok;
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
      <div className="absolute inset-x-0 bottom-0 max-h-[85vh] bg-white rounded-t-[24px] shadow-2xl border-t border-[#E2E8F0] flex flex-col overflow-hidden">
        <div className="flex justify-center pt-2 pb-1">
          <div className="w-10 h-1.5 rounded-full bg-slate-200" />
        </div>
        <div className="px-4 pb-3 flex items-start justify-between gap-3 border-b border-slate-100">
          <div className="min-w-0">
            <div className="text-[20px] font-bold text-[#0F172A] truncate">{name}</div>
            <div className="text-sm font-bold text-slate-500">{tr("הזמנה {0}", number)}</div>
          </div>
          <div className="shrink-0 text-left leading-tight">
            <div className="text-[22px] font-bold tabular-nums" style={{ color: meta.color }}>{timer}</div>
            <div className="text-[13px] font-medium" style={{ color: meta.color }}>{tr(meta.label)}</div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <div>
            <h3 className="text-xs font-black text-slate-500 mb-1.5">{tr("פריטי הזמנה")}</h3>
            <ul className="space-y-1.5">
              {items.map((item, idx) => (
                <li key={item.id || idx} className="flex items-start gap-2 bg-slate-50 rounded-xl px-2.5 py-2 border border-slate-100">
                  <span className={`w-7 h-7 rounded-lg text-[15px] font-bold flex items-center justify-center shrink-0 ${
                    (item.quantity || 1) > 1 ? 'bg-[#F97316] text-white' : 'bg-[#0F172A] text-white'
                  }`}>
                    {item.quantity || 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[18px] font-medium text-[#0F172A] leading-7">{item.name}</div>
                    {(item.modifiers || []).length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {(item.modifiers || []).map((mod, i) => {
                          const text = typeof mod === 'object' ? (mod.text || mod.name) : String(mod);
                          if (!text) return null;
                          const isNote = typeof mod === 'object' && (mod.isNote || mod.is_note);
                          return (
                            <span
                              key={i}
                              className={`text-[13px] px-2 py-px rounded-md ${
                                isNote
                                  ? 'bg-purple-50 text-purple-700 italic'
                                  : 'bg-[#F1F5F9] text-[#334155]'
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
            className={`w-full h-[52px] rounded-xl text-[18px] font-bold transition ${
              gated || isAdvancing
                ? 'bg-[#F1F5F9] text-[#94A3B8] cursor-not-allowed'
                : (zone === 'preparing' ? 'bg-[#16A34A] text-white active:scale-[0.99]' : 'bg-[#0F172A] text-white active:scale-[0.99]')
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
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#F8FAFC]"
      dir={uiDir()}
    >
      <style>{`.kds-mobile-no-scrollbar::-webkit-scrollbar{display:none}.kds-mobile-no-scrollbar{-ms-overflow-style:none;scrollbar-width:none}`}</style>
      <div className="shrink-0 border-b border-slate-200 bg-white/90 backdrop-blur-sm">
        <div className="px-3 pt-2 flex items-baseline justify-between">
          <h1 className="text-sm font-bold text-[#0F172A]">{tr("מבט-על למנהל")}</h1>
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
