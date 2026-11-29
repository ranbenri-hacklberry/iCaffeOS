import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it, vi } from 'vitest';
import {
  maskPhone,
  normalizePhoneE164,
  buildInviteUrl,
  isInviteSmsDryRun,
  isApprovedTestPhone,
  sendInviteSms,
  createEmployeeInvite,
} from '../employeeInvite';

const here = dirname(fileURLToPath(import.meta.url));

describe('employee invite helpers', () => {
  it('normalizes and masks Israeli phone numbers', () => {
    expect(normalizePhoneE164('054-831-7887')).toBe('+972548317887');
    expect(maskPhone('+972548317887')).toBe('***7887');
    expect(isApprovedTestPhone('054-831-7887')).toBe(true);
    expect(isApprovedTestPhone('050-000-0000')).toBe(false);
  });

  it('builds /invite?t= links', () => {
    expect(buildInviteUrl('abc123', 'https://max.tail9a5357.ts.net:4028')).toBe(
      'https://max.tail9a5357.ts.net:4028/invite?t=abc123',
    );
  });

  it('defaults to SMS dry-run and never calls the sender', async () => {
    expect(isInviteSmsDryRun()).toBe(true);
    const sendSms = vi.fn(async () => ({ success: true }));
    const result = await sendInviteSms({
      phone: '054-831-7887',
      name: 'Ran',
      link: 'https://example.test/invite?t=x',
      sendSms,
    });
    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.masked).toBe('***7887');
    expect(sendSms).not.toHaveBeenCalled();
  });

  it('returns migration_not_applied when the invite table is missing', async () => {
    const supabase = {
      from() {
        return {
          insert() {
            return {
              select() {
                return {
                  async single() {
                    return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
                  },
                };
              },
            };
          },
        };
      },
    };
    const result = await createEmployeeInvite({ supabase, name: 'Dana', phone: '0548317887' });
    expect(result.reason).toBe('migration_not_applied');
    expect(result.token).toBeTruthy();
    expect(result.phone_e164).toBe('+972548317887');
  });
});

describe('unapplied invite migration', () => {
  it('folds employee_invites into the webauthn migration without applying employees RLS', () => {
    const sql = readFileSync(
      join(here, '../../../supabase/migrations/20261129100000_webauthn_and_phone_mapping.sql'),
      'utf8',
    );
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.employee_invites');
    expect(sql).toContain('phone_e164');
    expect(sql).toMatch(/Do not apply/i);
    expect(sql).not.toContain('ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY');
  });
});

describe('login and invite page source', () => {
  it('makes Continue with Google the primary login action and hides email/password', () => {
    const src = readFileSync(join(here, '../../pages/login/LoginScreen.jsx'), 'utf8');
    expect(src).toContain('<bdi>Google</bdi>');
    expect(src).toContain("tr('המשך עם')");
    expect(src).toContain('signInWithGoogle');
    expect(src).toContain("searchParams.get('dev') === '1'");
    expect(src).toContain('dev-admin-fallback');
    expect(src).toContain('google-login-button');
    expect(src).toContain('justify-center');
    // email/password form exists only behind the ?dev=1 flag
    expect(src).toContain('showDevFallback && !booting && !otpStep');
    expect(src).toContain('dev-admin-fallback');
  });

  it('accepts invites at /invite after Google, then OTP, then a passkey offer', () => {
    const src = readFileSync(join(here, '../../pages/login/EmployeeInvitePage.jsx'), 'utf8');
    expect(src).toContain('<bdi>Google</bdi>');
    expect(src).toContain("tr('המשך עם')");
    expect(src).toContain('PhoneOtpForm');
    expect(src).toContain('registerPasskey');
    expect(src).toContain('employee-invite-page');
    expect(src).toContain('invite-details');
    const routes = readFileSync(join(here, '../../Routes.jsx'), 'utf8');
    expect(routes).toContain('path="/invite"');
    expect(routes).toContain('EmployeeInvitePage');
  });

  it('routes manager invite SMS through the dry-run helper', () => {
    for (const file of ['EmployeeManager.jsx', 'EmployeeManagerEnhanced.jsx']) {
      const src = readFileSync(join(here, `../../components/manager/${file}`), 'utf8');
      expect(src).toContain('sendInviteSms');
      expect(src).toContain('buildInviteUrl');
      expect(src).not.toContain('/complete-profile?id=');
      expect(src).not.toMatch(/await sendSms\(/);
    }
  });
});

describe('Google provider preflight', () => {
  it('does not start an OAuth redirect when GoTrue says Google is disabled', async () => {
    const { isGoogleProviderEnabled, signInWithGoogle } = await import('../employeeInvite');
    expect(isGoogleProviderEnabled({ external: { google: false } })).toBe(false);
    expect(isGoogleProviderEnabled({ external: { google: true } })).toBe(true);
    const signInWithOAuth = vi.fn();
    const supabase = {
      supabaseUrl: 'http://127.0.0.1:54321',
      supabaseKey: 'anon',
      auth: { signInWithOAuth },
    };
    const fetcher = vi.fn(async () => ({
      ok: true,
      json: async () => ({ external: { google: false } }),
    }));
    const result = await signInWithGoogle(supabase, { fetcher });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('provider_disabled');
    expect(signInWithOAuth).not.toHaveBeenCalled();
  });

  it('keeps the user on login and invite with a Hebrew inline message', () => {
    const login = readFileSync(join(here, '../../pages/login/LoginScreen.jsx'), 'utf8');
    const invite = readFileSync(join(here, '../../pages/login/EmployeeInvitePage.jsx'), 'utf8');
    expect(login).toContain('fetchAuthProviderSettings');
    expect(login).toContain('כניסה עם Google עדיין לא הופעלה במערכת הזו');
    expect(login).toContain('google-provider-unavailable');
    expect(invite).toContain('fetchAuthProviderSettings');
    expect(invite).toContain('כניסה עם Google עדיין לא הופעלה במערכת הזו');
    expect(invite).toContain('google-provider-unavailable');
  });
});
