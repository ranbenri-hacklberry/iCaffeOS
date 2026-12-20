/**
 * Network + device-token access control for the Express backend.
 *
 * Modes (BACKEND_AUTH_MODE):
 *   off            – no checks except the privileged-route guard
 *   report-only    – default; logs what `enforce` would reject, blocks nothing else
 *   enforce-remote – requests from outside loopback/LAN/Tailscale need a device token
 *   enforce        – every non-public request needs a device token
 *
 * Privileged routes (purges, backups, SMS/WhatsApp sending, APK upload, E2E runner,
 * lab execution, mirror/dump, destructive sync) are guarded in every mode: they need a
 * valid device token, or (below `enforce`) a caller on BACKEND_PRIVILEGED_NETWORKS whose
 * browser Origin, if any, is local.
 *
 * Device tokens come from BACKEND_DEVICE_TOKENS ("token:businessUuid,adminToken:*") and
 * are sent by the frontend as the existing `X-Device-Trusted-Token` header.
 */
import crypto from 'crypto';
import ipaddr from 'ipaddr.js';

export const AUTH_MODES = ['off', 'report-only', 'enforce-remote', 'enforce'];
export const DEFAULT_AUTH_MODE = 'report-only';
export const TOKEN_HEADER = 'x-device-trusted-token';
const LOCAL_NETWORKS = ['loopback', 'lan', 'tailscale'];
const TAILSCALE_V6_PREFIX = ipaddr.parseCIDR('fd7a:115c:a1e0::/48');

