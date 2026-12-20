import { describe, it, expect, vi, beforeEach } from 'vitest';

const resolver = vi.hoisted(() => ({ remote: false, config: null, endpoint: 'http://192.168.1.10:4028' }));

vi.mock('../services/networkResolver', () => ({
    isUsingRemoteEndpoint: () => resolver.remote,
    getActiveConfig: () => resolver.config,
    getActiveEndpoint: () => resolver.endpoint,
}));
vi.mock('./apiUtils', () => ({
    getBackendApiUrl: () => 'http://192.168.1.10:8081',
}));

import { setupApiInterceptor } from './apiInterceptor';

const headerOf = (call) => {
    const headers = call?.[1]?.headers;
    if (!headers) return undefined;
    return headers instanceof Headers ? headers.get('X-Device-Trusted-Token') : headers['X-Device-Trusted-Token'];
};

describe('apiInterceptor device token', () => {
    let underlyingFetch;

    beforeEach(() => {
        localStorage.clear();
        resolver.remote = false;
        resolver.config = null;
        delete window.__api_interceptor_installed;
        underlyingFetch = vi.fn(async () => new Response('{}'));
        window.fetch = underlyingFetch;
        setupApiInterceptor();
    });

    it('sends the token to this deployment\'s backend on local connections', async () => {
        localStorage.setItem('device_trusted_token', 'tok');
        await window.fetch('/api/orders/archive-stale', { method: 'POST' });
        await window.fetch('http://192.168.1.10:8081/api/sms/send', { method: 'POST', headers: new Headers({ 'Content-Type': 'application/json' }) });
        expect(headerOf(underlyingFetch.mock.calls[0])).toBe('tok');
        expect(headerOf(underlyingFetch.mock.calls[1])).toBe('tok');
    });

    it('never sends the token to third parties or the SMS provider passthrough', async () => {
        localStorage.setItem('device_trusted_token', 'tok');
        await window.fetch('https://api.example.com/api/thing');
        await window.fetch('/api/sms/sendSmsToRecipients', { method: 'POST' });
        expect(headerOf(underlyingFetch.mock.calls[0])).toBeUndefined();
        expect(headerOf(underlyingFetch.mock.calls[1])).toBeUndefined();
    });

    it('leaves requests untouched when no token is configured locally', async () => {
        await window.fetch('/api/orders/archive-stale', { method: 'POST' });
        expect(headerOf(underlyingFetch.mock.calls[0])).toBeUndefined();
    });

    it('keeps the remote behaviour: missing token yields a local 401', async () => {
        resolver.remote = true;
        const response = await window.fetch('/api/kds/orders');
        expect(response.status).toBe(401);
        expect(underlyingFetch).not.toHaveBeenCalled();
    });
});
