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

export async function requestPhoneOtp(phone) {
  const e164 = normalizePhoneE164(phone);
  if (!e164 || e164.length < 11) {
    return { ok: false, reason: 'invalid_phone' };
  }
  const { error } = await supabase.auth.signInWithOtp({
    phone: e164,
    options: { shouldCreateUser: true },
  });
  if (error) {
    return { ok: false, reason: 'otp_send_failed', message: error.message };
  }
  return { ok: true, phone: e164 };
}

export async function verifyPhoneOtp(phone, code) {
  const e164 = normalizePhoneE164(phone);
  const token = String(code || '').replace(/\D/g, '');
  if (!e164 || token.length < 4) {
    return { ok: false, reason: 'invalid_code' };
  }
  const { data, error } = await supabase.auth.verifyOtp({
    phone: e164,
    token,
    type: 'sms',
  });
  if (error || !data?.session) {
    return { ok: false, reason: 'otp_verify_failed' };
  }
  return { ok: true, session: data.session, user: data.user };
}
