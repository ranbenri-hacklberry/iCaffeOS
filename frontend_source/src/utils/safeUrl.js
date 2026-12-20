const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'blob:']);

/**
 * URL from stored data (payment screenshots, promotion images) that is safe to open or link:
 * http(s) and blob only, so a stored "javascript:" URL cannot run script when clicked.
 * Returns null for anything else.
 */
export function safeExternalUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
        const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
        const url = new URL(value.trim(), base);
        return SAFE_PROTOCOLS.has(url.protocol) ? url.href : null;
    } catch {
        return null;
    }
}

export function openExternalUrl(value) {
    const url = safeExternalUrl(value);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    return url;
}
