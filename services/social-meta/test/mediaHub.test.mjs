import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadMediaConfig, estimateCost, checkMediaCaps, recommendFallback } from '../media/provider.mjs';
import { createXaiProvider } from '../media/xai.mjs';
import { createOpenAiProvider } from '../media/openai.mjs';
import { createGoogleMediaProvider } from '../media/google.mjs';
import { createLocalFluxProvider } from '../media/localFlux.mjs';
import { scrubSecretsFromText } from '../connectors/common.mjs';
import { createSocialMetaService } from '../server.mjs';

const BIZ = '11111111-1111-1111-1111-111111111111';
const PIN = '2468';

test('cost estimator and caps enforce daily/monthly USD, video seconds, daily images, and manager gate', () => {
  const cfg = loadMediaConfig();
  assert.equal(cfg.defaultProvider, 'xai');

  const imgEst = estimateCost({ provider: 'xai', kind: 'image' }, cfg);
  assert.equal(imgEst.supported, true);
  assert.equal(imgEst.usd, 0.07);

  const vidEst = estimateCost({ provider: 'xai', kind: 'video', durationSec: 6 }, cfg);
  assert.equal(vidEst.usd, 0.3);

  const limits = cfg.defaults;
  // Video requires manager
  const nonMgr = checkMediaCaps({ req: { provider: 'xai', kind: 'video', durationSec: 5 }, limits, isManager: false });
  assert.equal(nonMgr.allowed, false);
  assert.equal(nonMgr.code, 'MANAGER_REQUIRED_FOR_VIDEO');

  // Video > 10s refused
  const longVid = checkMediaCaps({ req: { provider: 'xai', kind: 'video', durationSec: 12 }, limits, isManager: true });
  assert.equal(longVid.allowed, false);
  assert.equal(longVid.code, 'VIDEO_DURATION_CAP');

  // Daily USD cap ($3)
  const overDaily = checkMediaCaps({
    req: { provider: 'xai', kind: 'image' },
    limits,
    usageToday: { usd: 2.95, images: 10 },
    estimateUsd: 0.07,
  });
  assert.equal(overDaily.allowed, false);
  assert.equal(overDaily.code, 'DAILY_USD_CAP');
  assert.equal(overDaily.canFallbackLocalFlux, true);

  // Daily images cap (20)
  const overImgs = checkMediaCaps({
    req: { provider: 'xai', kind: 'image' },
    limits,
    usageToday: { usd: 1.0, images: 20 },
    estimateUsd: 0.07,
  });
  assert.equal(overImgs.allowed, false);
  assert.equal(overImgs.code, 'DAILY_IMAGES_CAP');

  // Fallback recommendations
  const fbImg = recommendFallback({ provider: 'xai', kind: 'image', reasonCode: 'DAILY_USD_CAP' });
  assert.equal(fbImg.available, true);
  assert.equal(fbImg.target, 'local_flux');
  const fbVid = recommendFallback({ provider: 'xai', kind: 'video', reasonCode: 'DAILY_USD_CAP' });
  assert.equal(fbVid.available, false);
  assert.match(fbVid.messageHe, /אין יצירת וידאו מקומית/);
});

