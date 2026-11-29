/**
 * Per-business station/manager login method, stored in businesses.settings.login_method.
 * 'qr' (default) = QR + phone approval only; 'pin' = PIN only. Never mixed in the same UI.
 */

export const LOGIN_METHOD_QR = 'qr';
export const LOGIN_METHOD_PIN = 'pin';

export function normalizeLoginMethod(value) {
    return value === LOGIN_METHOD_PIN ? LOGIN_METHOD_PIN : LOGIN_METHOD_QR;
}

export function loginMethodFromSettings(settings) {
    return normalizeLoginMethod(settings?.login_method);
}

export function resolveBusinessIdFromLocalUser() {
    if (typeof window === 'undefined') return null;
    try {
        const raw = window.localStorage?.getItem('kiosk_user');
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.business_id) return parsed.business_id;
        }
    } catch { /* ignore */ }
    try {
        const stored = window.localStorage?.getItem('business_id');
        if (stored) return stored;
    } catch { /* ignore */ }
    return null;
}

export async function fetchBusinessLoginMethod(supabase, businessId) {
    if (!supabase || !businessId) return LOGIN_METHOD_QR;
    try {
        const { data, error } = await supabase
            .from('businesses')
            .select('settings')
            .eq('id', businessId)
            .maybeSingle();
        if (error) return LOGIN_METHOD_QR;
        return loginMethodFromSettings(data?.settings);
    } catch {
        return LOGIN_METHOD_QR;
    }
}
