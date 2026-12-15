/**
 * Guest ordering configuration — businesses.settings.guest_ordering (JSONB, no SQL needed until the migration lands):
 *   { enabled, payment_enabled, require_open_session, base_url, table_codes: { [tableId]: shortCode } }
 *  - enabled=false         → a guest who scans a table QR sees the menu only
 *  - payment_enabled       → guest may pay from the phone (provider-agnostic, see paymentProviders.js)
 *  - require_open_session  → (default true) guests can order only while staff opened the table (host seated / waiter opened).
 *                            false = the first scan of a table that is not open starts the visit itself.
 *  - base_url              → public, guest-reachable origin printed into the QR (restaurant domain / tunnel). Empty = the
 *                            current origin (LAN demo only). The design never depends on LAN.
 *  - table_codes           → static SHORT code per table printed in the QR: <base>/t/<code>. It only says WHICH table.
 *                            It grants no ordering by itself: ordering needs the session_token of the open table_session.
 *  - require_staff_qr      → (default false) the static table QR never hands out the visit token; only the waiter's per-visit
 *                            bill QR (?s=<token>, see billLink.js) unlocks bill/pay/order on a phone. Server-enforced in
 *                            guest_join_table once the proposed RPC change lands; the demo mock enforces it already.
 *  - geofence              → { enabled, lat, lng, radius_m } — ordering on the phone needs the browser location inside the
 *                            radius (see guestGeo.js). Client-side check: a deterrent, not a security boundary.
 * This is NOT the staff device-pairing QR (/pair, LAN, one-time, lib/devices/pairing.js).
 */
export const GUEST_KEY = 'guest_ordering';
export const GUEST_DEFAULTS = Object.freeze({ enabled: false, payment_enabled: false, require_open_session: true, require_staff_qr: false, base_url: '', table_codes: {}, geofence: null });
const LS = (biz) => `icaffeos.guestSettings.v1.${biz}`;
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const CODE_RE = /^[a-z0-9]{6,12}$/;

export function normalizeGuestSettings(v) {
  const s = v && typeof v === 'object' ? v : {};
  const codes = s.table_codes && typeof s.table_codes === 'object' ? s.table_codes : {};
  return {
    enabled: s.enabled === true,
    payment_enabled: s.enabled === true && s.payment_enabled === true, // payment needs ordering
    require_open_session: s.require_open_session !== false,
    require_staff_qr: s.require_staff_qr === true,
    geofence: normalizeGeofence(s.geofence),
    base_url: cleanBase(s.base_url),
    table_codes: Object.fromEntries(Object.entries(codes).filter(([, c]) => typeof c === 'string' && CODE_RE.test(c))),
  };
}

/** { enabled, lat, lng, radius_m } or null. Radius clamped 20 m – 5 km (indoor GPS is often ±20–50 m). */
export function normalizeGeofence(g) {
  if (!g || typeof g !== 'object') return null;
  const lat = Number(g.lat); const lng = Number(g.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const r = Math.round(Number(g.radius_m) || 150);
  return { enabled: g.enabled !== false, lat, lng, radius_m: Math.min(5000, Math.max(20, r)) };
}

/** Only http(s) origins; anything else is dropped. Trailing slash removed. */
export function cleanBase(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname.replace(/\/$/, '')}` : ''; } catch { return ''; }
}

export const loadGuestSettingsLocal = (biz, { storage = store() } = {}) => {
  try { return normalizeGuestSettings(JSON.parse(storage?.getItem(LS(biz)) || 'null')); } catch { return normalizeGuestSettings(null); }
};
const saveLocal = (biz, v, storage) => { storage?.setItem(LS(biz), JSON.stringify(v)); return v; };

/** Remote (businesses.settings) first, local cache as the offline fallback. */
export async function loadGuestSettings(biz, remote, { storage = store() } = {}) {
  try {
    const v = await remote.loadKey(biz, GUEST_KEY);
    if (v) return saveLocal(biz, normalizeGuestSettings(v), storage);
  } catch { /* offline */ }
  return loadGuestSettingsLocal(biz, { storage });
}
export async function saveGuestSettings(biz, remote, next, { storage = store() } = {}) {
  const v = saveLocal(biz, normalizeGuestSettings(next), storage);
  try { await remote.saveKey(biz, GUEST_KEY, v); } catch { /* kept locally; retried on next save */ }
  return v;
}

const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
export function newTableCode(len = 8) {
  const a = new Uint8Array(len); (globalThis.crypto || {}).getRandomValues?.(a);
  return Array.from(a, (b, i) => ALPHA[(b || Math.floor(Math.random() * 256) + i) % ALPHA.length]).join('');
}

/** Make sure every table has a short code (same object back when nothing was missing). Codes never rotate: stickers stay valid. */
export function ensureTableCodes(settings, tables) {
  let changed = false; const table_codes = { ...settings.table_codes };
  tables.forEach((t) => { if (!table_codes[t.id]) { table_codes[t.id] = newTableCode(); changed = true; } });
  return changed ? { ...settings, table_codes } : settings;
}

/** Guest-facing base: configured public URL, else the current origin (demo). */
export const guestBase = (settings, origin = (typeof location !== 'undefined' ? location.origin : '')) => settings.base_url || origin;

/** THE printed QR / NFC URL: short, external, one for staff and guests. */
export const guestTableUrl = (settings, table, origin) => (settings.table_codes[table.id] ? `${guestBase(settings, origin).replace(/\/$/, '')}/t/${settings.table_codes[table.id]}` : '');

/** code → table id for one business (staff side, from the cached settings). */
export function tableIdForCode(settings, code) {
  const hit = Object.entries(settings.table_codes || {}).find(([, c]) => c === String(code || '').toLowerCase());
  return hit ? hit[0] : null;
}

/** Pull `<code>` out of a scanned/NFC URL of the form <anything>/t/<code>. */
export function codeFromUrl(text) {
  try { const m = new URL(String(text).trim()).pathname.match(/\/t\/([a-z0-9]{6,12})\/?$/i); return m ? m[1].toLowerCase() : null; } catch { return null; }
}

/** session_token of the open table_session, remembered on the guest phone per table code. It dies with the session. */
const TK = (code) => `icaffeos.guest.session.v1.${code}`;
export const loadGuestToken = (code, { storage = store() } = {}) => { try { return storage?.getItem(TK(code)) || ''; } catch { return ''; } };
export const saveGuestToken = (code, token, { storage = store() } = {}) => { try { token ? storage?.setItem(TK(code), token) : storage?.removeItem(TK(code)); } catch { /* private mode */ } };

/** Anonymous id of THIS phone (not a login): tells the server which phone holds a 60 s pay-lock, so other phones see those items greyed. */
const PK = 'icaffeos.guest.payer.v1';
export function loadPayerId({ storage = store() } = {}) {
  try {
    let v = storage?.getItem(PK);
    if (!v || v.length < 12) { v = `p_${newTableCode(14)}`; storage?.setItem(PK, v); }
    return v;
  } catch { return `p_${newTableCode(14)}`; }
}
