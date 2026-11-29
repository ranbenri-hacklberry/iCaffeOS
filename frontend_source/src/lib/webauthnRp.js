/** Allowed WebAuthn rpIds for the local preview (duplicated in the edge function). */
export const WEBAUTHN_ALLOWED_RP_IDS = ['localhost', '127.0.0.1', 'max.tail9a5357.ts.net'];

export function resolveWebAuthnRpId(hostname) {
    if (!hostname) return null;
    if (hostname === '127.0.0.1') return 'localhost';
    if (WEBAUTHN_ALLOWED_RP_IDS.includes(hostname)) return hostname;
    if (hostname.endsWith('.ts.net')) return hostname;
    return null;
}

export function isAllowedWebAuthnOrigin(origin) {
    try {
        const url = new URL(origin);
        const localHttp = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
        if (url.protocol !== 'https:' && !localHttp) return false;
        return Boolean(resolveWebAuthnRpId(url.hostname));
    } catch {
        return false;
    }
}
