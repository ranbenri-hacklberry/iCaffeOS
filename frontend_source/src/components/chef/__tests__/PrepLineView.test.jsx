import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import PrepLineView, { selectGnPanSize, orderIngredientsForPrepLine } from '../PrepLineView';
import DeconstructedDishView from '../DeconstructedDishView';

describe('PrepLineView & DeconstructedDishView G1 toggle', () => {
  let resizeCb = null;
  const origInnerWidth = window.innerWidth;

  beforeEach(() => {
    resizeCb = null;
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
    globalThis.ResizeObserver = class {
      constructor(cb) { resizeCb = cb; }
      observe() {}
      disconnect() {}
    };
    const store = {};
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k) => store[k] ?? null,
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      },
      configurable: true,
    });
  });

  const sabichIngredients = [
    { recipe_ingredient_id: 1, inventory_item_id: 101, display_name_he: 'פיתה', qty_base: 1, base_unit: 'unit', sort_order: 0 },
    { recipe_ingredient_id: 2, inventory_item_id: 102, display_name_he: 'חציל מטוגן', qty_base: 140, base_unit: 'g', sort_order: 1 },
    { recipe_ingredient_id: 3, inventory_item_id: 103, display_name_he: 'ביצה קשה', qty_base: 60, base_unit: 'g', sort_order: 2 },
    { recipe_ingredient_id: 4, inventory_item_id: 104, display_name_he: 'טחינה', qty_base: 30, base_unit: 'g', sort_order: 3, is_optional: false },
    { recipe_ingredient_id: 5, inventory_item_id: 105, display_name_he: 'עמבה', qty_base: 15, base_unit: 'g', sort_order: 4, is_optional: true },
  ];

  it('selects GN pan sizes (1/3, 1/6, 1/9) and returns null for bread/basket items', () => {
    expect(selectGnPanSize(sabichIngredients[0])).toBeNull();
    expect(selectGnPanSize(sabichIngredients[1])).toBe('1/3');
    expect(selectGnPanSize(sabichIngredients[2])).toBe('1/6');
    expect(selectGnPanSize(sabichIngredients[3])).toBe('1/9');
    expect(selectGnPanSize(sabichIngredients[4])).toBe('1/9');
  });

  it('orders basket/warmer items at the start (right in RTL) and GN items by step order', () => {
    const steps = [
      { step_order: 1, title: 'טחינה', instruction: 'למרוח טחינה' },
      { step_order: 2, title: 'חציל', instruction: 'להניח חציל מטוגן' },
    ];
    const { containerItems, gnItems } = orderIngredientsForPrepLine(sabichIngredients, steps);
    expect(containerItems.map((i) => i.display_name_he)).toEqual(['פיתה']);
    expect(gnItems[0].display_name_he).toBe('טחינה');
    expect(gnItems[1].display_name_he).toBe('חציל מטוגן');
  });

  it('renders basket separate from GN rail and updates live quantities', () => {
    const { rerender } = render(<PrepLineView ingredients={sabichIngredients} steps={[]} />);
    expect(screen.getByTestId('prep-line-container-group')).toBeInTheDocument();
    expect(screen.getByTestId('prep-line-gn-rail')).toBeInTheDocument();
    expect(screen.getByTestId('prep-line-item-1')).toHaveAttribute('data-station-type', 'basket');
    expect(screen.getByTestId('prep-line-item-2')).toHaveAttribute('data-gn-size', '1/3');
    expect(screen.getByTestId('prep-line-qty-2')).toHaveTextContent('140 גרם');

    const updated = sabichIngredients.map((i) => (i.recipe_ingredient_id === 2 ? { ...i, qty_base: 185 } : i));
    rerender(<PrepLineView ingredients={updated} steps={[]} />);
    expect(screen.getByTestId('prep-line-qty-2')).toHaveTextContent('185 גרם');
  });

  it('renders overflow fade hint when > 9 ingredients', () => {
    const ten = Array.from({ length: 10 }, (_, idx) => ({
      recipe_ingredient_id: idx + 1,
      inventory_item_id: 200 + idx,
      display_name_he: `רכיב ${idx + 1}`,
      qty_base: 50,
      base_unit: 'g',
      sort_order: idx,
    }));
    render(<PrepLineView ingredients={ten} />);
    expect(screen.getByTestId('prep-line-overflow-fade')).toBeInTheDocument();
  });

  it('shows פס tab at >= 768px and hides it + falls back to מפורק when container shrinks < 768px', () => {
    render(
      <DeconstructedDishView
        imageUrl="data:image/png;base64,AAA"
        platedImageUrl="data:image/png;base64,BBB"
        ingredients={sabichIngredients}
        anchors={[]}
      />
    );

    expect(screen.getByTestId('view-tab-prep-line')).toBeInTheDocument();
    expect(screen.getByTestId('prep-line-view')).toBeInTheDocument();

    act(() => {
      resizeCb?.([{ contentRect: { width: 767, height: 400 } }]);
    });

    expect(screen.queryByTestId('view-tab-prep-line')).not.toBeInTheDocument();
    expect(screen.queryByTestId('prep-line-view')).not.toBeInTheDocument();

    Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
  });
});
