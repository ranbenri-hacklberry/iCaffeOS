/**
 * Manager-issued employee invites (name + phone) and invite-SMS dispatch.
 * SMS is DRY-RUN by default: log a masked destination, do not call GlobalSMS.
 * Real send is blocked unless VITE_ALLOW_REAL_INVITE_SMS=1 AND an explicit
 * later approval for a test to +972 54-831-7887. Do not enable that flag now.
 */

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const APPROVED_TEST_PHONE_DIGITS = '972548317887';

export function isInviteSmsDryRun() {
    return String(import.meta.env?.VITE_ALLOW_REAL_INVITE_SMS || '') !== '1';
}

export function maskPhone(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 4) return '***';
    return `***${digits.slice(-4)}`;
}

export function normalizePhoneE164(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('972')) return `+${digits}`;
    if (digits.startsWith('0')) return `+972${digits.slice(1)}`;
    if (digits.startsWith('5') && digits.length === 9) return `+972${digits}`;
    return `+${digits}`;
}

export function buildInviteUrl(token, origin = (typeof window !== 'undefined' ? window.location.origin : '')) {
    const base = String(origin || '').replace(/\/$/, '');
    return `${base}/invite?t=${encodeURIComponent(token)}`;
}

export function generateInviteToken() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID().replace(/-/g, '');
    }
    return `inv${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`;
}

export function inviteExpiresAt(now = Date.now()) {
    return new Date(now + DEFAULT_TTL_MS).toISOString();
}

/**
 * Persist an invite when the unapplied migration has been applied.
 * If the table/RPC is missing, returns { ok: false, reason: 'migration_not_applied' }
 * plus a client token so the manager UI can still preview the link.
 */
export async function createEmployeeInvite({ supabase, name, phone, businessId, invitedBy, accessLevel }) {
    const employee_name = String(name || '').trim();
    const phone_e164 = normalizePhoneE164(phone);
    if (!employee_name || !phone_e164) {
        return { ok: false, reason: 'missing_name_or_phone' };
    }
    const token = generateInviteToken();
    const expires_at = inviteExpiresAt();
    const row = {
        token,
        employee_name,
        phone_e164,
        business_id: businessId || null,
        invited_by: invitedBy || null,
        access_level: accessLevel || null,
        status: 'pending',
        expires_at,
    };
    if (!supabase) {
        return { ok: false, reason: 'no_client', token, phone_e164, employee_name, expires_at };
    }
    try {
        const { data, error } = await supabase.from('employee_invites').insert(row).select('id, token, expires_at').single();
        if (error) {
            const msg = `${error.message || ''} ${error.code || ''}`.toLowerCase();
            if (msg.includes('does not exist') || msg.includes('schema cache') || error.code === '42P01' || error.code === 'PGRST205') {
                return { ok: false, reason: 'migration_not_applied', token, phone_e164, employee_name, expires_at };
            }
            return { ok: false, reason: 'insert_failed', error: error.message, token, phone_e164, employee_name, expires_at };
        }
        return { ok: true, token: data.token, id: data.id, expires_at: data.expires_at, phone_e164, employee_name };
    } catch (err) {
        return { ok: false, reason: 'insert_failed', error: err?.message, token, phone_e164, employee_name, expires_at };
    }
}

export async function lookupEmployeeInvite(supabase, token) {
    if (!token) return { ok: false, reason: 'missing_token' };
    if (!supabase) return { ok: false, reason: 'no_client' };
    try {
        const rpc = await supabase.rpc('get_employee_invite_by_token', { p_token: token });
        if (!rpc.error && rpc.data && typeof rpc.data === 'object') {
            if (rpc.data.ok) {
                return {
                    ok: true,
                    invite: {
                        token,
                        employee_name: rpc.data.employee_name,
                        masked_phone: rpc.data.masked_phone,
                        business_name: rpc.data.business_name,
                    },
                };
            }
            if (rpc.data.reason) return { ok: false, reason: rpc.data.reason };
        }
    } catch {
        // RPC may be unapplied; fall through to a direct table read.
    }
    try {
        const { data, error } = await supabase
            .from('employee_invites')
            .select('token, employee_name, phone_e164, status, expires_at, business_id')
            .eq('token', token)
            .maybeSingle();
        if (error) {
            const msg = `${error.message || ''} ${error.code || ''}`.toLowerCase();
            if (msg.includes('does not exist') || msg.includes('schema cache') || error.code === '42P01' || error.code === 'PGRST205') {
                return { ok: false, reason: 'migration_not_applied' };
            }
            return { ok: false, reason: 'lookup_failed', error: error.message };
        }
        if (!data) return { ok: false, reason: 'not_found' };
        if (data.status !== 'pending') return { ok: false, reason: 'not_pending', invite: data };
        if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) {
            return { ok: false, reason: 'expired', invite: data };
        }
        return { ok: true, invite: data };
    } catch (err) {
        return { ok: false, reason: 'lookup_failed', error: err?.message };
    }
}

export function isApprovedTestPhone(phone) {
    return normalizePhoneE164(phone).replace(/\D/g, '') === APPROVED_TEST_PHONE_DIGITS;
}

/**
 * Dispatch an invite SMS. Default is dry-run: no provider call.
 * Even if the allow flag is set, only the later-approved test number may be used.
 */
export async function sendInviteSms({ phone, name, link, sendSms }) {
    const phone_e164 = normalizePhoneE164(phone);
    const masked = maskPhone(phone_e164);
    if (isInviteSmsDryRun()) {
        console.info(`[SMS dry-run] invite not sent to ${masked}. No GlobalSMS call.`);
        return { ok: true, dryRun: true, masked };
    }
    if (!isApprovedTestPhone(phone_e164)) {
        console.warn(`[SMS] real send blocked; ${masked} is not the approved test number.`);
        return { ok: false, reason: 'real_sms_not_approved', masked };
    }
    if (typeof sendSms !== 'function') {
        return { ok: false, reason: 'no_sender', masked };
    }
    const message = `שלום ${name || ''}, הוזמנת ל-iCaffeOS. להשלמת ההזמנה: ${link}`;
    const result = await sendSms(phone_e164, message);
    return { ok: !!result?.success, dryRun: false, masked, error: result?.error };
}

export function isGoogleProviderEnabled(settings) {
    return settings?.external?.google === true;
}

export async function fetchAuthProviderSettings(supabase, fetcher = fetch) {
    const base = supabase?.supabaseUrl || (typeof window !== 'undefined' ? `${window.location.origin}/supabase-api` : '');
    if (!base || typeof fetcher !== 'function') return null;
    const key = supabase?.supabaseKey || supabase?.anonKey || '';
    try {
        const res = await fetcher(`${String(base).replace(/\/$/, '')}/auth/v1/settings`, {
            headers: {
                Accept: 'application/json',
                ...(key ? { apikey: key, Authorization: `Bearer ${key}` } : {}),
            },
        });
        if (!res?.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}

export async function signInWithGoogle(supabase, { redirectTo, fetcher = fetch } = {}) {
    if (!supabase?.auth?.signInWithOAuth) {
        return { ok: false, reason: 'no_client' };
    }
    const settings = await fetchAuthProviderSettings(supabase, fetcher);
    if (!isGoogleProviderEnabled(settings)) {
        return { ok: false, reason: 'provider_disabled' };
    }
    const redirect = redirectTo || (typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined);
    const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
            redirectTo: redirect,
            queryParams: { prompt: 'select_account' },
            skipBrowserRedirect: false,
        },
    });
    if (error) {
        return { ok: false, reason: 'oauth_unavailable', error: error.message, data };
    }
    return { ok: true, data };
}
