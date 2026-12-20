// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
    classifyIp,
    createAccessControl,
    evaluateRequest,
    getRequestBusinessId,
    isLocalOrigin,
    isPrivilegedRoute,
    isPublicRoute,
    loadAccessConfig,
    matchToken,
    parseDeviceTokens,
    resolveClient,
} from './accessControl.js';

const BIZ_A = '11111111-1111-1111-1111-111111111111';
const BIZ_B = '22222222-2222-2222-2222-222222222222';
const TOKEN_A = 'a'.repeat(40);
const ADMIN_TOKEN = 'z'.repeat(40);

const makeReq = ({ method = 'GET', path = '/api/anything', peer = '192.168.1.20', headers = {}, query = {}, body } = {}) => ({
    method,
    path,
    url: path,
    socket: { remoteAddress: peer },
    headers,
    query,
    body,
});

const configFor = (mode, env = {}) => loadAccessConfig({
    BACKEND_AUTH_MODE: mode,
    BACKEND_DEVICE_TOKENS: `${TOKEN_A}:${BIZ_A},${ADMIN_TOKEN}:*`,
    ...env,
});

describe('classifyIp', () => {
    it('recognises loopback, LAN, Tailscale and public addresses', () => {
        expect(classifyIp('127.0.0.1')).toBe('loopback');
        expect(classifyIp('::1')).toBe('loopback');
        expect(classifyIp('::ffff:192.168.1.5')).toBe('lan');
        expect(classifyIp('10.0.0.7')).toBe('lan');
        expect(classifyIp('172.16.5.4')).toBe('lan');
        expect(classifyIp('100.97.166.104')).toBe('tailscale');
        expect(classifyIp('fd7a:115c:a1e0::1')).toBe('tailscale');
        expect(classifyIp('fd12:3456::1')).toBe('lan');
        expect(classifyIp('8.8.8.8')).toBe('public');
        expect(classifyIp('not-an-ip')).toBe('unknown');
    });
});

describe('resolveClient', () => {
    it('ignores forwarding headers from non-loopback peers', () => {
        const req = makeReq({ peer: '192.168.1.20', headers: { 'x-forwarded-for': '127.0.0.1' } });
        expect(resolveClient(req)).toMatchObject({ ip: '192.168.1.20', network: 'lan' });
    });

    it('uses the nearest non-loopback hop behind a local proxy', () => {
        expect(resolveClient(makeReq({ peer: '127.0.0.1' })).network).toBe('loopback');
        expect(resolveClient(makeReq({ peer: '127.0.0.1', headers: { 'x-forwarded-for': '8.8.8.8' } })).network).toBe('public');
        expect(resolveClient(makeReq({ peer: '127.0.0.1', headers: { 'x-forwarded-for': '192.168.1.20' } })).network).toBe('lan');
        expect(resolveClient(makeReq({ peer: '::ffff:127.0.0.1', headers: { 'x-forwarded-for': '8.8.8.8, 127.0.0.1' } })).network).toBe('public');
    });

    it('cannot be spoofed by prepending a local address', () => {
        const req = makeReq({ peer: '127.0.0.1', headers: { 'x-forwarded-for': '127.0.0.1, 8.8.8.8' } });
        expect(resolveClient(req).network).toBe('public');
    });

    it('treats unparseable hops as unknown and can ignore proxies entirely', () => {
        expect(resolveClient(makeReq({ peer: '127.0.0.1', headers: { 'x-forwarded-for': 'unknown' } })).network).toBe('unknown');
        const req = makeReq({ peer: '127.0.0.1', headers: { 'x-forwarded-for': '8.8.8.8' } });
        expect(resolveClient(req, { trustLoopbackProxies: false }).network).toBe('loopback');
    });
});

describe('device tokens', () => {
    it('parses business-scoped and admin tokens', () => {
        expect(parseDeviceTokens(`${TOKEN_A}:${BIZ_A}, ${ADMIN_TOKEN}:*\nbroken`)).toEqual([
            { token: TOKEN_A, businessId: BIZ_A },
            { token: ADMIN_TOKEN, businessId: null },
        ]);
        expect(parseDeviceTokens(undefined)).toEqual([]);
    });

    it('matches presented tokens exactly', () => {
        const tokens = parseDeviceTokens(`${TOKEN_A}:${BIZ_A}`);
        expect(matchToken(TOKEN_A, tokens)).toEqual({ token: TOKEN_A, businessId: BIZ_A });
        expect(matchToken(`${TOKEN_A}x`, tokens)).toBeNull();
        expect(matchToken('', tokens)).toBeNull();
    });
});

