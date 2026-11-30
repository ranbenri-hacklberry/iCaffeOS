/**
 * Same-origin SMS hook for the preview/dev server.
 * Real provider calls happen only when SMS_DRY_RUN=0 AND the client
 * explicitly sends { dryRun: false }. Default is dry-run.
 * Does not log API keys, raw phones, or message text.
 *
 * Provider keys and originator are read literally from env files (including
 * supabase/.env). Vite loadEnv must not be trusted for GLOBAL_SMS_API_KEY:
 * the key contains `$` and would be truncated by dotenv-expand.
 */
import {
  toSmsDestination,
  maskPhone,
  resolveSmsProviderConfig,
  buildSendPayload,
  interpretGlobalSmsResponse,
  providerLogFields,
} from './src/lib/sms/globalSms.js';

const PER_PHONE_COOLDOWN_MS = 60 * 1000;
const PER_PHONE_WINDOW_MS = 15 * 60 * 1000;
const PER_PHONE_WINDOW_MAX = 3;
const GLOBAL_HOUR_MAX = 10;

const sends = []; // { at, phoneKey }

function phoneKey(phone) {
  return String(phone || '').replace(/\D/g, '') || 'unknown';
}

function rateLimit(phone) {
  const now = Date.now();
  const key = phoneKey(phone);
  const recent = sends.filter((s) => s.phoneKey === key && now - s.at < PER_PHONE_WINDOW_MS);
  if (recent[0] && now - recent[0].at < PER_PHONE_COOLDOWN_MS) return { ok: false, reason: 'cooldown' };
  if (recent.length >= PER_PHONE_WINDOW_MAX) return { ok: false, reason: 'phone_window' };
  if (sends.filter((s) => now - s.at < 60 * 60 * 1000).length >= GLOBAL_HOUR_MAX) {
    return { ok: false, reason: 'global_hour' };
  }
  return { ok: true };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8') || '{}';
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function isDryRunDefault(env) {
  return String(env.SMS_DRY_RUN || process.env.SMS_DRY_RUN || '1') !== '0';
}

export function smsLocalSendPlugin(env = {}) {
  const handler = async (req, res, next) => {
    const url = String(req.url || '').split('?')[0].replace(/https?:\/\/[^/]+/i, '');
    const cfg = resolveSmsProviderConfig(env);

    if (url === '/api/sms/local-send/status' && req.method === 'GET') {
      json(res, 200, {
        ok: true,
        dryRun: isDryRunDefault(env),
        hookConfigured: cfg.hookConfigured,
        keyLen: cfg.keyLen,
        originatorLen: cfg.originatorLen,
        keySource: cfg.keySource,
        originatorSource: cfg.originatorSource,
        limits: { cooldownSec: 60, perPhone15min: 3, globalHour: 10 },
      });
      return;
    }
    if (url !== '/api/sms/local-send' || req.method !== 'POST') return next();

    let body;
    try {
      body = await readBody(req);
    } catch {
      json(res, 400, { ok: false, error: 'invalid_json' });
      return;
    }

    const dest = toSmsDestination(body.phone || body.to || body.destinations || '');
    const text = String(body.message || body.text || body.txtSMSmessage || '');
    if (!dest || dest.length < 9 || !text.trim()) {
      json(res, 400, { ok: false, error: 'invalid_request' });
      return;
    }

    const envDry = isDryRunDefault(env);
    const dryRun = envDry || body.dryRun !== false;
    const limited = rateLimit(dest);
    if (!limited.ok) {
      console.info(`[sms-local-send] blocked reason=${limited.reason} phone=${maskPhone(dest)}`);
      json(res, 429, { ok: false, error: limited.reason, dryRun });
      return;
    }
    sends.unshift({ at: Date.now(), phoneKey: phoneKey(dest) });
    if (sends.length > 200) sends.length = 200;

    if (dryRun) {
      console.info(`[sms-local-send] dry-run phone=${maskPhone(dest)} chars=${text.length} (not sent to provider)`);
      json(res, 200, { ok: true, dryRun: true, outcome: 'dry_run' });
      return;
    }

    if (!cfg.key) {
      json(res, 503, { ok: false, error: 'not_configured', dryRun: false });
      return;
    }
    if (!cfg.originator) {
      console.info(`[sms-local-send] missing_originator phone=${maskPhone(dest)}`);
      json(res, 503, { ok: false, error: 'missing_originator', dryRun: false });
      return;
    }

    try {
      const payload = buildSendPayload({
        apiKey: cfg.key,
        originator: cfg.originator,
        dest,
        text,
      });
      const upstream = await fetch(cfg.sendUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
      });
      const raw = await upstream.text();
      const interpretation = interpretGlobalSmsResponse(upstream.status, raw);
      const logFields = providerLogFields(interpretation, {
        dest,
        keyLen: cfg.keyLen,
        originatorLen: cfg.originatorLen,
      });
      console.info(`[sms-local-send] provider ${JSON.stringify(logFields)}`);
      json(res, interpretation.ok ? 200 : 502, {
        ok: interpretation.ok,
        dryRun: false,
        outcome: interpretation.ok ? 'accepted' : (interpretation.error === 'provider_failed' || !interpretation.error ? 'provider_error' : interpretation.error),
        errDesc: interpretation.ok ? undefined : interpretation.errDesc,
        result: interpretation.ok ? interpretation.result : undefined,
      });
    } catch {
      console.info(`[sms-local-send] provider_unreachable phone=${maskPhone(dest)}`);
      json(res, 502, { ok: false, error: 'provider_unreachable', dryRun: false });
    }
  };

  const install = (server) => {
    const attach = () => {
      const stack = server.middlewares.stack;
      if (!stack.some((layer) => layer.handle === handler)) {
        stack.unshift({ route: '', handle: handler });
      }
    };
    attach();
    return attach;
  };

  return {
    name: 'sms-local-send',
    configureServer: install,
    configurePreviewServer: install,
  };
}
