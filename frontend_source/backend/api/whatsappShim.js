import express from 'express';
import crypto from 'node:crypto';

/**
 * Backward-compatible /api/whatsapp/* shim.
 * Proxies to services/social-meta (whatsapp_waha) when reachable with a valid session,
 * and always stays in mock/dry-run mode (never returns a 503 dead-end).
 */
export function createWhatsappShimRouter({
  socialMetaUrl = process.env.SOCIAL_META_URL || 'http://127.0.0.1:8796',
  fetchFn = globalThis.fetch,
} = {}) {
  const router = express.Router();
  const state = {
    status: 'mock_ready',
    qr: null,
    pairingCode: null,
    lastSent: [],
  };

  async function callHub(subPath, { method = 'GET', cookie = '', body } = {}) {
    if (typeof fetchFn !== 'function') return { ok: false, status: 0, data: null };
    try {
      const headers = { 'x-icaffeos-social': '1' };
      if (cookie) headers.cookie = cookie;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const res = await fetchFn(`${socialMetaUrl}/api/social/hub${subPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(1500),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: null };
    }
  }

  async function handleStatus(req, res) {
    const cookie = req.headers?.cookie || '';
    const hub = cookie ? await callHub('/connections', { method: 'GET', cookie }) : { ok: false };
    if (hub.ok && Array.isArray(hub.data?.connections)) {
      const waha = hub.data.connections.find((c) => c.provider === 'whatsapp_waha' || c.id === 'whatsapp_waha');
      if (waha) {
        const st = waha.connection?.status || waha.status || 'not_connected';
        return res.status(200).json({
          ok: true,
          status: st,
          dryRun: true,
          mode: 'mock',
          source: 'social_hub',
          connection: waha.connection || waha,
        });
      }
    }
    const health = await callHub('/health', { method: 'GET' });
    return res.status(200).json({
      ok: true,
      status: state.status,
      dryRun: true,
      mode: 'mock',
      source: 'shim_mock',
      hubUp: Boolean(health.ok),
      qr: state.qr,
      pairingCode: state.pairingCode,
    });
  }

  router.get('/status', handleStatus);
  router.get('/:instance/status', handleStatus);

  async function handleConnect(req, res) {
    const cookie = req.headers?.cookie || '';
    if (cookie) {
      const hub = await callHub('/connect/whatsapp_waha/start', { method: 'POST', cookie, body: req.body || {} });
      if (hub.ok) {
        state.status = 'connecting';
        state.qr = hub.data?.qrText || null;
        state.pairingCode = hub.data?.pairingCode || null;
        return res.status(200).json({
          ok: true,
          status: state.status,
          dryRun: true,
          mode: 'mock',
          source: 'social_hub',
          qr: state.qr,
          pairingCode: state.pairingCode,
        });
      }
    }
    const confirm = req.body?.mockConfirm === true;
    const nonce = crypto.randomBytes(4).toString('hex');
    state.status = confirm ? 'connected' : 'connecting';
    state.qr = confirm ? null : `icaffeos-waha-mock://pair?n=${nonce}`;
    state.pairingCode = confirm ? null : `4100-${nonce.slice(0, 4)}`;
    return res.status(200).json({
      ok: true,
      status: state.status,
      dryRun: true,
      mode: 'mock',
      source: 'shim_mock',
      qr: state.qr,
      pairingCode: state.pairingCode,
    });
  }

  router.post('/connect', handleConnect);
  router.get('/qr', handleConnect);
  router.post('/qr', handleConnect);

  router.post('/send', async (req, res) => {
    const to = req.body?.to || req.body?.phone;
    const text = req.body?.text ?? req.body?.message;
    const instanceName = req.body?.instanceName || 'default';
    if (!to || !String(text || '').trim()) {
      return res.status(400).json({ ok: false, error: 'MISSING_RECIPIENT_OR_TEXT', dryRun: true });
    }
    const id = `wa_mock_${crypto.randomBytes(6).toString('hex')}`;
    state.lastSent.push({ id, to: String(to), instanceName, at: new Date().toISOString() });
    if (state.lastSent.length > 50) state.lastSent.shift();
    return res.status(200).json({
      ok: true,
      dryRun: true,
      mode: 'mock',
      status: 'dry_run',
      id,
      to: String(to),
      instanceName,
    });
  });

  async function handleLogout(req, res) {
    const cookie = req.headers?.cookie || '';
    if (cookie) {
      await callHub('/connections/whatsapp_waha/disconnect', { method: 'POST', cookie, body: {} });
    }
    state.status = 'disconnected';
    state.qr = null;
    state.pairingCode = null;
    return res.status(200).json({
      ok: true,
      status: 'disconnected',
      dryRun: true,
      mode: 'mock',
    });
  }

  router.post('/logout', handleLogout);
  router.delete('/logout', handleLogout);
  router.post('/disconnect', handleLogout);

  router.use((_req, res) => {
    res.status(404).json({ ok: false, error: 'UNKNOWN_WHATSAPP_ENDPOINT', dryRun: true, mode: 'mock' });
  });

  return router;
}