describe('route classification', () => {
    it('keeps customer-app and media routes public', () => {
        expect(isPublicRoute('POST', '/api/auth/otp/send')).toBe(true);
        expect(isPublicRoute('POST', '/api/public/register')).toBe(true);
        expect(isPublicRoute('GET', '/music/stream')).toBe(true);
        expect(isPublicRoute('DELETE', '/music/stream')).toBe(false);
        expect(isPublicRoute('POST', '/api/admin/purge-docker-table')).toBe(false);
    });

    it('flags privileged routes case-insensitively', () => {
        expect(isPrivilegedRoute('/api/admin/purge-docker-table')).toBe(true);
        expect(isPrivilegedRoute('/API/SMS/SEND')).toBe(true);
        expect(isPrivilegedRoute('/api/admin/backup/download')).toBe(true);
        expect(isPrivilegedRoute('/upload-apk')).toBe(true);
        expect(isPrivilegedRoute('/api/lab/execute')).toBe(true);
        expect(isPrivilegedRoute('/api/sms/balance')).toBe(false);
    });

    it('treats the legacy order and loyalty writes as privileged', () => {
        expect(isPrivilegedRoute('/orders')).toBe(true);
        expect(isPrivilegedRoute('/orders/123')).toBe(true);
        expect(isPrivilegedRoute('/submit-order')).toBe(true);
        expect(isPrivilegedRoute('/loyalty')).toBe(true);
        expect(isPrivilegedRoute('/api/kds/orders')).toBe(false);
        expect(isPrivilegedRoute('/item/5')).toBe(false);
    });
});

describe('isLocalOrigin', () => {
    const lan = { network: 'lan' };
    it('accepts missing, local and configured origins only', () => {
        expect(isLocalOrigin(undefined, lan)).toBe(true);
        expect(isLocalOrigin('http://192.168.1.10:4028', lan)).toBe(true);
        expect(isLocalOrigin('http://icaffe.local:4028', lan)).toBe(true);
        expect(isLocalOrigin('http://localhost:5173', lan)).toBe(true);
        expect(isLocalOrigin('https://evil.example', lan)).toBe(false);
        expect(isLocalOrigin('https://evil.tail0000.ts.net', lan)).toBe(false);
        expect(isLocalOrigin('https://cafe.example', lan, ['https://cafe.example'])).toBe(true);
    });

    it('only accepts the opaque "null" origin from this machine', () => {
        expect(isLocalOrigin('null', { network: 'loopback' })).toBe(true);
        expect(isLocalOrigin('null', lan)).toBe(false);
    });
});

