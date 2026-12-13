import { describe, it, expect, vi } from 'vitest';
import {
    isTrustedNetworkIp, isTrustedNetworkRequest, tokenMatches, resolveAuthMode,
    resolveBindHost, resolveCorsOrigin, createSecurityGate, extractToken,
} from './securityGate.js';

const mkReq = (socketIp, { ip, headers = {} } = {}) => ({
    socket: { remoteAddress: socketIp }, ip: ip ?? socketIp, headers, method: 'POST', originalUrl: '/x',
});
const mkRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (b) => { res.body = b; return res; };
    return res;
};
const quiet = { warn: () => {} };

describe('isTrustedNetworkIp', () => {
    it('accepts loopback, RFC1918, Tailscale CGNAT and ULA', () => {
        for (const ip of ['127.0.0.1', '::1', '::ffff:192.168.1.9', '10.0.0.5', '172.20.1.1', '100.67.1.2', 'fd7a:115c:a1e0::1']) {
            expect(isTrustedNetworkIp(ip)).toBe(true);
        }
    });
    it('rejects public addresses and look-alikes', () => {
        for (const ip of ['8.8.8.8', '100.1.2.3', '172.32.0.1', '172.15.0.1', '', 'not-an-ip', '2001:4860::1']) {
            expect(isTrustedNetworkIp(ip)).toBe(false);
        }
    });
});

describe('isTrustedNetworkRequest', () => {
    it('rejects a spoofed X-Forwarded-For from a public socket', () => {
        expect(isTrustedNetworkRequest(mkReq('8.8.8.8', { ip: '127.0.0.1' }))).toBe(false);
    });
    it('rejects a public client relayed by a local proxy', () => {
        expect(isTrustedNetworkRequest(mkReq('127.0.0.1', { ip: '8.8.8.8' }))).toBe(false);
    });
    it('accepts a LAN caller', () => {
        expect(isTrustedNetworkRequest(mkReq('192.168.1.20'))).toBe(true);
    });
});

describe('token helpers', () => {
    it('extracts bearer or custom header', () => {
        expect(extractToken({ headers: { authorization: 'Bearer abc' } })).toBe('abc');
        expect(extractToken({ headers: { 'x-icaffe-token': 'xyz' } })).toBe('xyz');
        expect(extractToken({ headers: {} })).toBe('');
    });
    it('compares tokens safely', () => {
        expect(tokenMatches('abc', 'abc')).toBe(true);
        expect(tokenMatches('abd', 'abc')).toBe(false);
        expect(tokenMatches('', 'abc')).toBe(false);
        expect(tokenMatches('abc', '')).toBe(false);
    });
});

describe('config defaults are backward compatible', () => {
    it('defaults', () => {
        expect(resolveAuthMode({})).toBe('report');
        expect(resolveAuthMode({ BACKEND_AUTH_MODE: 'ENFORCE' })).toBe('enforce');
        expect(resolveAuthMode({ BACKEND_AUTH_MODE: 'bogus' })).toBe('report');
        expect(resolveBindHost({})).toBe('0.0.0.0');
        expect(resolveBindHost({ BIND_HOST: '127.0.0.1' })).toBe('127.0.0.1');
        expect(resolveCorsOrigin({})).toBe('*');
        expect(resolveCorsOrigin({ CORS_ORIGINS: 'https://a.com, https://b.com' })).toEqual(['https://a.com', 'https://b.com']);
    });
});

describe('createSecurityGate', () => {
    it('dangerous: blocks public callers even in report mode', () => {
        const gate = createSecurityGate({ env: {}, logger: quiet });
        const next = vi.fn(); const res = mkRes();
        gate.dangerous(mkReq('8.8.8.8'), res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(403);
    });
    it('dangerous: allows LAN without token when no token configured', () => {
        const gate = createSecurityGate({ env: {}, logger: quiet });
        const next = vi.fn();
        gate.dangerous(mkReq('192.168.1.5'), mkRes(), next);
        expect(next).toHaveBeenCalled();
    });
    it('dangerous: requires the token when configured', () => {
        const gate = createSecurityGate({ env: { BACKEND_API_TOKEN: 't0k' }, logger: quiet });
        const next = vi.fn(); const res = mkRes();
        gate.dangerous(mkReq('192.168.1.5'), res, next);
        expect(res.statusCode).toBe(401);
        gate.dangerous(mkReq('192.168.1.5', { headers: { authorization: 'Bearer t0k' } }), mkRes(), next);
        expect(next).toHaveBeenCalledTimes(1);
    });
    it('apiAuth: report mode logs but lets the request through', () => {
        const logger = { warn: vi.fn() };
        const gate = createSecurityGate({ env: {}, logger });
        const next = vi.fn();
        gate.apiAuth(mkReq('8.8.8.8'), mkRes(), next);
        expect(next).toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
    });
    it('apiAuth: enforce mode rejects', () => {
        const gate = createSecurityGate({ env: { BACKEND_AUTH_MODE: 'enforce' }, logger: quiet });
        const next = vi.fn(); const res = mkRes();
        gate.apiAuth(mkReq('8.8.8.8'), res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.statusCode).toBe(403);
    });
});
