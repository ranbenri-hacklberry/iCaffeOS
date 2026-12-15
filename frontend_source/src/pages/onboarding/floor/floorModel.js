/**
 * Floor-plan model for the onboarding "dining room" step (Chapter 10 seating).
 * Pure functions only: no DOM, no network, no storage.
 *
 * Units: centimetres (integers). Room origin (0,0) is the top-left corner of the
 * room as drawn; x runs along the room length, y along the room width.
 * A table is stored by its CENTRE, its size before rotation (w along x, d along y),
 * and a rotation of 0 or 90 degrees. Round tables have w === d === diameter.
 *
 * This editor is the geometric source of truth for the tables registry.
 */

import { isZoneKind } from './zones';

export const SNAP_CM = 5;
export const MIN_TABLE_CM = 40;
export const MAX_TABLE_CM = 400;
export const MIN_ROOM_CM = 200;
export const MAX_ROOM_CM = 5000;
export const MAX_SEATS = 20;
export const CODE_MAX_LEN = 12;
// Letters (Latin, Hebrew), digits, dash, space. Same whitelist on the server and in SQL.
export const CODE_RE = /^[A-Za-z0-9\u05D0-\u05EA][A-Za-z0-9\u05D0-\u05EA \-]{0,11}$/;

/**
 * Palette of common restaurant table sizes. These are DEFAULTS to start from,
 * editable per table; they are typical sizes, not measurements of any venue.
 */
export const TABLE_PRESETS = [
  { id: 'sq70', shape: 'rect', w: 70, d: 70, seats: 2, label: 'מרובע 70×70 · 2' },
  { id: 'sq80', shape: 'rect', w: 80, d: 80, seats: 4, label: 'מרובע 80×80 · 4' },
  { id: 're75x120', shape: 'rect', w: 120, d: 75, seats: 4, label: 'מלבני 75×120 · 4' },
  { id: 're80x180', shape: 'rect', w: 180, d: 80, seats: 6, label: 'מלבני 80×180 · 6' },
  { id: 'rd60', shape: 'round', w: 60, d: 60, seats: 2, label: 'עגול 60 · 2' },
  { id: 'rd80', shape: 'round', w: 80, d: 80, seats: 3, label: 'עגול 80 · 3' },
  { id: 'rd90', shape: 'round', w: 90, d: 90, seats: 4, label: 'עגול 90 · 4' },
  { id: 'rd120', shape: 'round', w: 120, d: 120, seats: 6, label: 'עגול 120 · 6' },
];

const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const snap = (v, step = SNAP_CM) => Math.round(v / step) * step;
const toInt = (v, fallback) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : fallback);

let seq = 0;
export const newId = (prefix) => `${prefix}_${Date.now().toString(36)}_${(seq++).toString(36)}`;

export function emptyLayout() {
  return { version: 1, status: 'draft', rooms: [], tables: [], fixtures: [], updatedAt: null, approvedBy: null, approvedAt: null, approvedHash: null };
}

