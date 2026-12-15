import { useCallback, useEffect, useRef, useState } from 'react';
import { applyHostMessage, clearTable, diffHost, loadHost, markDirty, mergeSnapshot, saveHost, seatTable } from '@/host/hostState';
import { loadTableOrders, setTableLink } from '@/waiter/waiterTables';
import { alertsMe, applyDraftMessage, applyPayment, loadDrafts, loadPayments, saveDrafts, savePayments } from '@/guest/guestDrafts';
import { supabase } from '@/lib/supabase';
import { joinFloor } from './floorSync';

/** Best-effort server call: never throws, never blocks the UI (offline / not deployed yet). */
const callRpc = (name, args) => { try { Promise.resolve(supabase.rpc?.(name, args)).catch(() => {}); } catch { /* ignore */ } };
const meId = () => { try { return JSON.parse(localStorage.getItem('kiosk_user') || '{}')?.id || null; } catch { return null; } };

/**
 * Shared floor state for host + waiter screens: host entries (seated / bill / dirty, guests, waiter, opened time),
 * open-order links, guest drafts + guest payments, and the live channel. Local edits go through updateHost();
 * remote edits arrive by themselves and re-render the screen (no refresh).
 * alerts: [{ id, kind:'draft'|'pay', tableId, code, text, at }] — shown by GuestAlerts, dismissed by the user.
 */
