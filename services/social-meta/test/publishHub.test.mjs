import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSocialMetaService } from '../server.mjs';
import { createHubPublishStore } from '../hubPublishStore.mjs';

const BIZ = '11111111-1111-1111-1111-111111111111';
const PIN = '2468';

test('publish hub: per-network validation, mandatory approval gate, sendGuard, and scheduler idempotency across restart', async () => {
  let clock = 1_700_000_000_000;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-pub-'));
  const svc = createSocialMetaService({
    env: { NODE_ENV: 'test', META_GRAPH_MOCK: '1' },
    dataDir: dir,
    now: () => clock,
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

  // 1. Facebook groups blocked
  const grp = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/posts',
    headers: H,
    body: { businessId: BIZ, body: 'פוסט', link: 'https://facebook.com/groups/123', targets: ['facebook'] },
  });
  assert.equal(grp.code, 400);
  assert.equal(grp.out.code, 'GROUP_POST_BLOCKED');

  // 2. TikTok requires video + creatorInfo + consent + privacyLevel
  const badTt = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/posts',
    headers: H,
    body: {
      businessId: BIZ,
      body: 'סרטון',
      targets: ['tiktok'],
      mediaAssets: [{ id: 'v1', kind: 'video' }],
      variants: { tiktok: { privacyLevel: 'SELF_ONLY' } },
    },
  });
  assert.equal(badTt.code, 400);
  assert.equal(badTt.out.code, 'TIKTOK_CONSENT_REQUIRED');

  // 3. Create valid multi-network post (FB + IG + TikTok) -> starts pending_approval
  const created = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/posts',
    headers: H,
    body: {
      businessId: BIZ,
      body: 'קרואסון פיסטוק חדש בעגלה! #קפה',
      targets: ['facebook', 'instagram', 'tiktok'],
      mediaAssets: [{ id: 'v1', kind: 'video', url: '/v.mp4' }],
      variants: {
        tiktok: { privacyLevel: 'SELF_ONLY', tiktokCreatorInfoAck: true, tiktokConsentAccepted: true },
      },
    },
  });
  assert.equal(created.code, 200);
  const postId = created.out.post.id;
  assert.equal(created.out.post.status, 'pending_approval');

  // 4. Server refuses publish without approvedBy
  const unapproved = await svc.route({
    method: 'POST',
    pathname: `/api/social/hub/posts/${postId}/publish`,
    headers: H,
    body: { businessId: BIZ, confirm: true },
  });
  assert.equal(unapproved.code, 403);
  assert.equal(unapproved.out.code, 'APPROVAL_REQUIRED');

  // 5. Manager approves -> publishes to all 3 networks
  const app = await svc.route({
    method: 'POST',
    pathname: `/api/social/hub/posts/${postId}/approve`,
    headers: H,
    body: { businessId: BIZ, confirm: true },
  });
  assert.equal(app.code, 200);
  assert.equal(app.out.post.approvedBy, 'דנה');

  const pub = await svc.route({
    method: 'POST',
    pathname: `/api/social/hub/posts/${postId}/publish`,
    headers: H,
    body: { businessId: BIZ, confirm: true },
  });
  assert.equal(pub.code, 200);
  assert.equal(pub.out.post.status, 'published');
  assert.equal(pub.out.post.targets.length, 3);
  assert.ok(pub.out.post.targets.every((t) => t.status === 'published' && t.permalink));

  // 6. Second post within 60s hits sendGuard PUBLISH_MIN_INTERVAL
  const p2 = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/posts',
    headers: H,
    body: { businessId: BIZ, body: 'פוסט נוסף לגמרי', targets: ['facebook'] },
  });
  await svc.route({ method: 'POST', pathname: `/api/social/hub/posts/${p2.out.post.id}/approve`, headers: H, body: { businessId: BIZ, confirm: true } });
  const tooSoon = await svc.route({ method: 'POST', pathname: `/api/social/hub/posts/${p2.out.post.id}/publish`, headers: H, body: { businessId: BIZ, confirm: true } });
  assert.equal(tooSoon.code, 429);
  assert.equal(tooSoon.out.code, 'PUBLISH_MIN_INTERVAL');

  // 7. Scheduled post idempotency across gateway restart
  clock += 120_000;
  const schedAt = new Date(clock + 15 * 60_000).toISOString();
  const pSched = await svc.route({
    method: 'POST',
    pathname: '/api/social/hub/posts',
    headers: H,
    body: { businessId: BIZ, body: 'פוסט מתוזמן לבדיקה', targets: ['facebook', 'instagram'], mediaAssets: [{ id: 'img1', kind: 'image' }], scheduledAt: schedAt },
  });
  assert.equal(pSched.code, 200);
  await svc.route({ method: 'POST', pathname: `/api/social/hub/posts/${pSched.out.post.id}/approve`, headers: H, body: { businessId: BIZ, confirm: true } });
  const schedRes = await svc.route({ method: 'POST', pathname: `/api/social/hub/posts/${pSched.out.post.id}/publish`, headers: H, body: { businessId: BIZ, confirm: true } });
  assert.equal(schedRes.code, 200);
  assert.equal(schedRes.out.post.status, 'scheduled');

  // Simulate gateway restart at scheduled time
  clock += 16 * 60_000;
  const restartedStore = createHubPublishStore({ dir: path.join(dir, 'publish'), now: () => clock });
  const tick1 = restartedStore.tickScheduler();
  assert.equal(tick1.fired, 2);

  // Second tick / restart does NOT double-publish
  const tick2 = restartedStore.tickScheduler();
  assert.equal(tick2.fired, 0);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('M4: tickScheduler per-target catch, attemptCount, >=60s backoff, MAX_RETRIES after 3 attempts, and idempotency', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const baseTime = 1_700_000_000_000;
  t.mock.timers.setTime(baseTime);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-pub-retry-'));
  let igCalls = 0;
  let fbCalls = 0;
  const store = createHubPublishStore({
    dir,
    now: () => Date.now(),
    targetPublisher: (target) => {
      if (target.network === 'facebook') {
        fbCalls += 1;
        return { extId: `fb_${fbCalls}`, permalink: `https://mock.social.local/fb/${fbCalls}` };
      }
      igCalls += 1;
      const err = new Error('IG_TRANSIENT_ERROR');
      err.code = 'IG_TEMP';
      throw err;
    },
  });

  const post0 = store.createPost(BIZ, {
    body: 'פוסט מתוזמן לבדיקת retry',
    targets: ['facebook', 'instagram'],
    mediaAssets: [{ id: 'img1', kind: 'image', url: '/img1.jpg' }],
    scheduledAt: new Date(baseTime + 15 * 60_000).toISOString(),
    submitForApproval: true,
    actor: 'מנהל',
  });
  store.approvePost(BIZ, post0.id, { actor: 'מנהל', confirm: true });
  store.publishPost(BIZ, post0.id, { confirm: true });

  // Advance past scheduledAt -> attempt 1: FB succeeds, IG fails with >=60s backoff
  t.mock.timers.tick(16 * 60_000);
  const r1 = store.tickScheduler();
  assert.equal(r1.fired, 1); // FB published
  let post = store.listPosts(BIZ)[0];
  let fb = post.targets.find((x) => x.network === 'facebook');
  let ig = post.targets.find((x) => x.network === 'instagram');
  assert.equal(fb.status, 'published');
  assert.equal(fb.attemptCount, 1);
  assert.equal(ig.status, 'scheduled');
  assert.equal(ig.attemptCount, 1);
  assert.ok(Date.parse(ig.nextRetryAt) - Date.now() >= 60_000);
  assert.equal(post.status, 'scheduled');

  // Tick 30s later -> backoff not elapsed, IG not retried yet, FB idempotent
  t.mock.timers.tick(30_000);
  store.tickScheduler();
  assert.equal(igCalls, 1);
  assert.equal(fbCalls, 1);

  // Advance another 35s (total 65s >= 60s) -> attempt 2 fails, backoff >= 60s (120s)
  t.mock.timers.tick(35_000);
  store.tickScheduler();
  assert.equal(igCalls, 2);
  post = store.listPosts(BIZ)[0];
  ig = post.targets.find((x) => x.network === 'instagram');
  assert.equal(ig.attemptCount, 2);
  assert.equal(ig.status, 'scheduled');
  assert.ok(Date.parse(ig.nextRetryAt) - Date.now() >= 60_000);

  // Advance 125s -> attempt 3 fails -> marked failed with MAX_RETRIES, post becomes partially_published
  t.mock.timers.tick(125_000);
  store.tickScheduler();
  assert.equal(igCalls, 3);
  post = store.listPosts(BIZ)[0];
  ig = post.targets.find((x) => x.network === 'instagram');
  assert.equal(ig.attemptCount, 3);
  assert.equal(ig.status, 'failed');
  assert.equal(ig.errorCode, 'MAX_RETRIES');
  assert.equal(post.status, 'partially_published');
  assert.equal(fbCalls, 1); // FB never re-executed thanks to idempotencyKey
});
