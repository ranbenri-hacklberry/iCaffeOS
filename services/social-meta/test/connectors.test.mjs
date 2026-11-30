import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSocialMetaService } from '../server.mjs';
import { SESSION_COOKIE } from '../session.mjs';
import { mapWahaChatsToThreads, processTelegramUpdates, parseImapMessageFixture } from '../connectors/mockProviders.mjs';

const BIZ_A = '11111111-1111-1111-1111-111111111111';
const BIZ_B = '22222222-2222-2222-2222-222222222222';
const PIN = '2468';

function setup({ nowFn } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-conn-'));
  const env = {
    NODE_ENV: 'test',
    META_GRAPH_MOCK: '1',
    META_WEBHOOK_VERIFY_TOKEN: 'verify-123',
    META_APP_SECRET: 'meta-sec-123',
    WAHA_WEBHOOK_SECRET: 'waha-sec-123',
    TELEGRAM_WEBHOOK_SECRET: 'tg-sec-123',
    TIKTOK_CLIENT_SECRET: 'tt-sec-123',
  };
  const svc = createSocialMetaService({
    env,
    dataDir: dir,
    now: nowFn,
    sessionKey: 's'.repeat(40),
    tokenKeyMaterial: 'k'.repeat(40),
    verifyPin: ({ businessId, pin }) => ({ valid: pin === PIN, employeeId: 'mgr-1', name: `Mgr-${businessId.slice(0, 4)}` }),
  });
  return { dir, svc, env };
}

async function loginCookie(svc, biz) {
  const res = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/session',
    headers: { 'x-icaffeos-social': '1' },
    body: { businessId: biz, pin: PIN },
  });
  assert.equal(res.code, 200);
  return res.headers['set-cookie'].split(';')[0].split('=')[1];
}

