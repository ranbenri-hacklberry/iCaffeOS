// Vendored from kehi-community-meta social/meta/test @ deb215d (core tests only).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

import { appSecretProof, classifyGraphError, createGraphClient, scrubSecrets, parseUsageHeaders } from '../core/graphClient.js';
import { buildLoginUrl, pageCanPublish, parseSignedRequest, META_PUBLISH_SCOPES } from '../core/oauth.js';
import { createTokenCipher } from '../core/tokenCrypto.js';
import { validatePostRequest, validateSchedule, isBlockedImageUrl, tagLink, PolicyError } from '../core/policy.js';
import { sniffImage, planInstagramCrop, prepareImageForPublishing, createSipsConverter, checkInstagramSpec } from '../core/media.js';
import { createMockGraph } from '../core/mockGraph.js';
import { nextAttemptFor } from '../core/publisher.js';
import { createMetaPublishingHandlers, readMetaConfig } from '../core/handler.js';

// ------------------------------------------------------------------ helpers
function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function makePng(width, height) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) { row[1 + x * 3] = (x * 7) & 255; row[2 + x * 3] = 120; row[3 + x * 3] = 200; }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function makeJpegHeader(width, height) {
  // SOI + SOF0 header only (enough for sniffImage) + EOI
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
}
const fakeConverter = {
  name: 'fake',
  async toJpeg(input, { crop }) {
    const info = sniffImage(input);
    const w = Math.min(1440, crop?.width || info.width);
    const h = Math.round((crop?.height || info.height) * (w / (crop?.width || info.width)));
    return makeJpegHeader(w, h);
  },
};
function mockRes() {
  return {
    statusCode: 200, body: null, html: null, redirectedTo: null, headers: {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { if (Buffer.isBuffer(b)) this.body = b; else this.html = b; return this; },
    redirect(u) { this.redirectedTo = u; return this; },
    setHeader(k, v) { this.headers[k] = v; },
  };
}
function setup({ plans = { owner: true, free: false }, kids = ['kid'], mockOpts = {}, startMs = Date.parse('2026-12-01T10:00:00Z') } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-pub-'));
  let nowMs = startMs;
  const mockGraph = createMockGraph({ appSecret: 'mock-app-secret', ...mockOpts });
  const h = createMetaPublishingHandlers({
    env: { NODE_ENV: 'development', META_GRAPH_MOCK: '1', META_TOKEN_KEK: crypto.randomBytes(32).toString('hex') },
    dataDir: dir,
    mockGraph,
    converter: fakeConverter,
    now: () => nowMs,
    sleep: async () => {},
    resolveProfileId: (req) => req.pid || null,
    getProfile: (id) => ({ id, role: kids.includes(id) ? 'kid' : 'user' }),
    getPlan: (id) => ({ isPro: Boolean(plans[id]) }),
    resolveBaseUrl: () => 'http://localhost:3077',
  });
  return { h, dir, mockGraph, setNow: (ms) => { nowMs = ms; }, getNow: () => nowMs };
}
async function connect(h, pid = 'owner') {
  const r1 = mockRes();
  h.start({ pid, query: { mode: 'json' } }, r1);
  assert.equal(r1.statusCode, 200, JSON.stringify(r1.body));
  const u = new URL(r1.body.url, 'http://localhost');
  const r2 = mockRes();
  await h.callback({ query: { code: u.searchParams.get('code'), state: u.searchParams.get('state') } }, r2);
  assert.equal(r2.statusCode, 200, r2.html);
  return r2;
}
async function upload(h, pid = 'owner', buf = makePng(1200, 1600)) {
  const r = mockRes();
  await h.uploadMedia({ pid, body: buf }, r);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  return r.body.media;
}
function allFiles(dir) {
  return fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
}

// ------------------------------------------------------------------ graph client
test('appsecret_proof is HMAC-SHA256(token, appSecret) and is sent on every token call', async () => {
  const expected = crypto.createHmac('sha256', 's3cret').update('tok').digest('hex');
  assert.equal(appSecretProof('tok', 's3cret'), expected);
  const seen = [];
  const g = createGraphClient({ appSecret: 's3cret', fetchImpl: async (url, init) => { seen.push({ url, init }); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ id: '1' }) }; } });
  await g.get('me', { fields: 'id' }, { token: 'tok' });
  await g.post('123/feed', { message: 'hi' }, { token: 'tok' });
  assert.equal(new URL(seen[0].url).searchParams.get('appsecret_proof'), expected);
  assert.match(seen[0].url, /\/v27\.0\/me\?/);
  assert.equal(new URLSearchParams(seen[1].init.body).get('appsecret_proof'), expected);
});

