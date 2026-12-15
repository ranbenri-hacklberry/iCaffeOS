/**
 * Room drawn as the approved top-down ILLUSTRATION (local FLUX render from the seating onboarding) with
 * live table hotspots on top of the tables in the picture: status ring + code pill + guests/time pill.
 * Used by the host map (/tables) and the waiter map (/waiter) when the room has an approved, non-stale picture;
 * otherwise those maps keep drawing the schematic. Coordinates are cm (the editor's geometry) + the owner's
 * alignment nudges; see waiter/floor/artAlignment.js.
 */
import { useEffect, useState } from 'react';
import { hotspot, viewTransform, shouldRotate } from '@/waiter/floor/artAlignment';
import { seatPositions } from '@/waiter/floor/floorModel';

/** Compact, direction-neutral elapsed time for the pill on a table: 8′ / 1:12 (no Hebrew letters -> no bidi flips). */
export const shortElapsed = (min) => (min == null ? '' : min < 60 ? `${min}′` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`);

export const STATUS_RING = { free: '#16a34a', seated: '#ca8a04', ordered: '#2563eb', eating: '#16a34a', bill: '#ea580c', dirty: '#6b7280' };
const PAD = 16;

/** Landscape screen + portrait room (or the reverse) -> turn the room sideways. */
export function useAutoRotate(room, enabled = true) {
  const get = () => (enabled && typeof window !== 'undefined' ? shouldRotate(room, window.innerWidth, window.innerHeight) : false);
  const [rot, setRot] = useState(get);
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const on = () => setRot(get());
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [room?.id, room?.lengthCm, room?.widthCm, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return rot;
}

/**
 * info(t) -> { status, lines: string[], badge?: string, draft?: boolean, pick?: boolean }
 * testId(t) -> data-testid of the table group (keeps the existing host/waiter test ids).
 * showCode  -> table-number chip on the hotspot (waiter: yes; host: no — the name lives in the side panel).
 * selectedId -> the open table, drawn with a selection ring (host panel).
 * focusId    -> highlight ONLY this table (e.g. the selected reservation's table): the room is dimmed, other tables fade.
 * info(t).people -> number of seated guests, drawn as realistic top-down people ON the table's chairs (host map: no digits).
 * info(t).bare   -> host map: NO outline/fill/pills on the table. The state is the scene itself: seated people + table-top props by
 *                     meal stage (info.stage: seated menus · ordered set table · eating dishes · bill tray only; free/dirty empty).
 *                     Glow only: selected table = soft warm halo; a held reserved table = a thin outline halo + tent card (no fill, no room dimming). Free-to-pick = soft green, guest draft = faint violet.
 */
export default function IllustratedRoom({ room, layout, art, info, onTap, testId, rotate = false, maxHeight = 'calc(100svh - 200px)', draftLabel = 'הזמנה מהאורח', showCode = true, selectedId = null, focusId = null }) {
  const v = viewTransform(room, { rotate, pad: PAD });
  const tables = (layout.tables || []).filter((t) => t.roomId === room.id);
  return (
    <svg data-testid={`art-room-${room.id}`} data-rotated={v.rotated ? 'true' : 'false'} viewBox={`0 0 ${v.vw} ${v.vh}`} className="mx-auto block h-auto w-full select-none" style={{ maxHeight }}>
      <rect x="0" y="0" width={v.vw} height={v.vh} rx="18" fill="#0f172a" />
      <PeopleDefs />
      <GlowDefs />
      <image data-testid="art-image" href={art.url} x="0" y="0" width={room.lengthCm} height={room.widthCm} preserveAspectRatio="none" transform={v.imageTransform} />
      {tables.map((t) => {
        const i = info(t);
        const h = hotspot(t, art);
        const c = v.pt(h.x, h.y);
        const { fw, fd } = v.size(h.fw, h.fd);
        const sel = selectedId && selectedId === t.id;
        const ring = i.pick ? '#22c55e' : STATUS_RING[i.status] || '#0f172a';
        const busy = i.status !== 'free';
        // chips scale with the table: a 40 cm bar stool gets a small code chip and no info pill (they would overlap)
        const k = Math.max(0.55, Math.min(1, Math.min(fw, fd) / 70));
        const small = Math.min(fw, fd) < 60;
        const fs = 34 * k; const ch = 48 * k;
        const codeW = Math.max(64 * k, fs * 0.72 * String(t.code).length + 26 * k);
        const line = small || i.bare ? '' : (i.lines || []).filter(Boolean).slice(0, 2).join('  ');
        const lineW = line ? Math.max(70, 15 * [...line].length + 30) : 0;
        const top = c.y - fd / 2;
        const lineY = showCode ? 28 : -18;
        const focused = focusId && focusId === t.id;
        const sw = sel || focused ? 12 : (i.pick ? 10 : 7);
        return (
          <g key={t.id} data-testid={testId(t)} data-status={i.status} data-occupied={busy ? 'true' : 'false'} data-selected={sel ? 'true' : 'false'} data-focus={focused ? 'true' : 'none'} data-reserved={i.reserved ? 'true' : 'false'} data-hx={Math.round(h.x)} data-hy={Math.round(h.y)} onClick={() => onTap?.(t, i.status)} style={{ cursor: 'pointer' }}>
            {/* generous invisible hit area so a finger always lands on the table */}
            <rect x={c.x - fw / 2 - 30} y={c.y - fd / 2 - 30} width={fw + 60} height={fd + 60} fill="transparent" />
            {i.bare ? (
              <>
                {i.draft && <Glow h={h} c={c} fw={fw} fd={fd} color="#a78bfa" opacity={0.42} grow={10} testId={`draft-badge-${t.code}`} />}
                {i.pick && !i.reserved && <Glow h={h} c={c} fw={fw} fd={fd} color="#4ade80" opacity={0.5} grow={14} />}
                {i.reserved && <OutlineHalo h={h} c={c} fw={fw} fd={fd} strong={!!(sel || focused)} testId={`reserved-${t.code}`} />}
                {i.reserved && <ReservedCard table={t} h={h} v={v} center={c} />}
                {(sel || focused) && !i.reserved && <Glow h={h} c={c} fw={fw} fd={fd} color="#fde68a" opacity={0.95} grow={20} halo testId={`glow-${t.code}`} />}
                {(sel || focused) && i.reserved && <g data-testid={`glow-${t.code}`} />}
              </>
            ) : (
              <>
                {focused && (h.round
                  ? <circle cx={c.x} cy={c.y} r={h.r + 30} fill="none" stroke="#fde047" strokeWidth="6" strokeDasharray="14 10" />
                  : <rect x={c.x - fw / 2 - 30} y={c.y - fd / 2 - 30} width={fw + 60} height={fd + 60} rx="18" fill="none" stroke="#fde047" strokeWidth="6" strokeDasharray="14 10" />)}
                {sel && (h.round
                  ? <circle cx={c.x} cy={c.y} r={h.r + 18} fill="none" stroke="#fff" strokeWidth="5" />
                  : <rect x={c.x - fw / 2 - 18} y={c.y - fd / 2 - 18} width={fw + 36} height={fd + 36} rx="14" fill="none" stroke="#fff" strokeWidth="5" />)}
                {h.round
                  ? <circle cx={c.x} cy={c.y} r={h.r + 8} fill={ring} fillOpacity={busy || sel || focused ? 0.38 : 0.12} stroke={ring} strokeWidth={sw} />
                  : <rect x={c.x - fw / 2 - 8} y={c.y - fd / 2 - 8} width={fw + 16} height={fd + 16} rx="10" fill={ring} fillOpacity={busy || sel || focused ? 0.38 : 0.12} stroke={ring} strokeWidth={sw} />}
              </>
            )}
            {showCode && (
              <>
                <rect x={c.x - codeW / 2} y={c.y - ch / 2} width={codeW} height={ch} rx={ch / 2} fill={ring} stroke="#fff" strokeWidth={4 * k} />
                <text x={c.x} y={c.y + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight="900" fill="#fff">{t.code}</text>
              </>
            )}
            {i.people > 0 && <SeatedPeople n={i.people} table={t} h={h} v={v} center={c} />}
            {i.bare && i.people > 0 && i.stage && <TableProps stage={i.stage} n={i.people} table={t} h={h} v={v} center={c} />}
            {line && (
              <g>
                <rect x={c.x - lineW / 2} y={c.y + lineY} width={lineW} height="36" rx="18" fill="#fff" fillOpacity="0.95" stroke={ring} strokeWidth="3" />
                <text x={c.x} y={c.y + lineY + 27} textAnchor="middle" direction="ltr" fontSize="24" fontWeight="800" fill="#0f172a">{line}</text>
              </g>
            )}
            {i.badge && !small && !i.bare && <text data-testid={`badge-${t.code}`} x={c.x} y={top - 14} textAnchor="middle" fontSize="24" fontWeight="900" fill="#fff" stroke="#1d4ed8" strokeWidth="6" paintOrder="stroke">{i.badge}</text>}
            {i.draft && !i.bare && (
              <g data-testid={`draft-badge-${t.code}`}>
                <rect x={c.x - 80} y={top - 64} width="160" height="36" rx="18" fill="#7c3aed" />
                <text x={c.x} y={top - 38} textAnchor="middle" fontSize="21" fontWeight="800" fill="#fff">{draftLabel}</text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Realistic top-down seated guests (transparent PNG sprites rendered locally with FLUX to match the floor illustration:
 * same overhead camera, soft lighting, contact shadow). One per seated guest, placed ON the table's chairs
 * (floorModel.seatPositions + the owner's alignment nudge for the table), rotated to face the table.
 * More guests than chairs → extra chairs pulled up on an even ring around the table.
 */
export const PERSON_SPRITES = [1, 2, 3, 4, 5, 6].map((n) => `/floor-people/person-${n}.png`);
export const PERSON_CM = 58;
export const STOOL_PERSON_CM = 46; // bar stool: smaller, and shifted so the seat sits under the lower back // shoulder-to-shoulder footprint seen from above, in room cm
export const MAX_PEOPLE_DRAWN = 12;
/** One soft contact shadow for every seated person, applied OUTSIDE the per-person rotation so the light direction
 *  (upper-left, like the room renders) stays the same whichever way a guest faces. */
export function PeopleDefs() {
  return (
    <defs>
      <filter id="ppl-shadow" x="-30%" y="-30%" width="160%" height="160%">
        <feDropShadow dx="3" dy="5" stdDeviation="3.5" floodColor="#1c1209" floodOpacity="0.5" />
      </filter>
      <filter id="prop-shadow" x="-30%" y="-30%" width="160%" height="160%">
        <feDropShadow dx="2" dy="3" stdDeviation="2" floodColor="#1c1209" floodOpacity="0.45" />
      </filter>
    </defs>
  );
}
const hash = (s) => { let x = 0; for (const ch of String(s)) x = (x * 31 + ch.charCodeAt(0)) | 0; return Math.abs(x); };

/** Chair centres (room cm, with the table's nudge) for the first n guests; fills alternate sides like a host would. */
export function chairSpots(table, n, h = { x: table.x, y: table.y }) {
  const dx = h.x - table.x; const dy = h.y - table.y;
  // bar stool / tiny high table: the guest sits ON the stool, facing the counter (table.rot, 0 = up in the room)
  if (Math.min(table.w || 0, table.d || table.w || 0) < 60 || (table.seats || 0) <= 1) {
    return n > 0 ? [{ x: h.x, y: h.y, face: Number(table.rot) || 0 }] : [];
  }
  const seats = seatPositions(table).map((s) => ({ x: s.x + dx, y: s.y + dy }));
  const out = seats.slice(0, Math.min(n, seats.length));
  // never more people than chairs: guests sit ON chairs (a party above capacity only shows the chairs that exist)
  return out;
}

function SeatedPeople({ n, table, h, v, center }) {
  const spots = chairSpots(table, Math.min(n, MAX_PEOPLE_DRAWN), h);
  return (
    <g data-testid={`people-${table.code}`} data-count={n} pointerEvents="none" filter="url(#ppl-shadow)">
      {spots.map((p, i) => {
        const s = p.face != null ? STOOL_PERSON_CM : PERSON_CM;
        const lift = p.face != null ? 0.05 * s : 0; // body centred over the stool seat

        const q = v.pt(p.x, p.y);
        const ang = p.face != null ? p.face + (v.rotated ? 90 : 0) : (Math.atan2(center.y - q.y, center.x - q.x) * 180) / Math.PI + 90; // sprite faces "up" → turn to the table
        const href = PERSON_SPRITES[hash(`${table.id}:${i}`) % PERSON_SPRITES.length];
        return (
          <g key={i} data-testid="person" transform={`translate(${q.x} ${q.y}) rotate(${ang.toFixed(1)})`}>
            <image href={href} x={-s / 2} y={-s / 2 - lift} width={s} height={s} preserveAspectRatio="xMidYMid meet" />
          </g>
        );
      })}
    </g>
  );
}

/** n positions evenly spread on a ring just outside the table (rect perimeter or circle), starting top-centre. */
export function peopleSpots(n, { cx, cy, fw, fd, round = false, r = 0, gap = 18 }) {
  const out = [];
  if (n <= 0) return out;
  if (round) {
    const R = r + gap;
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; out.push({ x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) }); }
    return out;
  }
  const w = fw + 2 * gap; const hh = fd + 2 * gap; const per = 2 * (w + hh);
  for (let i = 0; i < n; i++) {
    let d = ((w / 2) + (per * i) / n) % per;
    let x; let y;
    if (d < w) { x = -w / 2 + d; y = -hh / 2; } else if ((d -= w) < hh) { x = w / 2; y = -hh / 2 + d; } else if ((d -= hh) < w) { x = w / 2 - d; y = hh / 2; } else { d -= w; x = -w / 2; y = hh / 2 - d; }
    out.push({ x: cx + x, y: cy + y });
  }
  return out;
}

/** Same sprites for the schematic (no picture) map. */
export function SchematicPeople({ table, n, offset = 0 }) {
  const spots = chairSpots(table, Math.min(n, MAX_PEOPLE_DRAWN));
  return (
    <g data-testid={`people-${table.code}`} data-count={n} pointerEvents="none" filter="url(#ppl-shadow)">
      {spots.map((p, i) => {
        const x = offset + p.x; const y = offset + p.y; const cx = offset + table.x; const cy = offset + table.y;
        const ang = p.face != null ? p.face : (Math.atan2(cy - y, cx - x) * 180) / Math.PI + 90;
        return <g key={i} data-testid="person" transform={`translate(${x} ${y}) rotate(${ang.toFixed(1)})`}><image href={PERSON_SPRITES[hash(`${table.id}:${i}`) % PERSON_SPRITES.length]} x={-PERSON_CM / 2} y={-PERSON_CM / 2} width={PERSON_CM} height={PERSON_CM} /></g>;
      })}
    </g>
  );
}

/** Soft light under a table (no outline, no square). halo = the "this is the table shown" glow. */
export function GlowDefs() {
  return (
    <defs>
      <filter id="tbl-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="13" /></filter>
      <filter id="tbl-glow-tight" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5" /></filter>
      <filter id="tbl-ring" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="1.8" /></filter>
    </defs>
  );
}
export function Glow({ h, c, fw, fd, color, opacity = 0.8, grow = 14, halo = false, testId }) {
  const shape = (extra, fill, f, op) => (h.round
    ? <circle cx={c.x} cy={c.y} r={h.r + extra} fill={fill} opacity={op} filter={`url(#${f})`} />
    : <rect x={c.x - fw / 2 - extra} y={c.y - fd / 2 - extra} width={fw + 2 * extra} height={fd + 2 * extra} rx={14 + extra / 2} fill={fill} opacity={op} filter={`url(#${f})`} />);
  return (
    <g data-testid={testId} pointerEvents="none" style={{ mixBlendMode: 'screen' }}>
      {shape(grow, color, 'tbl-glow', opacity)}
      {halo && shape(4, '#fff7d6', 'tbl-glow-tight', 0.55)}
    </g>
  );
}

