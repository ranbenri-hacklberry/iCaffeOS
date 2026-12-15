/**
 * Waiter's table map (iPad). Zone tabs (inside / terrace / garden / bar ...), tables drawn to scale from the
 * approved registry layout. Two ways to open a table's order:
 *   1. a scan button in the corner opens the camera; scanning the table's QR sticker opens that table;
 *   2. fallback: tap the table on the map.
 * `onOpenTable(table, { via })` is the integration point to the POS order screen (needs orders.table_id,
 * a later, separate migration). `tableStates` (optional) colours tables by live state.
 */
import { useCallback, useState } from 'react';
import { tr } from '@/lib/i18n/tr';
import { footprint, seatPositions } from './floorModel';
import { resolveScannedTable } from './tableQr';
import QrScanner from './QrScanner';
import { ZONE_KINDS } from './zones';

const STATE_FILL = { free: '#dcfce7', seated: '#dbeafe', waiting: '#fef3c7', bussing: '#fee2e2' };
const SCAN_ERR = {
  not_a_table_qr: 'זה לא QR של שולחן',
  other_business: 'המדבקה שייכת לעסק אחר',
  unknown_table: 'השולחן לא נמצא במפה',
  unsupported_version: 'גרסת מדבקה לא נתמכת',
  malformed: 'המדבקה לא תקינה',
  too_long: 'המדבקה לא תקינה',
};

export default function TableMapView({ layout, businessId, onOpenTable, tableStates = {}, getUserMedia }) {
  const rooms = layout?.rooms || [];
  const [roomId, setRoomId] = useState(rooms[0]?.id || null);
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState(null);
  const room = rooms.find((r) => r.id === roomId) || rooms[0];

  const open = useCallback((table, via) => { setRoomId(table.roomId); onOpenTable?.(table, { via }); }, [onOpenTable]);
  const onScan = useCallback((text) => {
    setScanning(false);
    const r = resolveScannedTable(text, { businessId, layout });
    if (!r.ok) { setScanMsg(tr(SCAN_ERR[r.error] || 'סריקה נכשלה')); return; }
    setScanMsg(null);
    open(r.table, 'qr');
  }, [businessId, layout, open]);

  if (!room) return <p className="p-4 text-sm text-slate-500">{tr('עדיין אין מפת שולחנות')}</p>;
  const PAD = 30;
  return (
    <div className="relative flex flex-col gap-2" data-testid="table-map">
      <div className="flex flex-wrap gap-2 pe-16" role="tablist">
        {rooms.map((r) => (
          <button key={r.id} type="button" role="tab" aria-selected={r.id === room.id} data-testid={`zone-tab-${r.name}`} onClick={() => setRoomId(r.id)}
            className={`rounded-full px-4 py-2 text-sm font-bold ${r.id === room.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {ZONE_KINDS.find((k) => k.id === r.kind)?.icon || ''} {r.name}
          </button>
        ))}
      </div>
      <button type="button" data-testid="scan-table" onClick={() => setScanning(true)} aria-label={tr('סריקת QR של שולחן')}
        className="absolute end-0 top-0 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4" /><rect x="7" y="7" width="10" height="10" rx="1" /></svg>
      </button>
      {scanMsg && <p data-testid="scan-msg" className="text-sm text-red-600">{scanMsg}</p>}
      <div dir="ltr" className="rounded-2xl border border-slate-200 bg-white p-2">
        <svg viewBox={`0 0 ${room.lengthCm + 2 * PAD} ${room.widthCm + 2 * PAD}`} className="h-auto w-full select-none">
          <rect x={PAD} y={PAD} width={room.lengthCm} height={room.widthCm} fill="#f8fafc" stroke="#0f172a" strokeWidth="6" rx="6" />
          {(layout.tables || []).filter((t) => t.roomId === room.id).map((t) => {
            const { fw, fd } = footprint(t);
            const fill = STATE_FILL[tableStates[t.id]] || '#ffffff';
            return (
              <g key={t.id} data-testid={`map-table-${t.code}`} onClick={() => open(t, 'tap')} style={{ cursor: 'pointer' }}>
                {seatPositions(t).map((s, i) => <circle key={i} cx={PAD + s.x} cy={PAD + s.y} r="16" fill="#e2e8f0" />)}
                {t.shape === 'round'
                  ? <circle cx={PAD + t.x} cy={PAD + t.y} r={t.w / 2} fill={fill} stroke="#0f172a" strokeWidth="4" />
                  : <rect x={PAD + t.x - fw / 2} y={PAD + t.y - fd / 2} width={fw} height={fd} rx="6" fill={fill} stroke="#0f172a" strokeWidth="4" />}
                <text x={PAD + t.x} y={PAD + t.y + 10} textAnchor="middle" fontSize="30" fontWeight="800" fill="#0f172a">{t.code}</text>
              </g>
            );
          })}
        </svg>
      </div>
      {scanning && <QrScanner onResult={onScan} onClose={() => setScanning(false)} getUserMedia={getUserMedia} />}
    </div>
  );
}
