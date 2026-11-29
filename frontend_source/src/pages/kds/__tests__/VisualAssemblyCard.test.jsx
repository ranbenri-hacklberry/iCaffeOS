import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

beforeEach(() => {
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    configurable: true,
  });
});
import { render, screen, fireEvent } from '@testing-library/react';
import VisualAssemblyCard from '../components/VisualAssemblyCard';
import OrderCard from '../components/OrderCard';

describe('VisualAssemblyCard & OrderCard onOpenAssembly', () => {
  const baseCard = {
    id: 'card-1',
    business_id: 'biz-1',
    menu_item_id: 101,
    version_no: 2,
    updated_at: new Date().toISOString(),
    card: {
      recipe_name: 'קערת סביח',
      bom_version: 2,
      complete: false,
      target_prep_seconds: 90,
      allergen_tags: ['sesame'],
      steps: [
        { phase: 'assembly', step_order: 1, title: 'זילוף', instruction: 'לזלף טחינה', quantity_grams: 60 },
      ],
      ingredients: [
        {
          recipe_ingredient_id: 1,
          inventory_item_id: 501,
          display_name_he: 'טחינה גולמית',
          qty_base: 60,
          base_unit: 'g',
          is_optional: false,
        },
      ],
      visuals: {
        knolling: {
          image_url: 'data:image/webp;base64,KNOLL',
          width: 512,
          height: 384,
          anchors: [{ recipe_ingredient_id: 1, x: 0.5, y: 0.5, hidden: false }],
        },
      },
    },
  };

  it('renders partial BOM banner, version mismatch badge, checker checklist, and highlights updated quantity', () => {
    const { rerender } = render(
      <VisualAssemblyCard
        isOpen={true}
        onClose={() => {}}
        cardRecord={baseCard}
        variant="compact"
        deductedBomVersion={1}
      />
    );

    expect(screen.getByTestId('partial-bom-banner')).toBeInTheDocument();
    expect(screen.getByText(/נוכה לפי v1/)).toBeInTheDocument();
    expect(screen.getByText(/צ׳ק-ליסט בקרת יציאה/)).toBeInTheDocument();
    expect(screen.getAllByText('60 גרם').length).toBeGreaterThanOrEqual(1);

    // Simulate live update to 75g while sheet is open
    const updatedCard = structuredClone(baseCard);
    updatedCard.card.ingredients[0].qty_base = 75;
    rerender(
      <VisualAssemblyCard
        isOpen={true}
        onClose={() => {}}
        cardRecord={updatedCard}
        variant="compact"
        deductedBomVersion={1}
      />
    );

    const row = screen.getByTestId('assembly-ing-1');
    expect(row.className).toContain('ring-[#F97316]');
    expect(screen.getByText('75 גרם')).toBeInTheDocument();
  });

  it('OrderCard invokes onOpenAssembly with menuItemId when tapping item name', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 260, width: 465, top: 0, left: 0, bottom: 260, right: 465, x: 0, y: 0, toJSON: () => {} });
    const onOpenAssembly = vi.fn();
    render(
      <OrderCard
        order={{
          id: 'ord-1',
          orderNumber: '42',
          orderStatus: 'in_progress',
          created_at: new Date().toISOString(),
          items: [
            { id: 'oi-1', menuItemId: 101, name: 'קערת סביח', quantity: 1, modifiers: [] },
          ],
        }}
        onOpenAssembly={onOpenAssembly}
      />
    );

    fireEvent.click(screen.getByText(/קערת סביח/));
    expect(onOpenAssembly).toHaveBeenCalledWith(101, expect.objectContaining({ menuItemId: 101 }));
    spy.mockRestore();
  });
});
