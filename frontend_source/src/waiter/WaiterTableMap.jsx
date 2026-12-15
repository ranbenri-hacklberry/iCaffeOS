/**
 * Waiter/host table map: multi-zone tabs, tables drawn to scale, occupied tables marked with their order number.
 * Adapted from the ch10-seating TableMapView (copy) with: occupied state + badge, and scan = QR camera + NFC.
 * `onChoose(table, { via })` is called for a free table or a scan; occupied tables tapped by hand call
 * `onChooseOccupied(table, link)` so the parent can ask "view/add" vs "release".
 */
import { useCallback, useEffect, useState } from 'react';
import { tr } from '@/lib/i18n/tr';
import { footprint, seatPositions } from './floor/floorModel';
import { resolveScan } from './floor/tableQr';
import { ZONE_KINDS } from './floor/zones';
import QrScanner from './floor/QrScanner';
import { useNfcTable } from './useNfcTable';
import { codeFromUrl, loadGuestSettingsLocal, tableIdForCode } from '@/guest/guestConfig';
import { loadZoneChoice, pickInitialRoom, saveZoneChoice } from './zonePick';
import { STATUS_META, STATUS_ORDER, elapsedMin, formatElapsed, seatedSince, tableStatus } from '@/host/hostState';
import IllustratedRoom, { STATUS_RING, shortElapsed, useAutoRotate } from '@/floor/IllustratedRoom';
import { displayArt } from './floor/artAlignment';

const SCAN_ERR = {
  not_a_table_qr: 'זה לא תג של שולחן',
  other_business: 'התג שייך לעסק אחר',
  unknown_table: 'השולחן לא נמצא במפה',
  unsupported_version: 'גרסת תג לא נתמכת',
  malformed: 'התג לא תקין',
  too_long: 'התג לא תקין',
  insecure: 'סריקת QR במצלמה דורשת HTTPS. בחרו שולחן ישירות מהמפה.',
};

