/**
 * Table details bar — opens on the OTHER side of the host screen (opposite the persistent reservations/waitlist panel)
 * when an occupied table is tapped. Same visual language as the POS order panel (SmartCart: header with order #,
 * dish rows with qty badge / modifier chips / mono prices, total + one big action at the bottom), plus a kitchen
 * timeline per dish from the KDS. SmartCart itself is a locked file, so we reuse its look and the shared helpers.
 */
import React, { useEffect, useState } from 'react';
import { ShoppingCart, X, Printer, QrCode, Clock, ChefHat, Check } from 'lucide-react';
import { tr, uiLocale } from '@/lib/i18n/tr';
import { getShortName, getModColorClass } from '@/config/modifierShortNames';
import { STATUS_RING } from '@/floor/IllustratedRoom';
import { STATUS_META, elapsedMin, formatElapsed, seatedSince } from './hostState';
import { GuestStepper } from './HostPanel';

const hhmm = (ms) => (ms == null ? '' : new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms)));
const price = (n = 0) => new Intl.NumberFormat(uiLocale(), { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(Number(n) || 0);
const quiet = 'flex h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50';

export function kitchenLine(it) {
  if (it.held) return { tone: 'amber', text: tr('מנה שנייה · ממתינה לשחרור') };
  if (it.readyAt != null) return { tone: 'green', text: `${tr('יצא מהמטבח')} ${it.readyApprox ? '≈' : ''}${hhmm(it.readyAt)}` };
  if (it.firedAt != null || it.status === 'in_progress' || it.status === 'prep_started') return { tone: 'blue', text: `${tr('בהכנה')}${it.firedAt ? ` · ${tr('נשלח')} ${hhmm(it.firedAt)}` : ''}` };
  return { tone: 'slate', text: tr('ממתין למטבח') };
}
const TONE = { green: 'text-emerald-700', blue: 'text-blue-700', amber: 'text-amber-700', slate: 'text-slate-400' };
const TONE_ICON = { green: Check, blue: ChefHat, amber: Clock, slate: Clock };

function Row({ it }) {
  const k = kitchenLine(it);
  const Ico = TONE_ICON[k.tone];
  const chips = it.mods.map((m) => ({ m, s: getShortName(m) })).filter((x) => x.s);
  return (
    <li data-testid={`bar-item-${it.id}`} data-kitchen={k.tone} className="border-b border-gray-100 px-[5px] py-3 last:border-b-0">
      <div className="flex w-full min-w-0 items-start gap-[5px]">
        {it.quantity > 1 && <span className="shrink-0 rounded border border-slate-200 bg-slate-100 px-1 text-xs font-bold text-slate-800">x{it.quantity}</span>}
        <span className="dish-name min-w-0 flex-1 text-gray-800">{it.name}</span>
        <span className="mr-auto shrink-0 font-mono text-base font-bold text-gray-900">{price(it.price * it.quantity)}</span>
      </div>
      {chips.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1 pr-0.5">
          {chips.map(({ m, s }, i) => <span key={i} className={`mod-label ${getModColorClass(m, s)}`} title={m}>{s}</span>)}
        </div>
      )}
      {it.notes && <p className="mt-0.5 text-[11px] text-amber-600">{it.notes}</p>}
      <p className={`mt-1 flex items-center gap-1 text-[11px] font-medium ${TONE[k.tone]}`} data-testid="bar-item-kitchen">
        <Ico size={12} strokeWidth={2.5} />{k.text}
      </p>
    </li>
  );
}

export default function TableOrderBar({
  table: t, room, status, actionStatus, entry, link, kds, now, waiters = [], billQr,
  onClose, onOpenOrder, onPrintBill, onToggleBill, onMarkDirty, onClear, onStartTransfer, onSetGuests, onAssignWaiter, onShowQr,
  memberSlot = null, // club member attached to the table (loyalty auto-link)
}) {
  const order = kds?.order || null;
  const seatedAt = seatedSince(entry, link);
  const orderedAt = order?.createdAt ?? link?.at ?? null;
  const items = order?.items || [];
  const total = order ? (order.total || items.reduce((s, i) => s + i.price * i.quantity, 0)) : 0;
  const [qrOpen, setQrOpen] = useState(false);
  useEffect(() => { setQrOpen(false); }, [t?.id]);
  const dirty = status === 'dirty';
  const printed = entry?.billPrintAt;

  return (
    <aside data-testid="table-bar" dir="rtl"
      className="flex max-h-[70vh] w-full shrink-0 flex-col border-t border-slate-200 bg-white md:h-full md:max-h-none md:w-full md:border-s md:border-t-0">
      {/* header — like the POS order panel */}
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <ShoppingCart size={18} className="text-slate-500" />
          <h2 className="text-lg font-black text-slate-900" data-testid="bar-title">{tr('שולחן')} {t.code}</h2>
          {link?.orderNumber != null && <span className="text-sm font-bold text-slate-500">#{link.orderNumber}</span>}
          <button type="button" data-testid="bar-close" onClick={onClose} aria-label={tr('סגירה')} className="ms-auto flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-slate-500">
          {room?.name && <span>{room.name}</span>}
          <span data-testid="sheet-status" className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold text-slate-700" style={{ background: STATUS_META[status].fill }}>
            <i className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_RING[status] }} />{tr(STATUS_META[status].label)}
          </span>
          {kds?.source === 'demo' && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400" data-testid="bar-demo">{tr('נתוני דמו')}</span>}
        </div>
        {!dirty && (
          <dl className="mt-2.5 grid grid-cols-2 gap-2 text-[12px]" data-testid="bar-times">
            <div className="rounded-lg bg-slate-50 px-2.5 py-1.5"><dt className="text-[10px] text-slate-400">{tr('הושבו')}</dt>
              <dd className="font-bold tabular-nums text-slate-800" data-testid="bar-seated">{seatedAt ? `${hhmm(seatedAt)} · ${formatElapsed(elapsedMin(seatedAt, now))}` : '—'}</dd></div>
            <div className="rounded-lg bg-slate-50 px-2.5 py-1.5"><dt className="text-[10px] text-slate-400">{tr('הזמינו')}</dt>
              <dd className="font-bold tabular-nums text-slate-800" data-testid="bar-ordered">{orderedAt ? `${hhmm(orderedAt)} · ${formatElapsed(elapsedMin(orderedAt, now))}` : tr('עוד לא')}</dd></div>
          </dl>
        )}
        {!dirty && memberSlot && <div className="mt-2.5" data-testid="bar-member">{memberSlot}</div>}
      </div>

      {/* dishes + kitchen timeline */}
      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {dirty ? (
          <p className="py-6 text-center text-sm text-slate-400">{entry?.paid ? tr('✓ שולם. השולחן פונה ומחכה לסידור.') : tr('השולחן פונה ומחכה לסידור.')}</p>
        ) : !link ? (
          <p className="py-6 text-center text-sm text-slate-400" data-testid="bar-no-order">{tr('עוד לא נפתחה הזמנה לשולחן.')}</p>
        ) : !order ? (
          <p className="py-6 text-center text-sm text-slate-400" data-testid="bar-no-kds">{tr('ההזמנה עוד לא הגיעה למסך המטבח במכשיר הזה.')}</p>
        ) : (
          <ul data-testid="bar-items">{items.map((it) => <Row key={it.id} it={it} />)}</ul>
        )}
        {!dirty && (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <span className="text-[12px] text-slate-500">{tr('סועדים')}</span>
            <GuestStepper value={entry?.guests || 1} onChange={(g) => onSetGuests(t, g)} />
          </div>
        )}
        {!dirty && (
          <select data-testid="act-assign" value={entry?.waiter?.id || ''} onChange={(e) => onAssignWaiter(t, e.target.value)}
            className="mt-2 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 outline-none">
            <option value="">{tr('ללא מלצר')}</option>
            {waiters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        )}
        {qrOpen && (
          <div className="mt-3 rounded-xl border border-slate-200 p-3 text-center" data-testid="bill-qr">
            {billQr?.dataUrl ? <img src={billQr.dataUrl} alt="" className="mx-auto h-40 w-40" /> : <p className="py-6 text-xs text-slate-400">{billQr?.error || tr('מכין קוד...')}</p>}
            <p className="mt-1 text-[12px] font-bold text-slate-700">{tr('הלקוח סורק כדי לראות את החשבון ולשלם')}</p>
            <p className="mt-0.5 text-[10px] text-slate-400">{billQr?.tokenBound ? tr('הקוד קשור לביקור הזה בלבד ופג כשהשולחן נסגר') : tr('בלי אסימון ביקור: הלקוח יראה את החשבון רק כשהשולחן פתוח')}</p>
          </div>
        )}
      </div>

      {/* footer — total + one primary action, like the POS */}
      <div className="border-t border-slate-200 bg-white p-4">
        {dirty ? (
          <button type="button" data-testid="act-cleaned" onClick={() => onClear(t)} className="flex h-[52px] w-full items-center justify-center rounded-xl bg-slate-900 text-lg font-bold text-white active:scale-[0.98]">{tr('סודר · השולחן פנוי')}</button>
        ) : (
          <>
            {order && (
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-500">{tr('סה״כ')}</span>
                <span className="text-xl font-black text-slate-900" data-testid="bar-total">{price(total)}</span>
              </div>
            )}
            {link ? (
              <button type="button" data-testid="print-bill" onClick={() => onPrintBill(t)}
                className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 text-lg font-bold text-white shadow-sm active:scale-[0.98] hover:bg-slate-800">
                <Printer size={20} />{tr('הדפס חשבון')}
              </button>
            ) : (
              <button type="button" data-testid="act-open-order" onClick={() => onOpenOrder(t)} className="flex h-[52px] w-full items-center justify-center rounded-xl bg-slate-900 text-lg font-bold text-white active:scale-[0.98]">{tr('פתיחת הזמנה')}</button>
            )}
            {printed && <p className="mt-1.5 text-center text-[11px] text-slate-400" data-testid="bill-printed">{tr('נשלחה בקשת הדפסה')} {hhmm(printed)}{entry?.billPrints > 1 ? ` · ×${entry.billPrints}` : ''}</p>}
            <div className="mt-2 grid grid-cols-2 gap-1">
              {link && <button type="button" data-testid="act-open-order" onClick={() => onOpenOrder(t)} className={quiet}>{tr('צפייה / הוספה להזמנה')}</button>}
              <button type="button" data-testid="act-bill-qr" onClick={() => { setQrOpen((v) => !v); if (!qrOpen) onShowQr?.(t); }} className={quiet}><QrCode size={14} />{tr('QR לחשבון')}</button>
              <button type="button" data-testid="act-transfer" onClick={() => onStartTransfer(t)} className={quiet}>{tr('העברה לשולחן אחר')}</button>
              <button type="button" data-testid="act-bill" onClick={() => onToggleBill(t, actionStatus || status)} className={quiet}>{(actionStatus || status) === 'bill' ? tr('ביטול בקשת חשבון') : tr('מחכים לחשבון')}</button>
              <button type="button" data-testid="act-dirty" onClick={() => onMarkDirty(t)} className={quiet}>{tr('השולחן פונה')}</button>
            </div>
            <button type="button" data-testid="act-clear" onClick={() => onClear(t)} className="mt-1 w-full text-center text-[11px] text-slate-400 hover:text-red-600">{tr('שחרור שולחן')}</button>
          </>
        )}
      </div>
    </aside>
  );
}
