/**
 * Device pairing by QR (Settings → מכשירים מחוברים → "הוספת מכשיר").
 *
 *  main computer (signed-in owner/manager)         new device (iPad / phone / tablet)
 *  ───────────────────────────────────────         ──────────────────────────────────
 *  createInvite({type,name}) → one-time code       scans QR → opens  <origin>/pair?b=<biz>&c=<code>
 *  saved in businesses.settings.pairing_invites    /pair stores the code, signs in (existing login), then
 *  QR = pairUrl(origin, biz, code)                 claimInvite(): finds the code, checks expiry, REMOVES it
 *                                                  (one time), registers the device with the invited type/name.
 *
 * The code is random (128 bit), lives 10 minutes and is spent on first use. The claim runs with the new
 * device's own signed-in session (RLS), so an unsigned scan registers nothing. Works over plain http on a LAN
 * (no WebCrypto needed). No codes are ever logged.
 */
import { normalizeDeviceType } from './deviceTypes';
import {
  cleanName, ensureThisDevice, getThisDevice, loadDeviceList, saveDeviceList, updateThisDevice, upsertThisDevice,
} from './deviceRegistry';

export const INVITE_TTL_MS = 10 * 60 * 1000;
export const PENDING_KEY = 'icaffeos.pairing.pending.v1';
export const ORIGIN_KEY = 'icaffeos.pairing.origin';
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CODE_RE = /^[a-f0-9]{32}$/;

const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function randomCode(cryptoImpl = globalThis.crypto) {
  const bytes = new Uint8Array(16);
  if (cryptoImpl?.getRandomValues) cryptoImpl.getRandomValues(bytes);
  else throw new Error('no_secure_random'); // never fall back to Math.random for a credential
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createInvite({ type = 'waiter', name = '', now = Date.now(), ttlMs = INVITE_TTL_MS, cryptoImpl } = {}) {
  return { code: randomCode(cryptoImpl), type: normalizeDeviceType(type), name: cleanName(name), exp: now + ttlMs };
}

export const liveInvites = (list, now = Date.now()) => (Array.isArray(list) ? list : []).filter((i) => i && CODE_RE.test(String(i.code)) && Number(i.exp) > now);

/** URL the QR encodes. `origin` must be reachable from the new device (LAN address, not localhost). */
export function pairUrl(origin, businessId, code) {
  return `${String(origin).replace(/\/$/, '')}/pair?b=${encodeURIComponent(businessId)}&c=${encodeURIComponent(code)}`;
}

export function parsePairParams(search) {
  const p = new URLSearchParams(search);
  const b = p.get('b'); const c = p.get('c');
  if (!b || !c || !ID_RE.test(b) || !CODE_RE.test(c)) return null;
  return { businessId: b, code: c };
}

export const isLoopbackHost = (hostname = '') => /^(localhost|127\.|\[?::1\]?$|0\.0\.0\.0)/i.test(hostname);

export function setPending(p, { storage = store() } = {}) { storage?.setItem(PENDING_KEY, JSON.stringify({ ...p, at: Date.now() })); }
export function getPending({ storage = store(), now = Date.now() } = {}) {
  try {
    const p = JSON.parse(storage?.getItem(PENDING_KEY) || 'null');
    if (!p?.businessId || !CODE_RE.test(String(p.code)) || now - Number(p.at) > INVITE_TTL_MS) return null;
    return p;
  } catch { return null; }
}
export function clearPending({ storage = store() } = {}) { storage?.removeItem(PENDING_KEY); }

/** Owner side: add an invite (also prunes expired ones). Returns the live invite list. */
export async function issueInvite({ businessId, remote, invite, now = Date.now() }) {
  const current = liveInvites(await remote.loadInvites(businessId), now);
  const next = [...current, invite];
  await remote.saveInvites(businessId, next);
  return next;
}

/**
 * New-device side. Spends the invite and registers this device. Returns
 * { ok:true, device } | { ok:false, reason: 'invalid'|'expired'|'offline'|'wrong_business' }.
 */
export async function claimInvite({ businessId, code, remote, storage = store(), now = Date.now() }) {
  if (!ID_RE.test(String(businessId || '')) || !CODE_RE.test(String(code || ''))) return { ok: false, reason: 'invalid' };
  let invites;
  try { invites = await remote.loadInvites(businessId); } catch { return { ok: false, reason: 'offline' }; }
  const all = Array.isArray(invites) ? invites : [];
  const hit = all.find((i) => i?.code === code);
  const rest = all.filter((i) => i?.code !== code && Number(i?.exp) > now); // spend + prune
  if (!hit) return { ok: false, reason: 'invalid' };
  try { await remote.saveInvites(businessId, rest); } catch { return { ok: false, reason: 'offline' }; }
  if (!(Number(hit.exp) > now)) return { ok: false, reason: 'expired' };

  ensureThisDevice({ storage });
  const device = updateThisDevice({ type: hit.type, ...(hit.name ? { name: hit.name } : {}) }, { storage });
  let list = [];
  try { const rl = await remote.load(businessId); list = Array.isArray(rl) ? rl : loadDeviceList(businessId, { storage }); } catch { list = loadDeviceList(businessId, { storage }); }
  // the invited type wins over any stale entry for this device id
  list = upsertThisDevice(list.filter((d) => d.id !== device.id), device);
  saveDeviceList(businessId, list, { storage });
  try { await remote.save(businessId, list); } catch { /* stays in the local cache; boot sync retries */ }
  return { ok: true, device: getThisDevice({ storage }) };
}