/**
 * Table-top props: ONE exclusive prop set per stage (Ran's restaurant flow), never mixed with another stage's props, and always
 * INSIDE the table top (the base render is cleaned of baked-in plates; see docs/host-table-live-state.md):
 *   free / dirty → empty table · seated → a menu per guest · ordered → a place setting per guest (cutlery, napkin, glasses; no food)
 *   eating → a dish per guest · bill → only the small bill tray.
 */
/**
 * Thin charcoal outline halo for a held (reserved) table. Stroke only: a mask punches the table top out so
 * nothing is painted over the wood. `strong` is a slightly clearer ring when that reservation is selected — still no fill.
 */
export function OutlineHalo({ h, c, fw, fd, color = '#3f3f46', strong = false, testId }) {
  const id = `cut-${String(testId || 'h').replace(/[^A-Za-z0-9_-]/g, '')}`;
  const grow = strong ? 8 : 6;
  const sw = strong ? 3.4 : 2.4;
  const op = strong ? 0.58 : 0.4;
  const hole = 0.8; // punch slightly past the top edge so the blur never sits on the wood
  return (
    <g data-testid={testId} data-halo={strong ? 'strong' : 'soft'} pointerEvents="none">
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse">
          <rect x={c.x - fw / 2 - 40} y={c.y - fd / 2 - 40} width={fw + 80} height={fd + 80} fill="#fff" />
          {h.round
            ? <circle cx={c.x} cy={c.y} r={Math.max(0, h.r - hole)} fill="#000" />
            : <rect x={c.x - fw / 2 + hole} y={c.y - fd / 2 + hole} width={Math.max(0, fw - 2 * hole)} height={Math.max(0, fd - 2 * hole)} rx="12" fill="#000" />}
        </mask>
      </defs>
      {h.round
        ? <circle cx={c.x} cy={c.y} r={h.r + grow} fill="none" stroke={color} strokeWidth={sw} opacity={op} filter="url(#tbl-ring)" mask={`url(#${id})`} />
        : <rect x={c.x - fw / 2 - grow} y={c.y - fd / 2 - grow} width={fw + 2 * grow} height={fd + 2 * grow} rx={12 + grow / 2} fill="none" stroke={color} strokeWidth={sw} opacity={op} filter="url(#tbl-ring)" mask={`url(#${id})`} />}
    </g>
  );
}

