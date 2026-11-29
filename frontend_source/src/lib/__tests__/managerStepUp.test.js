import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: vi.fn(), auth: { getSession: vi.fn() } },
}));

vi.mock('@/lib/deviceId', async () => {
  const actual = await vi.importActual('@/lib/deviceId');
  return { ...actual, getDeviceId: () => 'device-1', getDeviceLabel: () => 'test-station' };
});

import { supabase } from '@/lib/supabase';
import { isManagerEmployee } from '@/lib/appVisibility';
import {
  faceMatchesSignedInManager,
  embeddingToVectorString,
  resolveSignedInManager,
  verifyFaceAgainstManager,
  elevateWithSignedInSession,
  approveChallengeWithSession,
  managerHasStoredFace,
  enrollManagerFace,
  shouldIgnoreSudoBackdropClose,
} from '@/lib/managerStepUp';

const here = dirname(fileURLToPath(import.meta.url));
const manager = { id: 'mgr-1', name: 'Dana', access_level: 'owner', business_id: 'biz-1' };
const cashier = { id: 'emp-2', name: 'Avi', access_level: 'worker', business_id: 'biz-1' };
const unit = () => Array(128).fill(0.1);

describe('isManagerEmployee helper used by step-up', () => {
  it('treats owner/manager as managers and workers as not', () => {
    expect(isManagerEmployee(manager)).toBe(true);
    expect(isManagerEmployee(cashier)).toBe(false);
  });
});

describe('faceMatchesSignedInManager', () => {
  it('requires the scanned employee to be the signed-in manager', () => {
    expect(faceMatchesSignedInManager({ id: 'mgr-1' }, manager)).toBe(true);
    expect(faceMatchesSignedInManager({ id: 'emp-2' }, manager)).toBe(false);
    expect(faceMatchesSignedInManager(null, manager)).toBe(false);
  });
});

describe('embeddingToVectorString', () => {
  it('accepts only 128-d embeddings', () => {
    expect(embeddingToVectorString([0, 1])).toBe(null);
    const text = embeddingToVectorString(unit());
    expect(text.startsWith('[')).toBe(true);
    expect(text.split(',').length).toBe(128);
  });
});

describe('resolveSignedInManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not allow approval from a kiosk manager without a Supabase session', async () => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: null } });
    const result = await resolveSignedInManager({ client: supabase, currentUser: manager });
    expect(result.manager).toEqual(manager);
    expect(result.hasAuthSession).toBe(false);
    expect(result.canApproveWithSession).toBe(false);
  });

  it('allows approval when the Supabase session maps to a manager', async () => {
    const user = { id: 'auth-1' };
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user } } });
    supabase.from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: manager, error: null }),
        }),
      }),
    }));
    const result = await resolveSignedInManager({ client: supabase, currentUser: null });
    expect(result.hasAuthSession).toBe(true);
    expect(result.canApproveWithSession).toBe(true);
    expect(result.manager.id).toBe('mgr-1');
  });
});

describe('verifyFaceAgainstManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('accepts a scan that matches the signed-in manager', async () => {
    supabase.rpc.mockResolvedValue({
      data: [{ id: 'mgr-1', name: 'Dana', business_id: 'biz-1', similarity: 0.9 }],
      error: null,
    });
    const result = await verifyFaceAgainstManager({
      client: supabase,
      embedding: unit(),
      manager,
    });
    expect(supabase.rpc).toHaveBeenCalledWith('match_employee_face', expect.objectContaining({
      match_count: 5,
    }));
    expect(result.ok).toBe(true);
  });

  it('rejects a scan that matches a different employee', async () => {
    supabase.rpc.mockResolvedValue({
      data: [{ id: 'emp-2', name: 'Avi', business_id: 'biz-1', similarity: 0.92 }],
      error: null,
    });
    const result = await verifyFaceAgainstManager({
      client: supabase,
      embedding: unit(),
      manager,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('mismatch');
  });

  it('reports not_enrolled when no descriptor is stored for the manager', async () => {
    supabase.rpc.mockResolvedValue({ data: [], error: null });
    supabase.from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          not: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    }));
    const result = await verifyFaceAgainstManager({
      client: supabase,
      embedding: unit(),
      manager,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('not_enrolled');
  });
});

describe('managerHasStoredFace and enrollManagerFace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('treats a row with a non-null face_embedding as enrolled without reading the vector', async () => {
    supabase.from = vi.fn(() => ({
      select: (cols) => {
        expect(cols).toBe('id');
        return {
          eq: () => ({
            not: (col, op, val) => {
              expect(col).toBe('face_embedding');
              expect(op).toBe('is');
              expect(val).toBe(null);
              return { maybeSingle: async () => ({ data: { id: 'mgr-1' }, error: null }) };
            },
          }),
        };
      },
    }));
    await expect(managerHasStoredFace({ client: supabase, managerId: 'mgr-1' })).resolves.toBe(true);
  });

  it('stores a descriptor through the existing update_employee_face RPC', async () => {
    supabase.rpc.mockResolvedValue({ data: { success: true, id: 'mgr-1' }, error: null });
    const result = await enrollManagerFace({ client: supabase, managerId: 'mgr-1', embedding: unit() });
    expect(result.ok).toBe(true);
    expect(supabase.rpc).toHaveBeenCalledWith('update_employee_face', expect.objectContaining({
      p_employee_id: 'mgr-1',
    }));
    const args = supabase.rpc.mock.calls[0][1];
    expect(args.p_embedding.startsWith('[')).toBe(true);
    expect(args.p_embedding).not.toMatch(/eyJ/);
  });
});

