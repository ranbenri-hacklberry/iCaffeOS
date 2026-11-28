// iCaffeOS: vendored unchanged from kehi-community-meta social/meta/core/handler.js @ deb215d.
// Vendored from AbraCadabra (kehi-studio @ 01c613d, feature/meta-publishing-pro). Kehi changes are marked KEHI.
// AbraCadabra Pro: publish to a Facebook Page and its linked Instagram professional account.
// Thin Express adapter over server/metaPublishing/* (which has no app-specific imports, so the
// same core can be reused by other products).
//
// Gate order on every studio route: identity (401) -> adult profile (403 KID_FORBIDDEN) -> Pro plan (403 PRO_REQUIRED).
// Nothing is published without an explicit `confirm: true` from the composer's approval dialog.
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createGraphClient, DEFAULT_GRAPH_VERSION, GRAPH_ERROR_KINDS, MetaGraphError } from './graphClient.js';
import {
  META_PUBLISH_SCOPES,
  buildLoginUrl,
  exchangeCode,
  exchangeLongLived,
  getGrantedScopes,
  getMe,
  listManagedPages,
  newOAuthState,
  parseSignedRequest,
  verifyPageToken,
} from './oauth.js';
import { createTokenCipher, resolveTokenKeyMaterial } from './tokenCrypto.js';
import { validatePostRequest } from './policy.js';
import { MediaError, prepareImageForPublishing } from './media.js';
import { createLocalMediaHost } from './mediaHost.js';
import { createMetaStore } from './store.js';
import { cancelFacebookScheduled, errorSummary, executePost, getInstagramQuota, nextAttemptFor } from './publisher.js';
import { createMockGraph } from './mockGraph.js';
import { GuardError, contentHash, createCancelGraph, createGuardedGraph, createSendGuard } from './sendGuard.js';

export const META_CONNECTOR_ID = 'meta_publishing';
export const META_PRO_REQUIRED_MESSAGE = 'פרסום לפייסבוק ולאינסטגרם זמין למנויי Pro בלבד. שדרגו ל-Pro כדי לחבר דף עסקי.';

export function readMetaConfig(env = process.env) {
  const production = String(env.NODE_ENV || '').toLowerCase() === 'production';
  const mock = !production && String(env.META_GRAPH_MOCK || '') === '1';
  const appId = mock ? 'mock-app-id' : String(env.META_APP_ID || '').trim();
  const appSecret = mock ? 'mock-app-secret' : String(env.META_APP_SECRET || '').trim();
  const missing = [];
  if (!mock) {
    if (!appId) missing.push('META_APP_ID');
    if (!appSecret) missing.push('META_APP_SECRET');
  }
  const key = resolveTokenKeyMaterial(env);
  if (!key && !mock) missing.push('META_TOKEN_KEK');
  const extra = String(env.META_EXTRA_SCOPES || '').split(/[\s,]+/).filter((s) => /^[a-z_]+$/.test(s));
  return {
    mock,
    production,
    appId,
    appSecret,
    configId: mock ? '' : String(env.META_LOGIN_CONFIG_ID || '').trim(),
    version: String(env.META_GRAPH_VERSION || DEFAULT_GRAPH_VERSION).trim(),
    redirectUri: String(env.META_REDIRECT_URI || '').trim(),
    mediaBaseUrl: String(env.META_MEDIA_PUBLIC_BASE_URL || '').trim(),
    scopes: [...new Set([...META_PUBLISH_SCOPES, ...extra])],
    keyMaterial: key?.material || '',
    keySource: key?.source || (mock ? 'ephemeral_dev_key' : ''),
    configured: missing.length === 0,
    missing,
  };
}

function httpError(status, code, message, extra = {}) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  Object.assign(e, extra);
  return e;
}

