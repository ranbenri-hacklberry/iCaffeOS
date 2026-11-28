// iCaffeOS social-meta adapter: business + manager PIN session, mock connect, publish now/schedule, idempotency,
// duplicate block, cancel, kill switch, limits, CSRF header, business isolation, 127.0.0.1 HTTP server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSocialMetaService, createSocialMetaServer } from '../server.mjs';
import { createSessionSigner, demoPinVerifier, supabasePinVerifier, SESSION_COOKIE } from '../session.mjs';
import { createMockGraph } from '../core/mockGraph.js';
import { fakeConverter, makePng } from './_helpers.js';

const BIZ = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const PIN = '482913';
const MOCK_ENV = { NODE_ENV: 'development', META_GRAPH_MOCK: '1', SOCIAL_APP_ORIGIN: 'http://127.0.0.1:4390' };

function setup({ startMs = Date.parse('2026-12-01T10:00:00Z') } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icos-social-'));
  let nowMs = startMs;
  const svc = createSocialMetaService({
    env: MOCK_ENV, dataDir: dir, now: () => nowMs, mockGraph: createMockGraph({ appSecret: 'mock-app-secret' }), converter: fakeConverter,
    verifyPin: demoPinVerifier({ pin: PIN, businessIds: [BIZ, OTHER] }), sessionKey: 'k'.repeat(40),
  });
  const jar = {};
  const H = (biz) => ({ 'x-icaffeos-social': '1', cookie: jar[biz] ? `${SESSION_COOKIE}=${jar[biz]}` : '' });
  const r = async (method, sub, { biz = BIZ, body, query = {}, headers } = {}) => {
    const out = await svc.route({ method, pathname: `/api/social/meta${sub}`, query: { businessId: biz, ...query }, headers: headers || H(biz), body: body ?? null, ip: '127.0.0.1' });
    const sc = out.headers?.['set-cookie'];
    if (sc) jar[biz] = sc.split(';')[0].split('=').slice(1).join('=');
    return out;
  };
  return { svc, dir, r, jar, tick: (ms) => { nowMs += ms; }, now: () => nowMs };
}
async function login(r, biz = BIZ) { const s = await r('POST', '/session', { biz, body: { pin: PIN } }); assert.equal(s.code, 200, JSON.stringify(s.out)); return s; }
async function connect(r, biz = BIZ) {
  const s = await r('GET', '/start', { biz, query: { mode: 'json' } });
  assert.equal(s.code, 200, JSON.stringify(s.out));
  const u = new URL(s.out.url, 'http://127.0.0.1:4390');
  assert.equal(u.pathname, '/api/social/meta/callback');
  const cb = await r('GET', '/callback', { biz, query: Object.fromEntries(u.searchParams) });
  assert.equal(cb.code, 200);
  assert.equal(cb.kind, 'html');
  const st = await r('GET', '/status', { biz });
  const pages = st.out.connector.connection.pages;
  const page = pages.find((p) => p.canPublish);
  const sel = await r('POST', '/select-page', { biz, body: { pageId: page.id } });
  assert.equal(sel.code, 200, JSON.stringify(sel.out));
  return sel.out.connection;
}
async function upload(r, biz = BIZ) {
  const m = await r('POST', '/media', { biz, body: makePng(1200, 1500) });
  assert.equal(m.code, 200, JSON.stringify(m.out));
  return m.out.media;
}

test('refuses to start outside mock mode', () => {
  const base = { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'icos-social-')), verifyPin: async () => ({ valid: false }) };
  assert.throws(() => createSocialMetaService({ ...base, env: { NODE_ENV: 'development' } }), /mock mode/);
  assert.throws(() => createSocialMetaService({ ...base, env: { NODE_ENV: 'production', META_GRAPH_MOCK: '1' } }), /mock mode/);
});

test('every connector route needs a manager-PIN session; wrong PIN is rejected and rate limited', async () => {
  const { r } = setup();
  assert.equal((await r('GET', '/status')).out.code, 'PIN_REQUIRED');
  assert.equal((await r('POST', '/posts', { body: { confirm: true } })).code, 401);
  assert.equal((await r('POST', '/session', { body: { pin: '12' } })).out.code, 'BAD_PIN_FORMAT');
  for (let i = 0; i < 5; i++) assert.equal((await r('POST', '/session', { body: { pin: '000000' } })).out.code, 'PIN_INVALID');
  const locked = await r('POST', '/session', { body: { pin: PIN } });
  assert.equal(locked.code, 429);
  assert.equal(locked.out.code, 'PIN_LOCKED');
});

