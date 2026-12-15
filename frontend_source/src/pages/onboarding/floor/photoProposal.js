/**
 * Apply a floor plan PROPOSED from the side photo (local vision model, service /detect) to one zone.
 * The proposal replaces that zone's tables and fixtures; the room size is the one the owner confirmed and stays
 * marked as an estimate. Table codes are renumbered so they stay unique across the whole restaurant.
 */
import { markEdited, clampToRoom } from './floorModel';

export function applyProposal(layout, roomId, proposal, { lengthCm, widthCm } = {}) {
  const room0 = layout.rooms.find((r) => r.id === roomId);
  if (!room0) return layout;
  const room = { ...room0, lengthCm: lengthCm || room0.lengthCm, widthCm: widthCm || room0.widthCm, estimate: true };
  const others = layout.tables.filter((t) => t.roomId !== roomId);
  const used = new Set(others.map((t) => String(t.code).toLowerCase()));
  let next = Math.max(0, ...others.map((t) => Number(t.code) || 0), ...(proposal?.tables || []).map((t) => Number(t.code) || 0));
  const tables = (proposal?.tables || []).map((t, i) => {
    let code = String(t.code || i + 1);
    if (used.has(code.toLowerCase())) { do { next += 1; code = String(next); } while (used.has(code)); }
    used.add(code.toLowerCase());
    return clampToRoom({ ...t, id: `${roomId}_${t.id || `p${i}`}`, roomId, code }, room);
  });
  const fixtures = (proposal?.fixtures || []).map((f, i) => ({ ...f, id: `${roomId}_${f.id || `f${i}`}`, roomId }));
  const { art: _drop, ...roomNoArt } = room; // a new geometry needs a new picture
  return markEdited({
    ...layout,
    rooms: layout.rooms.map((r) => (r.id === roomId ? roomNoArt : r)),
    tables: [...others, ...tables],
    fixtures: [...(layout.fixtures || []).filter((f) => f.roomId !== roomId), ...fixtures],
  });
}

/** Short summary for the confirm card. */
export function proposalSummary(p) {
  const tables = p?.tables || [];
  const fx = p?.fixtures || [];
  return { tables: tables.length, seats: tables.reduce((s, t) => s + (t.seats || 0), 0), booths: tables.filter((t) => t.bench === 'both').length,
    benches: fx.filter((f) => f.kind === 'bench').length, bar: fx.some((f) => f.kind === 'bar'), stools: fx.filter((f) => f.kind === 'stool').length, door: fx.some((f) => f.kind === 'door') };
}
