// Multi-network publishing store, mandatory manager approval gate, sendGuard enforcement,
// and idempotent scheduled worker for /api/social/hub/posts/*.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createSendGuard, contentHash } from './core/sendGuard.js';
import { validatePostTarget } from './hubPolicy.mjs';

const id = () => crypto.randomBytes(8).toString('base64url');

function httpError(status, code, message) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

export function createHubPublishStore({ dir, now = () => Date.now(), env = {}, mediaService = null, targetPublisher = null } = {}) {
  if (!dir) throw new Error('hubPublishStore dir required');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'posts.json');
  const guardFile = path.join(dir, 'send-guard.json');
  const guard = createSendGuard({
    file: guardFile,
    env: {
      ...env,
      get META_PUBLISH_KILL_SWITCH() {
        return env.META_PUBLISH_KILL_SWITCH || process.env.META_PUBLISH_KILL_SWITCH || '';
      },
    },
    now,
  });
  const xPaidTier = String(env.X_API_TIER || 'free').toLowerCase() !== 'free';

  const load = () => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { businesses: {} }; }
  };
  const save = (data) => {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const biz = (data, businessId) => {
    const bid = String(businessId || '').toLowerCase();
    if (!data.businesses[bid]) {
      data.businesses[bid] = { posts: [], publishedIdempotencyKeys: {} };
      save(data);
    }
    return data.businesses[bid];
  };

  function resolveAssets(businessId, mediaAssets = []) {
    if (!Array.isArray(mediaAssets)) return [];
    return mediaAssets.map((a) => {
      if (typeof a === 'object' && a !== null) return a;
      const found = mediaService?.listAssets(businessId)?.find((x) => x.id === a);
      return found || { id: String(a), kind: 'image' };
    });
  }

  const RETRY_BASE_MS = 60_000;
  const MAX_TARGET_ATTEMPTS = 3;

  function executeTargetPublish(b, post, target) {
    if (b.publishedIdempotencyKeys[target.idempotencyKey]) {
      const cached = b.publishedIdempotencyKeys[target.idempotencyKey];
      target.status = 'published';
      target.externalPostId = cached.externalPostId;
      target.permalink = cached.permalink;
      target.publishedAt = cached.publishedAt;
      target.errorCode = null;
      target.nextRetryAt = null;
      return cached;
    }
    target.attemptCount = (target.attemptCount || 0) + 1;
    try {
      const published = targetPublisher
        ? targetPublisher(target, post, b)
        : (() => {
            const extId = `mock_${target.network}_${id()}`;
            return { extId, permalink: `https://mock.social.local/${target.network}/${extId}` };
          })();
      const extId = published?.extId || `mock_${target.network}_${id()}`;
      const permalink = published?.permalink || `https://mock.social.local/${target.network}/${extId}`;
      target.status = 'published';
      target.externalPostId = extId;
      target.permalink = permalink;
      target.publishedAt = new Date(now()).toISOString();
      target.errorCode = null;
      target.errorMessage = null;
      target.nextRetryAt = null;
      b.publishedIdempotencyKeys[target.idempotencyKey] = {
        externalPostId: extId,
        permalink,
        publishedAt: target.publishedAt,
      };
      return b.publishedIdempotencyKeys[target.idempotencyKey];
    } catch (err) {
      const cur = now();
      target.lastErrorAt = new Date(cur).toISOString();
      target.errorMessage = err?.message || 'PUBLISH_FAILED';
      if (target.attemptCount >= MAX_TARGET_ATTEMPTS) {
        target.status = 'failed';
        target.errorCode = 'MAX_RETRIES';
        target.nextRetryAt = null;
      } else {
        const backoffMs = Math.max(RETRY_BASE_MS, RETRY_BASE_MS * (2 ** (target.attemptCount - 1)));
        target.errorCode = err?.code || 'PUBLISH_ERROR';
        target.nextRetryAt = new Date(cur + backoffMs).toISOString();
      }
      return null;
    }
  }

  function refreshPostStatus(post) {
    const statuses = post.targets.map((t) => t.status);
    if (statuses.every((s) => s === 'published')) post.status = 'published';
    else if (statuses.every((s) => s === 'cancelled')) post.status = 'cancelled';
    else if (statuses.every((s) => s === 'failed')) post.status = 'failed';
    else if (statuses.some((s) => s === 'scheduled')) post.status = 'scheduled';
    else if (statuses.some((s) => s === 'published')) post.status = 'partially_published';
  }

  return {
    guard,

    listPosts(businessId) {
      const b = biz(load(), businessId);
      return b.posts;
    },

    createPost(businessId, { body = '', link = '', targets = [], variants = {}, mediaAssets = [], scheduledAt = null, submitForApproval = true, actor = 'מנהל' } = {}) {
      if (!Array.isArray(targets) || targets.length === 0) {
        throw httpError(400, 'TARGETS_REQUIRED', 'יש לבחור לפחות רשת אחת לפרסום.');
      }
      const assets = resolveAssets(businessId, mediaAssets);
      const cleanTargets = [];
      for (const network of targets) {
        const variant = variants[network] || {};
        validatePostTarget({
          network,
          body,
          link,
          variant,
          mediaAssets: assets,
          scheduledAt,
          xPaidTier,
          now: now(),
        });
        cleanTargets.push({
          id: id(),
          network,
          variant,
          status: submitForApproval ? 'pending_approval' : 'draft',
          externalPostId: null,
          permalink: null,
          errorCode: null,
          attemptCount: 0,
          publishedAt: null,
          idempotencyKey: `pt_${crypto.randomBytes(12).toString('hex')}`,
        });
      }

      const data = load();
      const b = biz(data, businessId);
      const post = {
        id: id(),
        businessId: String(businessId).toLowerCase(),
        body: String(body || '').trim(),
        link: link ? String(link).trim() : null,
        mediaAssets: assets,
        status: submitForApproval ? 'pending_approval' : 'draft',
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        approvedBy: null,
        approvedAt: null,
        createdBy: actor,
        createdAt: new Date(now()).toISOString(),
        updatedAt: new Date(now()).toISOString(),
        targets: cleanTargets,
      };
      b.posts.unshift(post);
      save(data);
      return post;
    },

    approvePost(businessId, postId, { actor = 'מנהל', confirm = false } = {}) {
      if (confirm !== true) throw httpError(400, 'CONFIRM_REQUIRED', 'נדרש אישור מנהל מפורש.');
      const data = load();
      const b = biz(data, businessId);
      const post = b.posts.find((p) => p.id === postId);
      if (!post) throw httpError(404, 'NOT_FOUND', 'הפוסט לא נמצא.');
      if (post.status === 'cancelled' || post.status === 'published') {
        throw httpError(409, 'INVALID_STATE', 'אי אפשר לאשר פוסט בסטטוס זה.');
      }
      post.approvedBy = actor;
      post.approvedAt = new Date(now()).toISOString();
      post.status = 'approved';
      for (const t of post.targets) {
        if (t.status === 'draft' || t.status === 'pending_approval' || t.status === 'failed') {
          t.status = 'approved';
        }
      }
      post.updatedAt = post.approvedAt;
      save(data);
      return post;
    },

    publishPost(businessId, postId, { confirm = false } = {}) {
      if (confirm !== true) throw httpError(400, 'CONFIRM_REQUIRED', 'נדרש אישור מפורש לפני פרסום.');
      const bid = String(businessId).toLowerCase();
      const data = load();
      const b = biz(data, bid);
      const post = b.posts.find((p) => p.id === postId);
      if (!post) throw httpError(404, 'NOT_FOUND', 'הפוסט לא נמצא.');
      if (!post.approvedBy || !post.approvedAt) {
        throw httpError(403, 'APPROVAL_REQUIRED', 'חובה לקבל אישור מנהל לכל פוסט לפני פרסום או תזמון.');
      }

      if (post.status === 'published') return { replayed: true, post };

      const isFuture = Boolean(post.scheduledAt && Date.parse(post.scheduledAt) > now() + 30_000);
      const pendingScheduled = b.posts.filter((p) => p.status === 'scheduled').length;
      const hash = contentHash({
        targets: post.targets.map((t) => t.network),
        message: [post.body, ...post.targets.map((t) => t.variant?.captionOverride || '')].join('|'),
        link: post.link || '',
      });

      guard.beginAttempt(bid);
      guard.reserve(bid, { hash, pendingScheduled, scheduled: isFuture });

      if (isFuture) {
        post.status = 'scheduled';
        for (const t of post.targets) {
          t.status = 'scheduled';
          if (t.network === 'facebook') t.nativeScheduled = true;
        }
        post.updatedAt = new Date(now()).toISOString();
        save(data);
        return { replayed: false, post };
      }

      guard.consumeWrite(bid);
      try {
        for (const t of post.targets) {
          if (t.status === 'cancelled') continue;
          executeTargetPublish(b, post, t);
        }
        guard.recordWriteResult(bid, true);
      } catch (e) {
        guard.recordWriteResult(bid, false);
        throw e;
      }

      refreshPostStatus(post);
      post.updatedAt = new Date(now()).toISOString();
      save(data);
      return { replayed: false, post };
    },

    cancelPost(businessId, postId) {
      const bid = String(businessId).toLowerCase();
      const data = load();
      const b = biz(data, bid);
      const post = b.posts.find((p) => p.id === postId);
      if (!post) throw httpError(404, 'NOT_FOUND', 'הפוסט לא נמצא.');
      if (post.status === 'published') throw httpError(409, 'ALREADY_PUBLISHED', 'אי אפשר לבטל פוסט שכבר פורסם.');
      if (post.status === 'scheduled') {
        guard.consumeCancel(bid);
      }
      post.status = 'cancelled';
      for (const t of post.targets) {
        if (t.status !== 'published') t.status = 'cancelled';
      }
      post.updatedAt = new Date(now()).toISOString();
      save(data);
      return post;
    },

    retryPost(businessId, postId, { body, variants } = {}) {
      const data = load();
      const b = biz(data, businessId);
      const post = b.posts.find((p) => p.id === postId);
      if (!post) throw httpError(404, 'NOT_FOUND', 'הפוסט לא נמצא.');
      const textChanged = (body !== undefined && body !== post.body) || Boolean(variants);
      if (body !== undefined) post.body = String(body).trim();
      if (variants) {
        for (const t of post.targets) {
          if (variants[t.network]) t.variant = { ...t.variant, ...variants[t.network] };
        }
      }
      if (textChanged) {
        post.approvedBy = null;
        post.approvedAt = null;
        post.status = 'pending_approval';
        for (const t of post.targets) {
          if (t.status === 'failed') t.status = 'pending_approval';
        }
      } else {
        post.status = post.approvedBy ? 'approved' : 'pending_approval';
        for (const t of post.targets) {
          if (t.status === 'failed') t.status = post.status;
        }
      }
      post.updatedAt = new Date(now()).toISOString();
      save(data);
      return post;
    },

    tickScheduler() {
      const data = load();
      const cur = now();
      let fired = 0;
      let changed = false;
      for (const [, b] of Object.entries(data.businesses || {})) {
        for (const post of b.posts || []) {
          if (post.status !== 'scheduled' || !post.approvedBy || !post.scheduledAt) continue;
          if (Date.parse(post.scheduledAt) > cur) continue;
          for (const t of post.targets) {
            if (t.status !== 'scheduled') continue;
            if (t.nextRetryAt && Date.parse(t.nextRetryAt) > cur) continue;
            if (t.attemptCount >= MAX_TARGET_ATTEMPTS) {
              t.status = 'failed';
              t.errorCode = 'MAX_RETRIES';
              t.nextRetryAt = null;
              changed = true;
              continue;
            }
            try {
              const res = executeTargetPublish(b, post, t);
              if (res) fired += 1;
              else changed = true;
            } catch (err) {
              t.attemptCount = (t.attemptCount || 0) + 1;
              t.lastErrorAt = new Date(cur).toISOString();
              t.errorMessage = err?.message || 'PUBLISH_FAILED';
              if (t.attemptCount >= MAX_TARGET_ATTEMPTS) {
                t.status = 'failed';
                t.errorCode = 'MAX_RETRIES';
                t.nextRetryAt = null;
              } else {
                const backoffMs = Math.max(RETRY_BASE_MS, RETRY_BASE_MS * (2 ** (t.attemptCount - 1)));
                t.errorCode = err?.code || 'PUBLISH_ERROR';
                t.nextRetryAt = new Date(cur + backoffMs).toISOString();
              }
              changed = true;
            }
          }
          refreshPostStatus(post);
          post.updatedAt = new Date(cur).toISOString();
        }
      }
      if (fired > 0 || changed) save(data);
      return { fired };
    },

    handler() {
      const json = (code, obj) => ({ code, kind: 'json', out: obj, headers: {} });
      return async ({ method, sub, body = {}, businessId, actor = 'מנהל' }) => {
        const ok = (extra) => json(200, { ok: true, mode: 'mock', guard: guard.status(businessId), ...extra });
        try {
          if (method === 'GET' && (sub === '/' || sub === '')) {
            return ok({ posts: this.listPosts(businessId) });
          }
          if (method === 'POST' && (sub === '/' || sub === '')) {
            return ok({ post: this.createPost(businessId, { ...body, actor }) });
          }
          let m;
          if (method === 'POST' && (m = sub.match(/^\/([A-Za-z0-9_-]{1,80})\/approve$/))) {
            return ok({ post: this.approvePost(businessId, m[1], { actor, confirm: body.confirm }) });
          }
          if (method === 'POST' && (m = sub.match(/^\/([A-Za-z0-9_-]{1,80})\/publish$/))) {
            return ok(this.publishPost(businessId, m[1], { confirm: body.confirm }));
          }
          if (method === 'POST' && (m = sub.match(/^\/([A-Za-z0-9_-]{1,80})\/cancel$/))) {
            return ok({ post: this.cancelPost(businessId, m[1]) });
          }
          if (method === 'POST' && (m = sub.match(/^\/([A-Za-z0-9_-]{1,80})\/retry$/))) {
            return ok({ post: this.retryPost(businessId, m[1], body) });
          }
          return json(404, { ok: false, error: 'Not found' });
        } catch (e) {
          if (e?.code) return json(e.status || 400, { ok: false, code: e.code, error: e.message });
          return json(500, { ok: false, error: 'Internal error' });
        }
      };
    },
  };
}