export const PROP = { menu: '/floor-props/menu-1.png', set: '/floor-props/set-1.png', food: [1, 2, 3].map((n) => `/floor-props/food-${n}.png`), empty: '/floor-props/empty-1.png', bill: '/floor-props/bill-1.png', reserved: '/floor-props/reserved-1.png' };
/** Small reserved tent card in the middle of a free held table (the table is otherwise empty). */
export function ReservedCard({ table, h, v, center }) {
  const s = Math.min(56, Math.min(h.fw, h.fd) * 0.52);
  const ang = (hash(table.id) % 30) - 15;
  return (
    <g data-testid={`prop-reserved-${table.code}`} pointerEvents="none" filter="url(#prop-shadow)">
      <g transform={`translate(${center.x} ${center.y}) rotate(${ang})`}><image href={PROP.reserved} x={-s / 2} y={-s / 2} width={s} height={s} /></g>
    </g>
  );
}

export const PROP_CM = 36;
export function placeSettings(table, n, h) {
  return chairSpots(table, Math.min(n, MAX_PEOPLE_DRAWN), h).filter((p) => p.face == null);
}
/** A prop of size s for the guest at seat (px,py): on the table top, on the side facing that seat, kept inside the top's bounds. */
export function propSpot(h, seat, s) {
  const hw = Math.max(0, h.fw / 2 - s / 2 - 1.5); const hd = Math.max(0, h.fd / 2 - s / 2 - 1.5);
  const lx = seat.x - h.x; const ly = seat.y - h.y;
  const k = Math.min(Math.abs(lx) > 1e-6 ? hw / Math.abs(lx) : Infinity, Math.abs(ly) > 1e-6 ? hd / Math.abs(ly) : Infinity);
  const kk = Number.isFinite(k) ? Math.min(k, 1) : 0;
  return { x: h.x + lx * kk, y: h.y + ly * kk };
}
export function TableProps({ stage, n, table, h, v, center }) {
  if (!['seated', 'ordered', 'eating', 'bill'].includes(stage)) return null;
  const s = Math.min(PROP_CM, Math.min(h.fw, h.fd) * 0.46);
  if (stage === 'bill') {
    const b = Math.min(s * 1.0, 32);
    return (
      <g data-testid={`props-${table.code}`} data-stage={stage} pointerEvents="none" filter="url(#prop-shadow)">
        <g data-testid="prop-bill" transform={`translate(${center.x} ${center.y}) rotate(${(hash(table.id) % 40) - 20})`}><image href={PROP.bill} x={-b / 2} y={-b / 2} width={b} height={b} /></g>
      </g>
    );
  }
  const spots = placeSettings(table, n, h);
  return (
    <g data-testid={`props-${table.code}`} data-stage={stage} pointerEvents="none" filter="url(#prop-shadow)">
      {spots.map((p, i) => {
        const q = v.pt(propSpot(h, p, s).x, propSpot(h, p, s).y);
        const sq = v.pt(p.x, p.y);
        const ang = (Math.atan2(center.y - sq.y, center.x - sq.x) * 180) / Math.PI + 90;
        const href = stage === 'seated' ? PROP.menu : stage === 'ordered' ? PROP.set : PROP.food[hash(`${table.id}:f${i}`) % PROP.food.length];
        return <g key={i} data-testid="prop" data-x={q.x.toFixed(1)} data-y={q.y.toFixed(1)} transform={`translate(${q.x} ${q.y}) rotate(${ang.toFixed(1)})`}><image href={href} x={-s / 2} y={-s / 2} width={s} height={s} /></g>;
      })}
    </g>
  );
}
