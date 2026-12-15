import React from 'react';
import { tr } from '@/lib/i18n/tr';

/** Live banners for guest drafts and guest payments (waiter + host maps). Tapping opens the table. */
export default function GuestAlerts({ alerts, onOpen, onDismiss }) {
  if (!alerts?.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-2 z-[10050] flex flex-col items-center gap-2 px-3" data-testid="guest-alerts">
      {alerts.slice(-3).map((a) => (
        <div key={a.id} data-testid={`alert-${a.kind}`} data-table={a.tableId}
          className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl px-4 py-3 text-white shadow-2xl ${a.kind === 'pay' ? (a.closed ? 'bg-emerald-600' : 'bg-amber-600') : 'bg-violet-600'}`}>
          <span className="text-2xl">{a.kind === 'pay' ? '💳' : '📲'}</span>
          <span className="flex-1 text-sm font-extrabold leading-tight">{a.text}</span>
          {a.kind === 'draft' && <button type="button" data-testid="alert-open" onClick={() => onOpen?.(a)} className="rounded-xl bg-white px-3 py-2 text-xs font-extrabold text-violet-700">{tr('פתח שולחן')}</button>}
          <button type="button" aria-label={tr('סגור')} data-testid="alert-dismiss" onClick={() => onDismiss?.(a.id)} className="px-1 text-lg font-bold opacity-80">×</button>
        </div>
      ))}
    </div>
  );
}
