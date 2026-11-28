// Meta Graph API client (Facebook Pages + Instagram Content Publishing).
// - Every call made with a user/page token is signed with appsecret_proof (HMAC-SHA256(token, appSecret)).
// - Tokens and secrets never appear in thrown errors, logs or return values.
// - fetchImpl is injectable so tests (and local mock mode) never touch graph.facebook.com.
import crypto from 'node:crypto';

export const DEFAULT_GRAPH_VERSION = 'v27.0';
export const GRAPH_BASE_URL = 'https://graph.facebook.com';

export function appSecretProof(accessToken, appSecret) {
  if (!accessToken || !appSecret) return '';
  return crypto.createHmac('sha256', String(appSecret)).update(String(accessToken)).digest('hex');
}

/** Error kinds the rest of the module reacts to. */
export const GRAPH_ERROR_KINDS = Object.freeze({
  AUTH: 'auth', // token expired / revoked / password changed -> reconnect
  PERMISSION: 'permission', // missing scope / page task -> reconnect with permissions
  RATE_LIMIT: 'rate_limit', // app / page / BUC throttling -> stop, no retry loop
  QUOTA: 'quota', // Instagram 24h publishing quota
  TRANSIENT: 'transient', // temporary server error -> limited retry
  INVALID: 'invalid', // bad parameter / unsupported media
  BLOCKED: 'blocked', // content flagged / action blocked by Meta
  UNKNOWN: 'unknown',
});

const RATE_LIMIT_CODES = new Set([4, 17, 32, 341, 613, 80001, 80002, 80004, 80005, 80006]);
const AUTH_CODES = new Set([102, 190, 463, 467]);
const PERMISSION_CODES = new Set([10, 200, 210, 230, 270, 299]);
const TRANSIENT_CODES = new Set([1, 2]);

export function classifyGraphError(httpStatus, err = {}) {
  const code = Number(err.code);
  const sub = Number(err.error_subcode);
  if (code === 9 || sub === 2207042) return GRAPH_ERROR_KINDS.QUOTA;
  if (RATE_LIMIT_CODES.has(code)) return GRAPH_ERROR_KINDS.RATE_LIMIT;
  if (AUTH_CODES.has(code) || [458, 459, 460, 463, 464, 467, 492].includes(sub)) return GRAPH_ERROR_KINDS.AUTH;
  if (PERMISSION_CODES.has(code) || (code >= 200 && code <= 299)) return GRAPH_ERROR_KINDS.PERMISSION;
  if (code === 368) return GRAPH_ERROR_KINDS.BLOCKED;
  if (TRANSIENT_CODES.has(code) || err.is_transient === true || httpStatus >= 500) return GRAPH_ERROR_KINDS.TRANSIENT;
  if (code === 100 || code === 36003 || code === 9004 || code === 352 || httpStatus === 400) return GRAPH_ERROR_KINDS.INVALID;
  return GRAPH_ERROR_KINDS.UNKNOWN;
}

export class MetaGraphError extends Error {
  constructor({ message, httpStatus = 0, code = null, subcode = null, type = '', fbtraceId = '', kind, usage = null, userMessage = '' }) {
    super(message || 'Meta Graph API error');
    this.name = 'MetaGraphError';
    this.httpStatus = httpStatus;
    this.graphCode = code;
    this.graphSubcode = subcode;
    this.graphType = type;
    this.fbtraceId = fbtraceId;
    this.kind = kind || GRAPH_ERROR_KINDS.UNKNOWN;
    this.usage = usage;
    this.userMessage = userMessage;
  }

  toJSON() {
    return {
      kind: this.kind,
      message: this.message,
      code: this.graphCode,
      subcode: this.graphSubcode,
      fbtraceId: this.fbtraceId || undefined,
    };
  }
}