test('session cookie is HttpOnly, SameSite=Strict, scoped to the API path, and never contains the PIN', async () => {
  const { svc, r } = setup();
  const s = await login(r);
  const c = s.headers['set-cookie'];
  assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Strict/); assert.match(c, /Path=\/api\/social\/meta/);
  assert.ok(!c.includes(PIN));
  assert.ok(!JSON.stringify(s.out).includes(PIN));
  const who = await r('GET', '/session');
  assert.equal(who.out.session.businessId, BIZ);
  assert.ok(svc.signer.verify(c.split(';')[0].split('=')[1]));
  assert.equal(svc.signer.verify('tampered.sig'), null);
});

test('session is bound to one business: another business id is refused', async () => {
  const { r, jar } = setup();
  await login(r);
  const out = await r('GET', '/status', { biz: OTHER, headers: { 'x-icaffeos-social': '1', cookie: `${SESSION_COOKIE}=${jar[BIZ]}` } });
  assert.equal(out.code, 403);
  assert.equal(out.out.code, 'BUSINESS_MISMATCH');
});

test('POST without the client header is refused (CSRF)', async () => {
  const { r, jar } = setup();
  await login(r);
  const out = await r('POST', '/disconnect', { headers: { cookie: `${SESSION_COOKIE}=${jar[BIZ]}` }, body: {} });
  assert.equal(out.code, 403);
  assert.equal(out.out.code, 'CSRF');
});

test('mock connect -> select page -> status connected (mode mock, guard visible)', async () => {
  const { r } = setup();
  await login(r);
  const conn = await connect(r);
  assert.equal(conn.status, 'connected');
  const st = await r('GET', '/status');
  assert.equal(st.out.connector.mode, 'mock');
  assert.equal(st.out.connector.configured, true);
  assert.ok(st.out.connector.guard);
  assert.ok(!JSON.stringify(st.out).match(/access_token|mock-page-token/i));
});

test('publish now needs confirm:true, then posts to FB+IG; same idempotency key replays; duplicate text is blocked', async () => {
  const { r, tick } = setup();
  await login(r);
  await connect(r);
  const media = await upload(r);
  const noConfirm = await r('POST', '/posts', { body: { targets: ['facebook'], message: 'שלום' } });
  assert.equal(noConfirm.out.code, 'CONFIRM_REQUIRED');
  tick(61e3);
  const body = { confirm: true, idempotencyKey: 'k-1', targets: ['facebook', 'instagram'], message: 'קפה של בוקר ☕', mediaIds: [media.id] };
  const p = await r('POST', '/posts', { body });
  assert.equal(p.code, 200, JSON.stringify(p.out));
  assert.equal(p.out.post.results.facebook.status, 'published');
  assert.equal(p.out.post.results.instagram.status, 'published');
  const again = await r('POST', '/posts', { body });
  assert.equal(again.out.replayed, true);
  tick(61e3);
  const dup = await r('POST', '/posts', { body: { ...body, idempotencyKey: 'k-2' } });
  assert.equal(dup.code, 409);
  assert.equal(dup.out.code, 'DUPLICATE_CONTENT');
  const list = await r('GET', '/posts');
  assert.equal(list.out.posts.length, 1);
});

test('limits: second post within 60 s is refused', async () => {
  const { r, tick } = setup();
  await login(r);
  await connect(r);
  tick(61e3);
  assert.equal((await r('POST', '/posts', { body: { confirm: true, targets: ['facebook'], message: 'ראשון' } })).code, 200);
  const fast = await r('POST', '/posts', { body: { confirm: true, targets: ['facebook'], message: 'שני' } });
  assert.equal(fast.code, 429);
  assert.equal(fast.out.code, 'PUBLISH_MIN_INTERVAL');
});

test('limits: hourly cap (5/hour) blocks the sixth post', async () => {
  const { r, tick } = setup();
  await login(r);
  await connect(r);
  for (let i = 0; i < 5; i++) { tick(61e3); assert.equal((await r('POST', '/posts', { body: { confirm: true, targets: ['facebook'], message: `פוסט ${i}` } })).code, 200); }
  tick(61e3);
  const sixth = await r('POST', '/posts', { body: { confirm: true, targets: ['facebook'], message: 'פוסט 6' } });
  assert.equal(sixth.code, 429);
  assert.equal(sixth.out.code, 'PUBLISH_CAP_HOUR');
});

