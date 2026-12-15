// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/**
 * Illustration <-> floor-plan mapping and the seat-alignment gate (Chapter 10 seating).
 * Pure functions only. The editor's centimetre coordinates stay the geometric source of truth; the FLUX
 * illustration is a picture of the room laid over the room rectangle (0..lengthCm x 0..widthCm).
 * FLUX drifts a little, so the owner nudges each table hotspot onto the table drawn in the picture and
 * confirms it. Offsets are stored per table, in cm, relative to the table centre:
 *   room.art = { artId, url, width, height, status: 'proposed'|'approved', roomHash, offsets: {[tableId]: {dx, dy}},
 *                confirmed: {[tableId]: true}, approvedBy, approvedAt }
 * Host/waiter maps use the picture only when it is approved AND the room's tables did not change since.
 */
import { footprint } from './floorModel';

export const MAX_NUDGE_CM = 150;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** FNV-1a over the room size and its tables' geometry; any edit makes an approved picture stale. */
export function roomHash(layout, roomId) {
  const room = (layout?.rooms || []).find((r) => r.id === roomId);
  if (!room) return null;
  const ts = (layout.tables || []).filter((t) => t.roomId === roomId).sort((a, b) => a.id.localeCompare(b.id))
    .map((t) => [t.id, t.code, t.shape, t.w, t.d, t.rot, t.x, t.y, t.seats]);
  const canon = JSON.stringify([room.lengthCm, room.widthCm, ts]);
  let h = 0x811c9dc5;
  for (let i = 0; i < canon.length; i++) { h ^= canon.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** Wrap a stored proposed-art record for a room. */
export function newArt(record, layout, roomId, url) {
  return { artId: record.artId, url, width: record.settings?.width || record.width, height: record.settings?.height || record.height, status: 'proposed', roomHash: roomHash(layout, roomId), offsets: {}, confirmed: {}, approvedBy: null, approvedAt: null };
}

// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** cm (room) -> illustration pixels and back. The picture spans the whole room rectangle. */
export function cmToArtPx(room, art, p) { return { x: (p.x * art.width) / room.lengthCm, y: (p.y * art.height) / room.widthCm }; }
export function artPxToCm(room, art, p) { return { x: (p.x * room.lengthCm) / art.width, y: (p.y * room.widthCm) / art.height }; }

// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** Where a table's hotspot sits on the picture (cm, room coordinates), including the owner's nudge. */
export function hotspot(table, art) {
  const o = art?.offsets?.[table.id] || { dx: 0, dy: 0 };
  const { fw, fd } = footprint(table);
  return { x: table.x + o.dx, y: table.y + o.dy, fw, fd, round: table.shape === 'round', r: table.w / 2 };
}

function withOffset(art, table, room, dx, dy) {
  const ndx = Math.round(clamp(dx, -MAX_NUDGE_CM, MAX_NUDGE_CM));
  const ndy = Math.round(clamp(dy, -MAX_NUDGE_CM, MAX_NUDGE_CM));
  const x = clamp(table.x + ndx, 0, room.lengthCm); const y = clamp(table.y + ndy, 0, room.widthCm);
  const { [table.id]: _c, ...confirmed } = art.confirmed || {};
  return { ...art, status: 'proposed', offsets: { ...(art.offsets || {}), [table.id]: { dx: x - table.x, dy: y - table.y } }, confirmed };
}
// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** Move a hotspot by (ddx, ddy) cm. Moving un-confirms that table and returns the picture to 'proposed'. */
export function nudge(art, table, room, ddx, ddy) {
  const o = art.offsets?.[table.id] || { dx: 0, dy: 0 };
  return withOffset(art, table, room, o.dx + ddx, o.dy + ddy);
}
// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** Drag: put the hotspot centre at (x, y) cm. */
export function placeHotspot(art, table, room, x, y) { return withOffset(art, table, room, x - table.x, y - table.y); }

export function confirmTable(art, tableId) { return { ...art, confirmed: { ...(art.confirmed || {}), [tableId]: true } }; }
export function confirmAll(art, tables) { return tables.reduce((a, t) => confirmTable(a, t.id), art); }

// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** Seat-alignment gate: every table of the room confirmed on THIS picture and the room unchanged since it was drawn. */
export function alignmentGate(art, layout, roomId) {
  const tables = (layout?.tables || []).filter((t) => t.roomId === roomId);
  if (!art) return { ok: false, stale: false, pending: tables.map((t) => t.code), missing: true };
  const stale = art.roomHash !== roomHash(layout, roomId);
  const pending = tables.filter((t) => !art.confirmed?.[t.id]).map((t) => t.code);
  return { ok: !stale && pending.length === 0 && tables.length > 0, stale, pending, missing: false };
}

export function approveArt(art, layout, roomId, { approvedBy, canApprove = true, now = () => new Date().toISOString() } = {}) {
  if (!canApprove) return { art, error: 'not_allowed' };
  const g = alignmentGate(art, layout, roomId);
  if (!g.ok) return { art, error: g.stale ? 'stale' : 'pending', gate: g };
  return { art: { ...art, status: 'approved', approvedBy: String(approvedBy || 'owner'), approvedAt: now() }, error: null };
}

// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** The picture host/waiter maps may show for a room, or null (fall back to the drawn schematic). */
export function displayArt(room, layout) {
  const a = room?.art;
  if (!a?.url || a.status !== 'approved') return null;
  return a.roomHash === roomHash(layout, room.id) ? a : null;
}

// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/**
 * Display transform for a room drawn in an SVG whose units are cm (plus padding).
 * rotate=true turns a portrait room sideways for a landscape screen (iPad host): (x, y) -> (W - y, x).
 */
export function viewTransform(room, { rotate = false, pad = 0 } = {}) {
  const L = room.lengthCm; const W = room.widthCm;
  if (!rotate) return { vw: L + 2 * pad, vh: W + 2 * pad, rotated: false, pt: (x, y) => ({ x: pad + x, y: pad + y }), size: (fw, fd) => ({ fw, fd }), imageTransform: `translate(${pad},${pad})` };
  return { vw: W + 2 * pad, vh: L + 2 * pad, rotated: true, pt: (x, y) => ({ x: pad + W - y, y: pad + x }), size: (fw, fd) => ({ fw: fd, fd: fw }), imageTransform: `translate(${pad + W},${pad}) rotate(90)` };
}
// COPIED from the ch10-seating worktree (pages/onboarding/floor/artAlignment.js). Replace with a shared import when that branch merges.
/** Rotate when the room's long side and the screen's long side disagree. */
export const shouldRotate = (room, screenW, screenH) => !!room && (room.widthCm > room.lengthCm) !== (screenH > screenW) && Math.abs(room.widthCm - room.lengthCm) > 50;
