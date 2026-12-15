/**
 * Persistence for the floor-plan editor, behind one small interface so the UI works
 * before the SQL registry migration is applied:
 *
 *   load(businessId)            -> layout | null
 *   save(businessId, layout)    -> layout
 *   savePhoto(businessId, bytes, { roomId }) -> { photoId, roomId, bytes, mime }   (metadata stripped; max 2 per zone)
 *   listPhotos(businessId)      -> [{ photoId, mime, bytes, createdAt }]
 *
 * Implementations:
 *   - createLocalPersistence(): layout in localStorage, photos only in memory for this tab
 *     (mock/demo mode; no server needed).
 *   - createHttpPersistence(): the loopback floor-setup service (services/floor-setup) via the
 *     Vite proxy /api/floor-setup. Photos are stored by that service on disk, outside public/ and git.
 * Neither implementation talks to any cloud service.
 */
import { stripImageMetadata, sniffImageType } from './photoMetadata';

export const API_BASE = '/api/floor-setup';
const KEY = (biz) => `icaffeos.floorLayout.v1.${biz}`;

export function createLocalPersistence({ storage = globalThis.localStorage } = {}) {
  const photos = new Map();
  return {
    kind: 'local',
    async load(businessId) {
      try { const raw = storage?.getItem(KEY(businessId)); return raw ? JSON.parse(raw) : null; } catch { return null; }
    },
    async save(businessId, layout) {
      storage?.setItem(KEY(businessId), JSON.stringify(layout));
      return layout;
    },
    async savePhoto(businessId, bytes, { roomId = null } = {}) {
      const clean = stripImageMetadata(bytes);
      const photoId = `ph_${Date.now().toString(36)}_${photos.size}`;
      const rec = { photoId, roomId, mime: sniffImageType(clean), bytes: clean.length, createdAt: new Date().toISOString(), data: clean };
      photos.set(`${businessId}/${photoId}`, rec);
      return { photoId, roomId, bytes: rec.bytes, mime: rec.mime };
    },
    async listPhotos(businessId) {
      return [...photos.entries()].filter(([k]) => k.startsWith(`${businessId}/`)).map(([, v]) => ({ photoId: v.photoId, roomId: v.roomId, mime: v.mime, bytes: v.bytes, createdAt: v.createdAt }));
    },
  };
}

export function createHttpPersistence({ fetchImpl = globalThis.fetch, base = API_BASE } = {}) {
  if (!String(base).startsWith('/')) throw new Error('floor-setup: base must be a same-origin path');
  const call = async (path, init) => {
    const res = await fetchImpl(`${base}${path}`, init);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.error || `http_${res.status}`), { status: res.status });
    return body;
  };
  return {
    kind: 'http',
    load: async (biz) => (await call(`/layout?business=${encodeURIComponent(biz)}`)).layout || null,
    save: async (biz, layout) => (await call(`/layout?business=${encodeURIComponent(biz)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout }) })).layout,
    async savePhoto(biz, bytes, { roomId = '' } = {}) {
      const clean = stripImageMetadata(bytes); // stripped again on the server
      return call(`/photo?business=${encodeURIComponent(biz)}&room=${encodeURIComponent(roomId || '')}`, { method: 'POST', headers: { 'content-type': sniffImageType(clean) }, body: clean });
    },
    listPhotos: async (biz) => (await call(`/photos?business=${encodeURIComponent(biz)}`)).photos || [],
  };
}

/** Use the loopback service when it answers its health check, otherwise the local mock. */
export async function pickPersistence({ fetchImpl = globalThis.fetch } = {}) {
  try {
    const res = await fetchImpl(`${API_BASE}/health`);
    if (res.ok) return createHttpPersistence({ fetchImpl });
  } catch { /* service not running */ }
  return createLocalPersistence();
}
