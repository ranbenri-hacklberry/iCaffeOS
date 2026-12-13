/**
 * Small XSS helpers (PR #2).
 */
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape a value before interpolating it into an HTML string (innerHTML). */
export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

/**
 * Return the URL only when it is http(s), blob:, a data:image, or a relative path.
 * Anything else (javascript:, vbscript:, data:text/html...) becomes undefined so it
 * is never rendered into href/src or passed to window.open.
 */
export function safeUrl(value) {
    if (typeof value !== 'string') return undefined;
    const v = value.trim();
    if (!v) return undefined;
    // Strip control chars/whitespace browsers ignore inside schemes ("java\tscript:").
    const compact = v.replace(/[\u0000-\u001F\u007F\s]+/g, '').toLowerCase();
    if (compact.startsWith('http://') || compact.startsWith('https://') || compact.startsWith('blob:')) return v;
    if (/^data:image\/(png|jpe?g|gif|webp);/.test(compact)) return v;
    if (/^[a-z][a-z0-9+.-]*:/.test(compact)) return undefined; // any other scheme
    if (compact.startsWith('//')) return v; // protocol-relative
    return v; // relative path
}

/** window.open only for safe URLs. */
export function openSafeUrl(value) {
    const url = safeUrl(value);
    if (url && typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
}
