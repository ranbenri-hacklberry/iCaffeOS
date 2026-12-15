/**
 * Host (מארחת) screen at /tables — the host device's landing.
 * On tablet/desktop the stage is a horizontal track [details | map | reservations] whose map column never changes
 * width: opening a table glides the track to reveal the left details panel and hide the right list; closing (or the
 * edge tab) glides back. Phone stays a stacked column. Selecting a reservation that has a table highlights ONLY that
 * table. Tapping an occupied table opens TableOrderBar. A free table that is held by a reservation starting within
 * HOLD_WINDOW_MIN (or already due/late) gets a thin charcoal halo and a reserved tent card; the tap highlights that card in the list instead of
 * opening details. Other free tables keep the seating form in the list panel.
 */
import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { tr, uiDir } from '@/lib/i18n/tr';
import UnifiedHeader from '@/components/UnifiedHeader';
import { loadDeviceList } from '@/lib/devices/deviceRegistry';
import { useFloorState } from '@/floor/useFloorState';
import GuestAlerts from '@/floor/GuestAlerts';
import { stagePosCartFromDraft } from '@/guest/guestDrafts';
import { loadFloorLayout } from '@/waiter/layoutSource';
import { linkTableOrder, loadTableOrders, releaseTable } from '@/waiter/waiterTables';
import { RoomMap, StatusBar } from './HostTableMap';
import HostPanel from './HostPanel';
import TableOrderBar from './TableOrderBar';
import './hostDesk.css';
import { useTablesKds } from './tableKds';
import { buildBillQr } from '@/guest/billLink';
import { useClub } from '@/loyalty/useClub';
import { useAutoLinkMembers } from '@/loyalty/useAutoLinkMembers';
import { TableMemberChip } from '@/loyalty/TableMemberChip';
import {
  assignWaiter, clearTable, markDirty, printBill, removeWaiting, requestBill, reservationHoldingTable, seatReservation, seatTable,
  setGuests, stageOf, summarize, tableStatus, transferTable,
} from './hostState';

const WaiterApp = lazy(() => import('@/waiter/WaiterApp'));

