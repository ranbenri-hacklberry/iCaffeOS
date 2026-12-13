/**
 * Backend network/auth gate (PR #2).
 *
 * Backward compatible by default:
 *   - BIND_HOST            default '0.0.0.0' (unchanged). Set to 127.0.0.1 or the Tailscale IP to stop LAN/WAN exposure.
 *   - BACKEND_AUTH_MODE    'report' (default) logs requests that would be rejected; 'enforce' rejects them; 'off' disables logging.
 *   - BACKEND_API_TOKEN    optional shared token. Sent as "Authorization: Bearer <token>" or "X-iCaffe-Token: <token>".
 *   - CORS_ORIGINS         optional comma-separated allowlist; default '*' (unchanged).
 *
 * Dangerous endpoints (table purges, backups, APK upload, E2E runner, SMS/WhatsApp send,
 * regional promotions) ALWAYS require a LAN/Tailscale/loopback caller, plus the token
 * when BACKEND_API_TOKEN is set — regardless of BACKEND_AUTH_MODE.
 */
import net from 'net';
import crypto from 'crypto';

export function normalizeIp(ip) {
    if (typeof ip !== 'string') return '';
    let v = ip.trim();
    if (v.startsWith('::ffff:')) v = v.slice(7);
    const zone = v.indexOf('%');
    if (zone !== -1) v = v.slice(0, zone);
    return v;
}

/** Loopback, RFC1918, Tailscale/CGNAT (100.64.0.0/10), IPv6 ULA (fc00::/7) and link-local. */
export function isTrustedNetworkIp(rawIp) {
    const ip = normalizeIp(rawIp);
    const kind = net.isIP(ip);
    if (kind === 4) {
        const [a, b] = ip.split('.').map(Number);
        if (a === 127 || a === 10) return true;
        if (a === 192 && b === 168) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;
        return false;
    }
    if (kind === 6) {
        const lower = ip.toLowerCase();
        if (lower === '::1') return true;
        if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true;
        if (/^fe[89ab][0-9a-f]:/.test(lower)) return true;
        return false;
    }
    return false;
}

/**
 * Both the TCP peer and the (proxy-derived) req.ip must be trusted. Checking the
 * socket stops a direct caller from spoofing X-Forwarded-For; checking req.ip stops a
 * local reverse proxy from laundering a public client.
 */
export function isTrustedNetworkRequest(req) {
    const socketIp = req?.socket?.remoteAddress || req?.connection?.remoteAddress || '';
    const forwardedIp = req?.ip || socketIp;
    return isTrustedNetworkIp(socketIp) && isTrustedNetworkIp(forwardedIp);
}

export function extractToken(req) {
    const headers = req?.headers || {};
    const auth = headers.authorization || headers.Authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
    const custom = headers['x-icaffe-token'];
    return typeof custom === 'string' ? custom.trim() : '';
}

export function tokenMatches(provided, expected) {
    if (!expected || typeof provided !== 'string' || provided.length === 0) return false;
    const a = crypto.createHash('sha256').update(provided).digest();
    const b = crypto.createHash('sha256').update(String(expected)).digest();
    return crypto.timingSafeEqual(a, b);
}

export function resolveAuthMode(env = process.env) {
    const v = String(env.BACKEND_AUTH_MODE || 'report').toLowerCase();
    return v === 'enforce' || v === 'off' ? v : 'report';
}

export function resolveBindHost(env = process.env) {
    const v = String(env.BIND_HOST || '').trim();
    return v || '0.0.0.0';
}

export function resolveCorsOrigin(env = process.env) {
    const v = String(env.CORS_ORIGINS || '').trim();
    if (!v || v === '*') return '*';
    return v.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Returns null when allowed, or { status, error } when the request must be rejected. */
export function evaluateRequest(req, { token, requireNetwork }) {
    if (requireNetwork && !isTrustedNetworkRequest(req)) {
        return { status: 403, error: 'Forbidden: this endpoint is only available on the local network / Tailscale' };
    }
    if (token && !tokenMatches(extractToken(req), token)) {
        return { status: 401, error: 'Unauthorized: missing or invalid API token' };
    }
    return null;
}

export const DANGEROUS_PATHS = [
    '/api/admin/purge-docker-table',
    '/api/admin/force-reset-sync',
    '/api/admin/backup',
    '/api/admin/docker-dump',
    '/api/admin/mirror/dump',
    '/api/sync/reset-metadata',
    '/upload-apk',
    '/api/run-e2e',
    '/api/e2e/reset',
    '/api/lab/execute',
    '/api/sms/send',
    '/api/whatsapp/send',
    '/api/promotions/send-regional',
];

export const PROTECTED_PREFIXES = [
    '/api/admin',
    '/api/sync',
    '/api/sync-cloud-to-local',
    '/api/kds',
    '/api/sms',
    '/api/whatsapp',
    '/api/promotions',
    '/api/marketing',
    '/api/maya',
    '/api/abrakadabra',
    '/music/ingest',
    '/api/music/ingest',
];

export function createSecurityGate({ env = process.env, logger = console } = {}) {
    const token = env.BACKEND_API_TOKEN ? String(env.BACKEND_API_TOKEN) : '';
    const mode = resolveAuthMode(env);

    const dangerous = (req, res, next) => {
        const denied = evaluateRequest(req, { token, requireNetwork: true });
        if (denied) {
            logger.warn?.('[SecurityGate] BLOCKED dangerous ' + req.method + ' ' + (req.originalUrl || req.url) + ' from ' + normalizeIp(req.socket?.remoteAddress) + ' (' + denied.status + ')');
            return res.status(denied.status).json({ error: denied.error });
        }
        return next();
    };

    const apiAuth = (req, res, next) => {
        if (mode === 'off') return next();
        // In enforce mode without a token, fall back to network-only protection.
        const denied = evaluateRequest(req, { token, requireNetwork: !token });
        if (!denied) return next();
        if (mode === 'enforce') {
            logger.warn?.('[SecurityGate] rejected ' + req.method + ' ' + (req.originalUrl || req.url) + ' (' + denied.status + ')');
            return res.status(denied.status).json({ error: denied.error });
        }
        logger.warn?.('[SecurityGate][report-only] would reject ' + req.method + ' ' + (req.originalUrl || req.url) + ' from ' + normalizeIp(req.socket?.remoteAddress) + ' (' + denied.status + ')');
        return next();
    };

    return { dangerous, apiAuth, mode, hasToken: Boolean(token) };
}
