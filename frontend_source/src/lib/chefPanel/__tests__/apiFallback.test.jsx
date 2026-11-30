import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { rpcMock, fromMock, tableResponses } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  tableResponses: new Map(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    from: fromMock,
  },
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { business_id: 'biz-test-1', access_level: 'Admin' } }),
}));

vi.mock('@/components/UnifiedHeader', () => ({
  default: () => <div data-testid="mock-header" />,
}));

import { isMissingMigrationError, loadChefWorkspace } from '@/lib/chefPanel/api';
import ChefPanelPage from '@/pages/chef-panel/index.jsx';

function makeBuilder(table) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    then: (resolve) => resolve(tableResponses.get(table) ?? { data: [], error: null }),
  };
  return chain;
}

describe('L1: chefPanel api error handling & demo fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tableResponses.clear();
    fromMock.mockImplementation((table) => makeBuilder(table));
  });

  it('matches only missing-migration codes and relation-does-not-exist messages', () => {
    expect(isMissingMigrationError({ code: '42P01', message: 'relation "dish_visuals" does not exist' })).toBe(true);
    expect(isMissingMigrationError({ code: '42883', message: 'function save_dish_bom does not exist' })).toBe(true);
    expect(isMissingMigrationError({ code: 'PGRST202', message: 'Could not find the function public.foo' })).toBe(true);
    expect(isMissingMigrationError({ code: 'PGRST205', message: '' })).toBe(true);

    expect(isMissingMigrationError({ code: '42703', message: 'column foo does not exist' })).toBe(false);
    expect(isMissingMigrationError({ code: '42704', message: 'role ghost does not exist' })).toBe(false);
    expect(isMissingMigrationError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingMigrationError({ code: '500', message: 'Internal Server Error' })).toBe(false);
  });

  it('falls back to demo mode on 42P01 missing migration but throws on real DB errors', async () => {
    tableResponses.set('menu_items', { data: [{ id: 1, name: 'טוסט', category: 'טוסטים', price: 30 }], error: null });
    tableResponses.set('inventory_items', { data: [], error: { code: '42P01', message: 'relation "public.dish_visuals" does not exist' } });
    tableResponses.set('recipes', { data: [], error: null });
    tableResponses.set('dish_visuals', { data: [], error: null });

    const demoWs = await loadChefWorkspace('biz-test-1');
    expect(demoWs.demoMode).toBe(true);

    tableResponses.set('inventory_items', { data: null, error: { code: '500', message: 'upstream timeout' } });
    await expect(loadChefWorkspace('biz-test-1')).rejects.toMatchObject({ code: '500' });

    tableResponses.set('inventory_items', { data: null, error: { code: '42703', message: 'column cost_per_unit does not exist' } });
    await expect(loadChefWorkspace('biz-test-1')).rejects.toMatchObject({ code: '42703' });
  });

  it('renders error UI with retry button instead of demo data when loadChefWorkspace fails', async () => {
    tableResponses.set('menu_items', { data: null, error: { code: '500', message: 'Network unavailable' } });
    tableResponses.set('inventory_items', { data: [], error: null });
    tableResponses.set('recipes', { data: [], error: null });
    tableResponses.set('dish_visuals', { data: [], error: null });

    render(
      <MemoryRouter initialEntries={['/chef-panel']}>
        <Routes>
          <Route path="/chef-panel" element={<ChefPanelPage />} />
        </Routes>
      </MemoryRouter>
    );

    const alertEl = await screen.findByTestId('chef-panel-load-error');
    expect(alertEl).toHaveTextContent('שגיאה בטעינת פאנל השף');
    expect(alertEl).toHaveTextContent('Network unavailable');
    expect(screen.queryByText(/מצב הדגמה/)).not.toBeInTheDocument();

    // Retry succeeds after clearing error
    tableResponses.set('menu_items', { data: [{ id: 10, name: 'קערת סביח', category: 'בוקר', price: 54 }], error: null });
    tableResponses.set('inventory_items', { data: [], error: null });
    fireEvent.click(screen.getByRole('button', { name: 'נסה שוב' }));

    await waitFor(() => {
      expect(screen.queryByTestId('chef-panel-load-error')).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('קערת סביח').length).toBeGreaterThanOrEqual(1);
  });
});