test('graph errors are classified and never echo tokens', async () => {
  assert.equal(classifyGraphError(400, { code: 190, error_subcode: 463 }), 'auth');
  assert.equal(classifyGraphError(400, { code: 32 }), 'rate_limit');
  assert.equal(classifyGraphError(400, { code: 80001 }), 'rate_limit');
  assert.equal(classifyGraphError(400, { code: 9, error_subcode: 2207042 }), 'quota');
  assert.equal(classifyGraphError(403, { code: 200 }), 'permission');
  assert.equal(classifyGraphError(500, { code: 2 }), 'transient');
  assert.equal(classifyGraphError(400, { code: 368 }), 'blocked');
  assert.equal(scrubSecrets('bad access_token=EAABwzLixnjYBAKSECRET123 x'), 'bad access_token=[redacted] x');
  const g = createGraphClient({ appSecret: 'x', fetchImpl: async () => { throw new Error('connect failed for https://graph.facebook.com/me?access_token=EAABsecretsecret123'); } });
  await assert.rejects(g.get('me', {}, { token: 'EAABsecretsecret123' }), (e) => e.kind === 'transient' && !e.message.includes('EAABsecretsecret123'));
});

test('usage headers: BUC throttling is detected', () => {
  const headers = new Map([['x-business-use-case-usage', JSON.stringify({ 123: [{ type: 'pages', call_count: 97, total_cputime: 10, total_time: 12, estimated_time_to_regain_access: 5 }] })]]);
  const u = parseUsageHeaders({ get: (n) => headers.get(n) });
  assert.equal(u.maxPct, 97);
  assert.equal(u.regainMinutes, 5);
});

// ------------------------------------------------------------------ oauth
test('login URL: config_id for Login for Business, else the minimal scopes; never the secret', () => {
  const a = new URL(buildLoginUrl({ appId: '42', redirectUri: 'https://x.app/api/social/meta/callback', state: 'st', configId: 'cfg1' }));
  assert.equal(a.searchParams.get('config_id'), 'cfg1');
  assert.equal(a.searchParams.get('scope'), null);
  const b = new URL(buildLoginUrl({ appId: '42', redirectUri: 'https://x.app/cb', state: 'st' }));
  assert.equal(b.searchParams.get('scope'), META_PUBLISH_SCOPES.join(','));
  assert.ok(!b.toString().includes('secret'));
  assert.equal(pageCanPublish(['ANALYZE', 'CREATE_CONTENT']), true);
  assert.equal(pageCanPublish(['ANALYZE', 'MODERATE']), false);
});

test('signed_request verification', () => {
  const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: '900000000000001' })).toString('base64url');
  const sig = crypto.createHmac('sha256', 'sec').update(payload).digest('base64url');
  assert.equal(parseSignedRequest(`${sig}.${payload}`, 'sec').user_id, '900000000000001');
  assert.equal(parseSignedRequest(`${sig}.${payload}`, 'other'), null);
  assert.equal(parseSignedRequest('garbage', 'sec'), null);
});

// ------------------------------------------------------------------ crypto
test('token cipher: AES-GCM round trip, tamper detection, random IV', () => {
  const c = createTokenCipher(crypto.randomBytes(32).toString('hex'));
  const a = c.encrypt('EAAtoken');
  const b = c.encrypt('EAAtoken');
  assert.notEqual(a, b);
  assert.equal(c.decrypt(a), 'EAAtoken');
  const parts = a.split('.');
  parts[3] = Buffer.from('xxxx').toString('base64url');
  assert.throws(() => c.decrypt(parts.join('.')));
  assert.throws(() => createTokenCipher(crypto.randomBytes(32).toString('hex')).decrypt(a));
});

