import { supabase } from '@/lib/supabase';
import { getDeviceId, isRpcMissing, parseRpcPayload } from '@/lib/deviceId';

export const ELEVATION_STORAGE_KEY = 'icaffeos_manager_elevation';
export const POS_PATHS = ['/', '/menu-ordering-interface'];

export function isPosLocation(pathname) {
    if (!pathname) return false;
    const path = pathname.split('?')[0].replace(/\/$/, '') || '/';
    return path === '/' || path === '/menu-ordering-interface';
}

export function readStoredElevation() {
    try {
        const raw = sessionStorage.getItem(ELEVATION_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.token !== 'string' || !parsed.token) return null;
        return parsed;
    } catch {
        return null;
    }
}

export function writeStoredElevation({ token, expiresAt }) {
    sessionStorage.setItem(ELEVATION_STORAGE_KEY, JSON.stringify({ token, expiresAt }));
}

export function clearStoredElevation() {
    try { sessionStorage.removeItem(ELEVATION_STORAGE_KEY); } catch { /* ignore */ }
}

export async function validateElevationToken(token) {
    if (!token) return { ok: false, reason: 'missing_token' };
    const res = await supabase.rpc('validate_manager_elevation', {
        p_token: token,
        p_device_id: getDeviceId(),
    });
    const { data, error } = parseRpcPayload(res);
    if (error) {
        return { ok: false, reason: isRpcMissing(error) ? 'rpc_missing' : 'error', error };
    }
    if (!data || data.valid !== true) {
        return { ok: false, reason: data?.reason || 'invalid' };
    }
    return {
        ok: true,
        employee: {
            id: data.id || data.employee_id,
            name: data.name,
            access_level: data.access_level,
            business_id: data.business_id,
        },
        token: data.elevation_token || token,
        expiresAt: data.elevation_expires_at,
    };
}

export async function endElevationSession(token, reason = 'manual') {
    if (!token) return { ok: false, reason: 'missing_token' };
    const res = await supabase.rpc('end_manager_elevation', {
        p_token: token,
        p_device_id: getDeviceId(),
        p_reason: reason,
    });
    const { data, error } = parseRpcPayload(res);
    if (error) {
        return { ok: false, reason: isRpcMissing(error) ? 'rpc_missing' : 'error', error };
    }
    return { ok: data?.ok === true, reason: data?.reason };
}
