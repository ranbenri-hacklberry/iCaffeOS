import { isUsingRemoteEndpoint, getActiveConfig, getActiveEndpoint } from '../services/networkResolver';
import { getBackendApiUrl } from './apiUtils';

// Same-origin paths that production_server.js / the Vite proxy forward to third parties.
const EXTERNAL_PASSTHROUGH_PATHS = ['/api/sms/sendSmsToRecipients'];

export const getDeviceToken = () => {
    const config = getActiveConfig();
    return config?.device_trusted_token
        || localStorage.getItem('device_trusted_token')
        || import.meta.env.VITE_BACKEND_DEVICE_TOKEN
        || null;
};

const originOf = (value) => {
    try {
        return new URL(value, window.location.href).origin;
    } catch {
        return null;
    }
};

/** True for requests that go to this deployment's own backend (never to a third party). */
export const isOwnBackendUrl = (url) => {
    const target = originOf(url);
    if (!target) return false;
    const backendOrigins = [window.location.origin, originOf(getActiveEndpoint()), originOf(getBackendApiUrl())];
    return backendOrigins.includes(target);
};

const withTokenHeader = (options, token) => {
    const next = { ...options };
    if (next.headers instanceof Headers) {
        const headers = new Headers(next.headers);
        headers.set('X-Device-Trusted-Token', token);
        next.headers = headers;
    } else if (Array.isArray(next.headers)) {
        next.headers = [...next.headers, ['X-Device-Trusted-Token', token]];
    } else {
        next.headers = { ...(next.headers || {}), 'X-Device-Trusted-Token': token };
    }
    return next;
};

export function setupApiInterceptor() {
    if (typeof window === 'undefined') return;

    // Prevent double registration
    if (window.__api_interceptor_installed) return;
    window.__api_interceptor_installed = true;

    const originalFetch = window.fetch;

    window.fetch = async function (resource, options = {}) {
        let url = '';
        if (typeof resource === 'string') {
            url = resource;
        } else if (resource && resource.url) {
            url = resource.url;
        }

        // Only intercept requests to our backend (exclude external domains)
        const isBackendRequest = (url.includes('/api/') || url.includes('/edge-node/') || url.includes('/maya/'))
            && !EXTERNAL_PASSTHROUGH_PATHS.some((path) => url.includes(path));

        if (isBackendRequest) {
            const token = getDeviceToken();

            if (isUsingRemoteEndpoint()) {
                if (!token) {
                    console.warn('🔒 Remote connection requires device_trusted_token, but it is missing!');

                    // Dispatch custom event to let React UI prompt for 2FA/Authentication
                    window.dispatchEvent(new CustomEvent('REQUIRE_DEVICE_AUTH', {
                        detail: { url }
                    }));

                    // Return a mock HTTP 401 response so the app handles it gracefully
                    return new Response(JSON.stringify({ error: 'Device authentication required' }), {
                        status: 401,
                        headers: { 'Content-Type': 'application/json' }
                    });
                }
                options = withTokenHeader(options, token);
            } else if (token && isOwnBackendUrl(url)) {
                // Local devices send the token too, so the backend can run with BACKEND_AUTH_MODE=enforce.
                options = withTokenHeader(options, token);
            }
        }

        return originalFetch(resource, options);
    };

    console.log('🛡️ Global API Fetch Interceptor installed successfully');
}