// ------------------------------------------------------------------ policy
test('policy: Facebook groups are blocked server-side', () => {
  const media = { id: 'm', source: 'owner_upload', url: 'https://x/m.jpg' };
  const v = (o) => validatePostRequest({ message: 'hi', ...o }, { resolveMedia: () => media });
  assert.throws(() => v({ targets: ['group'] }), (e) => e.code === 'GROUP_POST_BLOCKED');
  assert.throws(() => v({ targets: ['facebook'], groupId: '123' }), (e) => e.code === 'GROUP_POST_BLOCKED');
  assert.throws(() => v({ targets: ['facebook'], destination: 'https://www.facebook.com/groups/my-group' }), (e) => e.code === 'GROUP_POST_BLOCKED');
  assert.throws(() => v({ targets: ['facebook'], link: 'https://facebook.com/groups/abc/' }), (e) => e.code === 'GROUP_POST_BLOCKED');
  assert.equal(v({ targets: ['facebook'], link: 'https://example.com/groups/info' }).link, 'https://example.com/groups/info');
});

test('policy: marketplace / external photos are blocked; only owner uploads', () => {
  for (const u of ['https://cf.bstatic.com/xdata/images/hotel/max1024x768/1.jpg', 'https://a0.muscache.com/im/pictures/1.jpg', 'https://www.airbnb.com/rooms/1', 'https://images.trvl-media.com/x.jpg']) {
    assert.equal(isBlockedImageUrl(u), true, u);
    assert.throws(() => validatePostRequest({ targets: ['facebook'], message: 'x', imageUrl: u }), (e) => e.code === 'MARKETPLACE_PHOTO_BLOCKED');
  }
  assert.throws(() => validatePostRequest({ targets: ['facebook'], message: 'x', imageUrl: 'https://my-site.example/p.jpg' }), (e) => e.code === 'EXTERNAL_IMAGE_NOT_ALLOWED');
  assert.throws(() => validatePostRequest({ targets: ['facebook'], message: 'x', mediaIds: ['m'] }, { resolveMedia: () => ({ id: 'm', source: 'scraped' }) }), (e) => e.code === 'MARKETPLACE_PHOTO_BLOCKED');
  assert.throws(() => validatePostRequest({ targets: ['instagram'], message: 'x' }), (e) => e.code === 'IMAGE_REQUIRED');
});

test('policy: caption limits and scheduling windows', () => {
  const media = { id: 'm', source: 'owner_upload' };
  assert.throws(() => validatePostRequest({ targets: ['instagram'], message: 'a'.repeat(2201), mediaIds: ['m'] }, { resolveMedia: () => media }), (e) => e.code === 'CAPTION_TOO_LONG');
  const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ');
  assert.throws(() => validatePostRequest({ targets: ['instagram'], message: tags, mediaIds: ['m'] }, { resolveMedia: () => media }), (e) => e.code === 'TOO_MANY_HASHTAGS');
  const now = Date.parse('2026-12-01T10:00:00Z');
  assert.throws(() => validateSchedule(new Date(now + 5 * 60000).toISOString(), ['facebook'], now), (e) => e.code === 'SCHEDULE_TOO_SOON');
  assert.throws(() => validateSchedule(new Date(now + 31 * 86400000).toISOString(), ['facebook'], now), (e) => e.code === 'SCHEDULE_TOO_FAR');
  assert.ok(validateSchedule(new Date(now + 20 * 60000).toISOString(), ['facebook', 'instagram'], now) instanceof Date);
  assert.ok(validateSchedule(new Date(now + 3 * 60000).toISOString(), ['instagram'], now) instanceof Date);
  assert.equal(validateSchedule('', ['facebook'], now), null);
  assert.ok(new PolicyError('X', 'y') instanceof Error);
  assert.equal(new URL(tagLink('https://example.com/a?x=1', 'instagram', 'p1')).searchParams.get('utm_campaign'), 'post-p1');
});

