import { normalizePhoneE164 } from '@/lib/phoneOtp';

/** Columns safe to read for login. Never select PIN, password, or biometric secrets. */
export const EMPLOYEE_LOGIN_COLUMNS = [
  'id',
  'name',
  'nfc_id',
  'access_level',
  'created_at',
  'whatsapp_phone',
  'is_admin',
  'email',
  'business_id',
  'phone',
  'auth_user_id',
  'is_super_admin',
  'is_driver',
  'business_name',
  'visible_apps',
  'gender',
  'username',
  'role',
  'allow_remote_attendance',
  'is_active',
  'allowed_units',
  'outbound_calls',
  'crew_lead_id',
].join(', ');

export function hasConfirmedPhone(user) {
  if (!user) return false;
  const phone = String(user.phone || '').trim();
  if (!phone) return false;
  return Boolean(
    user.phone_confirmed_at
    || user.phone_confirmed
    || user.user_metadata?.phone_verified === true,
  );
}

export function phonesMatch(a, b) {
  const left = normalizePhoneE164(a);
  const right = normalizePhoneE164(b);
  return Boolean(left && right && left === right);
}

function emailsMatch(a, b) {
  const left = String(a || '').trim().toLowerCase();
  const right = String(b || '').trim().toLowerCase();
  return Boolean(left && right && left === right);
}

export function matchEmployeeToAuthUser(employees, user) {
  const rows = Array.isArray(employees) ? employees : [];
  if (!user) return null;
  const byAuth = rows.find((row) => row.auth_user_id && row.auth_user_id === user.id);
  if (byAuth) return byAuth;
  if (user.phone) {
    const byPhone = rows.find((row) => phonesMatch(row.phone, user.phone) || phonesMatch(row.whatsapp_phone, user.phone));
    if (byPhone) return byPhone;
  }
  if (user.email) {
    const byEmail = rows.find((row) => emailsMatch(row.email, user.email));
    if (byEmail) return byEmail;
  }
  return null;
}

/**
 * Find the employee row for a Supabase auth user (by auth_user_id, mapped identity, phone, or email).
 * Does not log phones or secrets.
 */
export async function findEmployeeForAuthUser(supabase, user) {
  if (!supabase || !user?.id) return { employee: null, reason: 'missing_user' };

  const { data: byId, error: byIdError } = await supabase
    .from('employees')
    .select(EMPLOYEE_LOGIN_COLUMNS)
    .eq('auth_user_id', user.id)
    .maybeSingle();
  if (!byIdError && byId) return { employee: byId, reason: 'auth_user_id' };

  try {
    const { data: mapped } = await supabase
      .from('employee_auth_identities')
      .select('employee_id')
      .eq('auth_user_id', user.id)
      .maybeSingle();
    if (mapped?.employee_id) {
      const { data: row } = await supabase
        .from('employees')
        .select(EMPLOYEE_LOGIN_COLUMNS)
        .eq('id', mapped.employee_id)
        .maybeSingle();
      if (row) return { employee: row, reason: 'identity_map' };
    }
  } catch {
    // RLS may hide the mapping table from the browser client.
  }

  const { data: rows, error } = await supabase
    .from('employees')
    .select(EMPLOYEE_LOGIN_COLUMNS)
    .eq('is_active', true);
  if (error) return { employee: null, reason: 'lookup_failed' };
  const matched = matchEmployeeToAuthUser(rows || [], user);
  if (matched) return { employee: matched, reason: matched.auth_user_id === user.id ? 'auth_user_id' : 'phone_or_email' };
  return { employee: null, reason: 'not_found' };
}

export async function linkEmployeeIdentity(supabase, user, employee) {
  if (!supabase || !user?.id || !employee?.id) return { ok: false, reason: 'missing_args' };
  const { data, error } = await supabase.functions.invoke('webauthn', {
    body: {
      action: 'link_identity',
      rpId: typeof window !== 'undefined' ? window.location.hostname : 'localhost',
      origin: typeof window !== 'undefined' ? window.location.origin : '',
    },
  });
  if (error || !data || data.ok !== true) {
    return { ok: false, reason: data?.reason || 'link_failed' };
  }
  return { ok: true, employeeId: data.employee_id || employee.id };
}

/**
 * Decide the /login step from the current Supabase session.
 * welcome: no session; otp: session without a confirmed phone; enter: verified and linked;
 * unlinked: phone verified but no employee row.
 */
export async function resolveLoginGate(supabase, session) {
  if (!session?.user) return { step: 'welcome' };
  if (!hasConfirmedPhone(session.user) && !session.user.phone) {
    return { step: 'otp', session };
  }
  if (!hasConfirmedPhone(session.user)) {
    return { step: 'otp', session };
  }
  const found = await findEmployeeForAuthUser(supabase, session.user);
  if (found.employee) return { step: 'enter', employee: found.employee, reason: found.reason };
  return { step: 'unlinked', reason: found.reason || 'not_found' };
}
