import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

vi.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

const startRegistration = vi.fn();
const startAuthentication = vi.fn();
vi.mock('@simplewebauthn/browser', () => ({
  startRegistration: (...args) => startRegistration(...args),
  startAuthentication: (...args) => startAuthentication(...args),
}));

vi.mock('@/lib/secureContext', () => ({
  getWebAuthnRpId: () => 'max.tail9a5357.ts.net',
  isWebAuthnAvailable: () => true,
}));

import { supabase } from '@/lib/supabase';
import {
  classifyClientWebAuthnError,
  passkeyErrorMessage,
  completePasskeyRegistration,
  registerPasskey,
} from '../webauthnClient';

const here = dirname(fileURLToPath(import.meta.url));

describe('classifyClientWebAuthnError and passkeyErrorMessage', () => {
  it('classifies Safari failures by error name and surfaces that name in the message', () => {
    const notAllowed = classifyClientWebAuthnError({ name: 'NotAllowedError', message: 'user gesture' }, 'register');
    expect(notAllowed.reason).toBe('not_allowed');
    expect(notAllowed.errorName).toBe('NotAllowedError');
    const msg = passkeyErrorMessage(notAllowed, (s, ...a) => s.replace('{0}', a[0] ?? ''), 'register');
    expect(msg).toContain('NotAllowedError');
    expect(msg).toMatch(/לחצו שוב/);

    const already = classifyClientWebAuthnError({ name: 'InvalidStateError', message: 'already' }, 'register');
    expect(already.reason).toBe('already_registered');
    expect(passkeyErrorMessage(already, (s) => s, 'register')).toMatch(/כבר שמורה/);
  });
});

describe('completePasskeyRegistration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabase.functions.invoke.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it('calls SimpleWebAuthn v14 with optionsJSON so Safari receives a valid publicKey', async () => {
    startRegistration.mockResolvedValue({ id: 'cred-1' });
    const start = { ok: true, options: { challenge: 'abc', user: { id: 'u' } } };
    const result = await completePasskeyRegistration(start);
    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: start.options });
    expect(supabase.functions.invoke).toHaveBeenCalledWith('webauthn', expect.objectContaining({
      body: expect.objectContaining({ action: 'finish_register' }),
    }));
    expect(result.ok).toBe(true);
  });

  it('does not hit the network again before startRegistration when options were prefetched', async () => {
    startRegistration.mockRejectedValue({ name: 'NotAllowedError', message: 'The operation either timed out or was not allowed.' });
    const start = { ok: true, options: { challenge: 'abc', user: { id: 'u' } } };
    const result = await registerPasskey(start);
    expect(supabase.functions.invoke).not.toHaveBeenCalledWith('webauthn', expect.objectContaining({
      body: expect.objectContaining({ action: 'start_register' }),
    }));
    expect(startRegistration).toHaveBeenCalledTimes(1);
    expect(result.reason).toBe('not_allowed');
    expect(result.errorName).toBe('NotAllowedError');
  });
});

describe('login and modal source contracts', () => {
  it('prefetches options on the login offer and uses the v14 optionsJSON API', () => {
    const login = readFileSync(join(here, '../../pages/login/LoginScreen.jsx'), 'utf8');
    const client = readFileSync(join(here, '../webauthnClient.js'), 'utf8');
    expect(login).toContain('startRegisterOptions');
    expect(login).toContain('registerOptionsRef');
    expect(login).toContain('passkeyErrorMessage');
    expect(login).toContain('already_registered');
    expect(client).toContain('startRegistration({ optionsJSON:');
    expect(client).toContain('startAuthentication({ optionsJSON:');
  });
});


describe('invoke surfaces the function body instead of a bare FunctionsHttpError', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads reason and errorName from a non-2xx function response', async () => {
    const { startAssertOptions } = await import('../webauthnClient');
    supabase.functions.invoke.mockResolvedValue({
      data: null,
      error: {
        name: 'FunctionsHttpError',
        message: 'Edge Function returned a non-2xx status code',
        context: {
          bodyUsed: false,
          json: async () => ({ ok: false, reason: 'error', errorName: 'TypeError', errorMessage: "Cannot read properties of undefined (reading 'id')" }),
        },
      },
    });
    const result = await startAssertOptions();
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('error');
    expect(result.errorName).toBe('TypeError');
    expect(result.errorMessage).toMatch(/Cannot read properties/);
  });
});

describe('edge function source', () => {
  it('verifies assertions with the v11 credential field, not the old authenticator shape', () => {
    const src = readFileSync(join(here, '../../../supabase/functions/webauthn/index.ts'), 'utf8');
    expect(src).toContain('credential: {');
    expect(src).toContain('id: cred.credential_id');
    expect(src).not.toMatch(/authenticator:\s*\{/);
  });
});