// ------------------------------------------------------------------ media
test('media: sniffing, Instagram crop plan and spec check', async () => {
  assert.deepEqual(sniffImage(makePng(1080, 1920)), { format: 'png', width: 1080, height: 1920 });
  assert.deepEqual(sniffImage(makeJpegHeader(800, 600)), { format: 'jpeg', width: 800, height: 600 });
  assert.deepEqual(planInstagramCrop(1080, 1920), { width: 1080, height: 1350 });
  assert.deepEqual(planInstagramCrop(3000, 1000), { width: 1910, height: 1000 });
  assert.equal(planInstagramCrop(1080, 1080), null);
  const out = await prepareImageForPublishing(makePng(1080, 1920), fakeConverter);
  assert.equal(out.converted, true);
  assert.equal(out.cropped, true);
  assert.ok(checkInstagramSpec({ format: 'jpeg', width: out.width, height: out.height, bytes: out.bytes }).ok);
  await assert.rejects(prepareImageForPublishing(Buffer.from('not an image at all'), fakeConverter), (e) => e.code === 'UNSUPPORTED_IMAGE');
  await assert.rejects(prepareImageForPublishing(makePng(100, 100), null), (e) => e.code === 'CONVERTER_UNAVAILABLE');
});

test('media: real JPEG conversion with sips (macOS only)', { skip: process.platform !== 'darwin' || !fs.existsSync('/usr/bin/sips') }, async () => {
  const out = await prepareImageForPublishing(makePng(1600, 3200), createSipsConverter());
  assert.equal(sniffImage(out.buffer).format, 'jpeg');
  assert.equal(out.width, 1440);
  assert.ok(Math.abs(out.width / out.height - 0.8) < 0.01, `${out.width}x${out.height}`);
  assert.ok(checkInstagramSpec({ format: 'jpeg', width: out.width, height: out.height, bytes: out.bytes }).ok);
});

// ------------------------------------------------------------------ config
test('config: mock mode is impossible in production; secrets are only reported missing by name', () => {
  assert.equal(readMetaConfig({ NODE_ENV: 'production', META_GRAPH_MOCK: '1' }).mock, false);
  const c = readMetaConfig({ NODE_ENV: 'production' });
  assert.equal(c.configured, false);
  assert.deepEqual(c.missing, ['META_APP_ID', 'META_APP_SECRET', 'META_TOKEN_KEK']);
  const ok = readMetaConfig({ META_APP_ID: '1', META_APP_SECRET: 'x', META_TOKEN_KEK: 'k'.repeat(40) });
  assert.equal(ok.configured, true);
});

// ------------------------------------------------------------------ Pro gating
test('gating: 401 without identity, kid 403, Free locked (403 on every action), Pro allowed', async () => {
  const { h } = setup();
  const r0 = mockRes(); h.status({}, r0); assert.equal(r0.statusCode, 401);
  const rk = mockRes(); h.status({ pid: 'kid' }, rk); assert.equal(rk.statusCode, 403); assert.equal(rk.body.code, 'KID_FORBIDDEN');
  const rf = mockRes(); h.status({ pid: 'free' }, rf);
  assert.equal(rf.body.connector.locked, true);
  assert.equal(rf.body.connector.connection, null);
  for (const fn of ['start', 'selectPage', 'uploadMedia', 'createPost', 'listPosts', 'check']) {
    const r = mockRes();
    await h[fn]({ pid: 'free', query: {}, body: { confirm: true } }, r);
    assert.equal(r.statusCode, 403, fn);
    assert.equal(r.body.code, 'PRO_REQUIRED', fn);
  }
  const rp = mockRes(); h.status({ pid: 'owner' }, rp);
  assert.equal(rp.body.connector.locked, false);
  assert.equal(rp.body.connector.mode, 'mock');
});

test('live config missing -> 503 META_NOT_CONFIGURED for Pro (never a crash)', () => {
  const h = createMetaPublishingHandlers({ env: { NODE_ENV: 'production' }, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'meta-nc-')), converter: null, resolveProfileId: (r) => r.pid, getProfile: (id) => ({ id }), getPlan: () => ({ isPro: true }) });
  const r = mockRes(); h.start({ pid: 'owner', query: {} }, r);
  assert.equal(r.statusCode, 503);
  assert.equal(r.body.code, 'META_NOT_CONFIGURED');
});

