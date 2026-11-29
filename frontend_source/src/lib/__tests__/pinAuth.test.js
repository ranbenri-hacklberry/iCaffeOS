import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: vi.fn() },
}));

vi.mock('@/lib/deviceId', async () => {
  const actual = await vi.importActual('@/lib/deviceId');
  return { ...actual, getDeviceId: () => 'device-1' };
});

import { supabase } from '@/lib/supabase';
import { verifyManagerPinSecure, verifyEmployeePinSecure, pinFailureMessage } from '@/lib/pinAuth';

describe('pinAuth RPC wrappers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls verify_manager_pin_secure and never a client employees table query', async () => {
    supabase.rpc.mockResolvedValue({
      data: {
        valid: true,
        id: 'm1',
        name: 'Dana',
        access_level: 'owner',
        elevation_token: 'elev-1',
        elevation_expires_at: '2030-01-01T00:00:00Z',
      },
      error: null,
    });
    const result = await verifyManagerPinSecure('1234');
    expect(supabase.rpc).toHaveBeenCalledWith('verify_manager_pin_secure', {
      p_pin: '1234',
      p_device_id: 'device-1',
      p_business_id: null,
    });
    expect(supabase.from).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.elevationToken).toBe('elev-1');
    expect(result.employee.name).toBe('Dana');
  });

  it('maps server lockout and a missing RPC without inventing a user', async () => {
    supabase.rpc.mockResolvedValue({ data: { valid: false, reason: 'locked', attempts_remaining: 0 }, error: null });
    const locked = await verifyEmployeePinSecure('1234');
    expect(locked.ok).toBe(false);
    expect(locked.reason).toBe('locked');
    expect(locked.employee).toBeUndefined();
    expect(pinFailureMessage(locked, (s) => s)).toMatch(/נעולה/);

    supabase.rpc.mockResolvedValue({ data: null, error: { code: '42883', message: 'function does not exist' } });
    const missing = await verifyManagerPinSecure('1234');
    expect(missing.ok).toBe(false);
    expect(missing.reason).toBe('rpc_missing');
  });
});
