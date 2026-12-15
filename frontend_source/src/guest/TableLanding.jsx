import React, { useEffect, useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { tr } from '@/lib/i18n/tr';
import { loadDeviceList, getThisDevice, getThisDeviceType } from '@/lib/devices/deviceRegistry';
import { loadTableOrders } from '@/waiter/waiterTables';
import { loadFloorLayout } from '@/waiter/layoutSource';
import { loadGuestSettingsLocal, tableIdForCode } from './guestConfig';
import { resolveTable } from './guestApi';
import GuestPage from './GuestPage';

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

/** Paired staff device = signed in to a business AND registered in its connected-devices list. Returns the business id or null. */
export function staffBusinessId({ storage = (typeof localStorage !== 'undefined' ? localStorage : null) } = {}) {
  try {
    const u = JSON.parse(storage?.getItem('kiosk_user') || 'null');
    const biz = u?.business_id;
    if (!biz) return null;
    const me = getThisDevice({ storage });
    return me && loadDeviceList(biz, { storage }).some((d) => d.id === me.id) ? String(biz) : null;
  } catch { return null; }
}

/**
 * /t/<code> — THE printed table QR: a short external URL (settings guest_ordering.base_url + /t/<code>).
 *  paired staff device → that table in the waiter / POS flow;  anyone else → guest menu (ordering needs the open session's token).
 */
export default function TableLanding() {
  const { code: raw } = useParams();
  const code = String(raw || '').toLowerCase();
  const [sp] = useSearchParams();
  const urlToken = (sp.get('s') || '').slice(0, 128);
  const [phase, setPhase] = useState('loading'); // loading | staff | guest | bad
  const [info, setInfo] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const biz = staffBusinessId();
      if (biz) {
        const id = tableIdForCode(loadGuestSettingsLocal(biz), code);
        if (id) {
          const layout = await loadFloorLayout(biz).catch(() => null);
          const t = (layout?.tables || []).find((x) => x.id === id);
          if (alive) { setInfo({ biz, id, label: t?.code || id }); setPhase('staff'); }
          return;
        }
      }
      try {
        const r = await resolveTable(code);
        if (!alive) return;
        if (r?.ok) { setInfo({ biz: r.business_id, id: r.table_id, label: r.table_label }); setPhase('guest'); } else setPhase('bad');
      } catch { if (alive) setPhase('bad'); }
    })();
    return () => { alive = false; };
  }, [code]);

  if (phase === 'loading') return <div dir="rtl" className="p-8 text-center text-sm text-slate-400" data-testid="table-landing-loading">{tr('טוען...')}</div>;
  if (phase === 'bad') return <div dir="rtl" className="p-8 text-center text-lg font-bold" data-testid="bad-table-qr">{tr('קוד השולחן לא תקין. סרקו שוב את ה-QR.')}</div>;
  if (phase === 'staff') {
    const base = getThisDeviceType() === 'host' ? '/tables' : '/waiter';
    const link = loadTableOrders(info.biz)[info.id];
    const q = new URLSearchParams({ table: info.id, tc: info.label });
    if (link?.orderId) q.set('editOrderId', link.orderId); else q.set('new', 'true');
    return <Navigate to={`${base}?${q.toString()}`} replace />;
  }
  if (urlToken && typeof window !== 'undefined') { try { window.history.replaceState(null, '', `/t/${code}`); } catch { /* ignore */ } } // token goes to storage, not the address bar / screenshots
  return <GuestPage businessId={info.biz} code={code} tableLabel={info.label} urlToken={urlToken} />;
}
