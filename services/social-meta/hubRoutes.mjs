// /api/social/hub/* router for connectors, OAuth/QR/API-key flows, webhooks, unified inbox,
// cloud media generation, and multi-network publishing.
import {
  verifyMetaSignature,
  verifyWahaSignature,
  verifyTelegramSecret,
  verifyTiktokSignature,
} from './connectors/common.mjs';

const ID_RE = /^[A-Za-z0-9_:-]{1,80}$/;

function json(code, obj, headers = {}) {
  return { code, kind: 'json', out: obj, headers };
}

function html(code, body, headers = {}) {
  return { code, kind: 'html', out: body, headers };
}

function text(code, body, headers = {}) {
  return { code, kind: 'html', out: String(body), headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } };
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createHubRouter({
  registry,
  store,
  env = {},
  appOrigin = '',
  mode = 'mock',
  inboxHandler = null,
  mediaHandler = null,
  publishHandler = null,
} = {}) {
  const verifyToken = String(env.META_WEBHOOK_VERIFY_TOKEN || 'icaffeos-mock-verify');
  const metaAppSecret = String(env.META_APP_SECRET || 'mock-meta-secret');
  const wahaSecret = String(env.WAHA_WEBHOOK_SECRET || '');
  const telegramSecret = String(env.TELEGRAM_WEBHOOK_SECRET || 'mock-tg-secret');
  const tiktokSecret = String(env.TIKTOK_CLIENT_SECRET || 'mock-tt-secret');

  return {
    /** Public (signature-verified) webhooks + OAuth callback + mock consent popup */
    async handlePublic({ method, sub, query = {}, headers = {}, body = null, rawBody = '' }) {
      // Meta webhook verification challenge
      if (method === 'GET' && sub === '/webhooks/meta') {
        if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === verifyToken && query['hub.challenge']) {
          return text(200, query['hub.challenge']);
        }
        return json(403, { ok: false, code: 'VERIFY_FAILED', error: 'Invalid verify token' });
      }

      // Signed inbound webhooks
      let m;
      if (method === 'POST' && (m = sub.match(/^\/webhooks\/([a-z0-9_-]{1,40})$/))) {
        const provider = m[1];
        const raw = typeof rawBody === 'string' && rawBody.length ? rawBody : JSON.stringify(body || {});
        let verified = false;
        if (provider === 'meta') verified = verifyMetaSignature(raw, headers['x-hub-signature-256'], metaAppSecret);
        else if (provider === 'whatsapp_waha') verified = verifyWahaSignature(raw, headers['x-waha-signature'], wahaSecret);
        else if (provider === 'telegram') verified = verifyTelegramSecret(headers['x-telegram-bot-api-secret-token'], telegramSecret);
        else if (provider === 'tiktok') verified = verifyTiktokSignature(raw, headers['tiktok-signature'], tiktokSecret);
        else return json(404, { ok: false, error: 'Unknown webhook provider' });

        if (!verified) return json(401, { ok: false, code: 'BAD_SIGNATURE', error: 'Invalid webhook signature' });
        return json(200, { ok: true, provider, received: true, mode });
      }

      // Mock OAuth consent popup (development/mock only)
      if (method === 'GET' && (m = sub.match(/^\/connect\/([a-z0-9_-]{1,64})\/mock-consent$/))) {
        if (mode !== 'mock') return json(403, { ok: false, error: 'Mock consent disabled' });
        const id = m[1];
        const conn = registry.get(id);
        if (!conn) return json(404, { ok: false, error: 'Connector not found' });
        const state = String(query.state || '');
        const businessId = String(query.businessId || '');
        const cbUrl = `/api/social/hub/connect/${encodeURIComponent(id)}/callback?state=${encodeURIComponent(state)}&code=mock_auth_code&businessId=${encodeURIComponent(businessId)}`;
        const page = `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>${escapeHtml(conn.labelHe)}</title></head>
<body style="font-family:sans-serif;padding:24px;background:#faf8f5;color:#1c1917">
<h2>חיבור הדמיה — ${escapeHtml(conn.labelHe)}</h2>
<p>מצב פיתוח (Mock): לא נשלחים נתונים לספק חיצוני.</p>
<a id="approve" href="${escapeHtml(cbUrl)}" style="display:inline-block;padding:12px 20px;background:#f97316;color:#fff;border-radius:10px;text-decoration:none;font-weight:bold">אשר חיבור הדמיה</a>
<script>setTimeout(function(){ window.location.href = ${JSON.stringify(cbUrl)}; }, 50);</script>
</body></html>`;
        return html(200, page);
      }

      // OAuth callback (state + PKCE verified, tokens stored encrypted, postMessage to opener)
      if (method === 'GET' && (m = sub.match(/^\/connect\/([a-z0-9_-]{1,64})\/callback$/))) {
        const id = m[1];
        const conn = registry.get(id);
        if (!conn || typeof conn.handleCallback !== 'function') {
          return json(404, { ok: false, error: 'Connector not found' });
        }
        try {
          const businessId = String(query.businessId || '').toLowerCase();
          const result = await conn.handleCallback(businessId, { state: query.state, code: query.code });
          const payload = JSON.stringify({ type: 'icaffeos-social-connect', provider: id, ok: true, connection: result });
          const page = `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>מחובר</title></head>
<body style="font-family:sans-serif;padding:24px;background:#f3f7f4;color:#1c1917">
<h3>החיבור הושלם (${escapeHtml(conn.labelHe)})</h3>
<p>אפשר לסגור חלון זה ולחזור למסך הניהול.</p>
<script>try{if(window.opener){window.opener.postMessage(${payload}, window.location.origin);}}catch(e){} setTimeout(function(){window.close();}, 120);</script>
</body></html>`;
          return html(200, page);
        } catch (err) {
          return json(err.status || 400, { ok: false, code: err.code || 'OAUTH_ERROR', error: err.message });
        }
      }

      return null;
    },

    /** Authenticated (manager PIN session) hub endpoints */
    async handleAuthed({ method, sub, query = {}, body = {}, businessId, actor = '', headers = {} }) {
      const defaults = store.getDefaults(businessId);

      // Registry & connections
      if (method === 'GET' && sub === '/connectors') {
        return json(200, { ok: true, mode, connectors: registry.descriptors({ mode }), defaults });
      }

      if (method === 'GET' && sub === '/connections') {
        const descriptors = registry.descriptors({ mode });
        const list = [];
        for (const d of descriptors) {
          const c = registry.get(d.id);
          const st = await c.status(businessId);
          list.push({
            ...d,
            connection: {
              ...st,
              isDefault: d.group === 'media' ? defaults.media === d.id : Boolean(st.isDefault),
            },
          });
        }
        return json(200, { ok: true, mode, connections: list, defaults });
      }

      let m;
      if (method === 'POST' && (m = sub.match(/^\/connect\/([a-z0-9_-]{1,64})\/start$/))) {
        const conn = registry.get(m[1]);
        if (!conn) return json(404, { ok: false, error: 'Connector not found' });
        try {
          const payload = await conn.startConnect(businessId, { appOrigin, body });
          return json(200, { ok: true, provider: conn.id, ...payload });
        } catch (err) {
          return json(err.status || 400, { ok: false, code: err.code || 'START_ERROR', error: err.message });
        }
      }

      if (method === 'POST' && (m = sub.match(/^\/connect\/([a-z0-9_-]{1,64})\/submit$/))) {
        const conn = registry.get(m[1]);
        if (!conn || typeof conn.submitCredentials !== 'function') {
          return json(404, { ok: false, error: 'Connector does not accept credential submission' });
        }
        try {
          const connection = await conn.submitCredentials(businessId, body || {});
          return json(200, { ok: true, provider: conn.id, connection });
        } catch (err) {
          return json(err.status || 400, { ok: false, code: err.code || 'SUBMIT_ERROR', error: err.message });
        }
      }

      if (method === 'POST' && (m = sub.match(/^\/connections\/([A-Za-z0-9_:-]{1,80})\/check$/)) && ID_RE.test(m[1])) {
        const provider = m[1].includes(':') ? m[1].split(':').pop() : m[1];
        const conn = registry.get(provider);
        if (!conn) return json(404, { ok: false, error: 'Connector not found' });
        try {
          const connection = await conn.check(businessId);
          return json(200, { ok: true, provider, connection });
        } catch (err) {
          return json(err.status || 400, { ok: false, code: err.code || 'CHECK_ERROR', error: err.message });
        }
      }

      if (method === 'POST' && (m = sub.match(/^\/connections\/([A-Za-z0-9_:-]{1,80})\/disconnect$/)) && ID_RE.test(m[1])) {
        const provider = m[1].includes(':') ? m[1].split(':').pop() : m[1];
        const conn = registry.get(provider);
        if (!conn) return json(404, { ok: false, error: 'Connector not found' });
        try {
          const res = await conn.disconnect(businessId);
          return json(200, { ok: true, provider, ...res });
        } catch (err) {
          return json(err.status || 400, { ok: false, code: err.code || 'DISCONNECT_ERROR', error: err.message });
        }
      }

      if (method === 'POST' && (m = sub.match(/^\/connections\/([A-Za-z0-9_:-]{1,80})\/default$/)) && ID_RE.test(m[1])) {
        const provider = m[1].includes(':') ? m[1].split(':').pop() : m[1];
        const conn = registry.get(provider);
        if (!conn) return json(404, { ok: false, error: 'Connector not found' });
        const groupProviders = registry.groupIds(conn.group);
        const out = store.setDefault(businessId, provider, conn.group, groupProviders);
        return json(200, { ok: true, ...out });
      }

      // Sub-routers for Modules B, E, D
      if (sub.startsWith('/inbox') && inboxHandler) {
        return inboxHandler({ method, sub: sub.slice('/inbox'.length) || '/', query, body, businessId, actor, headers });
      }
      if (sub.startsWith('/media') && mediaHandler) {
        return mediaHandler({ method, sub: sub.slice('/media'.length) || '/', query, body, businessId, actor, headers });
      }
      if (sub.startsWith('/posts') && publishHandler) {
        return publishHandler({ method, sub: sub.slice('/posts'.length) || '/', query, body, businessId, actor, headers });
      }

      return json(404, { ok: false, error: 'Not found' });
    },
  };
}