// ------------------------------------------------------------------ OAuth + page selection
test('OAuth: state is single-use and bound; tokens are stored encrypted only', async () => {
  const { h, dir } = setup();
  const bad = mockRes(); await h.callback({ query: { code: 'mock-code', state: 'forged' } }, bad);
  assert.equal(bad.statusCode, 400);
  const r1 = mockRes(); h.start({ pid: 'owner', query: { mode: 'json' } }, r1);
  const st = new URL(r1.body.url, 'http://localhost').searchParams.get('state');
  const ok = mockRes(); await h.callback({ query: { code: 'mock-code', state: st } }, ok);
  assert.equal(ok.statusCode, 200);
  const replay = mockRes(); await h.callback({ query: { code: 'mock-code', state: st } }, replay);
  assert.equal(replay.statusCode, 400, 'state replay must fail');

  const s = mockRes(); h.status({ pid: 'owner' }, s);
  const conn = s.body.connector.connection;
  assert.equal(conn.status, 'connected', 'single publishable page is auto-selected');
  assert.equal(conn.selectedPage.igUsername, 'demo.business');
  assert.equal(conn.pages.length, 2);
  const json = JSON.stringify(s.body);
  assert.ok(!/mock-(page|long|short)-?.*token/.test(json), 'no tokens in API');
  assert.ok(!json.includes('Enc'), 'no ciphertext in API');
  for (const f of allFiles(dir)) assert.ok(!fs.readFileSync(f, 'utf8').includes('mock-page-token'), `plaintext token in ${f}`);
  for (const f of allFiles(dir)) assert.ok(!fs.readFileSync(f, 'utf8').includes('mock-long-user-token'), `plaintext token in ${f}`);
});

test('page selection requires CREATE_CONTENT / MANAGE', async () => {
  const { h } = setup();
  await connect(h);
  const r = mockRes(); await h.selectPage({ pid: 'owner', body: { pageId: '1000000000000002' } }, r);
  assert.equal(r.statusCode, 403);
  assert.equal(r.body.code, 'PAGE_TASK_MISSING');
  const r2 = mockRes(); await h.selectPage({ pid: 'owner', body: { pageId: '1000000000000001' } }, r2);
  assert.equal(r2.statusCode, 200);
});

// ------------------------------------------------------------------ publishing
test('publish now: confirm required; FB /photos + IG container->publish, all signed', async () => {
  const { h, mockGraph } = setup();
  await connect(h);
  const media = await upload(h);
  assert.equal(media.converted, true);
  const noConfirm = mockRes();
  await h.createPost({ pid: 'owner', body: { targets: ['facebook'], message: 'שלום' } }, noConfirm);
  assert.equal(noConfirm.body.code, 'CONFIRM_REQUIRED');
  assert.equal(mockGraph.state.calls.filter((c) => c.path.endsWith('/photos') || c.path.endsWith('/feed')).length, 0);

  const r = mockRes();
  await h.createPost({ pid: 'owner', body: { confirm: true, targets: ['facebook', 'instagram'], message: 'פוסט ראשון #בדיקה', link: 'https://example.com/offer', mediaIds: [media.id] } }, r);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.post.results.facebook.status, 'published');
  assert.equal(r.body.post.results.instagram.status, 'published');
  assert.match(r.body.post.results.instagram.permalink, /instagram\.com/);
  const paths = mockGraph.state.calls.map((c) => `${c.method} ${c.path}`);
  assert.ok(paths.includes('POST 1000000000000001/photos'));
  assert.ok(paths.includes('GET 17840000000000001/content_publishing_limit'), 'quota checked before IG publish');
  assert.ok(paths.indexOf('POST 17840000000000001/media') < paths.indexOf('POST 17840000000000001/media_publish'));
  assert.ok(mockGraph.state.calls.filter((c) => c.hasToken).every((c) => c.hasProof), 'appsecret_proof on every token call');
  const photo = mockGraph.state.calls.find((c) => c.path.endsWith('/photos'));
  assert.match(photo.params.caption, /utm_source=facebook/);
  const list = mockRes(); h.listPosts({ pid: 'owner' }, list);
  assert.equal(list.body.posts.length, 1);
  assert.ok(!JSON.stringify(list.body).includes('rawError'));
});