function sendError(res, err) {
  const status = err?.status || (err instanceof MetaGraphError ? 502 : 400);
  const body = { ok: false, code: err?.code || (err instanceof MetaGraphError ? `META_${String(err.kind).toUpperCase()}` : 'ERROR'), error: err?.message || 'Request failed' };
  if (err?.field) body.field = err.field;
  if (err instanceof MetaGraphError) body.meta = err.toJSON();
  return res.status(status).json(body);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function renderMetaPopup({ ok, title, text, brand = 'AbraCadabra' }) {
  const payload = JSON.stringify({ type: 'kehi-connector-updated', provider: 'meta', ok: Boolean(ok) });
  return `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"/><title>${esc(brand)} · פייסבוק ואינסטגרם</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#faf8f5;color:#1f2430;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#fff;border:1px solid #e7e1d6;border-radius:16px;padding:24px 28px;max-width:380px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.06)}
.ok{color:#059669;font-weight:700;font-size:18px}.err{color:#dc2626;font-weight:700;font-size:18px}p{font-size:14px;color:#57534e;line-height:1.5}
button{margin-top:12px;background:#ea580c;color:#fff;border:none;border-radius:10px;padding:10px 18px;font-weight:600;cursor:pointer}</style></head>
<body><div class="card"><div class="${ok ? 'ok' : 'err'}">${esc(title)}</div><p>${esc(text)}</p><button onclick="window.close()">סגירת החלון</button></div>
<script>try{if(window.opener){window.opener.postMessage(${payload},window.location.origin)}}catch(e){}setTimeout(function(){try{window.close()}catch(e){}},1500)</script></body></html>`;
}

function publicPost(p) {
  if (!p) return null;
  const results = {};
  for (const [k, v] of Object.entries(p.results || {})) {
    const { rawError, ...rest } = v || {};
    results[k] = rest;
  }
  return {
    id: p.id,
    targets: p.targets,
    message: p.message,
    link: p.link,
    media: p.media ? { id: p.media.id, url: p.media.url, width: p.media.width, height: p.media.height } : null,
    altText: p.altText,
    facebookFormat: p.facebookFormat || 'auto',
    utm: p.utm !== false,
    igIncludeLink: p.igIncludeLink !== false,
    source: p.source || 'studio',
    idempotencyKey: p.idempotencyKey || null,
    scheduledAt: p.scheduledAt,
    createdAt: p.createdAt,
    approvedAt: p.approvedAt,
    approvedVia: p.approvedVia || 'studio_dialog',
    results,
  };
}

function stripRaw(results) {
  const out = {};
  for (const [k, v] of Object.entries(results || {})) {
    const { rawError, ...rest } = v || {};
    out[k] = rest;
  }
  return out;
}

/**
 * Factory (dependency-injected so tests run with a mocked Graph API and fake plans).
 * deps: resolveProfileId(req) -> id|null, getProfile(id) -> profile, getPlan(id) -> {isPro},
 *       resolveBaseUrl(req) -> 'https://…', env, dataDir, fetchImpl, converter, now, sleep, mediaHost, guard
 *
 * Returns Express handlers AND `service`: the same operations as plain functions keyed by profile id.
 * The studio routes and the MCP tools both call `service`, so both go through one send guard.
 */
export function createMetaPublishingHandlers(deps = {}) {
  const env = deps.env || process.env;
  const config = readMetaConfig(env);
  const now = deps.now || (() => Date.now());
  const sleep = deps.sleep;
  const dataDir = deps.dataDir || path.resolve(process.cwd(), 'data', 'meta-social');
  const mock = config.mock ? deps.mockGraph || createMockGraph({ appSecret: config.appSecret }) : null;
  const fetchImpl = deps.fetchImpl || (mock ? mock.fetchImpl : globalThis.fetch);
  const keyMaterial = config.keyMaterial || (config.mock ? crypto.randomBytes(32).toString('hex') : '');
  const cipher = keyMaterial ? createTokenCipher(keyMaterial) : null;
  const store = cipher ? deps.store || createMetaStore({ dir: dataDir, cipher, now }) : null;
  const guard = deps.guard || createSendGuard({ file: path.join(dataDir, 'guard.json'), env, now });
  const resolveBaseUrl = deps.resolveBaseUrl || (() => '');
  const mediaHost =
    deps.mediaHost ||
    createLocalMediaHost({ dir: path.join(dataDir, 'media'), publicBaseUrl: () => config.mediaBaseUrl || resolveBaseUrl(null), now });
  const converterPromise = deps.converter !== undefined ? Promise.resolve(deps.converter) : import('./media.js').then((m) => m.getDefaultConverter());
  const isKid = deps.isKid || ((p) => Boolean(p && (p.role === 'kid' || p.safetyTier === 'kid')));
  const rawGraph = () => createGraphClient({ appId: config.appId, appSecret: config.appSecret, version: config.version, fetchImpl });
  /** Every profile-scoped Graph client is guarded: writes pass the send guard first. */
  const graphFor = (pid) => createGuardedGraph(rawGraph(), guard, pid);
  const states = new Map();
  const STATE_TTL = 10 * 60 * 1000;

  // ------------------------------------------------------------------ gates
  function profileCtx(pid) {
    if (!pid) throw httpError(401, 'AUTH_REQUIRED', 'Authentication required');
    const profile = deps.getProfile(pid) || { id: pid };
    if (isKid(profile)) throw httpError(403, 'KID_FORBIDDEN', 'הקונקטור זמין רק לפרופילים של מבוגרים.');
    const plan = deps.getPlan(profile.id) || { isPro: false };
    return { profile, plan, pid: profile.id };
  }
  function proCtxFor(pid) {
    const c = profileCtx(pid);
    if (!c.plan.isPro) throw httpError(403, 'PRO_REQUIRED', META_PRO_REQUIRED_MESSAGE, { plan: c.plan });
    if (!config.configured || !store) throw httpError(503, 'META_NOT_CONFIGURED', `חיבור Meta עוד לא הוגדר בשרת (חסר: ${config.missing.join(', ')}).`);
    return c;
  }
  function requireMcpAllowed(pid, source) {
    if (source === 'mcp' && !guard.isMcpEnabled(pid)) {
      throw httpError(403, 'MCP_PUBLISHING_DISABLED', 'פעולות כתיבה דרך MCP כבויות. הבעלים מפעיל אותן בסטודיו (פייסבוק ואינסטגרם → "לאפשר ל-AI חיצוני").');
    }
  }
  const redirectUriFor = (req) => config.redirectUri || `${String(resolveBaseUrl(req) || '').replace(/\/+$/, '')}/api/social/meta/callback`;

  function handleRawError(pid, results) {
    for (const r of Object.values(results || {})) {
      if (r?.rawError?.kind === GRAPH_ERROR_KINDS.AUTH) store.markReauth(pid, errorSummary(r.rawError));
    }
  }
  function markReauthIfAuth(pid, err) {
    if (err instanceof MetaGraphError && err.kind === GRAPH_ERROR_KINDS.AUTH) {
      try { store.markReauth(pid, errorSummary(err)); } catch { /* ignore */ }
    }
  }
  const pendingScheduledCount = (pid) =>
    store.listPosts(pid, { limit: 1000 }).filter((p) => Object.values(p.results || {}).some((r) => r.status === 'scheduled')).length;

  // ------------------------------------------------------------------ service (shared by HTTP + MCP)
  const service = {
    status(pid) {
      const { plan } = profileCtx(pid);
      const locked = !plan.isPro;
      const conn = store && !locked ? store.toPublicConnection(store.getConnectionRaw(pid)) : null;
      return {
        id: META_CONNECTOR_ID,
        requiresPro: true,
        locked,
        isPro: Boolean(plan.isPro),
        message: locked ? META_PRO_REQUIRED_MESSAGE : '',
        configured: config.configured,
        missing: locked ? [] : config.missing,
        mode: config.mock ? 'mock' : 'live',
        graphVersion: config.version,
        scopes: config.scopes,
        mediaHostPublic: config.mock ? true : mediaHost.isPublic(),
        connection: conn,
        limits: { igDailySoftLimit: 90, fbScheduleMinMinutes: 11, scheduleMaxDays: 30, igCaptionMax: 2200 },
        guard: locked ? null : guard.status(pid),
      };
    },

    listPages(pid) {
      proCtxFor(pid);
      const c = store.toPublicConnection(store.getConnectionRaw(pid));
      return { status: c?.status || 'not_connected', selectedPageId: c?.selectedPage?.id || null, pages: c?.pages || [] };
    },

    async selectPage(pid, pageId, { source = 'studio' } = {}) {
      proCtxFor(pid);
      requireMcpAllowed(pid, source);
      const raw = store.getConnectionRaw(pid);
      const page = raw?.pages?.find((p) => p.id === String(pageId || ''));
      if (!page) throw httpError(404, 'PAGE_NOT_FOUND', 'הדף לא נמצא בחיבור. התחברו מחדש.');
      if (!page.canPublish) throw httpError(403, 'PAGE_TASK_MISSING', 'אין לכם הרשאת יצירת תוכן (CREATE_CONTENT) בדף הזה.');
      try {
        const check = await verifyPageToken(rawGraph(), page.id, store.getPageToken(pid, page.id));
        const igId = check.instagram_business_account?.id ? String(check.instagram_business_account.id) : '';
        const igName = check.instagram_business_account?.username || '';
        store.updateConnection(pid, { pages: raw.pages.map((p) => (p.id === page.id ? { ...p, igUserId: igId, igUsername: igName } : p)) });
      } catch (err) {
        markReauthIfAuth(pid, err);
        throw err;
      }
      store.selectPage(pid, page.id);
      store.audit(pid, 'page_selected', { pageId: page.id, source });
      return store.toPublicConnection(store.getConnectionRaw(pid));
    },

    async check(pid) {
      proCtxFor(pid);
      const creds = store.getPublishingCredentials(pid);
      if (!creds) throw httpError(409, 'NOT_CONNECTED', 'אין דף מחובר.');
      try {
        const g = rawGraph();
        await verifyPageToken(g, creds.pageId, creds.pageToken);
        let quota = null;
        if (creds.igUserId) quota = await getInstagramQuota(g, { igUserId: creds.igUserId, pageToken: creds.pageToken });
        store.updateConnection(pid, { lastCheckedAt: new Date(now()).toISOString(), lastError: null, quota });
      } catch (err) {
        markReauthIfAuth(pid, err);
        throw err;
      }
      return store.toPublicConnection(store.getConnectionRaw(pid));
    },

    disconnect(pid, { source = 'studio' } = {}) {
      profileCtx(pid);
      if (!store) return { removed: false };
      requireMcpAllowed(pid, source);
      const removed = store.deleteConnection(pid);
      store.audit(pid, 'disconnected', { source });
      return { removed };
    },

    async upload(pid, buffer, { crop = 'auto', source = 'studio' } = {}) {
      proCtxFor(pid);
      requireMcpAllowed(pid, source);
      if (!buffer || !buffer.length) throw httpError(400, 'EMPTY_IMAGE', 'לא התקבלה תמונה.');
      guard.consumeUpload(pid);
      let prepared;
      try {
        prepared = await prepareImageForPublishing(buffer, await converterPromise, { crop });
      } catch (e) {
        if (e instanceof MediaError) e.status = e.code === 'CONVERTER_UNAVAILABLE' ? 503 : 400;
        throw e;
      }
      const rec = mediaHost.put(prepared.buffer, { profileId: pid, source: 'owner_upload', width: prepared.width, height: prepared.height, sha256: prepared.sha256, crop, instagramCompatible: prepared.instagramCompatible });
      store.audit(pid, 'media_uploaded', { mediaId: rec.id, bytes: prepared.bytes, converted: prepared.converted, cropped: prepared.cropped, crop, source });
      return {
        media: { id: rec.id, url: rec.url, previewUrl: `/api/social/meta/media/${rec.id}.jpg`, width: prepared.width, height: prepared.height, bytes: prepared.bytes, converted: prepared.converted, cropped: prepared.cropped, crop, instagramCompatible: prepared.instagramCompatible, expiresAt: rec.expiresAt },
        publicReachable: config.mock ? true : mediaHost.isPublic(),
      };
    },

    listMedia(pid) {
      proCtxFor(pid);
      return (mediaHost.list?.(pid) || []).map((m) => ({ id: m.id, url: m.url, width: m.width, height: m.height, bytes: m.bytes, crop: m.crop, instagramCompatible: m.instagramCompatible, createdAt: m.createdAt, expiresAt: m.expiresAt }));
    },

    listPosts(pid, { status = 'all', limit = 50 } = {}) {
      // KEHI: a user whose plan lapsed can still see their own scheduled posts, so they can cancel them.
      if (status === 'scheduled') profileCtx(pid); else proCtxFor(pid);
      const all = store.listPosts(pid, { limit: 1000 }).map(publicPost);
      const filtered = status === 'all' ? all : all.filter((p) => Object.values(p.results || {}).some((r) => r.status === status));
      return filtered.slice(0, Math.max(1, Math.min(200, Number(limit) || 50)));
    },

    getPost(pid, postId) {
      proCtxFor(pid);
      const post = store.getPost(String(postId || ''));
      if (!post || post.profileId !== pid) throw httpError(404, 'POST_NOT_FOUND', 'הפוסט לא נמצא.');
      return publicPost(post);
    },

    /**
     * Publish or schedule. Order matters: the attempt is counted FIRST (so blocked, invalid and
     * looping calls all count toward the breaker), then gates, idempotency, validation, reserve.
     */
    async publish(pid, input = {}, { source = 'studio', actor = '' } = {}) {
      proCtxFor(pid);
      guard.beginAttempt(pid);
      let v;
      let creds;
      let raw;
      const idempotencyKey = String(input.idempotencyKey || '').slice(0, 128);
      try {
        requireMcpAllowed(pid, source);
        if (input.confirm !== true) throw httpError(400, 'CONFIRM_REQUIRED', 'נדרש אישור מפורש לפני פרסום.');
        if (source === 'mcp' && !idempotencyKey) throw httpError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'idempotency_key is required for MCP publishing');
        const replay = guard.lookupIdempotency(pid, idempotencyKey);
        if (replay) {
          const prev = store.getPost(replay);
          if (prev && prev.profileId === pid) return { ok: true, replayed: true, post: publicPost(prev) };
        }
        creds = store.getPublishingCredentials(pid);
        raw = store.getConnectionRaw(pid);
        if (raw?.status === 'reauth_required') throw httpError(409, 'REAUTH_REQUIRED', 'החיבור לפייסבוק פג או בוטל. התחברו מחדש.');
        if (!creds) throw httpError(409, 'NOT_CONNECTED', 'קודם מחברים דף פייסבוק ובוחרים אותו.');
        v = validatePostRequest(input, {
          now: now(),
          resolveMedia: (id) => {
            const m = mediaHost.get(id);
            return m && m.profileId === pid ? m : null;
          },
        });
        if (v.targets.includes('instagram') && !creds.igUserId) throw httpError(409, 'IG_NOT_LINKED', 'לדף הזה לא מקושר חשבון אינסטגרם מקצועי.');
        if (v.media && !config.mock && !mediaHost.isPublic()) {
          throw httpError(503, 'MEDIA_HOST_NOT_PUBLIC', 'Meta צריכה למשוך את התמונה מכתובת HTTPS ציבורית. בשרת הזה אין עדיין כתובת כזו.');
        }
        const hash = contentHash({ targets: v.targets, message: v.message, link: v.link, mediaSha: v.media?.sha256 || v.media?.id || '', facebookFormat: v.facebookFormat });
        guard.reserve(pid, { hash, scheduled: Boolean(v.scheduledAt), pendingScheduled: pendingScheduledCount(pid) });
      } catch (e) {
        if (!(e instanceof GuardError)) guard.noteRejected(pid);
        store?.audit(pid, 'publish_blocked', { source, code: e.code || 'ERROR' });
        throw e;
      }

      const post = store.createPost({
        profileId: pid,
        source,
        idempotencyKey: idempotencyKey || null,
        targets: v.targets,
        message: v.message,
        link: v.link,
        utm: v.utm,
        igIncludeLink: v.igIncludeLink,
        facebookFormat: v.facebookFormat,
        media: v.media ? { id: v.media.id, url: v.media.url, width: v.media.width, height: v.media.height } : null,
        altText: v.altText,
        scheduledAt: v.scheduledAt ? v.scheduledAt.toISOString() : null,
        approvedBy: String(actor || pid),
        approvedVia: source === 'mcp' ? 'mcp_confirm_flag' : 'studio_dialog',
        approvedAt: new Date(now()).toISOString(),
        results: {},
      });
      guard.rememberIdempotency(pid, idempotencyKey, post.id);
      store.audit(pid, 'post_approved', { postId: post.id, targets: v.targets, scheduledAt: post.scheduledAt, source });

      const g = graphFor(pid);
      const results = {};
      if (v.targets.includes('facebook')) Object.assign(results, await executePost(g, creds, post, { only: 'facebook', sleep }));
      if (v.targets.includes('instagram')) {
        if (post.scheduledAt) {
          results.instagram = { status: 'scheduled', attempts: 0, queue: 'local' };
        } else {
          Object.assign(results, await executePost(g, creds, post, { only: 'instagram', sleep }));
        }
      }
      if (post.scheduledAt && v.media) mediaHost.extend?.(v.media.id, Date.parse(post.scheduledAt) + 24 * 60 * 60 * 1000);
      handleRawError(pid, results);
      if (results.instagram?.status === 'published' && creds.igUserId) {
        store.updateConnection(pid, { quota: { ...(raw?.quota || {}), used: (results.instagram.quotaUsedBefore || 0) + 1, checkedAt: new Date(now()).toISOString() } });
      }
      const saved = store.updatePost(post.id, { results: stripRaw(results) });
      for (const [t, r] of Object.entries(results)) store.audit(pid, `post_${r.status}`, { postId: post.id, target: t, metaId: r.postId || r.mediaId || '', error: r.error, source });
      const anyFailed = Object.values(results).some((r) => r.status === 'failed');
      return { ok: !anyFailed, partial: anyFailed, post: publicPost(saved) };
    },

    async cancel(pid, postId, { source = 'studio' } = {}) {
      // KEHI: allowed while plan-locked, breaker open or kill switch on; own cap; can never publish.
      profileCtx(pid);
      if (!store) throw httpError(503, 'META_NOT_CONFIGURED', 'חיבור Meta לא הוגדר בשרת.');
      guard.consumeCancel(pid); // every cancel request counts, before any lookup
      requireMcpAllowed(pid, source);
      const post = store.getPost(String(postId || ''));
      if (!post || post.profileId !== pid) throw httpError(404, 'POST_NOT_FOUND', 'הפוסט לא נמצא.');
      const results = { ...(post.results || {}) };
      if (results.instagram?.status === 'scheduled') results.instagram = { ...results.instagram, status: 'cancelled' };
      if (results.facebook?.status === 'scheduled' && results.facebook.postId) {
        const creds = store.getPublishingCredentials(pid);
        if (creds) await cancelFacebookScheduled(createCancelGraph(rawGraph()), { postId: results.facebook.postId, pageToken: creds.pageToken });
        results.facebook = { ...results.facebook, status: 'cancelled' };
      }
      const saved = store.updatePost(post.id, { results });
      store.audit(pid, 'post_cancelled', { postId: post.id, source });
      return publicPost(saved);
    },

    /** Studio session only (never exposed as an MCP tool). */
    setMcpAccess(pid, enabled) {
      proCtxFor(pid);
      guard.setMcpEnabled(pid, enabled);
      store.audit(pid, enabled ? 'mcp_publishing_enabled' : 'mcp_publishing_disabled', {});
      return guard.status(pid);
    },
  };

  // ------------------------------------------------------------------ express adapters
  const pidOf = (req) => deps.resolveProfileId(req);
  // Sync service calls answer synchronously; async ones return a promise.
  const wrap = (fn) => (req, res) => {
    let out;
    try {
      out = fn(req);
    } catch (err) {
      return sendError(res, err);
    }
    if (out && typeof out.then === 'function') return out.then((v) => res.json({ ok: true, ...v }), (err) => sendError(res, err));
    return res.json({ ok: true, ...out });
  };

  const status = wrap((req) => ({ connector: service.status(pidOf(req)) }));

  function start(req, res) {
    try {
      const { pid } = proCtxFor(pidOf(req));
      for (const [k, v] of states) if (now() - v.createdAt > STATE_TTL) states.delete(k);
      const state = newOAuthState();
      const redirectUri = redirectUriFor(req);
      states.set(state, { profileId: pid, redirectUri, createdAt: now() });
      const url = config.mock
        ? `/api/social/meta/callback?code=mock-code&state=${encodeURIComponent(state)}` // mock: same-origin, no Meta
        : buildLoginUrl({ appId: config.appId, redirectUri, state, configId: config.configId, scopes: config.scopes, version: config.version });
      if (req.query?.mode === 'json') return res.json({ ok: true, url, mock: config.mock });
      return res.redirect(url);
    } catch (err) {
      return sendError(res, err);
    }
  }

  async function callback(req, res) {
    res.setHeader?.('Cache-Control', 'no-store');
    const fail = (text, code = 400) => res.status(code).send(renderMetaPopup({ brand: deps.brandName, ok: false, title: 'החיבור נכשל', text }));
    const q = req.query || {};
    if (q.error) return fail(q.error_reason === 'user_denied' ? 'ההתחברות בוטלה.' : 'פייסבוק החזיר שגיאה בהתחברות.');
    const saved = states.get(String(q.state || ''));
    states.delete(String(q.state || ''));
    if (!saved || now() - saved.createdAt > STATE_TTL) return fail('פג תוקף בקשת ההתחברות. נסו שוב.');
    if (!q.code) return fail('חסר קוד אישור.');
    try {
      const plan = deps.getPlan(saved.profileId) || {};
      if (!plan.isPro) return fail(META_PRO_REQUIRED_MESSAGE, 403);
      if (!config.configured || !store) return fail('חיבור Meta לא הוגדר בשרת.', 503);
      const g = rawGraph();
      const short = await exchangeCode(g, { appId: config.appId, appSecret: config.appSecret, code: String(q.code), redirectUri: saved.redirectUri });
      const long = await exchangeLongLived(g, { appId: config.appId, appSecret: config.appSecret, shortToken: short.accessToken });
      const me = await getMe(g, long.accessToken);
      const scopes = await getGrantedScopes(g, long.accessToken).catch(() => []);
      const missingScopes = ['pages_show_list', 'pages_manage_posts'].filter((x) => scopes.length && !scopes.includes(x));
      const pages = await listManagedPages(g, long.accessToken);
      if (!pages.length) return fail('לא נמצאו דפי פייסבוק שאתם מנהלים. צרו דף עסקי (או אשרו גישה לדף) ונסו שוב.');
      const conn = store.saveOAuthResult(saved.profileId, {
        fbUserId: me.id,
        fbUserName: me.name,
        userToken: long.accessToken,
        userTokenExpiresAt: long.expiresIn ? new Date(now() + long.expiresIn * 1000).toISOString() : null,
        scopes,
        pages,
      });
      const publishable = pages.filter((p) => p.canPublish);
      if (!conn.selectedPageId && publishable.length === 1) {
        const p = publishable[0];
        await verifyPageToken(g, p.id, p.accessToken);
        store.selectPage(saved.profileId, p.id);
      }
      store.audit(saved.profileId, 'connected', { pages: pages.length, publishable: publishable.length, mock: config.mock });
      const note = missingScopes.length ? ` חסרות הרשאות: ${missingScopes.join(', ')}.` : '';
      return res.send(renderMetaPopup({ brand: deps.brandName, ok: true, title: 'החיבור הושלם', text: `נמצאו ${pages.length} דפים.${note} ${deps.returnText || 'אפשר לחזור לסטודיו.'}` }));
    } catch (err) {
      store?.audit(saved.profileId, 'connect_failed', { error: errorSummary(err) });
      return fail(err instanceof MetaGraphError ? `Meta: ${err.message}` : 'שגיאה בהשלמת החיבור.', 502);
    }
  }

  const selectPage = wrap(async (req) => ({ connection: await service.selectPage(pidOf(req), req.body?.pageId) }));
  const check = wrap(async (req) => ({ connection: await service.check(pidOf(req)) }));
  const disconnect = wrap((req) => ({ ...service.disconnect(pidOf(req)), note: 'הטוקנים נמחקו מהשרת. להסרה מלאה אפשר גם להסיר את האפליקציה בהגדרות פייסבוק.' }));
  const uploadMedia = wrap(async (req) => service.upload(pidOf(req), Buffer.isBuffer(req.body) ? req.body : null, { crop: String(req.query?.crop || 'auto') }));
  const listPosts = wrap((req) => ({ posts: service.listPosts(pidOf(req), { status: req.query?.status || 'all', limit: req.query?.limit }) }));
  const cancelPost = wrap(async (req) => ({ post: await service.cancel(pidOf(req), req.params?.id) }));
  const mcpAccess = wrap((req) => ({ guard: service.setMcpAccess(pidOf(req), req.body?.enabled === true) }));

  async function createPost(req, res) {
    try {
      const b = req.body || {};
      const out = await service.publish(
        pidOf(req),
        { ...b, idempotencyKey: b.idempotencyKey || req.get?.('idempotency-key') || '' },
        { source: 'studio', actor: req.user?.email || '' }
      );
      return res.status(out.ok ? 200 : 207).json(out);
    } catch (err) {
      return sendError(res, err);
    }
  }

  function serveMedia(req, res) {
    const id = String(req.params?.id || '').replace(/\.jpg$/, '');
    const rec = mediaHost.get?.(id);
    if (!rec || !rec.filePath || !fs.existsSync(rec.filePath)) return res.status(404).json({ ok: false, error: 'Not found' });
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex');
    return res.send(fs.readFileSync(rec.filePath));
  }

  function signedRequestProfiles(req) {
    const data = parseSignedRequest(req.body?.signed_request, config.appSecret);
    if (!data?.user_id) throw httpError(400, 'INVALID_SIGNED_REQUEST', 'Invalid signed_request');
    return { data, profiles: store ? store.findProfilesByFbUser(String(data.user_id)) : [] };
  }

  function deauthorize(req, res) {
    try {
      const { profiles } = signedRequestProfiles(req);
      for (const pid of profiles) {
        store.deleteConnection(pid);
        store.audit(pid, 'deauthorized_by_meta', {});
      }
      return res.json({ ok: true });
    } catch (err) {
      return sendError(res, err);
    }
  }

  function dataDeletion(req, res) {
    try {
      const { profiles } = signedRequestProfiles(req);
      const code = crypto.randomBytes(9).toString('base64url');
      for (const pid of profiles) {
        store.deleteProfileData(pid);
        store.audit(pid, 'data_deleted_by_meta_request', { confirmation: code });
      }
      const base = String(resolveBaseUrl(req) || '').replace(/\/+$/, '');
      return res.json({ url: `${base}/api/social/meta/deletion-status/${code}`, confirmation_code: code });
    } catch (err) {
      return sendError(res, err);
    }
  }

  function deletionStatus(req, res) {
    return res.json({ ok: true, confirmation_code: String(req.params?.code || '').slice(0, 32), status: 'completed' });
  }

  // ------------------------------------------------------------------ Instagram local queue
  let ticking = false;
  async function runSchedulerTick() {
    if (!store || ticking) return { skipped: true };
    ticking = true;
    const summary = { published: 0, failed: 0, retried: 0, held: 0 };
    try {
      const t = now();
      for (const post of store.listDueInstagram(t)) {
        const plan = deps.getPlan(post.profileId) || {};
        const ig = post.results.instagram;
        if (guard.isHalted(post.profileId)) {
          // Kill switch / breaker: do nothing, do not count attempts. The post waits until an operator resets.
          summary.held += 1;
          continue;
        }
        if (!plan.isPro) {
          store.updatePost(post.id, (p) => ({ ...p, results: { ...p.results, instagram: { ...ig, status: 'failed', error: { kind: 'plan', message: META_PRO_REQUIRED_MESSAGE } } } }));
          summary.failed += 1;
          continue;
        }
        const creds = store.getPublishingCredentials(post.profileId);
        if (!creds || !creds.igUserId) {
          store.updatePost(post.id, (p) => ({ ...p, results: { ...p.results, instagram: { ...ig, status: 'failed', error: { kind: 'auth', message: 'אין חיבור פעיל לאינסטגרם.' } } } }));
          summary.failed += 1;
          continue;
        }
        const out = await executePost(graphFor(post.profileId), creds, post, { only: 'instagram', sleep });
        const r = out.instagram;
        const attempts = (ig.attempts || 0) + 1;
        if (r.status === 'published') {
          store.updatePost(post.id, (p) => ({ ...p, results: { ...p.results, instagram: { ...stripRaw(out).instagram, attempts, queue: 'local' } } }));
          store.audit(post.profileId, 'post_published', { postId: post.id, target: 'instagram', metaId: r.mediaId, via: 'queue' });
          summary.published += 1;
        } else {
          if (r.rawError?.kind === GRAPH_ERROR_KINDS.AUTH) store.markReauth(post.profileId, r.error);
          const next = nextAttemptFor(r.rawError, attempts, t);
          const st = next ? 'scheduled' : 'failed';
          store.updatePost(post.id, (p) => ({ ...p, results: { ...p.results, instagram: { status: st, attempts, nextAttemptAt: next, error: r.error, queue: 'local' } } }));
          store.audit(post.profileId, next ? 'post_retry_scheduled' : 'post_failed', { postId: post.id, target: 'instagram', error: r.error, nextAttemptAt: next });
          if (next) summary.retried += 1;
          else summary.failed += 1;
        }
      }
      mediaHost.purgeExpired?.();
      return summary;
    } finally {
      ticking = false;
    }
  }

  return {
    config,
    store,
    guard,
    mediaHost,
    mock,
    service,
    status,
    start,
    callback,
    selectPage,
    check,
    disconnect,
    uploadMedia,
    serveMedia,
    listPosts,
    createPost,
    cancelPost,
    mcpAccess,
    deauthorize,
    dataDeletion,
    deletionStatus,
    runSchedulerTick,
  };
}

/** Starts the Instagram queue tick (default every 60s). Returns a stop function. */
export function startMetaScheduler(handlers, { intervalMs = 60_000, logger = console } = {}) {
  const timer = setInterval(() => {
    handlers.runSchedulerTick().catch((e) => logger.warn?.('[meta-publishing] scheduler tick failed:', String(e?.message || e).slice(0, 200)));
  }, Math.max(15_000, intervalMs));
  timer.unref?.();
  return () => clearInterval(timer);
}
