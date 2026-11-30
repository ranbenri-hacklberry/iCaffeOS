import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import db from '@/db/database';

const mockRpc = vi.fn();
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args) => mockRpc(...args),
  },
}));

describe('offlineQueue double replay safety', () => {
  beforeEach(async () => {
    await db.open();
    await db.offline_queue_v3.clear();
    mockRpc.mockReset();
    Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
  });

  it('blocks duplicate CREATE_ORDER phantom replays and skips completed actions on double syncQueue', async () => {
    await db.offline_queue_v3.add({
      type: 'CREATE_ORDER',
      status: 'pending',
      createdAt: new Date().toISOString(),
      table: 'orders',
      recordId: 'local-1',
      payload: { localOrderId: 'local-1', p_business_id: 'biz-1', p_items: [] },
    });

    // Simulate environments without navigator.locks by testing fallback or locking stub
    globalThis.navigator.locks = {
      request: async (_name, _opts, fn) => fn({}),
    };

    const { syncQueue, getPendingActions } = await import('../offlineQueue');
    const first = await syncQueue();
    const second = await syncQueue();

    expect(first.synced).toBe(0);
    expect(second.synced).toBe(0);
    expect(mockRpc).not.toHaveBeenCalled();
    expect(await getPendingActions()).toHaveLength(0);
  });
});