test('provider HTTP contracts: xai video polling done/failed/expired + temp URL download, openai, google, localFlux', async () => {
  const cfg = loadMediaConfig();

  // 1. xAI video: start -> poll running -> poll done -> download temp URL
  const xaiCalls = [];
  let xaiPollState = 'running';
  const xai = createXaiProvider({
    apiKey: 'xai-secret-123',
    config: cfg,
    fetchImpl: async (url, init = {}) => {
      xaiCalls.push({ url: String(url), method: init.method || 'GET', auth: init.headers?.Authorization });
      if (String(url).endsWith('/videos/generations')) {
        return { ok: true, status: 200, json: async () => ({ request_id: 'req-vid-1' }) };
      }
      if (String(url).includes('/videos/req-vid-1')) {
        return {
          ok: true,
          status: 200,
          json: async () => (xaiPollState === 'done'
            ? { status: 'done', video: { url: 'https://temp.x.ai/vid1.mp4' } }
            : { status: xaiPollState }),
        };
      }
      if (String(url) === 'https://temp.x.ai/vid1.mp4') {
        return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('MP4DATA').buffer };
      }
      throw new Error('Unexpected URL ' + url);
    },
  });

  const started = await xai.generate({ kind: 'video', prompt: 'espresso pour', durationSec: 5, aspectRatio: '9:16' });
  assert.equal(started.providerRequestId, 'req-vid-1');
  assert.equal(xaiCalls[0].auth, 'Bearer xai-secret-123');

  const p1 = await xai.poll({ providerRequestId: 'req-vid-1', params: { durationSec: 5 } });
  assert.equal(p1.status, 'running');

  xaiPollState = 'done';
  const p2 = await xai.poll({ providerRequestId: 'req-vid-1', params: { durationSec: 5 } });
  assert.equal(p2.status, 'done');
  assert.equal(p2.bytes.toString(), 'MP4DATA');

  xaiPollState = 'expired';
  const pExp = await xai.poll({ providerRequestId: 'req-vid-1', params: { durationSec: 5 } });
  assert.equal(pExp.status, 'expired');

  // 2. OpenAI: image OK, video refused unless enabled
  const oai = createOpenAiProvider({
    apiKey: 'sk-secret-abc',
    config: cfg,
    fetchImpl: async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer sk-secret-abc');
      return { ok: true, status: 200, json: async () => ({ data: [{ b64_json: Buffer.from('PNG').toString('base64') }] }) };
    },
  });
  await assert.rejects(() => oai.generate({ kind: 'video', prompt: 'latte' }), { code: 'VIDEO_UNSUPPORTED' });
  const oaiImg = await oai.generate({ kind: 'image', prompt: 'latte' });
  const oaiPolled = await oai.poll(oaiImg);
  assert.equal(oaiPolled.status, 'done');

  // 3. Google Veo long-running polling
  let googleDone = false;
  const gProv = createGoogleMediaProvider({
    apiKey: 'AIzaSecretKey999',
    config: cfg,
    fetchImpl: async (url, init) => {
      assert.equal(init.headers['x-goog-api-key'], 'AIzaSecretKey999');
      if (String(url).includes(':predictLongRunning')) {
        return { ok: true, status: 200, json: async () => ({ name: 'operations/veo-1' }) };
      }
      if (String(url).includes('/operations/veo-1')) {
        return {
          ok: true,
          status: 200,
          json: async () => (googleDone
            ? { done: true, response: { generateVideoResponse: { generatedSamples: [{ video: { uri: 'https://gen.google/v.mp4' } }] } } }
            : { done: false }),
        };
      }
      return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('VEO_MP4').buffer };
    },
  });
  const gStart = await gProv.generate({ kind: 'video', prompt: 'croissant', durationSec: 4 });
  assert.equal((await gProv.poll(gStart)).status, 'running');
  googleDone = true;
  const gDone = await gProv.poll(gStart);
  assert.equal(gDone.status, 'done');
  assert.equal(gDone.bytes.toString(), 'VEO_MP4');

  // 4. Local FLUX: X-iCaffeOS-MenuImport header, images only
  const flux = createLocalFluxProvider({
    config: cfg,
    fetchImpl: async (url, init) => {
      assert.equal(init.headers['X-iCaffeOS-MenuImport'], '1');
      if (init.method === 'POST' && String(url).endsWith('/image')) {
        return { ok: true, status: 200, json: async () => ({ id: 'flux-1' }) };
      }
      if (String(url).endsWith('/flux-1')) {
        return { ok: true, status: 200, json: async () => ({ status: 'done' }) };
      }
      if (String(url).endsWith('/flux-1/file')) {
        return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('FLUXPNG').buffer };
      }
      if (String(url).endsWith('/cancel')) {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      throw new Error('Unexpected flux URL ' + url);
    },
  });
  await assert.rejects(() => flux.generate({ kind: 'video', prompt: 'x' }), { code: 'VIDEO_UNSUPPORTED' });
  const flStart = await flux.generate({ kind: 'image', prompt: 'coffee' });
  const flDone = await flux.poll(flStart);
  assert.equal(flDone.status, 'done');
  assert.equal(flDone.bytes.toString(), 'FLUXPNG');
});

