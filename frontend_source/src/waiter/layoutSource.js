/**
 * Reads the approved seating layout for the waiter map (multi-zone: layout.rooms[] + layout.tables[]).
 * Source of truth is the seating work: loopback service /api/floor-setup first, then the local mock key
 * written by the floor editor. No cloud calls. Returns null when no layout exists yet.
 */
const LOCAL_KEY = (biz) => `icaffeos.floorLayout.v1.${biz}`;

export async function loadFloorLayout(businessId, { fetchImpl = globalThis.fetch, storage = globalThis.localStorage } = {}) {
  if (!businessId) return null;
  try {
    const res = await fetchImpl?.(`/api/floor-setup/layout?business=${encodeURIComponent(businessId)}`);
    if (res?.ok && /json/.test(res.headers?.get?.('content-type') || 'json')) {
      const body = await res.json();
      if (body?.layout?.rooms?.length) return body.layout;
    }
  } catch { /* service not running */ }
  try { const raw = storage?.getItem(LOCAL_KEY(businessId)); const l = raw ? JSON.parse(raw) : null; return l?.rooms?.length ? l : null; } catch { return null; }
}