/** Metres (string or number, comma allowed) -> integer centimetres, or null when invalid. */
export function metresToCm(input) {
  const n = Number(String(input ?? '').replace(',', '.').trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

export function createRoom({ name, lengthM, widthM, id, kind = 'inside' } = {}) {
  const lengthCm = metresToCm(lengthM);
  const widthCm = metresToCm(widthM);
  const errors = [];
  if (!String(name || '').trim()) errors.push('room_name_empty');
  if (lengthCm == null || lengthCm < MIN_ROOM_CM || lengthCm > MAX_ROOM_CM) errors.push('room_length_invalid');
  if (widthCm == null || widthCm < MIN_ROOM_CM || widthCm > MAX_ROOM_CM) errors.push('room_width_invalid');
  if (errors.length) return { room: null, errors };
  return { room: { id: id || newId('room'), name: String(name).trim().slice(0, 40), kind: isZoneKind(kind) ? kind : 'other', lengthCm, widthCm }, errors };
}

/**
 * Fixed furniture and room features (not orderable): banquettes/benches, bar counter, back-bar shelves,
 * bar stools drawn as decor, doors, POS stand, windows, plants. They are drawn on the sketch so the FLUX
 * redraw knows where they are, and shown (not editable) in the editor. Same centre/size convention as tables.
 */
export const FIXTURE_KINDS = ['bench', 'bar', 'shelf', 'stool', 'door', 'pos', 'window', 'plant'];
export function createFixture(kind, roomId, { x, y, w, d, id } = {}) {
  if (!FIXTURE_KINDS.includes(kind)) throw new Error('bad_fixture_kind');
  return { id: id || newId('fx'), roomId, kind, x: toInt(x, 0), y: toInt(y, 0), w: Math.max(5, toInt(w, 40)), d: Math.max(5, toInt(d, 40)) };
}

/** Footprint size after rotation. */
export function footprint(t) {
  return t.rot === 90 ? { fw: t.d, fd: t.w } : { fw: t.w, fd: t.d };
}

/** Keep the whole table footprint inside the room. */
export function clampToRoom(t, room) {
  const { fw, fd } = footprint(t);
  const x = clampNum(t.x, Math.ceil(fw / 2), Math.max(Math.ceil(fw / 2), room.lengthCm - Math.ceil(fw / 2)));
  const y = clampNum(t.y, Math.ceil(fd / 2), Math.max(Math.ceil(fd / 2), room.widthCm - Math.ceil(fd / 2)));
  return { ...t, x, y };
}

export function createTable(preset, room, { x, y, code = '', id } = {}) {
  const t = {
    id: id || newId('tbl'),
    roomId: room.id,
    code: String(code || ''),
    shape: preset.shape === 'round' ? 'round' : 'rect',
    w: toInt(preset.w, 80),
    d: toInt(preset.shape === 'round' ? preset.w : preset.d, 80),
    seats: toInt(preset.seats, 2),
    rot: 0,
    x: snap(x ?? room.lengthCm / 2),
    y: snap(y ?? room.widthCm / 2),
  };
  return clampToRoom(t, room);
}

export function moveTable(t, room, x, y) {
  return clampToRoom({ ...t, x: snap(x), y: snap(y) }, room);
}

export function rotate90(t, room) {
  if (t.shape === 'round') return t;
  return clampToRoom({ ...t, rot: t.rot === 90 ? 0 : 90 }, room);
}

/** Change size (cm). Round tables keep w === d. Values are clamped to sane bounds. */
export function resizeTable(t, room, { w, d }) {
  const nw = clampNum(toInt(w, t.w), MIN_TABLE_CM, MAX_TABLE_CM);
  const nd = t.shape === 'round' ? nw : clampNum(toInt(d, t.d), MIN_TABLE_CM, MAX_TABLE_CM);
  return clampToRoom({ ...t, w: nw, d: nd }, room);
}

export function setSeats(t, seats) {
  return { ...t, seats: clampNum(toInt(seats, t.seats), 1, MAX_SEATS) };
}

export function isInsideRoom(t, room) {
  const { fw, fd } = footprint(t);
  return t.x - fw / 2 >= 0 && t.y - fd / 2 >= 0 && t.x + fw / 2 <= room.lengthCm && t.y + fd / 2 <= room.widthCm;
}

/** Overlap of two table tops (circles as circles, rectangles as axis-aligned boxes). */
export function tablesOverlap(a, b) {
  if (a.roomId !== b.roomId) return false;
  if (a.shape === 'round' && b.shape === 'round') {
    return Math.hypot(a.x - b.x, a.y - b.y) < a.w / 2 + b.w / 2;
  }
  if (a.shape === 'round' || b.shape === 'round') {
    const [c, r] = a.shape === 'round' ? [a, b] : [b, a];
    const { fw, fd } = footprint(r);
    const nx = clampNum(c.x, r.x - fw / 2, r.x + fw / 2);
    const ny = clampNum(c.y, r.y - fd / 2, r.y + fd / 2);
    return Math.hypot(c.x - nx, c.y - ny) < c.w / 2;
  }
  const A = footprint(a);
  const B = footprint(b);
  return Math.abs(a.x - b.x) < (A.fw + B.fw) / 2 && Math.abs(a.y - b.y) < (A.fd + B.fd) / 2;
}

/**
 * Seat anchor points (cm, room coordinates) around a table, 30 cm out from the edge.
 * Rectangles: seats split over the two long sides; an odd seat goes to a short end.
 */
export const SEAT_OFFSET_CM = 30;
export function seatPositions(t) {
  const n = t.seats;
  const out = [];
  if (t.shape === 'round') {
    const r = t.w / 2 + SEAT_OFFSET_CM;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n - Math.PI / 2;
      out.push({ x: Math.round(t.x + r * Math.cos(a)), y: Math.round(t.y + r * Math.sin(a)) });
    }
    return out;
  }
  const { fw, fd } = footprint(t);
  const longIsX = fw >= fd;
  const longLen = longIsX ? fw : fd;
  const shortHalf = (longIsX ? fd : fw) / 2 + SEAT_OFFSET_CM;
  const pairs = Math.floor(n / 2);
  for (let i = 0; i < pairs; i++) {
    const along = -longLen / 2 + (longLen * (i + 0.5)) / pairs;
    for (const side of [-1, 1]) {
      out.push(longIsX
        ? { x: Math.round(t.x + along), y: Math.round(t.y + side * shortHalf) }
        : { x: Math.round(t.x + side * shortHalf), y: Math.round(t.y + along) });
    }
  }
  if (n % 2) {
    const endHalf = longLen / 2 + SEAT_OFFSET_CM;
    out.push(longIsX ? { x: Math.round(t.x + endHalf), y: t.y } : { x: t.x, y: Math.round(t.y + endHalf) });
  }
  return out;
}

/** Table codes are the business's own numbers/names; unique across all rooms (case-insensitive). */
export function validateCodes(tables) {
  const errors = {};
  const seen = new Map();
  for (const t of tables) {
    const code = String(t.code || '').trim();
    if (!code) { errors[t.id] = 'code_empty'; continue; }
    if (code.length > CODE_MAX_LEN || !CODE_RE.test(code)) { errors[t.id] = 'code_invalid'; continue; }
    const key = code.toLowerCase();
    if (seen.has(key)) { errors[t.id] = 'code_duplicate'; errors[seen.get(key)] = 'code_duplicate'; } else seen.set(key, t.id);
  }
  return errors;
}

/** Full check before approval. Overlaps are warnings; everything else blocks. */
export function validateLayout(layout) {
  const blocking = [];
  const warnings = [];
  const rooms = new Map((layout.rooms || []).map((r) => [r.id, r]));
  if (!rooms.size) blocking.push({ code: 'no_rooms' });
  if (!(layout.tables || []).length) blocking.push({ code: 'no_tables' });
  const codeErrors = validateCodes(layout.tables || []);
  for (const [tableId, code] of Object.entries(codeErrors)) blocking.push({ code, tableId });
  for (const t of layout.tables || []) {
    const room = rooms.get(t.roomId);
    if (!room) { blocking.push({ code: 'table_without_room', tableId: t.id }); continue; }
    if (!isInsideRoom(t, room)) blocking.push({ code: 'table_outside_room', tableId: t.id });
  }
  const ts = layout.tables || [];
  for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
    if (tablesOverlap(ts[i], ts[j])) warnings.push({ code: 'tables_overlap', tableId: ts[i].id, otherId: ts[j].id });
  }
  return { ok: blocking.length === 0, blocking, warnings };
}