export default function HostApp({ layoutLoader = loadFloorLayout }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { currentUser } = useAuth();
  const businessId = currentUser?.business_id || localStorage.getItem('business_id') || localStorage.getItem('businessId');

  const [layout, setLayout] = useState(null);
  const [ready, setReady] = useState(false);
  const { host, links, setLinks, updateHost, drafts, alerts, dismissAlert } = useFloorState(businessId);
  const [now, setNow] = useState(Date.now());
  const [zone, setZone] = useState('all');
  const [tab, setTab] = useState('reservations'); // last list tab
  const [panel, setPanel] = useState({ view: 'list' }); // { view: 'list'|'seat'|'table'|'transfer', table }
  const [seatGuests, setSeatGuests] = useState(2);
  const [seatWaiter, setSeatWaiter] = useState('');
  const [pickFor, setPickFor] = useState(null);
  const [party, setParty] = useState(null); // selected reservation / waiting card { kind, id, tableId }
  const [billQr, setBillQr] = useState(null);
  const kds = useTablesKds(businessId, links);
  const club = useClub();
  useAutoLinkMembers(host, updateHost, club); // reservation phone → club member on the table

  useEffect(() => {
    let alive = true;
    layoutLoader(businessId).then((l) => { if (alive) { setLayout(l); setReady(true); } }).catch(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [businessId, layoutLoader]);
  useEffect(() => {
    const tick = () => { setNow(Date.now()); setLinks(loadTableOrders(businessId)); };
    const id = setInterval(tick, 30000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(id); window.removeEventListener('focus', tick); };
  }, [businessId]);
  useEffect(() => { setLinks(loadTableOrders(businessId)); }, [params, businessId]);

  const waiters = useMemo(() => loadDeviceList(businessId).filter((d) => d.type === 'waiter'), [businessId, panel]);
  const waiterById = (id) => { const d = waiters.find((w) => w.id === id); return d ? { id: d.id, name: d.name } : null; };

  if (params.get('table')) {
    return <Suspense fallback={<div className="min-h-screen bg-slate-50" />}><WaiterApp mode="host" layoutLoader={layoutLoader} /></Suspense>;
  }

  const rooms = layout?.rooms || [];
  const kdsSummary = Object.fromEntries(Object.entries(kds).map(([id, v]) => [id, v?.kds]));
  const summary = summarize(layout, host, links, kdsSummary, now);
  const statusOf = (id) => tableStatus(host.tables[id], links[id], kdsSummary[id]);
  const stageFor = (id) => stageOf(host.tables[id], links[id], kdsSummary[id], now);
  const shownRooms = zone === 'all' ? rooms : rooms.filter((r) => r.id === zone);
  const tableOf = (id) => (layout?.tables || []).find((t) => t.id === id);
  const tableLabel = (id) => { const t = tableOf(id); return t ? `${tr('שולחן')} ${t.code}` : ''; };
  const selectedId = panel.view !== 'list' ? panel.table?.id : null;
  const backToList = () => setPanel({ view: 'list' });
  const focusId = !selectedId && party?.tableId && tableOf(party.tableId) ? party.tableId : null;
  const barTable = panel.view === 'table' ? panel.table : null;
  const lane = panel.view === 'table' ? 'details' : 'list';
  const bookedCount = (host.reservations || []).filter((r) => r.status === 'booked').length;
  const held = {};
  (host.reservations || []).forEach((r) => {
    if (!r?.tableId || held[r.tableId]) return;
    const hit = reservationHoldingTable(host.reservations, r.tableId, now);
    if (hit && statusOf(r.tableId) === 'free') held[r.tableId] = hit;
  });
  const onSelectParty = (p) => setParty((cur) => (cur && p && cur.id === p.id ? null : p));
  const showQr = async (t) => { setBillQr(null); setBillQr(await buildBillQr({ businessId, table: t }).catch(() => ({ error: tr('לא הצלחנו להכין קוד.') }))); };

  const openPos = (t) => {
    const q = new URLSearchParams({ table: t.id, tc: t.code });
    const link = links[t.id];
    const draft = drafts[t.id]?.status === 'draft' ? drafts[t.id] : null;
    if (link?.orderId) q.set('editOrderId', link.orderId);
    else if (draft) { stagePosCartFromDraft(draft); q.set('guestDraft', draft.id); }
    else q.set('new', 'true');
    navigate(`/tables?${q.toString()}`);
  };

  const revealHold = (t, hold) => {
    setPickFor(null);
    setTab('reservations');
    setParty({ kind: 'reservation', id: hold.id, tableId: t.id });
    setPanel({ view: 'list' });
  };
  const onTap = (t, status) => {
    setParty(null);
    const hold = status === 'free' ? reservationHoldingTable(host.reservations, t.id, now) : null;
    if (pickFor) {
      if (status !== 'free') return;
      if (hold) { revealHold(t, hold); return; }
      if (pickFor.kind === 'reservation') updateHost((s) => seatReservation(s, pickFor.id, t.id));
      else updateHost((s) => removeWaiting(seatTable(s, t.id, { guests: pickFor.size }), pickFor.id));
      setPickFor(null);
      setPanel({ view: 'table', table: t });
      return;
    }
    if (hold) { revealHold(t, hold); return; }
    if (status === 'free') { setSeatGuests(2); setSeatWaiter(''); setPanel({ view: 'seat', table: t }); }
    else setPanel({ view: 'table', table: t });
  };

  const confirmSeat = () => {
    const t = panel.table;
    updateHost((s) => seatTable(s, t.id, { guests: seatGuests, waiter: waiterById(seatWaiter) }));
    setPanel({ view: 'table', table: t });
  };
  const doTransfer = (to) => {
    const from = panel.table;
    updateHost((s) => transferTable(s, from.id, to.id));
    const link = links[from.id];
    if (link) { releaseTable(businessId, from.id); setLinks(linkTableOrder(businessId, to, link)); }
    setPanel({ view: 'table', table: to });
  };
  const clearAll = (t) => { updateHost((s) => clearTable(s, t.id)); setLinks(releaseTable(businessId, t.id)); backToList(); };

  const onSeatParty = (party) => {
    if (party.kind === 'reservation' && party.tableId && statusOf(party.tableId) === 'free') {
      updateHost((s) => seatReservation(s, party.id, party.tableId));
      const t = tableOf(party.tableId);
      if (t) setPanel({ view: 'table', table: t });
      return;
    }
    setPickFor(party);
    setPanel({ view: 'list' });
  };

  return (
    <div className="flex h-dvh max-h-dvh min-h-0 flex-col overflow-hidden bg-slate-50 font-heebo text-slate-900" dir={uiDir()} data-testid="host-shell">
      <UnifiedHeader onHome={() => navigate('/mode-selection')} />
      <GuestAlerts alerts={alerts} onDismiss={dismissAlert} onOpen={(a) => { dismissAlert(a.id); const t = tableOf(a.tableId); if (t) openPos(t); }} />

      <div className="host-stage" data-testid="host-desk" data-lane={lane}>
        <div className="host-track" data-testid="host-track">
        <div className="host-slot-panel host-slot-details" data-testid="host-slot-details">
        {barTable && (
          <TableOrderBar
            table={barTable} room={rooms.find((r) => r.id === barTable.roomId)} status={stageFor(barTable.id)} actionStatus={statusOf(barTable.id)}
            entry={host.tables[barTable.id]} link={links[barTable.id]} kds={kds[barTable.id]} now={now} waiters={waiters} billQr={billQr}
            onClose={backToList} onOpenOrder={openPos}
            onPrintBill={(t) => updateHost((s) => printBill(s, t.id))}
            onToggleBill={(t, status) => updateHost((s) => requestBill(s, t.id, status !== 'bill'))}
            onMarkDirty={(t) => { updateHost((s) => markDirty(s, t.id)); setLinks(releaseTable(businessId, t.id)); }}
            onClear={clearAll} onStartTransfer={(t) => setPanel({ view: 'transfer', table: t })}
            onSetGuests={(t, g) => updateHost((s) => setGuests(s, t.id, g))}
            onAssignWaiter={(t, id) => updateHost((s) => assignWaiter(s, t.id, waiterById(id)))}
            onShowQr={showQr}
            memberSlot={host.tables[barTable.id]?.member ? <TableMemberChip member={host.tables[barTable.id].member} club={club} /> : null}
          />
        )}
        </div>

        <main className="host-slot-map flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4">
          <StatusBar total={summary.total} rooms={rooms} zone={zone} onZone={setZone} />
          {!ready && <p className="p-6 text-center text-sm text-slate-400">{tr('טוען מפה...')}</p>}
          {ready && !rooms.length && <p data-testid="no-layout" className="rounded-2xl bg-white p-4 text-sm text-slate-500">{tr('עדיין אין מפת שולחנות. מגדירים אותה בהושבה.')}</p>}
          {shownRooms.map((room) => {
            const c = summary.perRoom[room.id] || {};
            const used = (c.seated || 0) + (c.ordered || 0) + (c.eating || 0) + (c.bill || 0);
            return (
              <section key={room.id} className="flex flex-col gap-1.5">
                <h2 className="flex items-center gap-2 text-[13px] font-semibold text-slate-600">{room.name}
                  <span className="text-[11px] font-medium text-slate-400">{used} {tr('תפוסים')} · {c.dirty || 0} {tr('פונו')} · {(layout.tables || []).filter((x) => x.roomId === room.id).length} {tr('שולחנות')}</span></h2>
                <RoomMap room={room} layout={layout} host={host} links={links} now={now} onTap={onTap} highlightFree={!!pickFor} drafts={drafts} selectedId={selectedId} focusId={focusId} kds={kds} held={held} />
              </section>
            );
          })}
        </main>
        <div className="host-slot-panel host-slot-list" data-testid="host-slot-list">
        <HostPanel
          selectedPartyId={party?.id || null} onSelectParty={onSelectParty} statusOf={statusOf}
          host={host} links={links} layout={layout} rooms={rooms} now={now} waiters={waiters} tableLabel={tableLabel}
          view={panel.view === 'table' ? 'list' : panel.view} tab={tab} setTab={setTab} table={panel.table} pickFor={pickFor}
          seatGuests={seatGuests} setSeatGuests={setSeatGuests} seatWaiter={seatWaiter} setSeatWaiter={setSeatWaiter}
          onBack={backToList} onCancelPick={() => setPickFor(null)}
          onSeat={confirmSeat} onSeatAndOrder={() => { const t = panel.table; confirmSeat(); openPos(t); }}
          onOpenOrder={openPos} onStartTransfer={(t) => setPanel({ view: 'transfer', table: t })}
          onToggleBill={(t, status) => { updateHost((s) => requestBill(s, t.id, status !== 'bill')); }}
          onMarkDirty={(t) => { updateHost((s) => markDirty(s, t.id)); setLinks(releaseTable(businessId, t.id)); setPanel({ view: 'table', table: t }); }}
          onClear={clearAll}
          onAssignWaiter={(t, id) => updateHost((s) => assignWaiter(s, t.id, waiterById(id)))}
          onSetGuests={(t, g) => updateHost((s) => setGuests(s, t.id, g))}
          onTransferTo={doTransfer} onUpdate={updateHost} onSeatParty={onSeatParty}
        />
        </div>
        </div>
        {lane === 'details' && (
          <button type="button" className="host-list-tab" data-testid="host-list-tab" onClick={backToList} aria-label={tr('מוזמנים')}>
            <CalendarDays size={18} strokeWidth={2} />
            {bookedCount > 0 && <span data-testid="host-list-tab-badge" className="flex h-4 min-w-4 items-center justify-center rounded-full bg-slate-900 px-1 text-[10px] font-bold leading-none text-white">{bookedCount}</span>}
          </button>
        )}
      </div>
    </div>
  );
}
