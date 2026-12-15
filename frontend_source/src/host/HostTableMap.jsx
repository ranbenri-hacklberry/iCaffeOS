/**
 * Host map: every zone at a glance. NO outlines, fills, pills or labels on tables: the state is the scene itself —
 * realistic top-down guests on the chairs + table-top props by meal stage (menus / food / empty plates / bill). Only a soft
 * glow marks the table shown in the details bar (or the one a selected reservation is for). Times, order and table name live
 * in the details bar that opens when a table is tapped. Drawn to scale from the seating layout (or the approved room illustration).
 */
import React from "react";
import { tr } from "@/lib/i18n/tr";
import { footprint, seatPositions } from "@/waiter/floor/floorModel";
import { ZONE_KINDS } from "@/waiter/floor/zones";
import { STATUS_META, STATUS_ORDER, stageOf, tableStatus } from "./hostState";
import IllustratedRoom, { GlowDefs, Glow, OutlineHalo, ReservedCard, PROP, PeopleDefs, STATUS_RING, SchematicPeople, TableProps, useAutoRotate } from "@/floor/IllustratedRoom";
import { displayArt } from "@/waiter/floor/artAlignment";

const PAD = 30;

export function RoomMap({ room, layout, host, links, now, onTap, highlightFree, drafts = {}, selectedId = null, focusId = null, kds = {}, held = {} }) {
  const tables = (layout.tables || []).filter((t) => t.roomId === room.id);
  const art = displayArt(room, layout);
  const rotate = useAutoRotate(room, !!art);
  if (art) {
    const info = (t) => {
      const entry = host.tables[t.id]; const link = links[t.id];
      const status = tableStatus(entry, link, kds[t.id]?.kds);
      const stage = stageOf(entry, link, kds[t.id]?.kds, now);
      const people = status === "dirty" || status === "free" ? 0 : (entry?.guests || 0);
      const reserved = status === "free" && !!held[t.id];
      return { status, stage, lines: [], bare: true, people, draft: drafts[t.id]?.status === "draft", pick: highlightFree && status === "free" && !reserved, reserved };
    };
    return (
      <div dir="ltr" className="overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-900 p-1" data-testid={`host-room-${room.name}`} data-art="true">
        <IllustratedRoom room={room} layout={layout} art={art} info={info} rotate={rotate} onTap={onTap} testId={(t) => `host-table-${t.code}`} maxHeight="calc(100svh - 200px)" draftLabel={tr("הזמנה מהאורח")} showCode={false} selectedId={selectedId} focusId={focusId} />
      </div>
    );
  }
  return (
    <div dir="ltr" className="rounded-2xl border border-slate-200/80 bg-white p-2" data-testid={`host-room-${room.name}`}>
      <svg viewBox={`0 0 ${room.lengthCm + 2 * PAD} ${room.widthCm + 2 * PAD}`} className="mx-auto h-auto w-full select-none" style={{ maxHeight: "calc(100svh - 200px)" }}>
        <PeopleDefs />
        <GlowDefs />
        <rect x={PAD} y={PAD} width={room.lengthCm} height={room.widthCm} fill="#f8fafc" stroke="#0f172a" strokeWidth="6" rx="6" />
        {tables.map((t) => {
          const entry = host.tables[t.id]; const link = links[t.id];
          const status = tableStatus(entry, link, kds[t.id]?.kds);
          const { fw, fd } = footprint(t);
          const cx = PAD + t.x; const cy = PAD + t.y;
          const sel = selectedId === t.id;
          const reserved = status === "free" && !!held[t.id];
          const pick = highlightFree && status === "free" && !reserved;
          const people = status === "dirty" || status === "free" ? 0 : (entry?.guests || 0);
          const stage = stageOf(entry, link, kds[t.id]?.kds, now);
          const hs = { x: t.x, y: t.y, round: t.shape === "round", r: t.w / 2 };
          const c = { x: cx, y: cy };
          const vv = { pt: (x, y) => ({ x: PAD + x, y: PAD + y }) };
          const focused = focusId === t.id;
          return (
            <g key={t.id} data-testid={`host-table-${t.code}`} data-status={status} data-stage={stage} data-selected={sel ? "true" : "false"} data-focus={focused ? "true" : "none"} data-reserved={reserved ? "true" : "false"} onClick={() => onTap?.(t, status)} style={{ cursor: "pointer" }}>
              {reserved && <OutlineHalo h={hs} c={c} fw={fw} fd={fd} strong={!!(sel || focused)} testId={`reserved-${t.code}`} />}
              {reserved && <ReservedCard table={t} h={hs} v={vv} center={c} />}
              {(sel || focused) && !reserved && <Glow h={hs} c={c} fw={fw} fd={fd} color="#fbbf24" opacity={0.9} grow={20} halo testId={`glow-${t.code}`} />}
              {(sel || focused) && reserved && <g data-testid={`glow-${t.code}`} />}
              {pick && !reserved && <Glow h={hs} c={c} fw={fw} fd={fd} color="#4ade80" opacity={0.5} grow={14} />}
              {seatPositions(t).map((s, i) => <circle key={i} cx={PAD + s.x} cy={PAD + s.y} r="16" fill="#e2e8f0" />)}
              {t.shape === "round"
                ? <circle cx={cx} cy={cy} r={t.w / 2} fill="#fff" stroke="#cbd5e1" strokeWidth="3" />
                : <rect x={cx - fw / 2} y={cy - fd / 2} width={fw} height={fd} rx="6" fill="#fff" stroke="#cbd5e1" strokeWidth="3" />}
              {people > 0 && <SchematicPeople table={t} n={people} offset={PAD} />}
              {people > 0 && <TableProps stage={stage} n={people} table={t} h={hs} v={vv} center={c} />}
              {drafts[t.id]?.status === "draft" && (
                <Glow h={hs} c={c} fw={fw} fd={fd} color="#a78bfa" opacity={0.45} grow={10} testId={`draft-badge-${t.code}`} />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Compact status legend (dot + count) and, when there is more than one room, quiet area tabs. */
export function StatusBar({ total, rooms = [], zone, onZone }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2" data-testid="host-summary">
      <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
        {STATUS_ORDER.map((s) => (
          <li key={s} data-testid={`host-summary-${s}`} className="inline-flex items-center gap-1.5 text-[12px] leading-none text-slate-500">
            <StageIcon stage={s} />
            <span>{tr(STATUS_META[s].label)}</span>
            <b className="tabular-nums font-semibold text-slate-800">{total[s] || 0}</b>
          </li>
        ))}
      </ul>
      {rooms.length > 1 && (
        <div className="ms-auto flex flex-wrap items-center gap-0.5" role="tablist">
          {[{ id: "all", name: tr("כל האזורים") }, ...rooms].map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={zone === r.id} data-testid={`host-zone-${r.id === "all" ? "all" : r.name}`} onClick={() => onZone(r.id)}
              className={`rounded-md px-2 py-1 text-[12px] font-medium transition-colors ${zone === r.id ? "bg-slate-900/5 text-slate-900" : "text-slate-400 hover:text-slate-600"}`}>
              {r.id !== "all" ? <span className="me-1 opacity-70">{zoneIcon(r)}</span> : null}{r.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export const zoneIcon = (room) => ZONE_KINDS.find((k) => k.id === room.kind)?.icon || "";

/** Legend icon = the very prop you see on the table for that stage (free / bussed = a clean set → plain ring). */
const LEGEND_ICON = { seated: PROP.menu, ordered: PROP.set, eating: PROP.food[0], bill: PROP.bill };
function StageIcon({ stage }) {
  const src = LEGEND_ICON[stage];
  return src
    ? <img src={src} alt="" aria-hidden className="h-[18px] w-[18px] shrink-0 object-contain" draggable={false} />
    : <i className={`inline-block h-[10px] w-[10px] shrink-0 rounded-full border-[1.5px] ${stage === "dirty" ? "border-slate-400 bg-slate-200" : "border-slate-400 bg-white"}`} aria-hidden />;
}
