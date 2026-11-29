import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ELEVATION_STORAGE_KEY,
  isPosLocation,
  readStoredElevation,
  writeStoredElevation,
  clearStoredElevation,
  validateElevationToken,
  endElevationSession,
} from '@/lib/managerElevation';

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: vi.fn() },
}));

vi.mock('@/lib/deviceId', async () => {
  const actual = await vi.importActual('@/lib/deviceId');
  return { ...actual, getDeviceId: () => 'device-1' };
});

import { supabase } from '@/lib/supabase';

describe('manager elevation helpers', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('treats only the cashier POS routes as POS', () => {
    expect(isPosLocation('/')).toBe(true);
    expect(isPosLocation('/menu-ordering-interface')).toBe(true);
    expect(isPosLocation('/mode-selection')).toBe(false);
    expect(isPosLocation('/kds')).toBe(false);
    expect(isPosLocation('/kiosk')).toBe(false);
  });

  it('stores a token in sessionStorage, not a bare boolean', () => {
    writeStoredElevation({ token: 'tok-abc', expiresAt: '2030-01-01T00:00:00Z' });
    expect(sessionStorage.getItem(ELEVATION_STORAGE_KEY)).toContain('tok-abc');
    expect(readStoredElevation()).toEqual({ token: 'tok-abc', expiresAt: '2030-01-01T00:00:00Z' });
    clearStoredElevation();
    expect(readStoredElevation()).toBeNull();
  });

  it('validateElevationToken trusts only a successful RPC', async () => {
    supabase.rpc.mockResolvedValue({
      data: { valid: true, id: 'e1', name: 'Dana', access_level: 'owner', elevation_token: 'tok-abc', elevation_expires_at: '2030-01-01T00:00:00Z' },
      error: null,
    });
    const ok = await validateElevationToken('tok-abc');
    expect(supabase.rpc).toHaveBeenCalledWith('validate_manager_elevation', { p_token: 'tok-abc', p_device_id: 'device-1' });
    expect(ok.ok).toBe(true);
    expect(ok.employee.name).toBe('Dana');

    supabase.rpc.mockResolvedValue({ data: { valid: false, reason: 'expired' }, error: null });
    const bad = await validateElevationToken('tok-abc');
    expect(bad.ok).toBe(false);
  });

  it('ends elevation through the server RPC', async () => {
    supabase.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const res = await endElevationSession('tok-abc', 'pos');
    expect(supabase.rpc).toHaveBeenCalledWith('end_manager_elevation', {
      p_token: 'tok-abc',
      p_device_id: 'device-1',
      p_reason: 'pos',
    });
    expect(res.ok).toBe(true);
  });
});
