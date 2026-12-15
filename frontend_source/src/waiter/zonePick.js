/**
 * Which zone (room) the waiter map opens on.
 *  1. the zone this waiter picked by hand earlier in the session
 *  2. else the zone with the most OPEN (occupied) tables; ties → first in the layout's order
 *  3. else the zone with the most tables
 */
const KEY = (biz) => `icaffeos.waiter.zone.v1.${biz}`;
const ss = () => { try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch { return null; } };

export function pickInitialRoom(layout, links = {}, storedId = null) {
  const rooms = layout?.rooms || [];
  if (!rooms.length) return null;
  if (storedId && rooms.some((r) => r.id === storedId)) return storedId;
  const tables = layout?.tables || [];
  const count = (r, pred) => tables.filter((t) => t.roomId === r.id && pred(t)).length;
  const best = (score) => rooms.reduce((b, r) => (score(r) > score(b) ? r : b), rooms[0]);
  const withOpen = best((r) => count(r, (t) => !!links[t.id]));
  if (count(withOpen, (t) => !!links[t.id]) > 0) return withOpen.id;
  return best((r) => count(r, () => true)).id;
}

export const loadZoneChoice = (biz, { storage = ss() } = {}) => { try { return storage?.getItem(KEY(biz)) || null; } catch { return null; } };
export const saveZoneChoice = (biz, roomId, { storage = ss() } = {}) => { try { storage?.setItem(KEY(biz), roomId); } catch { /* ignore */ } };
