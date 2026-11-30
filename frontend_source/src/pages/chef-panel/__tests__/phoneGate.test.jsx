import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const mockLoadChefWorkspace = vi.fn();
const mockLoadDishDetails = vi.fn();

vi.mock('@/lib/chefPanel/api', () => ({
  loadChefWorkspace: (...a) => mockLoadChefWorkspace(...a),
  loadDishDetails: (...a) => mockLoadDishDetails(...a),
  saveDishBom: vi.fn(),
  setInventoryUnitConversion: vi.fn(),
  saveDishVisual: vi.fn(),
  saveDishAnchors: vi.fn(),
  updateMenuItemPhoto: vi.fn(),
  saveInventoryPanImage: vi.fn(),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', business_id: 'biz-1', role: 'owner', is_owner: true } }),
}));

vi.mock('@/context/ManagerElevationContext', () => ({
  useManagerElevation: () => ({ isElevated: false, beginElevation: vi.fn() }),
}));

vi.mock('@/components/UnifiedHeader', () => ({
  default: () => <div data-testid="unified-header" />,
}));

import ChefPanelPage from '../index.jsx';
import RequireManagerElevation from '@/components/RequireManagerElevation';

function setViewport(width, ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)') {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
  window.matchMedia = vi.fn().mockImplementation((q) => ({
    matches: q.includes('767px') ? window.innerWidth < 768 : false,
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

describe('ChefPanel G2 Phone Gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    mockLoadChefWorkspace.mockResolvedValue({
      demoMode: true,
      menuItems: [{ id: 1, name: 'שקשוקה', category: 'בוקר', price: 48 }],
      inventoryItems: [{ id: 10, name: 'ביצה', unit: 'unit', base_unit: 'unit' }],
      recipeSummaries: { 1: { ingredientCount: 1, hasKnolling: false } },
    });
    mockLoadDishDetails.mockResolvedValue({
      recipeId: 100,
      bomVersion: 1,
      instructions: 'הוראה ראשונית',
      yieldPercent: 100,
      visualPromptEn: '',
      visualPrompts: null,
      source: 'manual',
      ingredients: [{ id: 50, inventory_item_id: 10, name: 'ביצה', display_name_he: 'ביצה', qty_base: 2, base_unit: 'unit' }],
      steps: [],
      visuals: {},
    });
  });

  it('blocks /chef-panel on phone (390px) with zero API calls', () => {
    setViewport(390);
    render(
      <MemoryRouter initialEntries={['/chef-panel']}>
        <Routes>
          <Route path="/chef-panel" element={<ChefPanelPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByTestId('tablet-only-block')).toBeInTheDocument();
    expect(screen.getByText('פאנל השף זמין רק באייפד או במחשב')).toBeInTheDocument();
    expect(mockLoadChefWorkspace).not.toHaveBeenCalled();
    expect(mockLoadDishDetails).not.toHaveBeenCalled();
  });

  it('blocks RequireManagerElevation before PinCodeModal when featureName is פאנל שף on phone', () => {
    setViewport(390);
    render(
      <MemoryRouter initialEntries={['/chef-panel']}>
        <RequireManagerElevation featureName="פאנל שף">
          <div>protected</div>
        </RequireManagerElevation>
      </MemoryRouter>
    );

    expect(screen.getByTestId('tablet-only-block')).toBeInTheDocument();
    expect(screen.queryByText(/נדרש אימות מנהל/)).not.toBeInTheDocument();
  });

  it('preserves unsaved draft edits in memory across resize < 768 and back >= 768', async () => {
    setViewport(1024);
    render(
      <MemoryRouter initialEntries={['/chef-panel']}>
        <Routes>
          <Route path="/chef-panel" element={<ChefPanelPage />} />
        </Routes>
      </MemoryRouter>
    );

    const qtyInput = await screen.findByDisplayValue('2');
    fireEvent.change(qtyInput, { target: { value: '5' } });
    expect(screen.getByDisplayValue('5')).toBeInTheDocument();

    act(() => {
      setViewport(390);
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.getByTestId('tablet-only-block')).toBeInTheDocument();

    act(() => {
      setViewport(1024);
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.getByDisplayValue('5')).toBeInTheDocument();
    expect(mockLoadChefWorkspace).toHaveBeenCalledTimes(1);
  });
});
