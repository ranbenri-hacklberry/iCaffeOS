import React, { useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { useTheme } from '@/context/ThemeContext';
import { visibleModifierLabel } from '@/pages/kds/hooks/kdsProcessingHelpers';
import VisualAssemblyCard from '@/pages/kds/components/VisualAssemblyCard';
import useAssemblyCard from '@/pages/kds/hooks/useAssemblyCard';
import useIsPhone from '@/hooks/useIsPhone';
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
  getOrderDisplayNumber,
  getStationLabel,
  getWaitMinutes,
  getWaitSeconds,
  getWaitTone,
  persistStationView,
  resolveStationView,
  splitOrdersByZone,
} from '@/pages/kds/lib/kdsMobileOverview';

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function useOverviewTheme() {
  const theme = useTheme() || {};
  const dark = Boolean(theme.isDarkMode);
  return {
    dark,
    page: dark ? 'bg-slate-950 text-slate-100' : 'bg-[#F8FAFC] text-slate-900',
    header: dark
      ? 'border-slate-800 bg-slate-900/95'
      : 'border-slate-200/80 bg-white/95',
    title: dark ? 'text-slate-50' : 'text-[#0F172A]',
    muted: dark ? 'text-slate-400' : 'text-slate-500',
    switcher: dark ? 'bg-slate-800' : 'bg-slate-100',
    tabOn: dark ? 'bg-slate-700 text-white shadow-sm' : 'bg-white text-[#0F172A] shadow-sm',
    tabOff: dark ? 'bg-transparent text-slate-400' : 'bg-transparent text-slate-500',
    card: dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-[#E2E8F0]',
    zoneTitle: dark ? 'text-slate-200' : 'text-slate-700',
    countPrep: dark
      ? 'bg-slate-800 border-slate-700 text-slate-200'
      : 'bg-white border-[#E2E8F0] text-[#334155]',
    countReady: dark
      ? 'bg-emerald-950/60 border-emerald-800 text-emerald-300'
      : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#16A34A]',
    empty: dark
      ? 'border-slate-700 bg-slate-900/70 text-slate-300'
      : 'border-slate-200 bg-white text-slate-600',
    emptyIcon: dark ? 'text-slate-500' : 'text-slate-300',
    sheet: dark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-[#E2E8F0] text-slate-900',
    handle: dark ? 'bg-slate-700' : 'bg-slate-200',
    sheetRule: dark ? 'border-slate-800' : 'border-slate-100',
    itemRow: dark ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-100',
    footer: dark ? 'border-slate-800 bg-slate-950' : 'border-slate-100 bg-slate-50',
    footerLabel: dark ? 'text-slate-200' : 'text-slate-700',
    toggleOff: dark ? 'bg-slate-600' : 'bg-slate-300',
    closeBtn: dark ? 'text-slate-400' : 'text-slate-500',
    hint: dark ? 'text-slate-400' : 'text-slate-500',
  };
}

function StationSwitcher({ stations, stationView, onChange, theme }) {
  return (
    <div
      data-testid="kds-station-switcher"
      className={`kds-mobile-no-scrollbar flex gap-1.5 overflow-x-auto mx-4 mb-3 p-1 rounded-2xl snap-x snap-mandatory ${theme.switcher}`}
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
            className={`snap-start shrink-0 h-10 px-4 rounded-xl text-[13px] font-bold transition-all ${
              selected ? theme.tabOn : theme.tabOff
            }`}
          >
            {tr(getStationLabel(station))}
          </button>
        );
      })}
    </div>
  );
}

