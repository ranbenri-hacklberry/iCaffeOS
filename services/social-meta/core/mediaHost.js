// Public image hosting abstraction. Meta *pulls* images (cURL) from a public HTTPS URL, so a
// publish-ready JPEG must be reachable without login while Meta fetches it.
//
// Interface: { name, isPublic(), put(buffer, meta) -> {id, url, expiresAt}, get(id), remove(id), purgeExpired() }
//  - createLocalMediaHost: files under data/, served by this app at an unguessable URL with an
//    expiry (default 48h). Public only when the app itself is served on a public HTTPS origin.
//  - createBucketMediaHost: adapter for an object store (e.g. Cloudflare R2 / S3) via an injected uploader.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ID_RE = /^[A-Za-z0-9_-]{32,64}$/;

export function isPublicHttpsBase(baseUrl) {
  try {
    const u = new URL(String(baseUrl));
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.ts.net')) return false;
    if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h) || h === '[::1]') return false;
    return true;
  } catch {
    return false;
  }
}

export function createLocalMediaHost({ dir, publicBaseUrl = '', routePrefix = '/api/social/meta/media', ttlMs = 48 * 60 * 60 * 1000, now = () => Date.now() }) {
  if (!dir) throw new Error('media dir required');
  const indexPath = path.join(dir, 'index.json');
  const load = () => {
    try {
      return JSON.parse(fs.readFileSync(indexPath, 'utf8')) || {};
    } catch {
      return {};
    }
  };
  const save = (idx) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${indexPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(idx, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, indexPath);
  };
  const base = () => String(typeof publicBaseUrl === 'function' ? publicBaseUrl() : publicBaseUrl || '').replace(/\/+$/, '');

  const host = {
    name: 'local',
    isPublic: () => isPublicHttpsBase(base()),
    urlFor: (id) => `${base()}${routePrefix}/${id}.jpg`,
    put(buffer, meta = {}) {
      const id = crypto.randomBytes(24).toString('base64url');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(dir, `${id}.jpg`), buffer, { mode: 0o600 });
      const idx = load();
      const expiresAt = new Date(now() + ttlMs).toISOString();
      idx[id] = {
        id,
        profileId: String(meta.profileId || ''),
        source: meta.source || 'owner_upload',
        originUrl: meta.originUrl || '',
        width: meta.width || 0,
        height: meta.height || 0,
        bytes: buffer.length,
        sha256: meta.sha256 || '',
        crop: meta.crop || '',
        instagramCompatible: meta.instagramCompatible !== false,
        createdAt: new Date(now()).toISOString(),
        expiresAt,
      };
      save(idx);
      return { ...idx[id], url: host.urlFor(id) };
    },
    get(id) {
      if (!ID_RE.test(String(id || ''))) return null;
      const rec = load()[id];
      if (!rec) return null;
      if (Date.parse(rec.expiresAt) <= now()) return null;
      return { ...rec, url: host.urlFor(id), filePath: path.join(dir, `${id}.jpg`) };
    },
    /** Keeps an image alive until a scheduled publish time (+ margin). */
    list(profileId) {
      const t = now();
      return Object.values(load())
        .filter((r) => r.profileId === String(profileId) && Date.parse(r.expiresAt) > t)
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
        .map((r) => ({ ...r, url: host.urlFor(r.id) }));
    },
    extend(id, untilMs) {
      const idx = load();
      if (!idx[id]) return false;
      const next = Math.max(Date.parse(idx[id].expiresAt) || 0, untilMs);
      idx[id].expiresAt = new Date(next).toISOString();
      save(idx);
      return true;
    },
    remove(id) {
      const idx = load();
      if (!idx[id]) return false;
      delete idx[id];
      save(idx);
      fs.rmSync(path.join(dir, `${id}.jpg`), { force: true });
      return true;
    },
    purgeExpired() {
      const idx = load();
      let n = 0;
      for (const [id, rec] of Object.entries(idx)) {
        if (Date.parse(rec.expiresAt) <= now()) {
          delete idx[id];
          fs.rmSync(path.join(dir, `${id}.jpg`), { force: true });
          n += 1;
        }
      }
      if (n) save(idx);
      return n;
    },
  };
  return host;
}

/**
 * Object-store adapter (R2/S3/etc). `uploader.put(key, buffer, contentType) -> publicUrl` and
 * `uploader.remove(key)` are injected so no cloud SDK or credentials live in this module.
 */
export function createBucketMediaHost({ uploader, metaStore, ttlMs = 48 * 60 * 60 * 1000, now = () => Date.now() }) {
  if (!uploader || typeof uploader.put !== 'function') throw new Error('uploader.put is required');
  const records = metaStore || new Map();
  return {
    name: 'bucket',
    isPublic: () => true,
    async put(buffer, meta = {}) {
      const id = crypto.randomBytes(24).toString('base64url');
      const url = await uploader.put(`meta-media/${id}.jpg`, buffer, 'image/jpeg');
      const rec = { id, url, profileId: String(meta.profileId || ''), source: meta.source || 'owner_upload', originUrl: meta.originUrl || '', bytes: buffer.length, createdAt: new Date(now()).toISOString(), expiresAt: new Date(now() + ttlMs).toISOString() };
      records.set(id, rec);
      return rec;
    },
    get: (id) => records.get(id) || null,
    extend: (id, untilMs) => {
      const r = records.get(id);
      if (r) r.expiresAt = new Date(Math.max(Date.parse(r.expiresAt), untilMs)).toISOString();
      return Boolean(r);
    },
    async remove(id) {
      const r = records.get(id);
      if (!r) return false;
      records.delete(id);
      if (typeof uploader.remove === 'function') await uploader.remove(`meta-media/${id}.jpg`);
      return true;
    },
    purgeExpired: () => 0,
  };
}