export function useFloorState(businessId, { join = joinFloor, notify = true } = {}) {
  const [host, setHostState] = useState(() => loadHost(businessId));
  const [links, setLinks] = useState(() => loadTableOrders(businessId));
  const [drafts, setDraftsState] = useState(() => loadDrafts(businessId));
  const [payments, setPayments] = useState(() => loadPayments(businessId));
  const [alerts, setAlerts] = useState([]);
  const hostRef = useRef(host);
  const draftsRef = useRef(drafts);
  const payRef = useRef(payments);
  const busRef = useRef(null);
  const commit = (next) => { hostRef.current = next; setHostState(next); };
  const commitDrafts = (next) => { draftsRef.current = next; setDraftsState(next); saveDrafts(businessId, next); };

  const updateHost = useCallback((fn) => {
    const cur = hostRef.current;
    const { next, msgs } = diffHost(cur, fn(cur));
    if (!msgs.length) return;
    saveHost(businessId, next);
    commit(next);
    msgs.forEach((m) => busRef.current?.publish(m));
    // the visit (table_session) is open while the table is seated/ordered/bill, closed once it is dirty/free — the guest's session_token follows it
    const live = (e) => !!e && e.status !== 'dirty';
    msgs.forEach((m) => {
      if (m.t !== 'host') return;
      const was = cur.tables[m.tableId];
      if (live(m.entry) && !live(was)) callRpc('staff_open_table_session', { p_table_id: m.tableId });
      else if (!live(m.entry) && live(was)) callRpc('staff_close_table_session', { p_table_id: m.tableId });
    });
  }, [businessId]);

  const pushAlert = (a) => setAlerts((l) => (l.some((x) => x.id === a.id) ? l : [...l, { at: Date.now(), ...a }]));
  const dismissAlert = useCallback((id) => setAlerts((l) => l.filter((a) => a.id !== id)), []);

  useEffect(() => {
    commit(loadHost(businessId)); setLinks(loadTableOrders(businessId));
    draftsRef.current = loadDrafts(businessId); setDraftsState(draftsRef.current);
    payRef.current = loadPayments(businessId); setPayments(payRef.current);
    const bus = join(businessId);
    busRef.current = bus;
    const off = bus.subscribe((msg) => {
      if (msg.t === 'host' || msg.t === 'waitlist') {
        const n = applyHostMessage(hostRef.current, msg);
        if (n !== hostRef.current) { saveHost(businessId, n); commit(n); }
      } else if (msg.t === 'link') {
        setLinks(setTableLink(businessId, msg.tableId, msg.link, { silent: true, ts: msg.ts }));
      } else if (msg.t === 'draft') {
        const prev = draftsRef.current[msg.tableId];
        const n = applyDraftMessage(draftsRef.current, msg);
        if (n === draftsRef.current) return;
        commitDrafts(n);
        const d = msg.draft;
        if (d && d.status === 'draft' && (!prev || prev.id !== d.id) && notify && alertsMe(d, hostRef.current.tables[msg.tableId], meId())) {
          pushAlert({ id: `d:${d.id}`, kind: 'draft', tableId: msg.tableId, code: d.code, text: `הזמנה מהאורח · שולחן ${d.code} · ${(d.items || []).reduce((s, i) => s + (i.quantity || 0), 0)} פריטים` });
        }
        // a guest draft opens the visit (host entry) when nobody seated the table yet
        if (d && d.status === 'draft' && !hostRef.current.tables[msg.tableId]) updateHost((s) => seatTable(s, msg.tableId, { guests: null, now: d.createdAt }));
      } else if (msg.t === 'pay') {
        const p = msg.payment;
        const np = applyPayment(payRef.current, p);
        if (np === payRef.current) return;
        payRef.current = np; setPayments(np); savePayments(businessId, np);
        const tipTxt = p.tip > 0 ? ` · כולל טיפ ₪${p.tip}` : '';
        const text = msg.closed
          ? `שולחן ${p.code} שולם 100% · מוכן לפינוי${tipTxt}`
          : `שולחן ${p.code} שולם חלקית (₪${p.amount}) · יתרה ₪${msg.balance}${tipTxt}`;
        if (notify) pushAlert({ id: `p:${p.id}`, kind: 'pay', closed: !!msg.closed, tableId: p.tableId, code: p.code, text });
        if (msg.closed) {
          if (draftsRef.current[p.tableId]) { const dr = { ...draftsRef.current }; delete dr[p.tableId]; commitDrafts(dr); }   // the visit is over: no stale 'guest order' badge
          setLinks(setTableLink(businessId, p.tableId, null, { silent: true, ts: msg.ts }));
          updateHost((s) => { const e = s.tables[p.tableId]; if (e && e.status === 'dirty') return s; const m = markDirty(s, p.tableId); return { ...m, tables: { ...m.tables, [p.tableId]: { ...m.tables[p.tableId], paid: true, paidAt: msg.ts } } }; });
        }
      } else if (msg.t === 'reopen') {
        // an item was added right after the table auto-closed as paid: the visit is open again with an unpaid balance (server trigger)
        updateHost((s) => { const e = s.tables[msg.tableId]; if (e && e.status !== 'dirty') return s; const now = msg.ts || Date.now(); return { ...s, tables: { ...s.tables, [msg.tableId]: { ...(e || {}), status: 'seated', paid: false, paidAt: null, guests: e?.guests ?? null, seatedAt: e?.seatedAt || now } } }; });
        if (notify) pushAlert({ id: `r:${msg.tableId}:${msg.ts}`, kind: 'pay', closed: false, tableId: msg.tableId, code: msg.code, text: `שולחן ${msg.code} נפתח מחדש · נוספה פריט · יתרה ₪${msg.balance}` });
      } else if (msg.t === 'hello') {
        bus.publish({ t: 'snapshot', to: msg.from, host: hostRef.current, links: loadTableOrders(businessId), drafts: draftsRef.current });
      } else if (msg.t === 'snapshot') {
        const merged = mergeSnapshot(hostRef.current, msg);
        if (merged !== hostRef.current) { saveHost(businessId, merged); commit(merged); }
        let l = loadTableOrders(businessId);
        Object.entries(msg.links || {}).forEach(([id, link]) => { if (!l[id]) l = setTableLink(businessId, id, link, { silent: true, ts: link.at || 1 }); });
        setLinks(l);
        let dr = draftsRef.current;
        Object.entries(msg.drafts || {}).forEach(([tableId, draft]) => { dr = applyDraftMessage(dr, { t: 'draft', tableId, draft }); });
        if (dr !== draftsRef.current) commitDrafts(dr);
      }
    });
    bus.publish({ t: 'hello' });
    return () => { off(); bus.close(); busRef.current = null; };
  }, [businessId, join]);

  /** Staff confirms the guest's draft (sent as a regular order): marks it, shares it, tells the server (best effort). */
  const confirmDraft = useCallback((tableId, { orderId, orderNumber, by } = {}) => {
    const cur = draftsRef.current[tableId];
    if (!cur || cur.status !== 'draft') return null;
    const draft = { ...cur, status: 'confirmed', confirmedBy: by || meId(), confirmedAt: new Date().toISOString(), orderId: orderId ? String(orderId) : null, orderNumber: orderNumber ?? null, updatedAt: Date.now() };
    commitDrafts(applyDraftMessage(draftsRef.current, { t: 'draft', tableId, draft }));
    busRef.current?.publish({ t: 'draft', tableId, draft, ts: draft.updatedAt });
    callRpc('staff_confirm_guest_draft', { p_draft_id: draft.id, p_order_id: draft.orderId, p_order_number: draft.orderNumber, p_confirmed_by: draft.confirmedBy });
    setAlerts((l) => l.filter((a) => a.id !== `d:${draft.id}`));
    return draft;
  }, [businessId]);

  return { host, links, setLinks, updateHost, drafts, payments, alerts, dismissAlert, confirmDraft };
}
