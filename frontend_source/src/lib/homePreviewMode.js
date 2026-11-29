/** True when a station screen is embedded as a home-card miniature. */
export function isHomePreviewMode(win) {
    const w = win || (typeof window !== 'undefined' ? window : undefined);
    if (!w?.location) return false;
    try {
        const search = w.location.search || '';
        const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
        if (params.get('preview') === '1') return true;
        const path = w.location.pathname || '';
        if (/-desktop-preview\/?$/.test(path)) return true;
        return false;
    } catch {
        return false;
    }
}