describe('elevateWithSignedInSession and approveChallengeWithSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates, approves, and consumes a challenge without a PIN', async () => {
    supabase.rpc
      .mockResolvedValueOnce({ data: { ok: true, token: 'chal-1', expires_at: '2030-01-01' }, error: null })
      .mockResolvedValueOnce({ data: { ok: true, approver_name: 'Dana' }, error: null })
      .mockResolvedValueOnce({
        data: { valid: true, id: 'mgr-1', name: 'Dana', access_level: 'owner', elevation_token: 'elev-1' },
        error: null,
      });
    const result = await elevateWithSignedInSession({ purpose: 'sudo', featureName: 'עריכת תפריט' });
    expect(supabase.rpc).toHaveBeenCalledWith('create_manager_approval_challenge', expect.any(Object));
    expect(supabase.rpc).toHaveBeenCalledWith('approve_manager_approval_challenge', expect.objectContaining({
      p_token: 'chal-1',
      p_approver_pin: null,
    }));
    expect(supabase.rpc).toHaveBeenCalledWith('consume_manager_approval_challenge', expect.objectContaining({
      p_token: 'chal-1',
    }));
    expect(result.ok).toBe(true);
    expect(result.elevationToken).toBe('elev-1');
  });

  it('approves an existing phone challenge without consuming it', async () => {
    supabase.rpc.mockResolvedValue({ data: { ok: true, approver_name: 'Dana' }, error: null });
    const result = await approveChallengeWithSession('chal-2');
    expect(result.ok).toBe(true);
    expect(supabase.rpc).toHaveBeenCalledWith('approve_manager_approval_challenge', expect.objectContaining({
      p_token: 'chal-2',
      p_approver_pin: null,
    }));
    expect(supabase.rpc).not.toHaveBeenCalledWith('consume_manager_approval_challenge', expect.anything());
  });

  it('surfaces auth_required when the server has no signed-in manager', async () => {
    supabase.rpc.mockResolvedValue({ data: { ok: false, reason: 'auth_required' }, error: null });
    const result = await approveChallengeWithSession('chal-3');
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('auth_required');
  });
});

describe('edit-screen source contracts', () => {
  it('shows the existing face scan on PinCodeModal when a manager session exists, and keeps SMS off that modal', () => {
    const src = readFileSync(join(here, '../../components/PinCodeModal.jsx'), 'utf8');
    expect(src).toContain('FaceScannerReusable');
    expect(src).toContain('elevateWithSignedInSession');
    expect(src).toContain('verifyFaceAgainstManager');
    expect(src).toContain('canApproveWithSession');
    expect(src).toContain('approve-face-scan');
    expect(src).toContain('appearance="light"');
    expect(src).toContain('onTimeout');
    expect(src).toContain('startAssertOptions');
    expect(src).toContain('enrollManagerFace');
    expect(src).toContain('not_enrolled');
    expect(src).toContain('approve-enroll-face');
    expect(src).toContain('afterVerifiedFallback');
    expect(src).toContain('requestBackdropClose');
    expect(src).toContain('shouldIgnoreSudoBackdropClose');
    expect(src).toContain('enrollScannerReady');
    expect(src).toContain('managerHasStoredFace');
    expect(src).toMatch(/useEffect\(\(\) => \{[\s\S]*justOpened[\s\S]*\}, \[isOpen\]\)/);
    const faceFn = src.slice(src.indexOf('const handleFaceScan'), src.indexOf('const handleEnrollFaceScan'));
    expect(faceFn).toContain('verifyFaceAgainstManager');
    expect(faceFn).toContain('completeWithSession');
    expect(faceFn).not.toContain('assertPasskey');
    expect(src).not.toContain('PhoneOtpForm');
    expect(src).not.toContain('sendOtp');
  });

  it('uses face scan on the approve page and only falls back to SMS when there is no session', () => {
    const src = readFileSync(join(here, '../../pages/approve/ManagerApprovePage.jsx'), 'utf8');
    expect(src).toContain('FaceScannerReusable');
    expect(src).toContain('verifyFaceAgainstManager');
    expect(src).toContain('canApproveWithSession');
    expect(src).toContain('approve-face-scan');
    expect(src).toContain('PhoneOtpForm');
    expect(src).toContain('isWebAuthnAvailable');
    expect(src).toContain('assertPasskey');
    expect(src).toContain('appearance="light"');
    expect(src).toContain('onTimeout');
  });

  it('lets an already elevated manager edit the typographic POS without opening the unlock modal', () => {
    const pos = readFileSync(join(here, '../../pages/menu-ordering-interface/index.jsx'), 'utf8');
    const item = readFileSync(join(here, '../../pages/menu-ordering-interface/components/ModifierModal.jsx'), 'utf8');
    expect(pos).toContain('useManagerElevation');
    expect(pos).toContain('isElevated');
    expect(pos).toContain('beginElevation');
    expect(item).toContain('useManagerElevation');
    expect(item).toContain('isElevated');
  });
});


describe('shouldIgnoreSudoBackdropClose', () => {
  it('blocks a click-through after a fallback so enrollment can stay in the same modal', () => {
    expect(shouldIgnoreSudoBackdropClose({ pendingFaceEnroll: true, step: 'scan', now: 5, ignoreBackdropUntil: 0 })).toBe(true);
    expect(shouldIgnoreSudoBackdropClose({ pendingFaceEnroll: false, step: 'enroll_scan', now: 5, ignoreBackdropUntil: 0 })).toBe(true);
    expect(shouldIgnoreSudoBackdropClose({ pendingFaceEnroll: false, step: 'scan', now: 5, ignoreBackdropUntil: 10 })).toBe(true);
    expect(shouldIgnoreSudoBackdropClose({ pendingFaceEnroll: false, step: 'scan', now: 20, ignoreBackdropUntil: 10 })).toBe(false);
  });
});
