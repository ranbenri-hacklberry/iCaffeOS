import { describe, it, expect, vi, beforeEach } from 'vitest';

const { rpcMock, fromMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    from: fromMock,
  },
}));

import { fetchRecipeLinesSafe } from '../legacyRecipeBridge';

describe('L2: legacyRecipeBridge fetchRecipeLinesSafe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns BOM recipe lines directly when get_recipe_lines_for_menu_item is non-empty', async () => {
    rpcMock.mockResolvedValueOnce({
      data: [{ inventory_item_id: 501, qty_base: 60, base_unit: 'g' }],
      error: null,
    });

    const lines = await fetchRecipeLinesSafe('biz-1', 101);
    expect(lines).toEqual([{ inventory_item_id: 501, qty_base: 60, base_unit: 'g' }]);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith('get_recipe_lines_for_menu_item', {
      p_business_id: 'biz-1',
      p_menu_item_id: 101,
    });
  });

  it('falls back to get_legacy_recipe_links RPC when get_recipe_lines_for_menu_item returns empty', async () => {
    rpcMock
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: [{ inventory_item_id: 888 }], error: null });

    const lines = await fetchRecipeLinesSafe('biz-1', 202);
    expect(lines).toEqual([{ inventory_item_id: 888 }]);
    expect(rpcMock).toHaveBeenNthCalledWith(2, 'get_legacy_recipe_links', {
      p_business_id: 'biz-1',
      p_menu_item_id: 202,
    });
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('does not fall back to direct table reads on non-missing-migration errors', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Not authorized' } });

    const lines = await fetchRecipeLinesSafe('biz-1', 303);
    expect(lines).toEqual([]);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('falls back to direct table reads when RPC is not migrated yet (PGRST202)', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    fromMock.mockImplementation((table) => {
      const result = table === 'recipes'
        ? { data: [{ id: 77 }] }
        : { data: [{ inventory_item_id: 505, quantity_used: 1 }] };
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: () => chain,
        then: (resolve) => resolve(result),
      };
      return chain;
    });

    const lines = await fetchRecipeLinesSafe('biz-1', 404);
    expect(lines).toEqual([{ inventory_item_id: 505, quantity_used: 1 }]);
    expect(fromMock).toHaveBeenCalledWith('recipes');
    expect(fromMock).toHaveBeenCalledWith('recipe_ingredients');
  });
});