export default function WaiterTableMap({ layout, businessId, links = {}, hostTables = {}, drafts = {}, onChoose, onChooseOccupied, getUserMedia }) {
  const rooms = layout?.rooms || [];
  const statusOf = (t) => tableStatus(hostTables[t.id], links[t.id]);
  const occupied = Object.fromEntries((layout?.tables || []).filter((t) => statusOf(t) !== 'free').map((t) => [t.id, true]));
  const [roomId, setRoomId] = useState(() => pickInitialRoom(layout, occupied, loadZoneChoice(businessId)));
  const [scanning, setScanning] = useState(false);
  const [msg, setMsg] = useState(null);
  const room = rooms.find((r) => r.id === roomId) || rooms[0];
  const art = room ? displayArt(room, layout) : null;
  const rotate = useAutoRotate(room, !!art);

  useEffect(() => { if (!roomId && rooms[0]) setRoomId(pickInitialRoom(layout, occupied, loadZoneChoice(businessId))); }, [rooms, roomId, layout, occupied, businessId]);
  const chooseZone = (id) => { setRoomId(id); saveZoneChoice(businessId, id); }; // a manual switch is remembered for the session

  const handleScanText = useCallback((text, via) => {
    setScanning(false);
    // the printed QR / NFC URL is <base>/t/<short code>; legacy ICAFFE-TABLE payloads still work
    const sc = codeFromUrl(text);
    const tid = sc ? tableIdForCode(loadGuestSettingsLocal(businessId), sc) : null;
    const r = tid ? resolveScan(`ICAFFE-TABLE:1:${businessId}:${tid}:${(layout?.tables || []).find((x) => x.id === tid)?.code || tid}`, { businessId, layout }) : resolveScan(text, { businessId, layout });
    if (!r.ok) { setMsg(tr(SCAN_ERR[r.error] || 'סריקה נכשלה')); return; }
    setMsg(null);
    if (r.table.roomId) setRoomId(r.table.roomId);
    onChoose?.(r.table, { via });
  }, [businessId, layout, onChoose]);

  const nfc = useNfcTable({ onText: (t) => handleScanText(t, 'nfc'), enabled: !scanning });

  const tap = (t) => {
    if (statusOf(t) !== 'free') onChooseOccupied?.(t, links[t.id]); else onChoose?.(t, { via: 'tap' });
  };

  const PAD = 30;
  return (
    <div className="relative flex flex-col gap-3" data-testid="waiter-map">
      {room ? (
        <div className="flex flex-wrap gap-2 pe-28" role="tablist">
          {rooms.map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={r.id === room.id} data-testid={`zone-tab-${r.name}`} onClick={() => chooseZone(r.id)}
              className={`min-h-[44px] rounded-full px-4 text-sm font-bold ${r.id === room.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
              {ZONE_KINDS.find((k) => k.id === r.kind)?.icon || ''} {r.name}
            </button>
          ))}
        </div>
      ) : (
        <p data-testid="no-layout" className="rounded-2xl bg-white p-4 text-sm text-slate-500">
          {tr('עדיין אין מפת שולחנות. אפשר לסרוק תג שולחן, והמפה תופיע אחרי שתוגדר בהושבה.')}
        </p>
      )}

      <div className="absolute end-0 top-0 flex gap-2">
        {nfc.supported && nfc.state !== 'active' && (
          <button type="button" data-testid="nfc-start" onClick={nfc.start} aria-label={tr('הפעלת NFC')}
            className="flex h-12 items-center rounded-2xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-lg">
            NFC{nfc.state === 'denied' ? ' ✕' : ''}
          </button>
        )}
        {nfc.supported && nfc.state === 'active' && (
          <span data-testid="nfc-active" className="flex h-12 items-center rounded-2xl bg-emerald-100 px-3 text-xs font-bold text-emerald-800">NFC ●</span>
        )}
        <button type="button" data-testid="scan-table" onClick={() => { if (typeof window !== 'undefined' && window.isSecureContext === false) setMsg(tr(SCAN_ERR.insecure)); else { setMsg(null); setScanning(true); } }} aria-label={tr('סריקת QR של שולחן')}
          className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-lg">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4" /><rect x="7" y="7" width="10" height="10" rx="1" /></svg>
        </button>
      </div>

      {msg && <p data-testid="scan-msg" className="text-sm font-semibold text-red-600">{msg}</p>}

      {room && art && (
        <div dir="ltr" className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 p-1" data-art="true">
          <IllustratedRoom room={room} layout={layout} art={art} rotate={rotate} onTap={(t) => tap(t)} testId={(t) => `map-table-${t.code}`} maxHeight="calc(100svh - 170px)" draftLabel={tr('הזמנה מהאורח')}
            info={(t) => {
              const link = links[t.id]; const status = statusOf(t);
              const mins = status === 'free' || status === 'dirty' ? null : elapsedMin(seatedSince(hostTables[t.id], link));
              const lines = [];
              if (status === 'dirty') lines.push(hostTables[t.id]?.paid ? tr('✓ שולם') : '🧽');
              else if (status === 'bill') lines.push('₪');
              if (hostTables[t.id]?.guests && status !== 'dirty') lines.push(`👥${hostTables[t.id].guests}`);
              if (mins != null) lines.push(`⏱${shortElapsed(mins)}`);
              const badge = link ? (link.orderNumber ? `#${link.orderNumber}` : tr('פתוח')) : null;
              return { status, lines, badge, draft: drafts[t.id]?.status === 'draft' };
            }} />
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-white px-2 py-1.5 text-xs text-slate-600" dir="rtl">
            {STATUS_ORDER.map((s) => <span key={s} className="flex items-center gap-1"><i className="inline-block h-3 w-3 rounded-full" style={{ background: STATUS_RING[s] }} />{tr(STATUS_META[s].label)}</span>)}
          </div>
        </div>
      )}
      {room && !art && (
        <div dir="ltr" className="rounded-2xl border border-slate-200 bg-white p-2">
          <svg viewBox={`0 0 ${room.lengthCm + 2 * PAD} ${room.widthCm + 2 * PAD}`} className="mx-auto h-auto w-full select-none" style={{ maxHeight: 'calc(100svh - 190px)' }}>
            <rect x={PAD} y={PAD} width={room.lengthCm} height={room.widthCm} fill="#f8fafc" stroke="#0f172a" strokeWidth="6" rx="6" />
            {(layout.tables || []).filter((t) => t.roomId === room.id).map((t) => {
              const { fw, fd } = footprint(t);
              const link = links[t.id];
              const status = statusOf(t);
              const fill = STATUS_META[status].fill;
              const mins = status === 'free' || status === 'dirty' ? null : elapsedMin(seatedSince(hostTables[t.id], link));
              const draft = drafts[t.id]?.status === 'draft';
              const sub = link ? (link.orderNumber ? `#${link.orderNumber}` : tr('פתוח')) : (status === 'bill' ? '₪' : status === 'dirty' ? (hostTables[t.id]?.paid ? tr('✓ שולם') : '🧽') : '');
              return (
                <g key={t.id} data-testid={`map-table-${t.code}`} data-status={status} data-occupied={status !== 'free' ? 'true' : 'false'} onClick={() => tap(t)} style={{ cursor: 'pointer' }}>
                  {seatPositions(t).map((s, i) => <circle key={i} cx={PAD + s.x} cy={PAD + s.y} r="16" fill="#e2e8f0" />)}
                  {t.shape === 'round'
                    ? <circle cx={PAD + t.x} cy={PAD + t.y} r={t.w / 2} fill={fill} stroke="#0f172a" strokeWidth="4" />
                    : <rect x={PAD + t.x - fw / 2} y={PAD + t.y - fd / 2} width={fw} height={fd} rx="6" fill={fill} stroke="#0f172a" strokeWidth="4" />}
                  <text x={PAD + t.x} y={PAD + t.y + (sub || mins != null ? -2 : 10)} textAnchor="middle" fontSize="30" fontWeight="800" fill="#0f172a">{t.code}</text>
                  {draft && (
                    <g data-testid={`draft-badge-${t.code}`}>
                      <rect x={PAD + t.x + fw / 2 - 70} y={PAD + t.y - fd / 2 - 20} width={140} height={34} rx={17} className="fill-brand-500" />
                      <text x={PAD + t.x + fw / 2} y={PAD + t.y - fd / 2 + 4} textAnchor="middle" fontSize="20" fontWeight="800" fill="#fff">{tr('הזמנה מהאורח')}</text>
                    </g>
                  )}
                  {sub && <text data-testid={`badge-${t.code}`} x={PAD + t.x} y={PAD + t.y + 24} textAnchor="middle" fontSize="22" fontWeight="700" fill="#1d4ed8">{sub}</text>}
                  {mins != null && <text x={PAD + t.x} y={PAD + t.y + 46} textAnchor="middle" fontSize="18" fontWeight="700" fill="#475569">{`⏱ ${formatElapsed(mins)}`}</text>}
                </g>
              );
            })}
          </svg>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-500" dir="rtl">
            {STATUS_ORDER.map((s) => <span key={s} className="flex items-center gap-1"><i className="inline-block h-3 w-3 rounded" style={{ background: STATUS_META[s].fill }} />{tr(STATUS_META[s].label)}</span>)}
          </div>
        </div>
      )}
      {scanning && <QrScanner onResult={(t) => handleScanText(t, 'qr')} onClose={() => setScanning(false)} getUserMedia={getUserMedia} />}
    </div>
  );
}
