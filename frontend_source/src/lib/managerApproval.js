import { supabase } from '@/lib/supabase';
import { getDeviceId, getDeviceLabel, isRpcMissing, parseRpcPayload } from '@/lib/deviceId';

function businessId() {
    try {
        return localStorage.getItem('business_id') || localStorage.getItem('businessId') || null;
    } catch {
        return null;
    }
}

export function getApprovalUrl(token) {
    if (typeof window === 'undefined' || !token) return '';
    const encoded = encodeURIComponent(token);
    if (window.location.hash && window.location.hash.startsWith('#/')) {
        const base = `${window.location.origin}${window.location.pathname || '/'}`;
        return `${base}#/approve?c=${encoded}`;
    }
    return `${window.location.origin}/approve?c=${encoded}`;
}

export function qrImageUrl(data) {
    return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(data)}`;
}

export async function createApprovalChallenge({ purpose = 'sudo', featureName } = {}) {
    const res = await supabase.rpc('create_manager_approval_challenge', {
        p_device_id: getDeviceId(),
        p_device_label: getDeviceLabel(),
        p_purpose: purpose,
        p_feature_name: featureName || null,
        p_business_id: businessId(),
    });
    const { data, error } = parseRpcPayload(res);
    if (error) {
        return { ok: false, reason: isRpcMissing(error) ? 'rpc_missing' : 'error', error };
    }
    if (!data || data.ok !== true) {
        return { ok: false, reason: data?.reason || 'error' };
    }
    return {
        ok: true,
        token: data.token,
        expiresAt: data.expires_at,
        url: getApprovalUrl(data.token),
    };
}

export async function pollApprovalStatus(token) {
    const res = await supabase.rpc('get_manager_approval_challenge_status', {
        p_token: token,
        p_device_id: getDeviceId(),
    });
    const { data, error } = parseRpcPayload(res);
    if (error) {
        return { ok: false, reason: isRpcMissing(error) ? 'rpc_missing' : 'error', error };
    }
    if (!data || data.ok !== true) {
        return { ok: false, reason: data?.reason || 'error' };
    }
    return { ok: true, status: data.status, expiresAt: data.expires_at };
}

export async function consumeApprovalChallenge(token) {
    const res = await supabase.rpc('consume_manager_approval_challenge', {
        p_token: token,
        p_device_id: getDeviceId(),
    });
    const { data, error } = parseRpcPayload(res);
    if (error) {
        return { ok: false, reason: isRpcMissing(error) ? 'rpc_missing' : 'error', error };
    }
    if (!data || data.valid !== true) {
        return { ok: false, reason: data?.reason || 'error' };
    }
    return {
        ok: true,
        employee: {
            id: data.id || data.employee_id,
            name: data.name,
            access_level: data.access_level,
            business_id: data.business_id,
        },
        elevationToken: data.elevation_token || null,
        elevationExpiresAt: data.elevation_expires_at || null,
    };
}

export async function fetchApprovalChallenge(token) {
    const res = await supabase.rpc('get_manager_approval_challenge', { p_token: token });
    const { data, error } = parseRpcPayload(res);
    if (error) {
        return { ok: false, reason: isRpcMissing(error) ? 'rpc_missing' : 'error', error };
    }
    if (!data || data.ok !== true) {
        return { ok: false, reason: data?.reason || 'not_found' };
    }
    return { ok: true, challenge: data };
}

export async function approveApprovalChallenge(token, approverPin = null) {
    const res = await supabase.rpc('approve_manager_approval_challenge', {
        p_token: token,
        p_approver_pin: approverPin,
        p_device_id: getDeviceId(),
    });
    const { data, error } = parseRpcPayload(res);
    if (error) {
        return { ok: false, reason: isRpcMissing(error) ? 'rpc_missing' : 'error', error };
    }
    if (!data || data.ok !== true) {
        return {
            ok: false,
            reason: data?.reason || 'error',
            lockedUntil: data?.locked_until,
            attemptsRemaining: data?.attempts_remaining,
        };
    }
    return { ok: true, approverName: data.approver_name };
}