function OverviewTile({ order, zone, now, onOpen, theme }) {
  const anchor = zone === 'ready' ? (order.ready_at || order.updated_at || order.created_at) : order.created_at;
  const minutes = getWaitMinutes(anchor, now);
  const tone = getWaitTone(minutes, { isReady: zone === 'ready' });
  const meta = KDS_WAIT_STATE_META[tone] || KDS_WAIT_STATE_META.ok;
  const timer = formatElapsedTimer(getWaitSeconds(anchor, now));
  const count = getItemCount(order);
  const number = getOrderDisplayNumber(order);
  const name = getCustomerName(order) || tr("אורח");
  const late = tone === 'late';

  return (
    <button
      type="button"
      data-testid={`kds-tile-${order.id}`}
      data-zone={zone}
      data-tone={tone}
      onClick={() => onOpen(order, zone)}
      className={`rounded-2xl border text-start p-3 min-h-[6.25rem] flex flex-col justify-between active:scale-[0.98] transition ${theme.card}`}
      style={{
        borderColor: late ? KDS_FACELIFT.lateBorder : undefined,
        boxShadow: KDS_FACELIFT.shadow,
      }}
    >
      <div className="min-w-0">
        <div className={`text-[13px] font-bold leading-tight truncate ${theme.title}`}>{name}</div>
        <div className={`text-[11px] font-medium tabular-nums truncate mt-0.5 ${theme.muted}`}>{number}</div>
      </div>
      <div className="flex items-end justify-between gap-2 mt-2">
        <span className={`text-[11px] font-semibold leading-none ${theme.muted}`}>
          {tr("{0} פריטים", count)}
        </span>
        <span className="text-end leading-none shrink-0" data-testid="kds-tile-timer">
          <span className="block text-[15px] font-bold tabular-nums" style={{ color: meta.color }}>{timer}</span>
          <span className="block text-[10px] font-medium mt-0.5" style={{ color: meta.color }}>{tr(meta.label)}</span>
        </span>
      </div>
    </button>
  );
}

function EmptyZone({ label, hint, theme }) {
  return (
    <div
      data-testid="kds-zone-empty"
      className={`flex flex-col items-center justify-center text-center gap-1.5 py-8 px-4 rounded-2xl border border-dashed ${theme.empty}`}
    >
      <Clock size={22} className={theme.emptyIcon} aria-hidden="true" />
      <p className="text-sm font-bold">{label}</p>
      {hint ? <p className={`text-[11px] font-medium ${theme.hint}`}>{hint}</p> : null}
    </div>
  );
}