test('text-only Facebook post goes to /feed with the link', async () => {
  const { h, mockGraph } = setup();
  await connect(h);
  const r = mockRes();
  await h.createPost({ pid: 'owner', body: { confirm: true, targets: ['facebook'], message: 'רק טקסט', link: 'https://example.com' } }, r);
  assert.equal(r.body.post.results.facebook.status, 'published');
  const feed = mockGraph.state.calls.find((c) => c.path.endsWith('/feed'));
  assert.match(feed.params.link, /utm_medium=social/);
});

test('scheduling: FB native (published=false + scheduled_publish_time), IG via local queue + cron', async () => {
  const { h, mockGraph, setNow, getNow } = setup();
  await connect(h);
  const media = await upload(h);
  const when = new Date(getNow() + 2 * 60 * 60 * 1000).toISOString();
  const r = mockRes();
  await h.createPost({ pid: 'owner', body: { confirm: true, targets: ['facebook', 'instagram'], message: 'מתוזמן', mediaIds: [media.id], scheduledAt: when } }, r);
  assert.equal(r.body.post.results.facebook.status, 'scheduled');
  assert.equal(r.body.post.results.instagram.status, 'scheduled');
  const photo = mockGraph.state.calls.find((c) => c.path.endsWith('/photos'));
  assert.equal(photo.params.published, 'false');
  assert.equal(Number(photo.params.scheduled_publish_time), Math.floor(Date.parse(when) / 1000));
  assert.equal(mockGraph.state.calls.filter((c) => c.path.endsWith('/media')).length, 0, 'no IG container created at approval time');

  assert.deepEqual(await h.runSchedulerTick(), { published: 0, failed: 0, retried: 0, held: 0 });
  setNow(Date.parse(when) + 30 * 1000);
  assert.equal((await h.runSchedulerTick()).published, 1);
  const list = mockRes(); h.listPosts({ pid: 'owner' }, list);
  assert.equal(list.body.posts[0].results.instagram.status, 'published');
  assert.equal((await h.runSchedulerTick()).published, 0, 'published once only');
});

test('Instagram quota soft stop at 90: no container, no loop', async () => {
  const { h, mockGraph } = setup({ mockOpts: { igQuotaUsed: 90 } });
  await connect(h);
  const media = await upload(h);
  const r = mockRes();
  await h.createPost({ pid: 'owner', body: { confirm: true, targets: ['instagram'], message: 'x', mediaIds: [media.id] } }, r);
  assert.equal(r.statusCode, 207);
  assert.equal(r.body.post.results.instagram.status, 'failed');
  assert.equal(r.body.post.results.instagram.error.kind, 'quota');
  assert.equal(mockGraph.state.calls.filter((c) => c.path.endsWith('/media')).length, 0);
});

test('rate limit in the queue: one deferred retry (>= 60 min), never a tight loop', async () => {
  const { h, mockGraph, setNow, getNow } = setup();
  await connect(h);
  const media = await upload(h);
  const when = getNow() + 5 * 60 * 1000;
  const r = mockRes();
  await h.createPost({ pid: 'owner', body: { confirm: true, targets: ['instagram'], message: 'x', mediaIds: [media.id], scheduledAt: new Date(when).toISOString() } }, r);
  mockGraph.state.failNext.push({ match: /POST .*\/media$/, status: 400, code: 32, message: 'Page request limit reached' });
  setNow(when + 1000);
  const t1 = await h.runSchedulerTick();
  assert.equal(t1.retried, 1);
  const list = mockRes(); h.listPosts({ pid: 'owner' }, list);
  const ig = list.body.posts[0].results.instagram;
  assert.equal(ig.status, 'scheduled');
  assert.ok(Date.parse(ig.nextAttemptAt) - (when + 1000) >= 60 * 60 * 1000);
  const t2 = await h.runSchedulerTick();
  assert.equal(t2.published + t2.retried + t2.failed, 0, 'waits for nextAttemptAt');
  setNow(Date.parse(ig.nextAttemptAt) + 1000);
  assert.equal((await h.runSchedulerTick()).published, 1);
  assert.equal(nextAttemptFor({ kind: 'invalid' }, 1, 0), null);
});

