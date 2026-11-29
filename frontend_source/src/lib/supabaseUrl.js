/**
 * Where the local-stack Supabase client should point.
 * Tailscale MagicDNS (*.ts.net) and 100.x CGNAT cannot reach 127.0.0.1:54321
 * on the Studio, so the same-origin Vite proxy /supabase-api must be used.
 * Do not change localhost / LAN / app.icaffeos.com behaviour.
 */

export function isTailscalePreviewHost(hostname = '') {
    const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (host.startsWith('100.')) return true;
    if (host === 'ts.net' || host.endsWith('.ts.net')) return true;
    return false;
}

export function resolveLocalSupabaseUrl({ hostname, origin, protocol } = {}) {
    if (isTailscalePreviewHost(hostname) && origin) {
        return `${String(origin).replace(/\/$/, '')}/supabase-api`;
    }
    if (hostname && protocol) {
        return `${protocol}//${hostname}:54321`;
    }
    return 'http://127.0.0.1:54321';
}