function ZoneSection({ zone, title, orders, now, onOpen, emptyLabel, emptyHint, theme }) {
  return (
    <section data-testid={`kds-zone-${zone}`} className="px-4 pb-5">
      <div className="flex items-center justify-between mb-2.5">
        <h2 className={`text-[15px] font-bold ${theme.zoneTitle}`}>{title}</h2>
        <span className={`text-[13px] font-bold rounded-full px-2.5 py-0.5 tabular-nums border ${
          zone === 'ready' ? theme.countReady : theme.countPrep
        }`}>
          {orders.length}
        </span>
      </div>
      {orders.length === 0 ? (
        <EmptyZone label={emptyLabel} hint={emptyHint} theme={theme} />
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {orders.map((order) => (
            <OverviewTile key={`${zone}-${order.id}`} order={order} zone={zone} now={now} onOpen={onOpen} theme={theme} />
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
  onOpenAssembly,
  theme,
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
        className="absolute inset-0 bg-slate-950/50"
        aria-label={tr("סגור")}
        onClick={onClose}
      />
      <div className={`absolute inset-x-0 bottom-0 max-h-[85vh] rounded-t-[28px] shadow-2xl border-t flex flex-col overflow-hidden ${theme.sheet}`}>
        <div className="flex justify-center pt-2.5 pb-1">
          <div className={`w-11 h-1.5 rounded-full ${theme.handle}`} />
        </div>
        <div className={`px-5 pb-3.5 flex items-start justify-between gap-3 border-b ${theme.sheetRule}`}>
          <div className="min-w-0 text-start">
            <div className={`text-[20px] font-bold truncate ${theme.title}`}>{name}</div>
            <div className={`text-sm font-semibold mt-0.5 ${theme.muted}`}>{tr("הזמנה {0}", number)}</div>
          </div>
          <div className="shrink-0 text-end leading-tight" data-testid="kds-sheet-timer">
            <div className="text-[22px] font-bold tabular-nums" style={{ color: meta.color }}>{timer}</div>
            <div className="text-[13px] font-medium" style={{ color: meta.color }}>{tr(meta.label)}</div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div>
            <h3 className={`text-[11px] font-bold tracking-wide mb-2 ${theme.muted}`}>{tr("פריטי הזמנה")}</h3>
            {items.length === 0 ? (
              <p className={`text-sm font-medium ${theme.hint}`}>{tr("אין פריטים בהזמנה")}</p>
            ) : (
              <ul className="space-y-2">
                {items.map((item, idx) => (
                  <li key={item.id || idx} className={`flex items-start gap-2.5 rounded-2xl px-3 py-2.5 border ${theme.itemRow}`}>
                    <span className={`w-7 h-7 rounded-lg text-[15px] font-bold flex items-center justify-center shrink-0 ${
                      (item.quantity || 1) > 1 ? 'bg-[#F97316] text-white' : (theme.dark ? 'bg-slate-200 text-slate-900' : 'bg-[#0F172A] text-white')
                    }`}>
                      {item.quantity || 1}
                    </span>
                    <div className="min-w-0 text-start">
                      <div
                        onClick={onOpenAssembly && (item.menuItemId || item.menu_item_id) ? () => onOpenAssembly(item.menuItemId || item.menu_item_id, item.name) : undefined}
                        className={`text-[17px] font-medium leading-6 ${theme.title} ${onOpenAssembly && (item.menuItemId || item.menu_item_id) ? 'cursor-pointer' : ''}`}
                      >
                        {item.name}
                      </div>
                      {(item.modifiers || []).length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {(item.modifiers || []).map((mod, i) => {
                            const text = visibleModifierLabel(mod);
                            if (!text) return null;
                            const isNote = typeof mod === 'object' && (mod.isNote || mod.is_note);
                            return (
                              <span
                                key={i}
                                className={`text-[12px] px-2 py-0.5 rounded-md ${
                                  isNote
                                    ? (theme.dark ? 'bg-purple-950/50 text-purple-200 italic' : 'bg-purple-50 text-purple-700 italic')
                                    : (theme.dark ? 'bg-slate-700 text-slate-200' : 'bg-[#F1F5F9] text-[#334155]')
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
            )}
          </div>

          <div>
            <h3 className={`text-[11px] font-bold tracking-wide mb-2 ${theme.muted}`}>{tr("הערות")}</h3>
            {notes.length === 0 ? (
              <p className={`text-sm font-medium ${theme.hint}`}>{tr("אין הערות")}</p>
            ) : (
              <ul className="space-y-1.5">
                {notes.map((note) => (
                  <li key={note} className={`text-sm font-medium rounded-2xl px-3.5 py-2.5 border text-start ${
                    theme.dark ? 'text-purple-200 bg-purple-950/40 border-purple-900' : 'text-purple-800 bg-purple-50 border-purple-100'
                  }`}>
                    {note}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className={`px-5 py-4 border-t space-y-2.5 ${theme.footer}`}>
          <label className="flex items-center justify-between gap-3">
            <span className={`text-sm font-bold ${theme.footerLabel}`}>{tr("אפשר עדכון שלב")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={allowAdvance}
              data-testid="kds-advance-toggle"
              onClick={() => setAllowAdvance((v) => !v)}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                allowAdvance ? (theme.dark ? 'bg-emerald-500' : 'bg-slate-900') : theme.toggleOff
              }`}
            >
              <span
                className="absolute top-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-all"
                style={{ insetInlineStart: allowAdvance ? '1.25rem' : '0.125rem' }}
              />
            </button>
          </label>
          {!allowAdvance && (
            <p className={`text-[11px] font-medium ${theme.hint}`}>{tr("צפייה בלבד")}</p>
          )}
          <button
            type="button"
            data-testid="kds-advance-button"
            disabled={gated || isAdvancing}
            onClick={handleAdvance}
            className={`w-full h-[52px] rounded-2xl text-[18px] font-bold transition ${
              gated || isAdvancing
                ? (theme.dark ? 'bg-slate-800 text-slate-500 cursor-not-allowed' : 'bg-[#F1F5F9] text-[#94A3B8] cursor-not-allowed')
                : (zone === 'preparing' ? 'bg-[#16A34A] text-white active:scale-[0.99]' : (theme.dark ? 'bg-white text-slate-900 active:scale-[0.99]' : 'bg-[#0F172A] text-white active:scale-[0.99]'))
            }`}
          >
            {nextLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`w-full h-11 rounded-2xl text-sm font-bold ${theme.closeBtn}`}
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
  const theme = useOverviewTheme();
  const stations = availableStations.length ? availableStations : [KDS_CHECKER_STATION];
  const activeStation = resolveStationView(stationView, stations);
  const { preparing, ready } = useMemo(
    () => splitOrdersByZone({ currentOrders, completedOrders, stationView: activeStation }),
    [currentOrders, completedOrders, activeStation],
  );
  const [sheet, setSheet] = useState(null);
  const isPhone = useIsPhone();
  const [assemblyTarget, setAssemblyTarget] = useState(null);
  const { cardRecord: assemblyCardRecord } = useAssemblyCard(isPhone ? null : (assemblyTarget?.menuItemId ?? null));
  const totalOpen = preparing.length + ready.length;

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
      className={`flex-1 min-h-0 flex flex-col overflow-hidden font-heebo ${theme.page}`}
      dir={uiDir()}
    >
      <style>{`.kds-mobile-no-scrollbar::-webkit-scrollbar{display:none}.kds-mobile-no-scrollbar{-ms-overflow-style:none;scrollbar-width:none}`}</style>
      <div className={`shrink-0 border-b backdrop-blur-sm ${theme.header}`}>
        <div className="px-4 pt-3 pb-1 flex items-baseline justify-between gap-3">
          <h1 className={`text-[15px] font-bold ${theme.title}`}>{tr("מבט-על למנהל")}</h1>
          <span className={`text-[12px] font-semibold tabular-nums ${theme.muted}`}>
            {tr("{0} הזמנות פתוחות", totalOpen)}
          </span>
        </div>
        <StationSwitcher stations={stations} stationView={activeStation} onChange={handleStationChange} theme={theme} />
      </div>

      <div className="flex-1 overflow-y-auto pt-4">
        <ZoneSection
          zone="preparing"
          title={tr("בהכנה")}
          orders={preparing}
          now={now}
          onOpen={(order, zone) => setSheet({ order, zone })}
          emptyLabel={tr("אין כרגע הזמנות בהכנה")}
          emptyHint={tr("הזמנות חדשות יופיעו כאן ברגע שייכנסו למטבח")}
          theme={theme}
        />
        <ZoneSection
          zone="ready"
          title={tr("מוכן למסירה")}
          orders={ready}
          now={now}
          onOpen={(order, zone) => setSheet({ order, zone })}
          emptyLabel={tr("אין הזמנות")}
          emptyHint={tr("כשהזמנה מוכנה היא תעבור לכאן")}
          theme={theme}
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
          onOpenAssembly={isPhone ? undefined : (menuId, name) => setAssemblyTarget({ menuItemId: menuId, name })}
          theme={theme}
        />
      )}

      <VisualAssemblyCard
        isOpen={Boolean(assemblyTarget)}
        onClose={() => setAssemblyTarget(null)}
        cardRecord={assemblyCardRecord}
        dishNameFallback={assemblyTarget?.name || ''}
        variant="compact"
      />
    </div>
  );
}