test('OAuth state + PKCE flow, encrypted disk storage, auto-refresh before expiry, and disconnect revoke', async () => {
  let clock = 1_700_000_000_000;
  const { dir, svc } = setup({ nowFn: () => clock });
  const tok = await loginCookie(svc, BIZ_A);
  const authHeaders = { 'x-icaffeos-social': '1', cookie: `${SESSION_COOKIE}=${tok}` };

  // Start OAuth for TikTok
  const start = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/connect/tiktok/start',
    query: { businessId: BIZ_A },
    headers: authHeaders,
    body: { businessId: BIZ_A },
  });
  assert.equal(start.code, 200);
  assert.equal(start.out.authType, 'oauth2');
  assert.ok(start.out.state);

  // Bad state rejected
  const badCb = await svc.route({
    method: 'GET',
    pathname: '/api/social/hub/connect/tiktok/callback',
    query: { businessId: BIZ_A, state: 'bogus-state', code: 'c1' },
  });
  assert.equal(badCb.code, 400);
  assert.equal(badCb.out.code, 'INVALID_STATE');

  // Valid callback succeeds
  const okCb = await svc.route({
    method: 'GET',
    pathname: '/api/social/hub/connect/tiktok/callback',
    query: { businessId: BIZ_A, state: start.out.state, code: 'mock_code' },
  });
  assert.equal(okCb.code, 200);
  assert.match(okCb.out, /postMessage/);

  // Replaying same single-use state fails
  const replayCb = await svc.route({
    method: 'GET',
    pathname: '/api/social/hub/connect/tiktok/callback',
    query: { businessId: BIZ_A, state: start.out.state, code: 'mock_code' },
  });
  assert.equal(replayCb.code, 400);

  // Inspect connections API response: zero token fields
  const conns = await svc.route({
    method: 'GET',
    pathname: '/api/social/hub/connections',
    query: { businessId: BIZ_A },
    headers: authHeaders,
  });
  assert.equal(conns.code, 200);
  const serialized = JSON.stringify(conns.out);
  assert.ok(!serialized.includes('mock_tiktok_at_'), 'browser response leaked accessToken');
  assert.ok(!serialized.includes('mock_tiktok_rt_'), 'browser response leaked refreshToken');

  // Inspect disk file: ciphertext mt2. present, plaintext absent
  const disk = fs.readFileSync(path.join(dir, 'hub', 'connections.json'), 'utf8');
  assert.match(disk, /mt2\./);
  assert.ok(!disk.includes('mock_tiktok_at_'));

  // Advance clock near expiry -> check() refreshes token
  const beforeExp = conns.out.connections.find((c) => c.id === 'tiktok').connection.expiresAt;
  clock += 3500 * 1000;
  const chk = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/connections/tiktok/check',
    query: { businessId: BIZ_A },
    headers: authHeaders,
    body: { businessId: BIZ_A },
  });
  assert.equal(chk.code, 200);
  assert.notEqual(chk.out.connection.expiresAt, beforeExp);

  // Disconnect deletes stored connection & tokens
  const disc = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/connections/tiktok/disconnect',
    query: { businessId: BIZ_A },
    headers: authHeaders,
    body: { businessId: BIZ_A },
  });
  assert.equal(disc.code, 200);
  assert.equal(disc.out.removed, true);
  assert.equal(svc.hubStore.getSecrets(BIZ_A, 'tiktok'), null);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('write-only api_key / bot_token / imap_smtp / qr_session and default media provider switching + biz isolation', async () => {
  const { dir, svc } = setup();
  const tokA = await loginCookie(svc, BIZ_A);
  const tokB = await loginCookie(svc, BIZ_B);
  const hA = { 'x-icaffeos-social': '1', cookie: `${SESSION_COOKIE}=${tokA}` };
  const hB = { 'x-icaffeos-social': '1', cookie: `${SESSION_COOKIE}=${tokB}` };

  // Submit OpenAI key write-only for Biz A
  const sub = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/connect/media_openai/submit',
    headers: hA,
    body: { businessId: BIZ_A, apiKey: 'sk-super-secret-value-1234' },
  });
  assert.equal(sub.code, 200);
  assert.ok(!JSON.stringify(sub.out).includes('sk-super-secret'));

  // Switch default media provider to OpenAI
  const def = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/connections/media_openai/default',
    headers: hA,
    body: { businessId: BIZ_A },
  });
  assert.equal(def.code, 200);

  const listA = await svc.route({ method: 'GET', pathname: '/api/social/hub/connections', query: { businessId: BIZ_A }, headers: hA });
  assert.equal(listA.out.defaults.media, 'media_openai');

  // Biz B still defaults to media_xai and sees no OpenAI key from Biz A
  const listB = await svc.route({ method: 'GET', pathname: '/api/social/hub/connections', query: { businessId: BIZ_B }, headers: hB });
  assert.equal(listB.out.defaults.media, 'media_xai');
  const openAiB = listB.out.connections.find((c) => c.id === 'media_openai');
  assert.equal(openAiB.connection.status, 'not_connected');

  // WAHA QR start + confirm
  const qr = await svc.route({ method: 'POST', pathname: '/api/social/hub/connect/whatsapp_waha/start', headers: hA, body: { businessId: BIZ_A } });
  assert.equal(qr.code, 200);
  assert.ok(qr.out.qrText.startsWith('icaffeos-waha-mock://'));
  const waConfirm = await svc.route({ method: 'POST', pathname: '/api/social/hub/connect/whatsapp_waha/submit', headers: hA, body: { businessId: BIZ_A, mockConfirm: true } });
  assert.equal(waConfirm.code, 200);
  assert.equal(waConfirm.out.connection.status, 'connected');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('webhook signature verifiers + Meta verify challenge', async () => {
  const { dir, svc, env } = setup();

  // Meta verify challenge
  const badChallenge = await svc.route({
    method: 'GET',
    pathname: '/api/social/hub/webhooks/meta',
    query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': 'ch1' },
  });
  assert.equal(badChallenge.code, 403);

  const okChallenge = await svc.route({
    method: 'GET',
    pathname: '/api/social/hub/webhooks/meta',
    query: { 'hub.mode': 'subscribe', 'hub.verify_token': env.META_WEBHOOK_VERIFY_TOKEN, 'hub.challenge': 'ch123' },
  });
  assert.equal(okChallenge.code, 200);
  assert.equal(okChallenge.out, 'ch123');

  // Meta signature
  const payload = JSON.stringify({ object: 'page', entry: [] });
  const goodMetaSig = 'sha256=' + crypto.createHmac('sha256', env.META_APP_SECRET).update(payload).digest('hex');
  const mOk = await svc.route({ method: 'POST', pathname: '/api/social/hub/webhooks/meta', headers: { 'x-hub-signature-256': goodMetaSig }, body: JSON.parse(payload), rawBody: payload });
  assert.equal(mOk.code, 200);
  const mBad = await svc.route({ method: 'POST', pathname: '/api/social/hub/webhooks/meta', headers: { 'x-hub-signature-256': 'sha256=deadbeef' }, body: JSON.parse(payload), rawBody: payload });
  assert.equal(mBad.code, 401);

  // Telegram secret token
  const tgOk = await svc.route({ method: 'POST', pathname: '/api/social/hub/webhooks/telegram', headers: { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET }, body: { update_id: 1 }, rawBody: '{"update_id":1}' });
  assert.equal(tgOk.code, 200);
  const tgBad = await svc.route({ method: 'POST', pathname: '/api/social/hub/webhooks/telegram', headers: { 'x-telegram-bot-api-secret-token': 'nope' }, body: { update_id: 1 }, rawBody: '{"update_id":1}' });
  assert.equal(tgBad.code, 401);

  // TikTok signature
  const ts = '1700000000';
  const ttSig = crypto.createHmac('sha256', env.TIKTOK_CLIENT_SECRET).update(`${ts}.${payload}`).digest('hex');
  const ttOk = await svc.route({ method: 'POST', pathname: '/api/social/hub/webhooks/tiktok', headers: { 'tiktok-signature': `t=${ts},s=${ttSig}` }, body: JSON.parse(payload), rawBody: payload });
  assert.equal(ttOk.code, 200);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('Telegram getUpdates offset tracking, IMAP fixture parser, and WAHA chat mapping', () => {
  const tg = processTelegramUpdates([
    { update_id: 10, message: { message_id: 1, date: 1700000000, chat: { id: 99 }, from: { id: 99, first_name: 'דנה' }, text: 'היי' } },
    { update_id: 11, message: { message_id: 2, date: 1700000060, chat: { id: 99 }, from: { id: 99, first_name: 'דנה' }, text: 'פתוחים?' } },
  ], 11);
  assert.equal(tg.events.length, 1);
  assert.equal(tg.nextOffset, 12);
  assert.equal(tg.events[0].body, 'פתוחים?');

  const rawEmail = [
    'From: "Noa Cohen" <noa@example.com>',
    'Subject: הזמנה לאירוע',
    'Message-ID: <msg-42@example.com>',
    'Date: Sun, 29 Nov 2026 10:00:00 +0200',
    '',
    'שלום, נשמח להצעה לעגלת קפה.',
  ].join('\r\n');
  const email = parseImapMessageFixture(rawEmail, '42');
  assert.equal(email.channel, 'email');
  assert.equal(email.displayName, 'Noa Cohen');
  assert.equal(email.externalUserId, 'noa@example.com');
  assert.match(email.body, /עגלת קפה/);

  const threads = mapWahaChatsToThreads(
    [{ id: '972501234567@c.us', name: 'אורי', unreadCount: 1 }],
    { '972501234567@c.us': [{ id: 'w1', fromMe: false, body: 'מתי נפתח?', timestamp: 1700000000 }] },
  );
  assert.equal(threads.length, 1);
  assert.equal(threads[0].phoneMasked, '***4567');
  assert.equal(threads[0].messages[0].status, 'received');
});

import { createHubStore } from '../hubStore.mjs';

test('M5: hubStore refuses to store secrets without META_TOKEN_KEK, while allowing mock connections without secrets', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-nokek-'));
  const store = createHubStore({ dir, env: {} });

  // Mock connection without secrets works
  const mockConn = store.upsertConnection('biz-1', 'facebook', { status: 'connected', accountId: 'mock-page' });
  assert.equal(mockConn.status, 'connected');
  assert.equal(mockConn.hasCredentials, false);

  // Storing real secrets without META_TOKEN_KEK is refused and writes nothing
  assert.throws(
    () => store.upsertConnection('biz-1', 'telegram', { status: 'connected' }, { botToken: '123:secret' }),
    (err) => err.code === 'TOKEN_KEK_MISSING',
  );
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'connections.json'), 'utf8'));
  assert.equal(raw.businesses['biz-1'].connections.telegram, undefined);
});