const TOKEN_LIKE = /\b(EAA[A-Za-z0-9]{10,}|IG[A-Za-z0-9]{20,})\b/g;
export function scrubSecrets(text) {
  return String(text ?? '').replace(TOKEN_LIKE, '[redacted-token]').replace(/(access_token|client_secret|appsecret_proof|fb_exchange_token)=[^&\s"]+/gi, '$1=[redacted]');
}

/**
 * Parses X-Business-Use-Case-Usage / X-App-Usage / X-Page-Usage.
 * Returns { maxPct, regainMinutes } (0 when absent).
 */
export function parseUsageHeaders(headers) {
  const get = (name) => {
    try {
      return typeof headers?.get === 'function' ? headers.get(name) : headers?.[name] ?? headers?.[name.toLowerCase()];
    } catch {
      return null;
    }
  };
  let maxPct = 0;
  let regainMinutes = 0;
  const take = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    for (const k of ['call_count', 'total_time', 'total_cputime']) {
      const v = Number(obj[k]);
      if (Number.isFinite(v)) maxPct = Math.max(maxPct, v);
    }
    const r = Number(obj.estimated_time_to_regain_access);
    if (Number.isFinite(r)) regainMinutes = Math.max(regainMinutes, r);
  };
  for (const name of ['x-business-use-case-usage', 'x-app-usage', 'x-page-usage', 'x-ad-account-usage']) {
    const raw = get(name);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (name === 'x-business-use-case-usage') {
        for (const arr of Object.values(parsed || {})) for (const entry of Array.isArray(arr) ? arr : []) take(entry);
      } else take(parsed);
    } catch {
      // ignore malformed header
    }
  }
  return { maxPct, regainMinutes };
}

/** Usage at/above this percentage is treated as throttled: we stop calling instead of looping. */
export const USAGE_STOP_PCT = 95;

export function createGraphClient({ appId = '', appSecret = '', version = DEFAULT_GRAPH_VERSION, fetchImpl = globalThis.fetch, baseUrl = GRAPH_BASE_URL } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch is not available');
  const v = /^v\d+\.\d+$/.test(String(version)) ? String(version) : DEFAULT_GRAPH_VERSION;
  let lastUsage = { maxPct: 0, regainMinutes: 0 };

  async function call(method, pathName, params = {}, { token = '', sign = true } = {}) {
    const cleanPath = String(pathName || '').replace(/^\/+/, '');
    if (!cleanPath || /\.\.|[?#\s]/.test(cleanPath)) throw new Error('Invalid Graph path');
    const url = new URL(`${baseUrl}/${v}/${cleanPath}`);
    const payload = new URLSearchParams();
    for (const [k, val] of Object.entries(params || {})) {
      if (val === undefined || val === null || val === '') continue;
      payload.set(k, typeof val === 'object' ? JSON.stringify(val) : String(val));
    }
    if (token) {
      payload.set('access_token', token);
      if (sign && appSecret) payload.set('appsecret_proof', appSecretProof(token, appSecret));
    }
    const init = { method, headers: { Accept: 'application/json' } };
    if (method === 'GET' || method === 'DELETE') {
      for (const [k, val] of payload) url.searchParams.set(k, val);
    } else {
      init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
      init.body = payload.toString();
    }

    let res;
    try {
      res = await fetchImpl(url.toString(), init);
    } catch (e) {
      throw new MetaGraphError({ message: `Network error contacting Meta: ${scrubSecrets(e?.message || e)}`, kind: GRAPH_ERROR_KINDS.TRANSIENT });
    }
    const usage = parseUsageHeaders(res.headers);
    lastUsage = usage;
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok || (body && body.error)) {
      const e = (body && body.error) || {};
      throw new MetaGraphError({
        message: scrubSecrets(e.message || `Graph HTTP ${res.status}`),
        httpStatus: res.status,
        code: e.code ?? null,
        subcode: e.error_subcode ?? null,
        type: e.type || '',
        fbtraceId: e.fbtrace_id || '',
        kind: classifyGraphError(res.status, e),
        usage,
        userMessage: scrubSecrets(e.error_user_msg || ''),
      });
    }
    if (usage.maxPct >= USAGE_STOP_PCT || usage.regainMinutes > 0) {
      // The call succeeded but Meta signals we are at the limit: surface it so callers pause.
      body = body && typeof body === 'object' ? body : {};
      Object.defineProperty(body, '__throttled', { value: usage, enumerable: false });
    }
    return body ?? {};
  }

  return {
    version: v,
    appId,
    hasAppSecret: Boolean(appSecret),
    get: (p, params, opts) => call('GET', p, params, opts),
    post: (p, params, opts) => call('POST', p, params, opts),
    del: (p, params, opts) => call('DELETE', p, params, opts),
    getLastUsage: () => ({ ...lastUsage }),
  };
}
