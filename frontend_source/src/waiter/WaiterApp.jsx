/**
 * Waiter shell — the SINGLE ENTRY POINT of the waiter experience (also used with mode="host").
 *
 *   map (multi-zone, occupied tables)  ──tap / QR / NFC──▶  POS ordering screen scoped to that table
 *        ▲                                                         │ back button, or after the order is sent
 *        └─────────────────────────────────────────────────────────┘
 *
 * Mounted at /waiter (device type "waiter": locked, no navigation to anything else) and /tables
 * ("host": same screens, but with a Home button and every other route still reachable).
 * State lives in the URL (`?table=<id>&tc=<code>[&editOrderId=<orderId>]`) so the browser/Android back button works.
 *
 * Wrapping later as a standalone Android app (Capacitor) only needs to mount <WaiterApp/> inside the app
 * providers and register a native NFC backend (see ./nfc.js). Nothing here depends on the main menu/router.
 */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import PinCodeModal from '@/components/PinCodeModal';
import { tr, uiDir } from '@/lib/i18n/tr';
import { supabase } from '@/lib/supabase';
import { applyDeviceType, createSettingsRemote, ensureThisDevice } from '@/lib/devices/deviceRegistry';
import WaiterTableMap from './WaiterTableMap';
import { WaiterSessionProvider } from './WaiterSession';
import { loadFloorLayout } from './layoutSource';
import { applyOrderToTable, loadTableOrders, releaseTable } from './waiterTables';
import { useFloorState } from '@/floor/useFloorState';
import GuestAlerts from '@/floor/GuestAlerts';
import { stagePosCartFromDraft } from '@/guest/guestDrafts';
import { STATUS_META, clearTable, markDirty, requestBill, seatTable, tableStatus } from '@/host/hostState';

const MenuOrderingInterface = lazy(() => import('@/pages/menu-ordering-interface'));