test('log scrubbing removes Bearer tokens and provider key prefixes', () => {
  const dirty = 'Failed auth Bearer xai-supersecret999 and sk-live1234567 and AIzaSyAbCdEfGhIj';
  const clean = scrubSecretsFromText(dirty);
  assert.ok(!clean.includes('xai-supersecret999'));
  assert.ok(!clean.includes('sk-live1234567'));
  assert.ok(!clean.includes('AIzaSyAbCdEfGhIj'));
  assert.ok(!clean.includes('Bearer xai-'));
});

test('media hub routes: generate image/video, poll asset file, cancel, cap refusal, and provider switch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-media-'));
  const svc = createSocialMetaService({
    env: { NODE_ENV: 'test', META_GRAPH_MOCK: '1' },
    dataDir: dir,
    sessionKey: 's'.repeat(40),
    verifyPin: ({ pin }) => ({ valid: pin === PIN, employeeId: 'mgr-1', name: 'דנה' }),
  });
  const login = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/session',
    headers: { 'x-icaffeos-social': '1' },
    body: { businessId: BIZ, pin: PIN },
  });
  const H = { 'x-icaffeos-social': '1', cookie: login.headers['set-cookie'].split(';')[0] };

  // Generate image with default xAI
  const gen = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/media/generate',
    headers: H,
    body: { businessId: BIZ, kind: 'image', prompt: 'קרואסון פיסטוק', aspectRatio: '1:1' },
  });
  assert.equal(gen.code, 200);
  assert.equal(gen.out.job.provider, 'xai');

  // Poll job -> done + asset created + file readable
  const poll = await svc.route({
    method: 'GET',
    pathname: `/api/social/hub/media/jobs/${gen.out.job.id}`,
    query: { businessId: BIZ },
    headers: H,
  });
  assert.equal(poll.code, 200);
  assert.equal(poll.out.job.status, 'done');
  assert.ok(poll.out.asset.id);

  const fileRes = await svc.route({
    method: 'GET',
    pathname: `/api/social/hub/media/assets/${poll.out.asset.id}/file`,
    query: { businessId: BIZ },
    headers: H,
  });
  assert.equal(fileRes.code, 200);
  assert.equal(fileRes.kind, 'bytes');

  // Start video and cancel before polling
  const vidGen = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/media/generate',
    headers: H,
    body: { businessId: BIZ, kind: 'video', prompt: 'espresso', durationSec: 5 },
  });
  assert.equal(vidGen.code, 200);
  const cancelRes = await svc.route({
    method: 'POST',
    pathname: `/api/social/hub/media/jobs/${vidGen.out.job.id}/cancel`,
    headers: H,
    body: { businessId: BIZ },
  });
  assert.equal(cancelRes.code, 200);
  assert.equal(cancelRes.out.job.status, 'cancelled');

  // Cap refusal (>10s video)
  const capRes = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/media/generate',
    headers: H,
    body: { businessId: BIZ, kind: 'video', prompt: 'too long', durationSec: 15 },
  });
  assert.equal(capRes.code, 429);
  assert.equal(capRes.out.code, 'VIDEO_DURATION_CAP');

  // Switch default provider to Google -> next generate uses google
  await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/connections/media_google/default',
    headers: H,
    body: { businessId: BIZ },
  });
  const genGoogle = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/media/generate',
    headers: H,
    body: { businessId: BIZ, kind: 'image', prompt: 'קפה' },
  });
  assert.equal(genGoogle.code, 200);
  assert.equal(genGoogle.out.job.provider, 'google');

  fs.rmSync(dir, { recursive: true, force: true });
});
