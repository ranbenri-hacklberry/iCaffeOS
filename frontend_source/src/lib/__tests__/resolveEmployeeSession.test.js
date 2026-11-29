import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it, vi } from 'vitest';
import {
  hasConfirmedPhone,
  matchEmployeeToAuthUser,
  phonesMatch,
  resolveLoginGate,
} from '../resolveEmployeeSession';
import { requestPhoneOtp, verifyPhoneOtp } from '../phoneOtp';

const here = dirname(fileURLToPath(import.meta.url));

describe('employee matching and login gate', () => {
  const rani = {
    id: 'emp-rani',
    name: 'רני',
    phone: '0501112416',
    whatsapp_phone: '0548317887',
    email: null,
    auth_user_id: null,
    is_active: true,
  };

  it('matches Israeli 0-prefix employee phones to +972 auth users', () => {
    expect(phonesMatch('0501112416', '+972501112416')).toBe(true);
    expect(phonesMatch('054-831-7887', '972548317887')).toBe(true);
    expect(phonesMatch('0501112416', '+972548317887')).toBe(false);
  });

  it('finds the employee by phone or whatsapp when auth_user_id is empty', () => {
    const byPhone = matchEmployeeToAuthUser([rani], { id: 'auth-1', phone: '+972501112416' });
    expect(byPhone?.id).toBe('emp-rani');
    const byWa = matchEmployeeToAuthUser([rani], { id: 'auth-2', phone: '+972548317887' });
    expect(byWa?.id).toBe('emp-rani');
  });

  it('prefers auth_user_id over a phone match', () => {
    const linked = { ...rani, auth_user_id: 'auth-9' };
    const other = { ...rani, id: 'emp-other', auth_user_id: 'auth-1', phone: '0500000000' };
    const match = matchEmployeeToAuthUser([linked, other], { id: 'auth-1', phone: '+972501112416' });
    expect(match?.id).toBe('emp-other');
  });

  it('treats phone_confirmed_at as verified even if metadata says otherwise', () => {
    expect(hasConfirmedPhone({
      phone: '972506242416',
      phone_confirmed_at: '2026-11-29T08:08:20Z',
      user_metadata: { phone_verified: false },
    })).toBe(true);
    expect(hasConfirmedPhone({ phone: '972506242416' })).toBe(false);
    expect(hasConfirmedPhone({ phone: '', phone_confirmed_at: '2026-11-29T08:08:20Z' })).toBe(false);
  });

  it('sends a verified-and-linked session straight into the app, not back to OTP', async () => {
    const employee = { ...rani, auth_user_id: 'auth-1' };
    const supabase = {
      from(table) {
        if (table !== 'employees') throw new Error(table);
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: employee, error: null };
                  },
                };
              },
            };
          },
        };
      },
    };
    const gate = await resolveLoginGate(supabase, {
      user: { id: 'auth-1', phone: '+972501112416', phone_confirmed_at: '2026-11-29T08:08:20Z' },
    });
    expect(gate.step).toBe('enter');
    expect(gate.employee.id).toBe('emp-rani');
  });

  it('asks for OTP after Google when the session has no phone', async () => {
    const gate = await resolveLoginGate({}, {
      user: { id: 'google-1', email: 'ranbenri@gmail.com', phone: '' },
    });
    expect(gate.step).toBe('otp');
  });
});

describe('requestPhoneOtp uses phone_change on an existing session', () => {
  it('calls updateUser instead of signInWithOtp when a Google session is present', async () => {
    const client = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: { user: { id: 'g1', email: 'a@b.c' } } } })),
        updateUser: vi.fn(async () => ({ data: {}, error: null })),
        signInWithOtp: vi.fn(),
      },
    };
    const result = await requestPhoneOtp('0501112416', client);
    expect(result).toMatchObject({ ok: true, verifyType: 'phone_change', phone: '+972501112416' });
    expect(client.auth.updateUser).toHaveBeenCalledWith({ phone: '+972501112416' });
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('falls back to sms sign-in when the phone already belongs to another user', async () => {
    const client = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: { user: { id: 'g1', email: 'a@b.c' } } } })),
        updateUser: vi.fn(async () => ({ error: { message: 'Phone already registered' } })),
        signInWithOtp: vi.fn(async () => ({ error: null })),
      },
    };
    const result = await requestPhoneOtp('0501112416', client);
    expect(result).toMatchObject({ ok: true, verifyType: 'sms' });
    expect(client.auth.signInWithOtp).toHaveBeenCalled();
  });

  it('does not send another SMS when this session already confirmed the same phone', async () => {
    const client = {
      auth: {
        getSession: vi.fn(async () => ({
          data: {
            session: {
              user: { id: 'p1', phone: '+972501112416', phone_confirmed_at: '2026-11-29T08:08:20Z' },
            },
          },
        })),
        updateUser: vi.fn(),
        signInWithOtp: vi.fn(),
      },
    };
    const result = await requestPhoneOtp('0501112416', client);
    expect(result.alreadyConfirmed).toBe(true);
    expect(client.auth.updateUser).not.toHaveBeenCalled();
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('verifies with type phone_change when requested', async () => {
    const client = {
      auth: {
        verifyOtp: vi.fn(async () => ({ data: { session: { access_token: 'x' }, user: { id: 'g1' } }, error: null })),
      },
    };
    const result = await verifyPhoneOtp('0501112416', '123456', 'phone_change', client);
    expect(result.ok).toBe(true);
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({
      phone: '+972501112416',
      token: '123456',
      type: 'phone_change',
    });
  });
});

describe('login screen no longer forces the OTP step after a verified session', () => {
  it('resolves the employee and enters instead of always setting otpStep', () => {
    const src = readFileSync(join(here, '../../pages/login/LoginScreen.jsx'), 'utf8');
    expect(src).toContain('resolveLoginGate');
    expect(src).toContain('finalizeLogin(gate.employee)');
    expect(src).toContain('login-passkey-assert');
    expect(src).toContain('handleSkipPasskey');
    expect(src).not.toMatch(/setOtpStep\(true\);\s*\}\s*\}\)\(\);/);
    expect(src).toContain("event === 'SIGNED_OUT'");
  });
});