describe('evaluateRequest', () => {
    it('report-only never blocks normal routes but reports remote callers', () => {
        const config = configFor('report-only');
        expect(evaluateRequest(makeReq(), config)).toMatchObject({ allow: true });
        expect(evaluateRequest(makeReq(), config).wouldReject).toBeFalsy();
        const remote = evaluateRequest(makeReq({ peer: '8.8.8.8' }), config);
        expect(remote.allow).toBe(true);
        expect(remote.wouldReject).toMatch(/outside the local network/);
    });

    it('enforce-remote lets the café network in and requires tokens elsewhere', () => {
        const config = configFor('enforce-remote');
        expect(evaluateRequest(makeReq(), config).allow).toBe(true);
        expect(evaluateRequest(makeReq({ peer: '8.8.8.8' }), config)).toMatchObject({ allow: false, status: 401 });
        expect(evaluateRequest(makeReq({ peer: '8.8.8.8', headers: { 'x-device-trusted-token': TOKEN_A } }), config).allow).toBe(true);
    });

    it('enforce requires a token for every non-public route', () => {
        const config = configFor('enforce');
        expect(evaluateRequest(makeReq(), config)).toMatchObject({ allow: false, status: 401 });
        expect(evaluateRequest(makeReq({ headers: { 'x-device-trusted-token': TOKEN_A } }), config).allow).toBe(true);
        expect(evaluateRequest(makeReq({ method: 'POST', path: '/api/auth/otp/send', peer: '8.8.8.8' }), config).allow).toBe(true);
        expect(evaluateRequest(makeReq({ method: 'OPTIONS', peer: '8.8.8.8' }), config).allow).toBe(true);
    });

    it('rejects a business-scoped token used for another business', () => {
        const req = makeReq({ headers: { 'x-device-trusted-token': TOKEN_A }, query: { businessId: BIZ_B } });
        expect(evaluateRequest(req, configFor('enforce'))).toMatchObject({ allow: false, status: 403 });
        expect(evaluateRequest(req, configFor('report-only'))).toMatchObject({ allow: true });
        expect(evaluateRequest(req, configFor('report-only')).wouldReject).toMatch(/requested business/);
        const admin = makeReq({ headers: { 'x-device-trusted-token': ADMIN_TOKEN }, query: { businessId: BIZ_B } });
        expect(evaluateRequest(admin, configFor('enforce')).allow).toBe(true);
    });

    it('guards privileged routes in every mode, including off', () => {
        for (const mode of ['off', 'report-only', 'enforce-remote', 'enforce']) {
            const config = configFor(mode);
            const purge = { method: 'POST', path: '/api/admin/purge-docker-table' };
            expect(evaluateRequest(makeReq({ ...purge }), config).allow).toBe(mode !== 'enforce');
            expect(evaluateRequest(makeReq({ ...purge, peer: '8.8.8.8' }), config)).toMatchObject({ allow: false, status: 401 });
            expect(evaluateRequest(makeReq({ ...purge, headers: { origin: 'https://evil.example' } }), config).allow).toBe(false);
            expect(evaluateRequest(makeReq({ ...purge, peer: '8.8.8.8', headers: { 'x-device-trusted-token': ADMIN_TOKEN } }), config).allow).toBe(true);
        }
    });

    it('lets operators narrow the privileged networks', () => {
        const config = configFor('report-only', { BACKEND_PRIVILEGED_NETWORKS: 'loopback,tailscale' });
        const send = { method: 'POST', path: '/api/sms/send' };
        expect(evaluateRequest(makeReq({ ...send }), config).allow).toBe(false);
        expect(evaluateRequest(makeReq({ ...send, peer: '100.80.1.2' }), config).allow).toBe(true);
        expect(evaluateRequest(makeReq({ ...send, peer: '127.0.0.1' }), config).allow).toBe(true);
    });
});

describe('createAccessControl middleware', () => {
    const logger = { log: vi.fn(), warn: vi.fn() };

    it('scopes token-authenticated GET requests to the token business when enforcing', () => {
        const middleware = createAccessControl({
            env: { BACKEND_AUTH_MODE: 'enforce', BACKEND_DEVICE_TOKENS: `${TOKEN_A}:${BIZ_A}` },
            logger,
        });
        const req = makeReq({ path: '/api/admin/sms-logs', headers: { 'x-device-trusted-token': TOKEN_A } });
        req.url = '/api/admin/sms-logs?limit=5';
        const next = vi.fn();
        middleware(req, {}, next);
        expect(next).toHaveBeenCalled();
        expect(req.url).toContain(`businessId=${BIZ_A}`);
        expect(req.url).toContain('limit=5');
        expect(req.headers['x-business-id']).toBe(BIZ_A);
        expect(getRequestBusinessId(req)).toBe(BIZ_A);
    });

    it('responds with the decision status when rejecting', () => {
        const middleware = createAccessControl({ env: { BACKEND_AUTH_MODE: 'enforce' }, logger });
        const res = { status: vi.fn(() => res), json: vi.fn(() => res) };
        const next = vi.fn();
        middleware(makeReq({ peer: '8.8.8.8' }), res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(401);
    });

    it('falls back to report-only for unknown modes', () => {
        expect(loadAccessConfig({ BACKEND_AUTH_MODE: 'strict' }).mode).toBe('report-only');
        expect(loadAccessConfig({}).mode).toBe('report-only');
    });
});
