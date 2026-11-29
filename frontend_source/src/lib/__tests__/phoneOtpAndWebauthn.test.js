import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { normalizePhoneE164 } from '../phoneOtp';
import { getWebAuthnRpId, isSecureAppContext, isWebAuthnAvailable } from '../secureContext';
import { isAllowedWebAuthnOrigin, resolveWebAuthnRpId } from '../webauthnRp';

const here = dirname(fileURLToPath(import.meta.url));

describe('normalizePhoneE164', () => {
  it('normalizes Israeli local and dashed forms to +972', () => {
    expect(normalizePhoneE164('054-831-7887')).toBe('+972548317887');
    expect(normalizePhoneE164('+972 54-831-7887')).toBe('+972548317887');
    expect(normalizePhoneE164('548317887')).toBe('+972548317887');
  });
});

describe('secure context / WebAuthn availability', () => {
  it('treats a non-HTTPS tailnet IP as insecure and without WebAuthn', () => {
    const fake = { isSecureContext: false, location: { hostname: '100.127.14.15' } };
    expect(isSecureAppContext(fake)).toBe(false);
    expect(isWebAuthnAvailable(fake)).toBe(false);
    const secure = { isSecureContext: true, location: { hostname: 'max.tail9a5357.ts.net' }, PublicKeyCredential: function () {} };
    expect(isSecureAppContext(secure)).toBe(true);
    expect(getWebAuthnRpId(secure)).toBe('max.tail9a5357.ts.net');
  });

  it('uses localhost as rpId when there is no window hostname', () => {
    expect(getWebAuthnRpId()).toBe('localhost');
  });
});

describe('unapplied migration contracts', () => {
  it('defines mapping and credential tables and is documented as not applied', () => {
    const sql = readFileSync(
      join(here, '../../../supabase/migrations/20261129100000_webauthn_and_phone_mapping.sql'),
      'utf8',
    );
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.employee_auth_identities');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.webauthn_credentials');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.webauthn_challenges');
    expect(sql).toMatch(/Do not apply/i);
    expect(sql).not.toContain('ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY');
    expect(sql).not.toMatch(/UPDATE\s+.*pin_code/i);
  });
});

describe('approve page source', () => {
  it('offers phone OTP and passkey with OTP fallback', () => {
    const src = readFileSync(join(here, '../../pages/approve/ManagerApprovePage.jsx'), 'utf8');
    expect(src).toContain('PhoneOtpForm');
    expect(src).toContain('isManagerEmployee');
    expect(src).toContain('isWebAuthnAvailable');
    expect(src).toContain('assertPasskey');
    expect(src).not.toMatch(/\bPIN\b/);
  });
});

describe('Tailscale preview WebAuthn origin', () => {
  it('allows https://max.tail9a5357.ts.net:4028 and uses the hostname as rpId', () => {
    expect(isAllowedWebAuthnOrigin('https://max.tail9a5357.ts.net:4028')).toBe(true);
    expect(resolveWebAuthnRpId('max.tail9a5357.ts.net')).toBe('max.tail9a5357.ts.net');
    expect(getWebAuthnRpId({ location: { hostname: 'max.tail9a5357.ts.net' } })).toBe('max.tail9a5357.ts.net');
  });
});
