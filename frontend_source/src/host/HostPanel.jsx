/**
 * Persistent host side panel (RTL, start side). Two list tabs — מוזמנים (reservations) and ממתינים (walk-in
 * waitlist) — plus table details / seating / transfer when a table is tapped. Back returns to the last tab.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { tr } from '@/lib/i18n/tr';
import { STATUS_RING } from '@/floor/IllustratedRoom';
import {
  STATUS_META, addReservation, addWaiting, cancelReservation, clampGuests, elapsedMin, formatElapsed, formatWhen,
  removeReservation, removeWaiting, tableStatus,
} from './hostState';
import { zoneIcon } from './HostTableMap';

export function GuestStepper({ value, onChange }) {
  return (
    <div className="inline-flex items-center gap-1" data-testid="guest-stepper">
      <button type="button" data-testid="guests-minus" onClick={() => onChange(clampGuests(value - 1))} className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-base font-medium text-slate-600">−</button>
      <span data-testid="guests-value" className="w-6 text-center text-sm font-semibold tabular-nums">{value}</span>
      <button type="button" data-testid="guests-plus" onClick={() => onChange(clampGuests(value + 1))} className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-base font-medium text-slate-600">+</button>
    </div>
  );
}

const field = "h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-400";
const quiet = "flex h-9 w-full items-center rounded-lg px-2.5 text-start text-[13px] font-medium text-slate-600 hover:bg-slate-50";

function defaultWhen() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const g = (t) => p.find((x) => x.type === t).value;
  let h = Number(g("hour")); let m = Number(g("minute"));
  if (m === 0) { /* keep */ } else if (m <= 30) m = 30; else { m = 0; h = (h + 1) % 24; }
  return { date: `${g("year")}-${g("month")}-${g("day")}`, time: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` };
}

export default function HostPanel({
  host, links, layout, rooms, now, waiters, tableLabel,
  view, tab, setTab, table, pickFor,
  seatGuests, setSeatGuests, seatWaiter, setSeatWaiter,
  onBack, onCancelPick, onSeat, onSeatAndOrder, onOpenOrder, onStartTransfer, onToggleBill,
  onMarkDirty, onClear, onAssignWaiter, onSetGuests, onTransferTo, onUpdate, onSeatParty,
  selectedPartyId = null, onSelectParty = () => {}, statusOf,
}) {
  const reservations = host.reservations || [];
  const waitlist = host.waitlist || [];
  const booked = reservations.filter((r) => r.status === "booked").sort((a, b) => a.at - b.at);
  const restRes = reservations.filter((r) => r.status !== "booked").sort((a, b) => (b.at || 0) - (a.at || 0));

  useEffect(() => {
    if (!selectedPartyId) return;
    const el = document.querySelector(`[data-res-id="${selectedPartyId}"]`);
    if (!el) return;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [selectedPartyId, tab]);

  return (
    <aside className="flex max-h-[48vh] min-h-0 w-full shrink-0 flex-col overflow-hidden border-t border-slate-200/80 bg-white/90 backdrop-blur-sm md:h-full md:max-h-none md:w-full md:border-t-0 md:border-e md:border-slate-200/80" data-testid="host-panel">
      {view === "list" ? (
        <>
          <div className="flex items-center gap-1 border-b border-slate-100 px-3 pt-2" role="tablist">
            {[
              ["reservations", tr("מוזמנים"), booked.length],
              ["waitlist", tr("ממתינים"), waitlist.length],
            ].map(([id, label, n]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={`host-panel-tab-${id}`} onClick={() => setTab(id)}
                className={`relative min-h-[40px] flex-1 px-1 text-[13px] font-medium ${tab === id ? "text-slate-900" : "text-slate-400 hover:text-slate-600"}`}>
                {label}{n ? <span className="ms-1 tabular-nums text-slate-400">{n}</span> : null}
                {tab === id && <i className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-slate-900" />}
              </button>
            ))}
          </div>
          {pickFor && (
            <div className="mx-3 mt-2 flex items-center gap-2 rounded-lg bg-emerald-50 px-2.5 py-2 text-[12px] font-medium text-emerald-900" data-testid="pick-banner">
              <span className="min-w-0 flex-1">{tr("בחרו שולחן פנוי עבור")} {pickFor.name} ({pickFor.size})</span>
              <button type="button" className="shrink-0 text-emerald-800/70 hover:text-emerald-950" onClick={onCancelPick}>{tr("ביטול")}</button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {tab === "reservations" ? (
              <ReservationsTab booked={booked} rest={restRes} tableLabel={tableLabel} now={now} layout={layout}
                onUpdate={onUpdate} onSeatParty={onSeatParty} selectedId={selectedPartyId} onSelect={onSelectParty} />
            ) : (
              <WaitlistTab list={waitlist} now={now} onUpdate={onUpdate} onSeatParty={onSeatParty} selectedId={selectedPartyId} onSelect={onSelectParty} />
            )}
          </div>
        </>
      ) : (
        <Details view={view} table={table} host={host} links={links} rooms={rooms} layout={layout} now={now} waiters={waiters}
          seatGuests={seatGuests} setSeatGuests={setSeatGuests} seatWaiter={seatWaiter} setSeatWaiter={setSeatWaiter}
          onBack={onBack} onSeat={onSeat} onSeatAndOrder={onSeatAndOrder} onOpenOrder={onOpenOrder}
          onStartTransfer={onStartTransfer} onToggleBill={onToggleBill} onMarkDirty={onMarkDirty} onClear={onClear}
          onAssignWaiter={onAssignWaiter} onSetGuests={onSetGuests} onTransferTo={onTransferTo} />
      )}
    </aside>
  );
}

function ReservationsTab({ booked, rest, tableLabel, now, layout, onUpdate, onSeatParty, selectedId, onSelect }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="host-reservations">
      <button type="button" data-testid="host-add-reservation" onClick={() => setOpen((v) => !v)}
        className="mb-3 flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-slate-900 text-[13px] font-medium text-white hover:bg-slate-800">
        + {tr("הזמנה חדשה")}
      </button>
      {open && <ReservationForm layout={layout} now={now} onCancel={() => setOpen(false)} onSave={(p) => { onUpdate((s) => addReservation(s, p)); setOpen(false); }} />}
      {booked.length === 0 && rest.length === 0 && !open && (
        <p className="px-1 py-6 text-center text-[13px] text-slate-400" data-testid="res-empty">{tr("אין הזמנות להיום.")}</p>
      )}
      <ul className="flex flex-col gap-1.5">
        {booked.map((r) => <ReservationCard key={r.id} r={r} tableLabel={tableLabel} selected={selectedId === r.id} onSelect={() => onSelect({ kind: 'reservation', id: r.id, tableId: r.tableId || null })} onSeat={() => onSeatParty({ kind: "reservation", ...r })} onCancel={() => onUpdate((s) => cancelReservation(s, r.id))} />)}
        {rest.map((r) => <ReservationCard key={r.id} r={r} tableLabel={tableLabel} selected={selectedId === r.id} onSelect={() => onSelect({ kind: 'reservation', id: r.id, tableId: r.status === 'seated' ? r.tableId : null })} done onRemove={() => onUpdate((s) => removeReservation(s, r.id))} />)}
      </ul>
    </div>
  );
}

function ReservationForm({ layout, now, onSave, onCancel }) {
  const def = useMemo(() => defaultWhen(now), [now]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [size, setSize] = useState(2);
  const [date, setDate] = useState(def.date);
  const [time, setTime] = useState(def.time);
  const [notes, setNotes] = useState("");
  const [tableId, setTableId] = useState("");
  const tables = layout?.tables || [];
  return (
    <form data-testid="res-form" className="mb-3 space-y-2 rounded-xl bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; onSave({ name, phone, size, notes, tableId: tableId || null, at: new Date(`${date}T${time}:00`).getTime() }); }}>
      <input data-testid="res-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("שם")} maxLength={40} className={field} autoFocus />
      <div className="grid grid-cols-2 gap-2">
        <input data-testid="res-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={tr("טלפון (לא חובה)")} inputMode="tel" dir="ltr" maxLength={20} className={field} />
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2">
          <span className="text-[11px] text-slate-400">{tr("סועדים")}</span>
          <GuestStepper value={size} onChange={setSize} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input data-testid="res-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
        <input data-testid="res-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={field} />
      </div>
      <input data-testid="res-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr("הערות (לא חובה)")} maxLength={200} className={field} />
      <select data-testid="res-table" value={tableId} onChange={(e) => setTableId(e.target.value)} className={field}>
        <option value="">{tr("ללא שולחן מוקצה")}</option>
        {tables.map((t) => <option key={t.id} value={t.id}>{tr("שולחן")} {t.code}</option>)}
      </select>
      <div className="flex gap-2">
        <button type="submit" data-testid="res-save" disabled={!name.trim()} className="h-9 flex-1 rounded-lg bg-slate-900 text-[13px] font-medium text-white disabled:opacity-40">{tr("שמירה")}</button>
        <button type="button" onClick={onCancel} className="h-9 rounded-lg px-3 text-[13px] text-slate-500">{tr("ביטול")}</button>
      </div>
    </form>
  );
}

function ReservationCard({ r, tableLabel, onSeat, onCancel, onRemove, done, selected, onSelect }) {
  const label = tableLabel(r.tableId);
  const seated = r.status === "seated";
  const cancelled = r.status === "cancelled";
  return (
    <li data-testid={`res-card-${r.name}`} data-res-id={r.id} data-status={r.status} data-selected={selected ? "true" : "false"} onClick={onSelect} aria-pressed={selected}
             className={`cursor-pointer rounded-xl px-3 py-2.5 ring-inset transition-shadow ${selected ? "bg-white ring-2 ring-slate-900" : cancelled ? "bg-slate-50/60 opacity-60" : "bg-slate-50/90 hover:bg-slate-100/80"}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-slate-800">{r.name}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
            <span className="tabular-nums">👥 {r.size}</span>
            <span className="mx-1 text-slate-300">·</span>
            <span>{formatWhen(r.at)}</span>
            {r.phone ? <><span className="mx-1 text-slate-300">·</span><span dir="ltr">{r.phone}</span></> : null}
          </p>
          {(label || seated || cancelled || r.notes) && (
            <p className="mt-0.5 text-[11px] text-slate-400">
              {seated ? `${tr("הושב")}${label ? ` · ${label}` : ""}` : cancelled ? tr("בוטל") : label}
              {r.notes ? `${label || seated || cancelled ? " · " : ""}${r.notes}` : ""}
            </p>
          )}
        </div>
        {!done && (
          <div className="flex shrink-0 flex-col items-end gap-1">
            <button type="button" data-testid={`res-seat-${r.name}`} onClick={(e) => { e.stopPropagation(); onSeat(); }} className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-white">{tr("הושבה")}</button>
            <button type="button" data-testid={`res-cancel-${r.name}`} onClick={(e) => { e.stopPropagation(); onCancel(); }} className="rounded-md px-2 py-0.5 text-[10px] text-slate-400 hover:text-slate-600">{tr("ביטול")}</button>
          </div>
        )}
        {done && cancelled && (
          <button type="button" onClick={(e) => { e.stopPropagation(); onRemove(); }} className="shrink-0 rounded-md px-2 py-1 text-[10px] text-slate-400 hover:text-slate-600">{tr("הסרה")}</button>
        )}
      </div>
    </li>
  );
}