// Reachable without a device token in every mode: health checks, the public customer app
// (registration, OTP login, translation), media URLs used by <audio>/<img> tags, the APK
// download, and the modem bridge (which checks its own MODEM_BRIDGE_KEY).
const PUBLIC_ROUTES = [
    { methods: null, pattern: /^\/health\/?$/i },
    { methods: null, pattern: /^\/api\/public\//i },
    { methods: null, pattern: /^\/api\/auth\/otp\//i },
    { methods: null, pattern: /^\/api\/translate\/?$/i },
    { methods: null, pattern: /^\/api\/hardware\/send-modem-sms\/?$/i },
    { methods: ['GET', 'HEAD'], pattern: /^\/(api\/)?music\/(stream|cover)(\/|$)/i },
    { methods: ['GET', 'HEAD'], pattern: /^\/pos_new\.apk$/i },
    { methods: ['GET', 'HEAD'], pattern: /^\/api\/kds\/ping\/?$/i },
];

const PRIVILEGED_ROUTES = [
    /^\/api\/admin\/purge-docker-table\/?$/i,
    /^\/api\/admin\/backup\//i,
    /^\/api\/admin\/mirror\//i,
    /^\/api\/admin\/docker-dump\//i,
    /^\/api\/admin\/(sync-cloud-to-local|sync-local-to-cloud|full-bidirectional-sync|force-reset-sync)\/?$/i,
    /^\/api\/admin\/inventory\/cleanup-duplicates\/?$/i,
    /^\/api\/sync-cloud-to-local\/?$/i,
    /^\/api\/orders\/archive-stale\/?$/i,
    /^\/api\/sync\/reset-metadata\/?$/i,
    /^\/api\/sms\/send\/?$/i,
    /^\/api\/whatsapp\/(send|connect|instance)(\/|$)/i,
    /^\/upload-apk\/?$/i,
    /^\/api\/run-e2e\/?$/i,
    /^\/api\/e2e\//i,
    /^\/api\/lab(\/|$)/i,
    // Legacy service-role order/loyalty writes that take totals from the request body.
    /^\/orders(\/[^/]+)?\/?$/i,
    /^\/submit-order\/?$/i,
    /^\/loyalty\/?$/i,
];

const BUSINESS_PARAM_NAMES = ['businessId', 'business_id', 'p_business_id'];
// The frontend's built-in remote endpoint (src/services/networkResolver.js).
const DEFAULT_EXTRA_ORIGINS = ['https://icaffeos.tail9a5357.ts.net'];

/** Canonical textual IP (IPv4-mapped IPv6 unwrapped), or null when unparseable. */
export function normalizeIp(value) {
    if (typeof value !== 'string') return null;
    let candidate = value.trim();
    if (!candidate) return null;
    if (candidate.startsWith('[')) candidate = candidate.slice(1, candidate.indexOf(']'));
    else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(candidate)) candidate = candidate.split(':')[0];
    candidate = candidate.split('%')[0];
    if (!ipaddr.isValid(candidate)) return null;
    return ipaddr.process(candidate).toString();
}

/** @returns {'loopback' | 'lan' | 'tailscale' | 'public' | 'unknown'} */
export function classifyIp(ip) {
    const normalized = normalizeIp(ip);
    if (!normalized) return 'unknown';
    const address = ipaddr.parse(normalized);
    const range = address.range();
    if (range === 'loopback') return 'loopback';
    if (range === 'carrierGradeNat') return 'tailscale';
    if (address.kind() === 'ipv6' && address.match(TAILSCALE_V6_PREFIX)) return 'tailscale';
    if (['private', 'uniqueLocal', 'linkLocal'].includes(range)) return 'lan';
    return 'public';
}

/**
 * Work out who the real client is. Forwarding headers are only honoured when the TCP
 * peer is a loopback proxy on this machine (production_server.js, Tailscale serve, nginx),
 * and the chain is read from the nearest hop outwards so a client cannot prepend a
 * fake local address.
 */
export function resolveClient(req, { trustLoopbackProxies = true } = {}) {
    const peer = normalizeIp(req.socket?.remoteAddress || req.connection?.remoteAddress || '');
    const peerNetwork = classifyIp(peer);
    if (!trustLoopbackProxies || peerNetwork !== 'loopback') {
        return { ip: peer, network: peerNetwork, viaProxy: false };
    }

    const forwardedFor = String(req.headers?.['x-forwarded-for'] || '')
        .split(',')
        .map((hop) => hop.trim())
        .filter(Boolean);
    const realIp = req.headers?.['x-real-ip'];
    const chain = forwardedFor.length > 0 ? forwardedFor : (realIp ? [String(realIp)] : []);
    if (chain.length === 0) return { ip: peer, network: peerNetwork, viaProxy: false };

    let client = peer;
    for (let i = chain.length - 1; i >= 0; i--) {
        const hop = normalizeIp(chain[i]);
        if (!hop) return { ip: null, network: 'unknown', viaProxy: true };
        client = hop;
        if (classifyIp(hop) !== 'loopback') break;
    }
    return { ip: client, network: classifyIp(client), viaProxy: true };
}

/** "tokenA:biz-uuid, tokenB:*" → [{ token, businessId }]; businessId null means every business. */
export function parseDeviceTokens(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return [];
    return raw
        .split(/[\s,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => {
            const separator = entry.lastIndexOf(':');
            if (separator <= 0) return null;
            const token = entry.slice(0, separator);
            const scope = entry.slice(separator + 1);
            if (!token || !scope) return null;
            return { token, businessId: scope === '*' ? null : scope };
        })
        .filter(Boolean);
}

export function matchToken(presented, tokens) {
    if (typeof presented !== 'string' || !presented || !Array.isArray(tokens)) return null;
    const presentedHash = crypto.createHash('sha256').update(presented).digest();
    let match = null;
    for (const entry of tokens) {
        const entryHash = crypto.createHash('sha256').update(entry.token).digest();
        if (crypto.timingSafeEqual(presentedHash, entryHash)) match = entry;
    }
    return match;
}

export function isPublicRoute(method, path) {
    return PUBLIC_ROUTES.some((route) => route.pattern.test(path) && (!route.methods || route.methods.includes(method)));
}

export function isPrivilegedRoute(path) {
    return PRIVILEGED_ROUTES.some((pattern) => pattern.test(path));
}

/**
 * Browsers send Origin on cross-site requests; a page from the internet must not be able to
 * drive privileged endpoints through a cashier's browser on the café network.
 */
export function isLocalOrigin(origin, client, extraOrigins = []) {
    if (!origin) return true;
    if (extraOrigins.includes(origin)) return true;
    if (origin === 'null') return client.network === 'loopback';
    let hostname;
    try {
        hostname = new URL(origin).hostname;
    } catch {
        return false;
    }
    if (hostname === 'localhost' || /\.(localhost|local|lan|home\.arpa)$/i.test(hostname)) return true;
    return LOCAL_NETWORKS.includes(classifyIp(hostname));
}

/** Business ids the caller asked for (query, JSON body, x-business-id header). */
export function requestedBusinessIds(req) {
    const ids = new Set();
    const collect = (source) => {
        if (!source || typeof source !== 'object') return;
        for (const name of BUSINESS_PARAM_NAMES) {
            const value = source[name];
            if (typeof value === 'string' && value.trim()) ids.add(value.trim());
        }
    };
    collect(req.query);
    collect(req.body);
    const header = req.headers?.['x-business-id'];
    if (typeof header === 'string' && header.trim()) ids.add(header.trim());
    return ids;
}

export function loadAccessConfig(env = process.env) {
    const requestedMode = (env.BACKEND_AUTH_MODE || DEFAULT_AUTH_MODE).trim().toLowerCase();
    const mode = AUTH_MODES.includes(requestedMode) ? requestedMode : DEFAULT_AUTH_MODE;
    const listFrom = (value, fallback) => (value === undefined || value === null || value === ''
        ? fallback
        : String(value).split(',').map((item) => item.trim()).filter(Boolean));
    return {
        mode,
        invalidMode: requestedMode !== mode ? requestedMode : null,
        tokens: parseDeviceTokens(env.BACKEND_DEVICE_TOKENS),
        privilegedNetworks: listFrom(env.BACKEND_PRIVILEGED_NETWORKS, LOCAL_NETWORKS),
        trustLoopbackProxies: (env.BACKEND_TRUST_PROXY_HEADERS || 'loopback').trim().toLowerCase() !== 'none',
        extraOrigins: listFrom(env.BACKEND_ALLOWED_ORIGINS, DEFAULT_EXTRA_ORIGINS),
    };
}

/**
 * Pure decision for one request.
 * @returns {{ allow: boolean, status?: number, reason?: string, wouldReject?: string, auth: object|null, client: object }}
 */
export function evaluateRequest(req, config) {
    const method = String(req.method || 'GET').toUpperCase();
    const path = req.path || String(req.url || '').split('?')[0] || '/';
    const client = resolveClient(req, { trustLoopbackProxies: config.trustLoopbackProxies });
    const presented = req.headers?.[TOKEN_HEADER];
    const tokenEntry = matchToken(typeof presented === 'string' ? presented : '', config.tokens);
    const auth = tokenEntry ? { businessId: tokenEntry.businessId, admin: tokenEntry.businessId === null } : null;
    const isLocal = LOCAL_NETWORKS.includes(client.network);

    if (method === 'OPTIONS') return { allow: true, auth, client };

    const requested = requestedBusinessIds(req);
    const businessMismatch = auth && !auth.admin && [...requested].some((id) => id !== auth.businessId);

    if (isPrivilegedRoute(path)) {
        if (auth && !businessMismatch) return { allow: true, auth, client };
        // In full `enforce` mode privileged routes need a token like everything else.
        const networkAllowed = config.mode !== 'enforce'
            && (config.privilegedNetworks.includes(client.network) || config.privilegedNetworks.includes('any'));
        const originOk = isLocalOrigin(req.headers?.origin, client, config.extraOrigins);
        if (!auth && networkAllowed && originOk) return { allow: true, auth, client };
        const reason = businessMismatch
            ? 'device token is not valid for the requested business'
            : !networkAllowed
                ? `privileged route requires a device token outside ${config.privilegedNetworks.join('/')} networks`
                : 'privileged route called from a non-local browser origin';
        return { allow: false, status: businessMismatch ? 403 : 401, reason, auth, client };
    }

    if (isPublicRoute(method, path) || config.mode === 'off') return { allow: true, auth, client };

    let wouldReject = null;
    if (businessMismatch) wouldReject = 'device token is not valid for the requested business';
    else if (!auth && config.mode === 'enforce') wouldReject = 'device token required';
    else if (!auth && (config.mode === 'enforce-remote' || config.mode === 'report-only') && !isLocal) {
        wouldReject = 'device token required for requests from outside the local network';
    }

    if (!wouldReject) return { allow: true, auth, client };
    if (config.mode === 'report-only') return { allow: true, wouldReject, auth, client };
    return { allow: false, status: businessMismatch ? 403 : 401, reason: wouldReject, auth, client };
}

/**
 * When a business-scoped token authenticates a GET/HEAD request that does not name a
 * business, scope the query to the token's business so "all businesses" fallbacks in
 * route handlers cannot widen access.
 */
function scopeQueryToBusiness(req, businessId) {
    const [pathname, query = ''] = String(req.url || '').split('?');
    const params = new URLSearchParams(query);
    params.set('businessId', businessId);
    params.set('business_id', businessId);
    req.url = `${pathname}?${params.toString()}`;
}

export function createAccessControl({ env = process.env, logger = console } = {}) {
    const config = loadAccessConfig(env);
    const lastLogged = new Map();
    const logOnce = (key, message) => {
        const now = Date.now();
        if ((lastLogged.get(key) || 0) > now - 60_000) return;
        lastLogged.set(key, now);
        if (lastLogged.size > 5000) lastLogged.clear();
        logger.warn(message);
    };

    if (config.invalidMode) {
        logger.warn(`⚠️ [Access] Unknown BACKEND_AUTH_MODE "${config.invalidMode}", using ${config.mode}`);
    }
    if (config.mode !== 'off' && config.mode !== 'report-only' && config.tokens.length === 0) {
        logger.warn(`⚠️ [Access] BACKEND_AUTH_MODE=${config.mode} but BACKEND_DEVICE_TOKENS is empty; only public routes${config.mode === 'enforce-remote' ? ' and local networks' : ''} will work.`);
    }
    for (const { token } of config.tokens) {
        if (token.length < 24) logger.warn('⚠️ [Access] A device token in BACKEND_DEVICE_TOKENS is shorter than 24 characters.');
    }
    logger.log(`🛡️ [Access] mode=${config.mode}, device tokens=${config.tokens.length}, privileged networks=${config.privilegedNetworks.join(',')}`);

    const middleware = (req, res, next) => {
        const decision = evaluateRequest(req, config);
        req.clientNetwork = decision.client.network;
        req.auth = decision.auth;
        const where = `${req.method} ${req.path} from ${decision.client.ip || 'unknown'} (${decision.client.network})`;

        if (!decision.allow) {
            logOnce(`deny:${req.method}:${req.path}:${decision.client.ip}`, `🛑 [Access] Rejected ${where}: ${decision.reason}`);
            return res.status(decision.status || 401).json({ error: decision.reason });
        }
        if (decision.wouldReject) {
            logOnce(`report:${req.method}:${req.path}:${decision.client.ip}`, `⚠️ [Access:report-only] Would reject ${where}: ${decision.wouldReject}`);
        }

        const enforcing = config.mode === 'enforce' || config.mode === 'enforce-remote';
        if (enforcing && decision.auth && !decision.auth.admin) {
            const namesBusiness = requestedBusinessIds(req).size > 0;
            req.headers['x-business-id'] = decision.auth.businessId;
            if ((req.method === 'GET' || req.method === 'HEAD') && !namesBusiness) {
                scopeQueryToBusiness(req, decision.auth.businessId);
            }
        }
        next();
    };
    middleware.config = config;
    return middleware;
}

/**
 * Business the request acts on: the authenticated device's business when a business-scoped
 * token was presented, otherwise whatever the caller supplied.
 */
export function getRequestBusinessId(req) {
    if (req.auth && !req.auth.admin && req.auth.businessId) return req.auth.businessId;
    const supplied = requestedBusinessIds(req);
    return supplied.size > 0 ? [...supplied][0] : null;
}