/** Stable hash (FNV-1a, 32-bit hex) of the geometry, used to invalidate approvals on any edit. */
export function layoutHash(layout) {
  const canon = JSON.stringify({
    rooms: [...(layout.rooms || [])].sort((a, b) => a.id.localeCompare(b.id)).map((r) => [r.id, r.name, r.kind || 'inside', r.lengthCm, r.widthCm]),
    tables: [...(layout.tables || [])].sort((a, b) => a.id.localeCompare(b.id)).map((t) => [t.id, t.roomId, t.code, t.shape, t.w, t.d, t.seats, t.rot, t.x, t.y]),
    ...((layout.fixtures || []).length ? { fixtures: [...layout.fixtures].sort((a, b) => a.id.localeCompare(b.id)).map((f) => [f.id, f.roomId, f.kind, f.x, f.y, f.w, f.d]) } : {}),
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < canon.length; i++) { h ^= canon.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Any geometric edit returns the layout to draft and clears the approval. */
export function markEdited(layout) {
  return { ...layout, status: 'draft', approvedBy: null, approvedAt: null, approvedHash: null, updatedAt: new Date().toISOString() };
}

export function approveLayout(layout, { approvedBy, canApprove }) {
  if (!canApprove) return { layout, error: 'not_allowed' };
  if (!String(approvedBy || '').trim()) return { layout, error: 'approver_missing' };
  const v = validateLayout(layout);
  if (!v.ok) return { layout, error: 'invalid', validation: v };
  return { layout: { ...layout, status: 'approved', approvedBy: String(approvedBy).trim(), approvedAt: new Date().toISOString(), approvedHash: layoutHash(layout) }, error: null };
}

/** Owner/manager gate, same rule as other manager-only screens. */
export function canManageFloor(user) {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  const level = String(user.access_level || '').toLowerCase();
  return ['owner', 'manager', 'admin'].includes(role) || ['owner', 'manager', 'admin'].includes(level) || !!user.is_admin || !!user.is_super_admin;
}

/**
 * Clean top-down sketch (SVG string) of one room, drawn from coordinates.
 * Used as the structure input of the local FLUX redraw. 1 px = `pxPerM / 100` cm.
 * `labels` and `scaleBar` default off so the model input carries no text.
 */
export function roomSketchSvg(layout, roomId, { pxPerM = 120, maxPx = 1024, labels = false, scaleBar = false, chairs = true } = {}) {
  const room = (layout.rooms || []).find((r) => r.id === roomId);
  if (!room) return null;
  // the image model needs sides that are multiples of 16 and at most maxPx; keep the scale uniform
  const k = Math.min(pxPerM / 100, maxPx / Math.max(room.lengthCm, room.widthCm));
  const W = Math.max(16, Math.floor((room.lengthCm * k) / 16) * 16);
  const H = Math.max(16, Math.floor((room.widthCm * k) / 16) * 16);
  const extra = scaleBar ? 60 : 0;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + extra}" viewBox="0 0 ${W} ${H + extra}">`,
    `<rect x="0" y="0" width="${W}" height="${H + extra}" fill="#ffffff"/>`,
    `<rect x="3" y="3" width="${W - 6}" height="${H - 6}" fill="none" stroke="#000" stroke-width="6"/>`];
  for (const f of (layout.fixtures || []).filter((x) => x.roomId === roomId)) {
    const x = (f.x - f.w / 2) * k; const y = (f.y - f.d / 2) * k; const w = f.w * k; const h = f.d * k;
    if (f.kind === 'stool' || f.kind === 'plant') parts.push(`<circle cx="${f.x * k}" cy="${f.y * k}" r="${(f.w / 2) * k}" fill="${f.kind === 'plant' ? '#9a9a9a' : 'none'}" stroke="#000" stroke-width="2"/>`);
    else if (f.kind === 'window') parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#000" stroke-width="2"/>`);
    else if (f.kind === 'door') parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#000" stroke-width="2" stroke-dasharray="6 4"/>`);
    else parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${f.kind === 'bench' ? 6 : 2}" fill="${{ bench: '#b5b5b5', bar: '#6b6b6b', shelf: '#8a8a8a', pos: '#444444' }[f.kind] || '#999999'}" stroke="#000" stroke-width="2"/>`);
  }
  for (const t of (layout.tables || []).filter((x) => x.roomId === roomId)) {
    const { fw, fd } = footprint(t);
    if (t.shape === 'round') parts.push(`<circle cx="${t.x * k}" cy="${t.y * k}" r="${(t.w / 2) * k}" fill="none" stroke="#000" stroke-width="4"/>`);
    else parts.push(`<rect x="${(t.x - fw / 2) * k}" y="${(t.y - fd / 2) * k}" width="${fw * k}" height="${fd * k}" fill="none" stroke="#000" stroke-width="4"/>`);
    // seats on a fixed bench (t.bench: 'both' | 'left' | 'right' | 'top' | 'bottom') are the bench itself: no chair drawn
    const onBench = (s) => t.bench === 'both' || (t.bench === 'left' && s.x < t.x) || (t.bench === 'right' && s.x > t.x) || (t.bench === 'top' && s.y < t.y) || (t.bench === 'bottom' && s.y > t.y);
    if (chairs && !t.stool) for (const s of seatPositions(t).filter((p) => !onBench(p))) {
      const r = 20 * k;
      parts.push(`<rect x="${s.x * k - r}" y="${s.y * k - r}" width="${2 * r}" height="${2 * r}" fill="none" stroke="#000" stroke-width="2"/>`);
    }
    if (labels && t.code) parts.push(`<text x="${t.x * k}" y="${t.y * k + 8}" font-size="24" text-anchor="middle" font-family="sans-serif">${escapeXml(t.code)}</text>`);
  }
  if (scaleBar) {
    const y = H + 35;
    parts.push(`<line x1="10" y1="${y}" x2="${10 + pxPerM}" y2="${y}" stroke="#000" stroke-width="6"/>`,
      `<text x="${20 + pxPerM}" y="${y + 8}" font-size="22" font-family="sans-serif">1 m</text>`);
  }
  parts.push('</svg>');
  return parts.join('');
}

function escapeXml(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
}

/** Rows for the (unapplied) SQL registry: floor_rooms, dining_tables, dining_seats. */
export function toRegistryRows(layout, businessId) {
  const rooms = (layout.rooms || []).map((r, i) => ({ business_id: businessId, client_id: r.id, name: r.name, kind: r.kind || 'inside', length_cm: r.lengthCm, width_cm: r.widthCm, sort_order: i }));
  const tables = (layout.tables || []).map((t) => ({ business_id: businessId, client_id: t.id, room_client_id: t.roomId, code: String(t.code).trim(), shape: t.shape, width_cm: t.w, depth_cm: t.d, rotation_deg: t.rot, center_x_cm: t.x, center_y_cm: t.y, seats: t.seats, source: 'editor' }));
  const seats = (layout.tables || []).flatMap((t) => seatPositions(t).map((s, i) => ({ business_id: businessId, table_client_id: t.id, seat_no: i + 1, x_cm: s.x, y_cm: s.y })));
  return { rooms, tables, seats };
}