function WaitlistTab({ list, now, onUpdate, onSeatParty, selectedId, onSelect }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", size: 2, phone: "", quotedMin: 15 });
  const submit = (e) => { e.preventDefault(); if (!form.name.trim()) return; onUpdate((s) => addWaiting(s, form)); setForm({ name: "", size: 2, phone: "", quotedMin: 15 }); setOpen(false); };
  return (
    <div data-testid="waitlist">
      <button type="button" data-testid="host-add-waitlist" onClick={() => setOpen((v) => !v)}
        className="mb-3 flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-slate-900 text-[13px] font-medium text-white hover:bg-slate-800">
        + {tr("הוסף להמתנה")}
      </button>
      {open && (
        <form onSubmit={submit} className="mb-3 space-y-2 rounded-xl bg-slate-50 p-3" data-testid="wl-form">
          <input data-testid="wl-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr("שם")} maxLength={40} className={field} autoFocus />
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2">
              <span className="text-[11px] text-slate-400">{tr("סועדים")}</span>
              <GuestStepper value={form.size} onChange={(size) => setForm({ ...form, size })} />
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
              {tr("הוצע")}
              <input data-testid="wl-quote" type="number" min="0" max="240" inputMode="numeric" value={form.quotedMin} onChange={(e) => setForm({ ...form, quotedMin: e.target.value })} className={`${field} flex-1`} />
              {tr("ד׳")}
            </label>
          </div>
          <input data-testid="wl-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder={tr("טלפון (לא חובה)")} inputMode="tel" dir="ltr" maxLength={20} className={field} />
          <div className="flex gap-2">
            <button type="submit" data-testid="wl-add" disabled={!form.name.trim()} className="h-9 flex-1 rounded-lg bg-slate-900 text-[13px] font-medium text-white disabled:opacity-40">{tr("הוספה")}</button>
            <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-lg px-3 text-[13px] text-slate-500">{tr("ביטול")}</button>
          </div>
        </form>
      )}
      {list.length === 0 && !open && <p className="px-1 py-6 text-center text-[13px] text-slate-400" data-testid="wl-empty">{tr("אין ממתינים כרגע.")}</p>}
      <ul className="flex flex-col gap-1.5">
        {list.map((w) => {
          const waited = elapsedMin(w.addedAt, now);
          const late = w.quotedMin > 0 && waited > w.quotedMin;
          return (
            <li key={w.id} data-testid={`wl-item-${w.name}`} data-selected={selectedId === w.id ? "true" : "false"} onClick={() => onSelect({ kind: 'waitlist', id: w.id, tableId: w.tableId || null })}
                     className={`cursor-pointer rounded-xl px-3 py-2.5 ring-inset ${selectedId === w.id ? "bg-white ring-2 ring-slate-900" : "bg-slate-50/90 hover:bg-slate-100/80"}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-slate-800">{w.name}</p>
                  <p className={`mt-0.5 text-[11px] ${late ? "text-red-600" : "text-slate-500"}`}>
                    👥 {w.size}<span className="mx-1 text-slate-300">·</span>{tr("ממתין")} {formatElapsed(waited)}
                    {w.quotedMin ? <><span className="mx-1 text-slate-300">·</span>{tr("הוצע")} {w.quotedMin}{tr("ד׳")}</> : null}
                    {w.phone ? <><span className="mx-1 text-slate-300">·</span><span dir="ltr">{w.phone}</span></> : null}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <button type="button" data-testid={`wl-seat-${w.name}`} onClick={(e) => { e.stopPropagation(); onSeatParty({ kind: "waitlist", ...w }); }} className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-white">{tr("הושבה")}</button>
                  <button type="button" data-testid={`wl-remove-${w.name}`} onClick={(e) => { e.stopPropagation(); onUpdate((s) => removeWaiting(s, w.id)); }} className="rounded-md px-2 py-0.5 text-[10px] text-slate-400 hover:text-slate-600">{tr("הסרה")}</button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Details({ view, table: t, host, links, rooms, layout, now, waiters, seatGuests, setSeatGuests, seatWaiter, setSeatWaiter, onBack, onSeat, onSeatAndOrder, onOpenOrder, onStartTransfer, onToggleBill, onMarkDirty, onClear, onAssignWaiter, onSetGuests, onTransferTo }) {
  const room = rooms.find((r) => r.id === t.roomId);
  if (view === "seat") {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="host-sheet">
        <PanelHead onBack={onBack} kicker={room?.name} title={`${tr("הושבה")} · ${tr("שולחן")} ${t.code}`} />
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-slate-500">{tr("סועדים")}</span>
            <GuestStepper value={seatGuests} onChange={setSeatGuests} />
          </div>
          <label className="block text-[11px] font-medium text-slate-400">{tr("מלצר")}
            <select data-testid="seat-waiter" value={seatWaiter} onChange={(e) => setSeatWaiter(e.target.value)} className={`${field} mt-1`}>
              <option value="">{tr("ללא מלצר")}</option>
              {waiters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
        </div>
        <div className="sticky bottom-0 z-10 shrink-0 space-y-1 border-t border-slate-100 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" data-testid="seat-confirm" onClick={onSeat} className="flex h-[52px] w-full items-center justify-center rounded-xl bg-slate-900 text-base font-bold text-white shadow-sm active:scale-[0.98] hover:bg-slate-800">{tr("הושב")}</button>
          <button type="button" data-testid="seat-and-order" onClick={onSeatAndOrder} className={quiet}>{tr("הושבה + פתיחת הזמנה")}</button>
        </div>
      </div>
    );
  }
  if (view === "transfer") {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="host-transfer">
        <PanelHead onBack={onBack} title={`${tr("העברת שולחן")} ${t.code}`} />
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {rooms.map((r) => {
            const free = (layout.tables || []).filter((x) => x.roomId === r.id && tableStatus(host.tables[x.id], links[x.id]) === "free");
            if (!free.length) return null;
            return (
              <div key={r.id} className="mb-3">
                <p className="mb-1.5 text-[11px] font-medium text-slate-400">{zoneIcon(r)} {r.name}</p>
                <div className="flex flex-wrap gap-1.5">
                  {free.map((x) => (
                    <button key={x.id} type="button" data-testid={`transfer-to-${x.code}`} onClick={() => onTransferTo(x)}
                      className="min-w-[2.5rem] rounded-lg bg-slate-50 px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">{x.code}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
  return null; // occupied-table details live in TableOrderBar (other side)
}

function PanelHead({ onBack, kicker, title, extra }) {
  return (
    <div className="flex items-start gap-2 border-b border-slate-100 px-3 py-3">
      <button type="button" data-testid="host-panel-back" onClick={onBack} className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={tr("חזרה")}>→</button>
      <div className="min-w-0 flex-1">
        {kicker && <p className="text-[11px] font-medium text-slate-400">{kicker}</p>}
        <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h2>
        {extra && <div className="mt-1.5">{extra}</div>}
      </div>
    </div>
  );
}
