import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import db from '@/db/database';

const mockRpc = vi.fn();
const realtimeHandlers = new Map();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args) => mockRpc(...args),
    channel: vi.fn((name) => {
      const ch = {
        on: vi.fn((_ev, cfg, cb) => {
          realtimeHandlers.set(cfg.table, cb);
          return ch;
        }),
        subscribe: vi.fn(() => ch),
      };
      return ch;
    }),
  },
}));

describe('syncService — assembly_cards downlink & realtime', () => {
  beforeEach(async () => {
    await db.open();
    await db.assembly_cards.clear();
    mockRpc.mockReset();
    realtimeHandlers.clear();
  });

  it('syncAssemblyCards bulkPuts rows without wiping existing entries', async () => {
    await db.assembly_cards.put({
      id: 'existing-other',
      business_id: 'biz-other',
      menu_item_id: 999,
      card: { recipe_name: 'Old', ingredients: [] },
      updated_at: '2026-11-29T00:00:00Z',
    });

    mockRpc.mockResolvedValueOnce({
      data: [
        {
          id: 'card-1',
          business_id: 'biz-1',
          menu_item_id: 101,
          version_no: 2,
          plating_media_url: 'data:image/webp;base64,AAA',
          card: { recipe_name: 'קערת סביח', bom_version: 2, complete: true, ingredients: [], steps: [] },
          updated_at: '2026-11-29T12:00:00Z',
        },
      ],
      error: null,
    });

    const { syncAssemblyCards } = await import('../syncService');
    const res = await syncAssemblyCards('biz-1');

    expect(res.success).toBe(true);
    expect(res.count).toBe(1);
    expect(mockRpc).toHaveBeenCalledWith('get_assembly_cards_for_sync', { p_business_id: 'biz-1' });
    expect(await db.assembly_cards.get('existing-other')).toBeDefined();
    expect((await db.assembly_cards.get('card-1'))?.card?.bom_version).toBe(2);
  });

  it('subscribeToAllChanges includes assembly_cards and writes realtime updates to Dexie', async () => {
    const { subscribeToAllChanges } = await import('../syncService');
    subscribeToAllChanges('biz-1');

    const handler = realtimeHandlers.get('assembly_cards');
    expect(handler).toBeTypeOf('function');

    await handler({
      eventType: 'UPDATE',
      new: {
        id: 'card-rt',
        business_id: 'biz-1',
        menu_item_id: 202,
        version_no: 3,
        card: { recipe_name: 'טוסט', bom_version: 3, complete: true, ingredients: [] },
        updated_at: '2026-11-29T12:05:00Z',
      },
    });

    const stored = await db.assembly_cards.get('card-rt');
    expect(stored?.version_no).toBe(3);
    expect(stored?.card?.recipe_name).toBe('טוסט');
  });
});
