/**
 * Printable sheet of table QR stickers, generated locally from the registry (the `qrcode` package,
 * already a dependency; nothing is sent anywhere). Print with the browser's print dialog.
 */
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { tr } from '@/lib/i18n/tr';
import { stickerList } from './tableQr';

export default function TableQrSheet({ layout, businessId, businessName = '', onClose }) {
  const [svgs, setSvgs] = useState({});
  const stickers = stickerList(layout, businessId);
  useEffect(() => {
    let alive = true;
    Promise.all(stickers.map(async (s) => [s.tableId, await QRCode.toString(s.payload, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 })]))
      .then((pairs) => { if (alive) setSvgs(Object.fromEntries(pairs)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(stickers.map((s) => s.payload))]);

  return (
    <div className="qr-sheet bg-white p-4" data-testid="qr-sheet">
      <style>{`@media print { body * { visibility: hidden; } .qr-sheet, .qr-sheet * { visibility: visible; } .qr-sheet { position: absolute; inset: 0; } .qr-noprint { display: none !important; } } .qr-sticker { break-inside: avoid; }`}</style>
      <div className="qr-noprint mb-3 flex items-center gap-2">
        <h3 className="font-bold">{tr('מדבקות QR לשולחנות')} ({stickers.length})</h3>
        <button type="button" data-testid="qr-print" className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-bold text-white" onClick={() => window.print()}>{tr('הדפסה')}</button>
        {onClose && <button type="button" className="rounded-lg border px-3 py-1.5 text-sm" onClick={onClose}>{tr('סגירה')}</button>}
        <span className="text-xs text-slate-500">{tr('המדבקה מזהה שולחן בלבד ואינה מכילה סיסמה או קישור.')}</span>
      </div>
      {stickers.length === 0 && <p className="text-sm text-slate-500">{tr('אין שולחנות עם שם/מספר')}</p>}
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {stickers.map((s) => (
          <div key={s.tableId} className="qr-sticker flex flex-col items-center rounded-xl border-2 border-dashed border-slate-300 p-2" data-testid={`qr-sticker-${s.code}`}>
            <div className="h-32 w-32" aria-label={tr('QR לשולחן {0}', s.code)} dangerouslySetInnerHTML={{ __html: svgs[s.tableId] || '' }} />
            <div className="mt-1 text-2xl font-black leading-none">{s.code}</div>
            <div className="text-[11px] text-slate-500">{s.zone}{businessName ? ` · ${businessName}` : ''}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