test('schedule (FB) then cancel; history shows it cancelled', async () => {
  const { r, tick, now } = setup();
  await login(r);
  await connect(r);
  tick(61e3);
  const when = new Date(now() + 2 * 60 * 60e3).toISOString();
  const p = await r('POST', '/posts', { body: { confirm: true, targets: ['facebook'], message: 'מבצע שישי', scheduledAt: when } });
  assert.equal(p.code, 200, JSON.stringify(p.out));
  assert.equal(p.out.post.results.facebook.status, 'scheduled');
  const c = await r('POST', `/posts/${p.out.post.id}/cancel`, { body: { confirm: true } });
  assert.equal(c.code, 200, JSON.stringify(c.out));
  const list = await r('GET', '/posts');
  assert.equal(list.out.posts[0].results.facebook.status, 'cancelled');
});

test('kill switch file blocks publishing (503) and lifting it restores it', async () => {
  const { r, dir, tick } = setup();
  await login(r);
  await connect(r);
  tick(61e3);
  const kill = path.join(dir, 'meta', 'KILL_SWITCH');
  fs.writeFileSync(kill, 'demo');
  const blocked = await r('POST', '/posts', { body: { confirm: true, targets: ['facebook'], message: 'חסום' } });
  assert.equal(blocked.code, 503);
  assert.equal(blocked.out.code, 'PUBLISH_KILL_SWITCH');
  fs.unlinkSync(kill);
  tick(61e3);
  assert.equal((await r('POST', '/posts', { body: { confirm: true, targets: ['facebook'], message: 'פתוח' } })).code, 200);
});

test('businesses are isolated: B sees no connection or posts of A', async () => {
  const { r, tick } = setup();
  await login(r); await connect(r); tick(61e3);
  await r('POST', '/posts', { body: { confirm: true, targets: ['facebook'], message: 'של A' } });
  await login(r, OTHER);
  const st = await r('GET', '/status', { biz: OTHER });
  assert.equal(st.out.connector.connection, null);
  const list = await r('GET', '/posts', { biz: OTHER });
  assert.equal(list.out.posts.length, 0);
});

test('disconnect deletes the business connection', async () => {
  const { r } = setup();
  await login(r); await connect(r);
  const d = await r('POST', '/disconnect', { body: { confirm: true } });
  assert.equal(d.out.removed, true);
  assert.equal((await r('GET', '/status')).out.connector.connection, null);
});

test('supabase verifier checks the device business first, then verify_manager_pin (fake fetch, no network)', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url.split('/rpc/')[1]);
    const fn = url.split('/rpc/')[1];
    const body = fn === 'current_user_business_id' ? JSON.stringify(BIZ) : JSON.stringify(JSON.parse(init.body).p_pin === PIN ? { valid: true, employee_id: 'e1', name: 'מנהלת' } : { valid: false });
    return new Response(body, { status: 200 });
  };
  const v = supabasePinVerifier({ url: 'http://127.0.0.1:1', anonKey: 'anon', fetchImpl });
  assert.equal((await v({ businessId: BIZ, pin: PIN, accessToken: 't' })).valid, true);
  assert.equal((await v({ businessId: BIZ, pin: '999999', accessToken: 't' })).valid, false);
  assert.equal((await v({ businessId: OTHER, pin: PIN, accessToken: 't' })).reason, 'business_mismatch');
  assert.equal((await v({ businessId: BIZ, pin: PIN })).reason, 'no_session');
  assert.deepEqual(calls.slice(0, 2), ['current_user_business_id', 'verify_manager_pin']);
});

test('expired session is refused', async () => {
  let t = 0;
  const s = createSessionSigner({ key: 'x'.repeat(40), ttlMs: 1000, now: () => t });
  const tok = s.issue({ businessId: BIZ });
  assert.ok(s.verify(tok));
  t = 2000;
  assert.equal(s.verify(tok), null);
});

test('HTTP server listens on 127.0.0.1 and serves health + JSON errors', async () => {
  const { svc } = setup();
  const server = createSocialMetaServer(svc);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { address, port } = server.address();
  assert.equal(address, '127.0.0.1');
  const h = await fetch(`http://127.0.0.1:${port}/api/social/meta/health`).then((x) => x.json());
  assert.equal(h.mode, 'mock');
  const st = await fetch(`http://127.0.0.1:${port}/api/social/meta/status?businessId=${BIZ}`);
  assert.equal(st.status, 401);
  const login = await fetch(`http://127.0.0.1:${port}/api/social/meta/session`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-icaffeos-social': '1' }, body: JSON.stringify({ businessId: BIZ, pin: PIN }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const st2 = await fetch(`http://127.0.0.1:${port}/api/social/meta/status?businessId=${BIZ}`, { headers: { cookie } }).then((x) => x.json());
  assert.equal(st2.connector.mode, 'mock');
  await new Promise((ok) => server.close(ok));
});
