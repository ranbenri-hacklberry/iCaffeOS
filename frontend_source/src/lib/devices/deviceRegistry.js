/**
 * Connected-devices registry.
 *
 * Storage (no SQL needed):
 *  - this device's identity + type: localStorage `icaffeos.device.v1` (works offline, survives reload)
 *  - the business's device list: localStorage cache `icaffeos.devices.v1.<businessId>` and, best-effort,
 *    `businesses.settings.connected_devices` (existing JSONB column) so the owner can set types from any device.
 *  The remote part is an adapter (`remote`) so a dedicated table can replace it later without touching the UI.
 */
import { normalizeDeviceType } from './deviceTypes';

export const DEVICE_KEY = 'icaffeos.device.v1';
export const LIST_KEY = (biz) => `icaffeos.devices.v1.${biz}`;
export const CHANGE_EVENT = 'icaffeos:device-changed';
const MAX_NAME = 40;

const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const read = (s, k) => { try { const raw = s?.getItem(k); return raw ? JSON.parse(raw) : null; } catch { return null; } };
const emit = () => { try { globalThis.dispatchEvent?.(new Event(CHANGE_EVENT)); } catch { /* no window */ } };

const rid = () => (globalThis.crypto?.randomUUID?.() || `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);

export const cleanName = (n) => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

/** Short human description of the browser/platform, e.g. "Android · Chrome". Never sent anywhere sensitive. */
export function describePlatform(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}

export function getThisDevice({ storage = store() } = {}) {
  const d = read(storage, DEVICE_KEY);
  if (!d?.id) return null;
  return { id: d.id, name: cleanName(d.name) || describePlatform(), type: normalizeDeviceType(d.type) };
}

/** Creates the identity on first call. Does not change type unless asked. */
export function ensureThisDevice({ storage = store(), ua } = {}) {
  const cur = getThisDevice({ storage });
  if (cur) return cur;
  const d = { id: rid(), name: describePlatform(ua), type: 'full' };
  storage?.setItem(DEVICE_KEY, JSON.stringify(d));
  emit();
  return d;
}

export function getThisDeviceType({ storage = store() } = {}) {
  return getThisDevice({ storage })?.type || 'full';
}

export function updateThisDevice(patch, { storage = store() } = {}) {
  const cur = ensureThisDevice({ storage });
  const next = { ...cur, ...(patch.name != null ? { name: cleanName(patch.name) || cur.name } : {}), ...(patch.type != null ? { type: normalizeDeviceType(patch.type) } : {}) };
  storage?.setItem(DEVICE_KEY, JSON.stringify(next));
  emit();
  return next;
}

export function loadDeviceList(businessId, { storage = store() } = {}) {
  const list = read(storage, LIST_KEY(businessId));
  return Array.isArray(list) ? list.filter((d) => d?.id).map(sanitize) : [];
}

const sanitize = (d) => ({
  id: String(d.id),
  name: cleanName(d.name) || 'מכשיר',
  type: normalizeDeviceType(d.type),
  platform: String(d.platform || '').slice(0, 40),
  lastSeen: d.lastSeen || null,
});

export function saveDeviceList(businessId, list, { storage = store() } = {}) {
  const clean = (list || []).map(sanitize);
  storage?.setItem(LIST_KEY(businessId), JSON.stringify(clean));
  return clean;
}

/** Insert/refresh this device in a list (keeps the type already assigned to its id). */
export function upsertThisDevice(list, device, { now = new Date().toISOString(), platform = describePlatform() } = {}) {
  const i = list.findIndex((d) => d.id === device.id);
  const entry = { id: device.id, name: device.name, type: device.type, platform, lastSeen: now };
  if (i < 0) return [...list, sanitize(entry)];
  const keep = list[i];
  const merged = sanitize({ ...keep, platform, lastSeen: now });
  return list.map((d, j) => (j === i ? merged : d));
}

export function renameDevice(list, id, name) { return list.map((d) => (d.id === id ? sanitize({ ...d, name: cleanName(name) || d.name }) : d)); }
export function retypeDevice(list, id, type) { return list.map((d) => (d.id === id ? sanitize({ ...d, type }) : d)); }
export function removeDevice(list, id) { return list.filter((d) => d.id !== id); }

// Every settings write is a read-modify-write of one JSON column. Serialize them inside this browser so two of our
// own writers (boot sync, pairing claim, settings screen) cannot overwrite each other. Across devices a last-writer
// race is still possible; a dedicated table / jsonb_set RPC is the proper fix (see docs).
let settingsQueue = Promise.resolve();
const serial = (fn) => { const run = settingsQueue.then(fn, fn); settingsQueue = run.catch(() => {}); return run; };

/** Remote adapter on businesses.settings.connected_devices. `supabase` is injected (testable). */
export function createSettingsRemote(supabase) {
  return {
    kind: 'businesses.settings',
    async load(businessId) {
      const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
      if (error) throw error;
      const list = data?.settings?.connected_devices;
      return Array.isArray(list) ? list.map(sanitize) : null; // null = the owner never saved a list yet
    },
    save(businessId, list) {
      // read-modify-write of one key so other settings are preserved
      return serial(async () => {
        const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
        if (error) throw error;
        const next = { ...(data?.settings || {}), connected_devices: list.map(sanitize) };
        const { error: upErr } = await supabase.from('businesses').update({ settings: next }).eq('id', businessId);
        if (upErr) throw upErr;
        return list;
      });
    },
    // generic key of businesses.settings (guest ordering settings, ...) — read-modify-write of ONE key
    async loadKey(businessId, key) {
      const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
      if (error) throw error;
      return data?.settings?.[key] ?? null;
    },
    saveKey(businessId, key, value) {
      return serial(async () => {
        const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
        if (error) throw error;
        const { error: upErr } = await supabase.from('businesses').update({ settings: { ...(data?.settings || {}), [key]: value } }).eq('id', businessId);
        if (upErr) throw upErr;
        return value;
      });
    },
    // one-time pairing invites live next to the device list (see pairing.js)
    async loadInvites(businessId) {
      const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
      if (error) throw error;
      const list = data?.settings?.pairing_invites;
      return Array.isArray(list) ? list : [];
    },
    saveInvites(businessId, invites) {
      return serial(async () => {
        const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
        if (error) throw error;
        const next = { ...(data?.settings || {}), pairing_invites: invites };
        const { error: upErr } = await supabase.from('businesses').update({ settings: next }).eq('id', businessId);
        if (upErr) throw upErr;
        return invites;
      });
    },
  };
}

/**
 * Boot sync: register this device remotely, and adopt the type the owner assigned.
 * Local value always wins when offline. Returns { device, list, source }.
 */
export async function syncThisDevice(businessId, remote, { storage = store() } = {}) {
  let device = ensureThisDevice({ storage });
  let list = loadDeviceList(businessId, { storage });
  let source = 'local';
  try {
    if (remote) {
      const remoteList = await remote.load(businessId);
      // remote list is authoritative once it exists; before that, seed it from this device's local cache
      const base = Array.isArray(remoteList) ? remoteList : list;
      const assigned = base.find((d) => d.id === device.id);
      if (Array.isArray(remoteList) && assigned && assigned.type !== device.type) device = updateThisDevice({ type: assigned.type }, { storage });
      list = upsertThisDevice(base, device);
      await remote.save(businessId, list);
      source = 'remote';
    } else {
      list = upsertThisDevice(list, device);
    }
  } catch {
    list = upsertThisDevice(list, device); // offline / RLS: stay local, keep working
  }
  saveDeviceList(businessId, list, { storage });
  return { device, list, source };
}

/**
 * Change a device's type everywhere we can: the cached list, this device's identity (when it is this
 * device) and, best-effort, the remote list. Returns the updated list. Never throws on remote failure.
 */
export async function applyDeviceType({ businessId, id, type, remote, storage = store() }) {
  const nextType = normalizeDeviceType(type);
  const list = retypeDevice(loadDeviceList(businessId, { storage }), id, nextType);
  saveDeviceList(businessId, list, { storage });
  if (getThisDevice({ storage })?.id === id) updateThisDevice({ type: nextType }, { storage });
  let synced = false;
  try {
    if (remote) { await remote.save(businessId, list); synced = true; }
  } catch { /* offline / RLS: local change still applies on this device */ }
  return { list, synced };
}
