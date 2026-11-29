import { supabase } from '@/lib/supabase';

const _logSms = (phone, message, status, error = null) => {
    supabase.from('sms_queue').insert({
        phone,
        message,
        status,
        error: error ? String(error).slice(0, 255) : null,
        created_at: new Date().toISOString(),
        sent_at: status === 'success' ? new Date().toISOString() : null,
    }).then(({ error: dbErr }) => {
        if (dbErr) console.warn('⚠️ SMS log write failed:', dbErr.message);
    });
};

/**
 * Send (or dry-run) an SMS through the Studio local hook.
 * The server defaults to dry-run unless SMS_DRY_RUN=0.
 * Never sends provider credentials from the browser.
 */
export const sendLocalSms = async ({ phone, message, dryRun } = {}) => {
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    if (!cleanPhone || !String(message || '').trim()) {
        return { success: false, error: 'invalid_request' };
    }
    const body = { phone: cleanPhone, message: String(message).trim() };
    if (dryRun === false) body.dryRun = false;
    if (dryRun === true) body.dryRun = true;
    const response = await fetch('/api/sms/local-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) {
        return { success: false, error: data.error || `http_${response.status}`, dryRun: !!data.dryRun, data };
    }
    return { success: true, dryRun: !!data.dryRun, outcome: data.outcome, data };
};

export const getSmsHookStatus = async () => {
    try {
        const response = await fetch('/api/sms/local-send/status', { headers: { Accept: 'application/json' } });
        if (!response.ok) return { ok: false, dryRun: true };
        return await response.json();
    } catch {
        return { ok: false, dryRun: true, error: 'unreachable' };
    }
};

/** @deprecated use sendLocalSms. Kept so existing callers keep working. */
export const sendSms = async (phone, message) => {
    const result = await sendLocalSms({ phone, message });
    if (result.success) _logSms(phone, message, result.dryRun ? 'dry_run' : (result.outcome || 'accepted'));
    else _logSms(phone, message, 'failed', result.error);
    return result;
};

export const getSmsBalance = async () => {
    try {
        const response = await fetch('/api/sms-balance', { headers: { Accept: 'application/json' } });
        if (response.ok) {
            const data = await response.json();
            const balance = typeof data.balance === 'number' ? data.balance : Number(data.balance);
            if (data.success && Number.isFinite(balance)) {
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('sms-balance-updated', { detail: balance }));
                }
                return balance;
            }
        }
    } catch (err) {
        console.warn('⚠️ Failed to check SMS balance:', err);
    }
    return null;
};
