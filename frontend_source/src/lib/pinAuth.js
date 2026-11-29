import { supabase } from '@/lib/supabase';
import { getDeviceId, isRpcMissing, parseRpcPayload } from '@/lib/deviceId';

function businessId() {
    try {
        return localStorage.getItem('business_id') || localStorage.getItem('businessId') || null;
    } catch {
        return null;
    }
}

function mapResult(payload, error) {
    if (error) {
        return {
            ok: false,
            reason: isRpcMissing(error) ? 'rpc_missing' : 'error',
            error,
        };
    }
    if (!payload) return { ok: false, reason: 'error' };
    if (payload.valid === true || payload.ok === true) {
        return {
            ok: true,
            employee: {
                id: payload.id || payload.employee_id,
                name: payload.name,
                access_level: payload.access_level,
                is_super_admin: payload.is_super_admin === true,
                business_id: payload.business_id,
            },
            elevationToken: payload.elevation_token || null,
            elevationExpiresAt: payload.elevation_expires_at || null,
        };
    }
    return {
        ok: false,
        reason: payload.reason || 'invalid',
        lockedUntil: payload.locked_until || null,
        attemptsRemaining: payload.attempts_remaining,
    };
}

export async function verifyManagerPinSecure(pin) {
    const res = await supabase.rpc('verify_manager_pin_secure', {
        p_pin: pin,
        p_device_id: getDeviceId(),
        p_business_id: businessId(),
    });
    const { data, error } = parseRpcPayload(res);
    return mapResult(data, error);
}

export async function verifyEmployeePinSecure(pin) {
    const res = await supabase.rpc('verify_employee_pin_secure', {
        p_pin: pin,
        p_device_id: getDeviceId(),
        p_business_id: businessId(),
    });
    const { data, error } = parseRpcPayload(res);
    return mapResult(data, error);
}

export function pinFailureMessage(result, tr) {
    const t = typeof tr === 'function' ? tr : (s) => s;
    if (!result || result.ok) return '';
    if (result.reason === 'rpc_missing') {
        return t('אימות מאובטח עדיין לא הופעל בשרת');
    }
    if (result.reason === 'locked') {
        return t('המערכת נעולה זמנית. נסו שוב מאוחר יותר');
    }
    if (typeof result.attemptsRemaining === 'number') {
        return t('PIN שגוי. נותרו {0} ניסיונות', String(result.attemptsRemaining));
    }
    return t('PIN שגוי או אין הרשאת מנהל');
}