test('revoked token (OAuthException 190/460) marks the connection reauth_required', async () => {
  const { h, mockGraph } = setup();
  await connect(h);
  mockGraph.state.failNext.push({ match: /POST .*\/feed$/, status: 400, code: 190, subcode: 460, message: 'Session invalidated' });
  const r = mockRes();
  await h.createPost({ pid: 'owner', body: { confirm: true, targets: ['facebook'], message: 'x' } }, r);
  assert.equal(r.body.post.results.facebook.error.kind, 'auth');
  const s = mockRes(); h.status({ pid: 'owner' }, s);
  assert.equal(s.body.connector.connection.status, 'reauth_required');
  const again = mockRes();
  await h.createPost({ pid: 'owner', body: { confirm: true, targets: ['facebook'], message: 'x' } }, again);
  assert.equal(again.body.code, 'REAUTH_REQUIRED');
});

test('cancel scheduled post: IG queue entry cancelled, FB scheduled post deleted at Meta', async () => {
  const { h, mockGraph, getNow } = setup();
  await connect(h);
  const media = await upload(h);
  const r = mockRes();
  await h.createPost({ pid: 'owner', body: { confirm: true, targets: ['facebook', 'instagram'], message: 'x', mediaIds: [media.id], scheduledAt: new Date(getNow() + 3600e3).toISOString() } }, r);
  const c = mockRes();
  await h.cancelPost({ pid: 'owner', params: { id: r.body.post.id } }, c);
  assert.equal(c.body.post.results.instagram.status, 'cancelled');
  assert.equal(c.body.post.results.facebook.status, 'cancelled');
  assert.ok(mockGraph.state.calls.some((x) => x.method === 'DELETE'));
  const other = mockRes();
  await h.cancelPost({ pid: 'free', params: { id: r.body.post.id } }, other);
  // KEHI: cancel is allowed without Pro (Ran's decision), but never for someone else's post.
  assert.equal(other.statusCode, 404);
});

test('media: another profile cannot use my upload; served file expires', async () => {
  const { h, setNow, getNow } = setup({ plans: { owner: true, other: true } });
  await connect(h);
  await connect(h, 'other');
  const media = await upload(h, 'owner');
  const r = mockRes();
  await h.createPost({ pid: 'other', body: { confirm: true, targets: ['facebook'], message: 'x', mediaIds: [media.id] } }, r);
  assert.equal(r.body.code, 'MEDIA_NOT_FOUND');
  const served = mockRes(); h.serveMedia({ params: { id: `${media.id}.jpg` } }, served);
  assert.equal(served.statusCode, 200);
  assert.equal(served.headers['Content-Type'], 'image/jpeg');
  setNow(getNow() + 49 * 3600e3);
  const gone = mockRes(); h.serveMedia({ params: { id: `${media.id}.jpg` } }, gone);
  assert.equal(gone.statusCode, 404);
});

test('disconnect and Meta deauthorize callback delete stored tokens', async () => {
  const { h } = setup({ plans: { owner: true, other: true } });
  await connect(h);
  await connect(h, 'other');
  const d = mockRes(); h.disconnect({ pid: 'owner' }, d);
  assert.equal(d.body.removed, true);
  const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: '900000000000001' })).toString('base64url');
  const sig = crypto.createHmac('sha256', 'mock-app-secret').update(payload).digest('base64url');
  const forged = mockRes(); h.deauthorize({ body: { signed_request: `AAAA.${payload}` } }, forged);
  assert.equal(forged.statusCode, 400);
  const r = mockRes(); h.dataDeletion({ body: { signed_request: `${sig}.${payload}` } }, r);
  assert.ok(r.body.confirmation_code);
  const s = mockRes(); h.status({ pid: 'other' }, s);
  assert.equal(s.body.connector.connection, null);
});
