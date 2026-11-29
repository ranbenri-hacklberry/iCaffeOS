import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: vi.fn() },
}));

vi.mock('@/lib/deviceId', async () => {
  const actual = await vi.importActual('@/lib/deviceId');
  return { ...actual, getDeviceId: () => 'device-1', getDeviceLabel: () => 'test-station' };
});

import { supabase } from '@/lib/supabase';
import {
  createApprovalChallenge,
  pollApprovalStatus,
  consumeApprovalChallenge,
  approveApprovalChallenge,
  getApprovalUrl,
} from '@/lib/managerApproval';

describe('managerApproval helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a challenge, polls, and consumes an approval into an elevation token', async () => {
    supabase.rpc.mockResolvedValueOnce({
      data: { ok: true, token: 'chal-1', expires_at: '2030-01-01T00:00:00Z' },
      error: null,
    });
    const created = await createApprovalChallenge({ purpose: 'sudo', featureName: 'Settings' });
    expect(supabase.rpc).toHaveBeenCalledWith('create_manager_approval_challenge', expect.objectContaining({
      p_device_id: 'device-1',
      p_purpose: 'sudo',
      p_feature_name: 'Settings',
    }));
    expect(created.ok).toBe(true);
    expect(created.token).toBe('chal-1');
    expect(created.url).toContain('/approve?c=chal-1');

    supabase.rpc.mockResolvedValueOnce({ data: { ok: true, status: 'approved' }, error: null });
    const polled = await pollApprovalStatus('chal-1');
    expect(polled.status).toBe('approved');

    supabase.rpc.mockResolvedValueOnce({
      data: { valid: true, id: 'm1', name: 'Dana', access_level: 'owner', elevation_token: 'elev-1' },
      error: null,
    });
    const consumed = await consumeApprovalChallenge('chal-1');
    expect(supabase.rpc).toHaveBeenCalledWith('consume_manager_approval_challenge', {
      p_token: 'chal-1',
      p_device_id: 'device-1',
    });
    expect(consumed.ok).toBe(true);
    expect(consumed.elevationToken).toBe('elev-1');
  });

  it('approve requires the server role check and surfaces auth_required', async () => {
    supabase.rpc.mockResolvedValue({ data: { ok: false, reason: 'auth_required' }, error: null });
    const result = await approveApprovalChallenge('chal-1', null);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('auth_required');
  });

  it('builds an approve URL with the challenge token', () => {
    const url = getApprovalUrl('tok');
    expect(url).toContain('/approve?c=tok');
  });
});