export default function WaiterApp({ mode = 'waiter', layoutLoader = loadFloorLayout, getUserMedia }) {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const [params] = useSearchParams();
  const businessId = currentUser?.business_id || localStorage.getItem('business_id') || localStorage.getItem('businessId');
  const basePath = mode === 'host' ? '/tables' : '/waiter';

  const [layout, setLayout] = useState(null);
  const [layoutReady, setLayoutReady] = useState(false);
  const { host, links, setLinks, updateHost, drafts, alerts, dismissAlert, confirmDraft } = useFloorState(businessId);
  const [sheet, setSheet] = useState(null); // occupied table chosen by tap
  const [showPin, setShowPin] = useState(false);

  useEffect(() => { ensureThisDevice(); }, []);
  useEffect(() => {
    let alive = true;
    setLayoutReady(false);
    layoutLoader(businessId).then((l) => { if (alive) { setLayout(l); setLayoutReady(true); } }).catch(() => { if (alive) setLayoutReady(true); });
    return () => { alive = false; };
  }, [businessId, layoutLoader]);
  useEffect(() => { if (businessId) setLinks(loadTableOrders(businessId)); }, [businessId, params]);

  // ── which table is open (from the URL) ──
  const tableId = params.get('table');
  const tableCode = params.get('tc');
  const table = useMemo(() => {
    if (!tableId) return null;
    const t = (layout?.tables || []).find((x) => x.id === tableId);
    return t || { id: tableId, code: tableCode || tableId, roomId: null };
  }, [tableId, tableCode, layout]);
  const roomName = table?.roomId ? (layout?.rooms || []).find((r) => r.id === table.roomId)?.name || '' : '';

  const toMap = useCallback(() => navigate(basePath, { replace: true }), [navigate, basePath]);
  const openTable = useCallback((t, { existing } = {}) => {
    const q = new URLSearchParams({ table: t.id, tc: t.code });
    const link = existing || loadTableOrders(businessId)[t.id];
    const draft = drafts[t.id]?.status === 'draft' ? drafts[t.id] : null;
    if (link?.orderId) q.set('editOrderId', link.orderId);
    else if (draft) { stagePosCartFromDraft(draft); q.set('guestDraft', draft.id); } // guest's draft pre-fills the normal POS cart
    else q.set('new', 'true');
    // a visit starts when a table is first opened (host seats it, or the waiter opens it): shared live with the host
    if (!link && !host.tables[t.id]) updateHost((s) => seatTable(s, t.id, { guests: null }));
    navigate(`${basePath}?${q.toString()}`);
  }, [navigate, basePath, businessId, host, updateHost, drafts]);

  const tableMember = table ? host.tables[table.id]?.member || null : null;
  const memberKey = tableMember ? `${tableMember.phone}|${tableMember.name}|${tableMember.via}` : '';
  const session = useMemo(() => (table ? {
    mode,
    table: { id: table.id, code: table.code, roomName },
    // club member auto-linked to the table (from the reservation phone) → the POS opens with this customer set
    customer: tableMember ? { id: tableMember.id, name: tableMember.name, phone: tableMember.phone, phone_number: tableMember.phone, loyalty_source: tableMember.via } : null,
    exitToMap: toMap,
    onOrderSent: (sent) => {
      if (!businessId) return;
      setLinks(applyOrderToTable(businessId, table, sent));
      if (drafts[table.id]?.status === 'draft') confirmDraft(table.id, { orderId: sent?.orderId, orderNumber: sent?.orderNumber }); // staff sent it = confirmed
    },
  } : null), [table, roomName, toMap, businessId, mode, drafts, confirmDraft, memberKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const openFromAlert = (a) => { dismissAlert(a.id); const t = (layout?.tables || []).find((x) => x.id === a.tableId); if (t) openTable(t); };

  // ── staff exit for a locked waiter device: long-press the title → admin PIN → back to a full device ──
  const pressTimer = useRef(null);
  const startPress = () => { pressTimer.current = setTimeout(() => setShowPin(true), 2000); };
  const endPress = () => clearTimeout(pressTimer.current);
  const releaseDevice = async () => {
    setShowPin(false);
    const me = ensureThisDevice();
    await applyDeviceType({ businessId, id: me.id, type: 'full', remote: createSettingsRemote(supabase) });
    navigate('/mode-selection', { replace: true });
  };

  if (table && session) {
    return (
      <WaiterSessionProvider value={session}>
        <GuestAlerts alerts={alerts} onOpen={openFromAlert} onDismiss={dismissAlert} />
        <Suspense fallback={<div className="min-h-screen bg-slate-50" data-testid="pos-chunk-pending" />}>
          <MenuOrderingInterface />
        </Suspense>
      </WaiterSessionProvider>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 font-heebo text-slate-900" dir={uiDir()} data-testid="waiter-shell" data-mode={mode}>
      <header className="sticky top-0 z-30 flex h-[56px] items-center gap-3 border-b border-slate-200 bg-white px-4">
        {mode === 'host' && (
          <button type="button" data-testid="host-home" onClick={() => navigate('/mode-selection')} className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600" aria-label={tr('חזרה למסך ראשי')}>⌂</button>
        )}
        <button type="button" onPointerDown={mode === 'waiter' ? startPress : undefined} onPointerUp={endPress} onPointerLeave={endPress}
          onContextMenu={(e) => e.preventDefault()} data-testid="waiter-title" className="min-w-0 truncate text-start text-base font-extrabold select-none">
          {mode === 'host' ? tr('מארחת') : tr('מלצר')} · {tr('מפת שולחנות')}
        </button>
      </header>
      <GuestAlerts alerts={alerts} onOpen={openFromAlert} onDismiss={dismissAlert} />
      <main className="p-4">
        {!layoutReady
          ? <p className="p-6 text-center text-sm text-slate-400">{tr('טוען מפה...')}</p>
          : (
            <WaiterTableMap
              layout={layout || { rooms: [], tables: [] }}
              businessId={businessId}
              links={links}
              getUserMedia={getUserMedia}
              onChoose={(t) => openTable(t)}
              hostTables={host.tables}
              drafts={drafts}
              onChooseOccupied={(t, link) => setSheet({ table: t, link })}
            />
          )}
      </main>

      {sheet && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={() => setSheet(null)} data-testid="table-sheet">
          <div className="w-full rounded-t-3xl bg-white p-5 pb-8 shadow-2xl" onClick={(e) => e.stopPropagation()} dir={uiDir()}>
            <h2 className="text-lg font-extrabold">{tr('שולחן')} {sheet.table.code}{sheet.link?.orderNumber ? ` · #${sheet.link.orderNumber}` : ''}
              <span data-testid="sheet-status" className="ms-2 rounded-full px-3 py-0.5 align-middle text-xs font-bold" style={{ background: STATUS_META[tableStatus(host.tables[sheet.table.id], links[sheet.table.id])].fill }}>{tr(STATUS_META[tableStatus(host.tables[sheet.table.id], links[sheet.table.id])].label)}</span></h2>
            <div className="mt-4 flex flex-col gap-2">
              <button type="button" data-testid="sheet-open" onClick={() => { const s = sheet; setSheet(null); openTable(s.table, { existing: s.link }); }}
                className="h-14 rounded-2xl bg-slate-900 text-base font-extrabold text-white">{tr('צפייה / הוספה להזמנה')}</button>
              <button type="button" data-testid="sheet-bill" onClick={() => { updateHost((s) => requestBill(s, sheet.table.id, tableStatus(host.tables[sheet.table.id], links[sheet.table.id]) !== 'bill')); setSheet(null); }}
                className="h-12 rounded-2xl bg-slate-900 text-base font-bold text-white">{tableStatus(host.tables[sheet.table.id], links[sheet.table.id]) === 'bill' ? tr('ביטול בקשת חשבון') : tr('הדפסת חשבון · מחכים לחשבון')}</button>
              <button type="button" data-testid="sheet-release" onClick={() => { const id = sheet.table.id; setLinks(releaseTable(businessId, id)); updateHost((s) => (tableStatus(s.tables[id], null) === 'dirty' ? clearTable(s, id) : markDirty(s, id))); setSheet(null); }}
                className="h-12 rounded-2xl bg-slate-100 text-base font-bold text-slate-700">{tableStatus(host.tables[sheet.table.id], links[sheet.table.id]) === 'dirty' ? tr('נוקה · פנוי') : tr('פינוי שולחן (לניקוי)')}</button>
              <button type="button" onClick={() => setSheet(null)} className="h-12 rounded-2xl text-base font-bold text-slate-500">{tr('סגירה')}</button>
            </div>
          </div>
        </div>
      )}

      <PinCodeModal isOpen={showPin} onClose={() => setShowPin(false)} featureName={tr('יציאה ממצב מלצר')} onSuccess={releaseDevice} />
    </div>
  );
}
