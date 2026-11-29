/** True when a station screen is embedded as a home-card miniature. */
export function isHomePreviewMode(win) {
    const w = win || (typeof window !== 'undefined' ? window : undefined);
    if (!w?.location) return false;
    try {
        return new URLSearchParams(w.location.search).get('preview') === '1';
    } catch {
        return false;
    }
}
