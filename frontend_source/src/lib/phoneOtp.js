import { supabase } from '@/lib/supabase';

/** Normalize Israeli and E.164 numbers to +972... Never logs the code. */
export function normalizePhoneE164(input) {
  const raw = String(input || '').trim();
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) {
    const rest = digits.slice(1).replace(/\D/g, '');
    return rest ? `+${rest}` : '';
  }
  const d = digits.replace(/\D/g, '');
  if (d.startsWith('972')) return `+${d}`;
  if (d.startsWith('0') && d.length >= 9) return `+972${d.slice(1)}`;
  if (d.length === 9 && d.startsWith('5')) return `+972${d}`;
  return d ? `+${d}` : '';
}

function phonesEqual(a, b) {
  const left = normalizePhoneE164(a);
  const right = normalizePhoneE164(b);
  return Boolean(left && right && left === right);
}

function userHasConfirmedPhone(user, phone) {
  if (!user) return false;
  const confirmed = Boolean(user.phone_confirmed_at || user.phone_confirmed || user.user_metadata?.phone_verified === true);
  if (!confirmed || !user.phone) return false;
  if (!phone) return true;
  return phonesEqual(user.phone, phone);
}

/**
 * Send an OTP. If the user already has a session (e.g. after Google), attach the
 * number with type phone_change so the phone is stored on the same auth user.
 * If the number already belongs to another user, fall back to sign-in OTP.
 * Never logs the code.
 */
export async function requestPhoneOtp(phone, client = supabase) {
  const e164 = normalizePhoneE164(phone);
  if (!e164 || e164.length < 11) {
    return { ok: false, reason: 'invalid_phone' };
  }

  const { data: sessionData } = await client.auth.getSession();
  const user = sessionData?.session?.user;
  if (userHasConfirmedPhone(user, e164)) {
    return {
      ok: true,
      phone: e164,
      alreadyConfirmed: true,
      verifyType: 'sms',
      session: sessionData.session,
      user,
    };
  }

  if (user && sessionData.session) {
    const { error: updateError } = await client.auth.updateUser({ phone: e164 });
    if (!updateError) {
      return { ok: true, phone: e164, verifyType: 'phone_change' };
    }
    const msg = String(updateError.message || '').toLowerCase();
    const taken = msg.includes('already') || msg.includes('registered') || msg.includes('exists');
    if (!taken) {
      return { ok: false, reason: 'otp_send_failed', message: updateError.message };
    }
    // Phone belongs to another auth user — continue as that user via SMS OTP.
  }

  const { error } = await client.auth.signInWithOtp({
    phone: e164,
    options: { shouldCreateUser: true },
  });
  if (error) {
    return { ok: false, reason: 'otp_send_failed', message: error.message };
  }
  return { ok: true, phone: e164, verifyType: 'sms' };
}

export async function verifyPhoneOtp(phone, code, verifyType = 'sms', client = supabase) {
  const e164 = normalizePhoneE164(phone);
  const token = String(code || '').replace(/\D/g, '');
  if (!e164 || token.length < 4) {
    return { ok: false, reason: 'invalid_code' };
  }
  const type = verifyType === 'phone_change' ? 'phone_change' : 'sms';
  const { data, error } = await client.auth.verifyOtp({
    phone: e164,
    token,
    type,
  });
  if (error || !data?.session) {
    return { ok: false, reason: 'otp_verify_failed' };
  }
  return { ok: true, session: data.session, user: data.user };
}
