// iCaffeOS social publishing service (Facebook Page + Instagram) — local adapter around the vendored Meta core.
// - Binds 127.0.0.1 only. The Vite preview proxies /api/social/meta/* to it (same origin for the browser).
// - MOCK ONLY in this build: refuses to start unless META_GRAPH_MOCK=1 and NODE_ENV !== production. No Meta app,
//   no tokens, nothing leaves the machine (core/mockGraph answers every Graph call).
// - Identity: business + manager PIN -> signed HttpOnly session cookie (session.mjs). Profile id == business id.
// - Every POST needs `X-iCaffeOS-Social: 1` (CSRF guard on top of SameSite=Strict).
// - Logs op, status and timing only. Never tokens, PINs, cookies or post text.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMetaPublishingHandlers, startMetaScheduler } from './core/handler.js';
import { SESSION_COOKIE, UUID_RE, createSessionSigner, parseCookies, createPinLimiter, demoPinVerifier, supabasePinVerifier } from './session.mjs';

const PREFIX = '/api/social/meta';
const MEDIA_ID_RE = /^[A-Za-z0-9_-]{16,80}$/;

function makeRes() {
  const r = { code: 200, headers: {}, kind: 'json', out: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (o) => { r.kind = 'json'; r.out = o; return r; };
  r.send = (b) => {
    if (Buffer.isBuffer(b)) { r.kind = 'bytes'; r.out = b; } else if (typeof b === 'string') { r.kind = 'html'; r.out = b; } else { r.kind = 'json'; r.out = b; }
    return r;
  };
  r.setHeader = (k, v) => { r.headers[String(k).toLowerCase()] = String(v); };
  r.redirect = (u) => { r.code = 302; r.kind = 'redirect'; r.out = String(u); return r; };
  return r;
}

/**
 * opts: env, dataDir, now, verifyPin({businessId,pin,accessToken}) -> {valid,employeeId,name}, sessionKey, mockGraph,
 *       converter, log
 */
export function createSocialMetaService(opts = {}) {
  const env = { ...(opts.env || process.env) };
  const production = String(env.NODE_ENV || '').toLowerCase() === 'production';
  if (production || String(env.META_GRAPH_MOCK || '') !== '1') {
    throw new Error('social-meta: only mock mode is approved for this build (META_GRAPH_MOCK=1, NODE_ENV!=production)');
  }
  const now = opts.now || (() => Date.now());
  const log = opts.log || (() => {});
  const dataDir = opts.dataDir || path.join(os.homedir(), '.icaffeos-social-meta');
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const signer = createSessionSigner({ key: opts.sessionKey || crypto.randomBytes(32).toString('hex'), now });
  const limiter = createPinLimiter({ now });
  const verifyPin = opts.verifyPin;
  if (typeof verifyPin !== 'function') throw new Error('verifyPin required');
  const appOrigin = String(env.SOCIAL_APP_ORIGIN || '').replace(/\/+$/, '');

  const handlers = createMetaPublishingHandlers({
    env,
    dataDir: path.join(dataDir, 'meta'),
    now,
    mockGraph: opts.mockGraph,
    converter: opts.converter,
    brandName: 'iCaffeOS',
    returnText: 'אפשר לחזור למסך הפרסום.',
    resolveProfileId: (req) => req.businessId || null,
    getProfile: (id) => ({ id }),
    getPlan: () => ({ isPro: true }), // social publishing is part of the manager area; plan gating is done by the app
    resolveBaseUrl: () => appOrigin,
  });

  async function call(name, req) {
    const res = makeRes();
    await handlers[name](req, res);
    return res;
  }
  const json = (code, obj) => ({ code, kind: 'json', out: obj, headers: {} });
  const isSecure = appOrigin.startsWith('https://');
  const cookie = (v, maxAgeS) => `${SESSION_COOKIE}=${v}; Path=${PREFIX}; HttpOnly; SameSite=Strict; Max-Age=${maxAgeS}${isSecure ? '; Secure' : ''}`;

  /** route({method, pathname, query, headers, body(Buffer|object), ip}) -> res-like */
  async function route({ method, pathname, query = {}, headers = {}, body = null, ip = '' }) {
    if (!pathname.startsWith(PREFIX)) return json(404, { ok: false, error: 'Not found' });
    const sub = pathname.slice(PREFIX.length) || '/';
    if (method === 'POST' && String(headers['x-icaffeos-social'] || '') !== '1' && !['/deauthorize', '/data-deletion'].includes(sub)) {
      return json(403, { ok: false, code: 'CSRF', error: 'Missing client header' });
    }
    const req = { query: { ...query }, body: body ?? {}, params: {}, headers, get: (h) => String(headers[String(h).toLowerCase()] || '') };

    // ---------------------------------------------------------- public routes
    if (method === 'GET' && sub === '/health') return json(200, { ok: true, mode: handlers.config.mock ? 'mock' : 'live', configured: handlers.config.configured });
    if (method === 'GET' && sub === '/callback') return call('callback', req);
    let m;
    if (method === 'GET' && (m = sub.match(/^\/media\/([^/]+?)(?:\.jpg)?$/))) {
      if (!MEDIA_ID_RE.test(m[1])) return json(404, { ok: false, error: 'Not found' });
      req.params = { id: m[1] };
      return call('serveMedia', req);
    }

    // ---------------------------------------------------------- session (business + manager PIN)
    const requested = String(query.businessId || body?.businessId || '').toLowerCase();
    if (sub === '/session' && method === 'POST') {
      const pin = String(body?.pin || '');
      if (!UUID_RE.test(requested)) return json(400, { ok: false, code: 'BAD_BUSINESS' });
      if (!/^\d{4,8}$/.test(pin)) return json(400, { ok: false, code: 'BAD_PIN_FORMAT' });
      const key = `${requested}|${ip}`;
      if (limiter.blocked(key)) return json(429, { ok: false, code: 'PIN_LOCKED', error: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' });
      let v = { valid: false };
      try { v = await verifyPin({ businessId: requested, pin, accessToken: String(body?.accessToken || '') }); } catch { v = { valid: false, reason: 'verifier_error' }; }
      if (!v?.valid) { limiter.fail(key); return json(401, { ok: false, code: 'PIN_INVALID', error: 'קוד מנהל שגוי.' }); }
      limiter.reset(key);
      const token = signer.issue({ businessId: requested, employeeId: v.employeeId, name: v.name });
      const r = json(200, { ok: true, session: { businessId: requested, name: v.name || '', expiresAt: new Date(now() + signer.ttlMs).toISOString() } });
      r.headers['set-cookie'] = cookie(token, Math.floor(signer.ttlMs / 1000));
      return r;
    }
    if (sub === '/session/logout' && method === 'POST') {
      const r = json(200, { ok: true });
      r.headers['set-cookie'] = cookie('', 0);
      return r;
    }
    const sess = signer.verify(parseCookies(headers.cookie)[SESSION_COOKIE]);
    if (!sess) return json(401, { ok: false, code: 'PIN_REQUIRED', error: 'נדרש קוד מנהל.' });
    if (requested && requested !== sess.businessId) return json(403, { ok: false, code: 'BUSINESS_MISMATCH', error: 'החיבור שייך לעסק אחר.' });
    req.businessId = sess.businessId;
    req.user = { email: sess.employeeId };
    if (sub === '/session' && method === 'GET') return json(200, { ok: true, session: { businessId: sess.businessId, name: sess.name, expiresAt: new Date(sess.expiresAt).toISOString() } });

    // ---------------------------------------------------------- connector routes (AbraCadabra/Kehi contract)
    if (method === 'GET' && sub === '/status') return call('status', req);
    if (method === 'GET' && sub === '/start') return call('start', req);
    if (method === 'GET' && sub === '/posts') return call('listPosts', req);
    if (method === 'POST') {
      if (sub === '/select-page') return call('selectPage', req);
      if (sub === '/check') return call('check', req);
      if (sub === '/disconnect') return call('disconnect', req);
      if (sub === '/media') return call('uploadMedia', req);
      if (sub === '/posts') return call('createPost', req);
      if ((m = sub.match(/^\/posts\/([A-Za-z0-9_-]{1,80})\/cancel$/))) { req.params = { id: m[1] }; return call('cancelPost', req); }
    }
    return json(404, { ok: false, error: 'Not found' });
  }

  return { route, handlers, signer, config: handlers.config };
}

export function createSocialMetaServer(service, { maxJson = 64 * 1024, maxMedia = 12 * 1024 * 1024, log = () => {} } = {}) {
  return http.createServer((req, res) => {
    const t0 = Date.now();
    const u = new URL(req.url, 'http://127.0.0.1');
    const isMedia = req.method === 'POST' && u.pathname === `${PREFIX}/media`;
    const limit = isMedia ? maxMedia : maxJson;
    const chunks = [];
    let size = 0;
    let aborted = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { aborted = true; res.writeHead(413, { 'content-type': 'application/json' }); res.end('{"ok":false,"code":"TOO_LARGE"}'); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', async () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks);
      let body = null;
      if (isMedia) body = raw;
      else if (raw.length) { try { body = JSON.parse(raw.toString('utf8')); } catch { body = null; } }
      let out;
      try {
        out = await service.route({ method: req.method, pathname: u.pathname, query: Object.fromEntries(u.searchParams), headers: req.headers, body, ip: req.socket.remoteAddress || '' });
      } catch {
        out = { code: 500, kind: 'json', out: { ok: false, error: 'Internal error' }, headers: {} };
      }
      const h = { 'cache-control': out.headers?.['cache-control'] || 'no-store', 'x-content-type-options': 'nosniff' };
      if (out.headers?.['set-cookie']) h['set-cookie'] = out.headers['set-cookie'];
      if (out.kind === 'redirect') { res.writeHead(302, { ...h, location: out.out }); res.end(); }
      else if (out.kind === 'bytes') { res.writeHead(out.code, { ...h, 'content-type': out.headers['content-type'] || 'image/jpeg' }); res.end(out.out); }
      else if (out.kind === 'html') { res.writeHead(out.code, { ...h, 'content-type': 'text/html; charset=utf-8' }); res.end(out.out); }
      else { res.writeHead(out.code, { ...h, 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(out.out)); }
      log({ m: req.method, p: u.pathname, s: out.code, ms: Date.now() - t0 });
    });
  });
}

function loadEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

// ------------------------------------------------------------------ CLI (127.0.0.1 only)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const env = { ...loadEnvFile(path.join(here, '.env.local')), ...process.env };
  const port = Number(env.SOCIAL_META_PORT || 8796);
  if ([4028, 3001, 4177, 8797].includes(port)) throw new Error('reserved port');
  const verifyPin = env.SOCIAL_PIN_VERIFIER === 'supabase'
    ? supabasePinVerifier({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY })
    : demoPinVerifier({ pin: env.SOCIAL_DEMO_PIN, businessIds: String(env.SOCIAL_DEMO_BUSINESS_IDS || '').split(',').map((s) => s.trim()).filter(Boolean) });
  const service = createSocialMetaService({ env, dataDir: env.SOCIAL_META_DATA_DIR || undefined, verifyPin, sessionKey: env.SOCIAL_SESSION_KEY || undefined });
  startMetaScheduler(service.handlers, { intervalMs: 30_000 });
  const log = (o) => process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), ...o })}\n`);
  createSocialMetaServer(service, { log }).listen(port, '127.0.0.1', () => log({ s: 'start', host: '127.0.0.1', port, mode: service.config.mock ? 'mock' : 'live' }));
}
