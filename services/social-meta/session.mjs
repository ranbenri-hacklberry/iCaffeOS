// Business + manager-PIN session for the social publishing service.
// - A manager enters their PIN once; the service issues a short-lived, HMAC-signed, HttpOnly cookie bound to one
//   business. Every connector call is keyed by that business id only (connection, tokens, limits, history).
// - PIN checks are rate limited per business+client (5 failures / 15 min -> 429).
// - Never logs or returns PINs, cookies or keys.
import crypto from 'node:crypto';

export const SESSION_COOKIE = 'icos_social';
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64u = (b) => Buffer.from(b).toString('base64url');

export function createSessionSigner({ key, ttlMs = 8 * 60 * 60 * 1000, now = () => Date.now() }) {
  if (!key || Buffer.byteLength(String(key)) < 32) throw new Error('session key must be >= 32 bytes');
  const mac = (s) => crypto.createHmac('sha256', String(key)).update(s).digest('base64url');
  return {
    ttlMs,
    issue({ businessId, employeeId = '', name = '' }) {
      const body = b64u(JSON.stringify({ b: businessId, e: String(employeeId).slice(0, 64), n: String(name).slice(0, 60), x: now() + ttlMs }));
      return `${body}.${mac(body)}`;
    },
    verify(token) {
      const [body, sig] = String(token || '').split('.');
      if (!body || !sig) return null;
      const want = Buffer.from(mac(body));
      const got = Buffer.from(sig);
      if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
      try {
        const o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!o || !UUID_RE.test(o.b) || typeof o.x !== 'number' || o.x < now()) return null;
        return { businessId: o.b.toLowerCase(), employeeId: o.e || '', name: o.n || '', expiresAt: o.x };
      } catch { return null; }
    },
  };
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function createPinLimiter({ max = 5, windowMs = 15 * 60 * 1000, now = () => Date.now() } = {}) {
  const fails = new Map();
  const prune = (k) => { const a = (fails.get(k) || []).filter((t) => now() - t < windowMs); fails.set(k, a); return a; };
  return {
    blocked: (k) => prune(k).length >= max,
    fail: (k) => { prune(k).push(now()); },
    reset: (k) => fails.delete(k),
  };
}

/**
 * Demo verifier (mock mode only): one local demo PIN from the gitignored env file, for listed demo businesses.
 * Real staff PINs are never used or stored by the demo.
 */
export function demoPinVerifier({ pin, businessIds = [] }) {
  const allowed = new Set(businessIds.map((s) => String(s).toLowerCase()));
  const want = Buffer.from(String(pin || ''));
  return async ({ businessId, pin: given }) => {
    if (!want.length || !allowed.has(businessId)) return { valid: false };
    const got = Buffer.from(String(given || ''));
    const ok = got.length === want.length && crypto.timingSafeEqual(got, want);
    return ok ? { valid: true, employeeId: 'demo-manager', name: 'Demo manager' } : { valid: false };
  };
}

/**
 * Go-live verifier: uses the signed-in device's own Supabase session (forwarded once, never stored) to call the
 * existing verify_manager_pin RPC (Manager/Admin of current_user_business_id()), then checks that business matches.
 * No service-role key on this server.
 */
export function supabasePinVerifier({ url, anonKey, fetchImpl = globalThis.fetch }) {
  const base = String(url || '').replace(/\/+$/, '');
  return async ({ businessId, pin, accessToken }) => {
    if (!base || !anonKey || !accessToken) return { valid: false, reason: 'no_session' };
    const rpc = async (fn, body) => {
      const r = await fetchImpl(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      if (!r.ok) throw new Error(`rpc ${fn} ${r.status}`);
      return r.json();
    };
    const bid = String(await rpc('current_user_business_id', {}) || '').toLowerCase();
    if (bid !== businessId) return { valid: false, reason: 'business_mismatch' };
    const v = await rpc('verify_manager_pin', { p_pin: String(pin || '') });
    return v?.valid ? { valid: true, employeeId: v.employee_id || '', name: v.name || '' } : { valid: false };
  };
}
