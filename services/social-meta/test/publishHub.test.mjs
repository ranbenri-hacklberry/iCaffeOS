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
