import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { loginMethodFromSettings, normalizeLoginMethod } from '../loginMethod';
import { isAllowedWebAuthnOrigin, resolveWebAuthnRpId } from '../webauthnRp';

const here = dirname(fileURLToPath(import.meta.url));
const frontend = join(here, '../../..');

describe('login_method', () => {
  it('defaults to qr and only accepts pin as the other value', () => {
    expect(normalizeLoginMethod(undefined)).toBe('qr');
    expect(normalizeLoginMethod('qr')).toBe('qr');
    expect(loginMethodFromSettings({})).toBe('qr');
    expect(loginMethodFromSettings({ login_method: 'pin' })).toBe('pin');
    expect(loginMethodFromSettings({ login_method: 'both' })).toBe('qr');
  });

  it('stores the setting in businesses.settings and hides the other method in every auth UI', () => {
    const settings = readFileSync(join(frontend, 'src/components/settings/SecuritySettings.tsx'), 'utf8');
    expect(settings).toContain('login_method');
    expect(settings).toContain('data-testid="login-method-setting"');

    const pinPad = readFileSync(join(frontend, 'src/components/maya/PINPad.tsx'), 'utf8');
    expect(pinPad).toContain("loginMethod !== 'pin'");
    expect(pinPad).toContain("loginMethod === 'pin'");
    expect(pinPad).toContain('login-qr-panel');

    const modal = readFileSync(join(frontend, 'src/components/PinCodeModal.jsx'), 'utf8');
    expect(modal).toContain("loginMethod !== 'pin'");
    expect(modal).toContain("loginMethod === 'pin'");
    expect(modal).toContain('max-h-[min(92dvh,720px)]');

    const maya = readFileSync(join(frontend, 'src/components/maya/MayaGatewayComplete.tsx'), 'utf8');
    expect(maya).toContain('loginMethodFromSettings');
    expect(maya).toContain('סרקו את הקוד בטלפון כדי להיכנס');
    const gateway = readFileSync(join(frontend, 'src/components/LoginGateway.tsx'), 'utf8');
    expect(gateway).toContain('חזור לכניסת QR');

    const approve = readFileSync(join(frontend, 'src/pages/approve/ManagerApprovePage.jsx'), 'utf8');
    expect(approve).toContain('approve-face-scan');
    expect(approve).toContain('PhoneOtpForm');
    expect(approve).not.toContain('approve-pin-form');
    expect(approve).not.toContain('pinMode');
  });
});

describe('invite lookup RPC (unapplied)', () => {
  it('prepares a SECURITY DEFINER function that returns only name, masked phone, and business name', () => {
    const sql = readFileSync(
      join(frontend, 'supabase/migrations/20261129130000_get_employee_invite_by_token.sql'),
      'utf8',
    );
    const down = readFileSync(
      join(frontend, 'supabase/migrations_down/20261129130000_get_employee_invite_by_token.down.sql'),
      'utf8',
    );
    expect(sql).toContain('SECURITY DEFINER');
    expect(sql).toContain('get_employee_invite_by_token');
    expect(sql).toContain('employee_name');
    expect(sql).toContain('masked_phone');
    expect(sql).toContain('business_name');
    expect(sql).toContain('GRANT EXECUTE');
    expect(sql).toContain("r.phone_e164");
    expect(sql).not.toContain("'phone_e164'");
    expect(down).toContain('DROP FUNCTION IF EXISTS public.get_employee_invite_by_token(text)');

    const client = readFileSync(join(frontend, 'src/lib/employeeInvite.js'), 'utf8');
    expect(client).toContain("rpc('get_employee_invite_by_token'");
  });
});

describe('webauthn rp allowlist', () => {
  it('allows localhost and the Tailscale preview host over HTTPS', () => {
    expect(resolveWebAuthnRpId('localhost')).toBe('localhost');
    expect(resolveWebAuthnRpId('127.0.0.1')).toBe('localhost');
    expect(resolveWebAuthnRpId('max.tail9a5357.ts.net')).toBe('max.tail9a5357.ts.net');
    expect(isAllowedWebAuthnOrigin('https://max.tail9a5357.ts.net:4028')).toBe(true);
    expect(isAllowedWebAuthnOrigin('http://localhost:3000')).toBe(true);
    expect(isAllowedWebAuthnOrigin('http://example.com')).toBe(false);
    expect(resolveWebAuthnRpId('evil.example')).toBeNull();
  });

  it('replaces the 501 stub with a real local webauthn function', () => {
    const src = readFileSync(join(frontend, 'supabase/functions/webauthn/index.ts'), 'utf8');
    expect(src).toContain('@simplewebauthn/server');
    expect(src).toContain('start_register');
    expect(src).toContain('finish_assert');
    expect(src).toContain('webauthn_challenges');
    expect(src).not.toContain("reason: 'migration_not_applied'");
  });
});
