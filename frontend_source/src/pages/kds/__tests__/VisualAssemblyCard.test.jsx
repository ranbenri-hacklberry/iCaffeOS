import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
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

describe('VisualAssemblyCard & OrderCard onOpenAssembly (M7, M8, M9)', () => {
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

    // M8: renders at z-[90] above mobile KDS bottom sheet (z-[80])
    const dialog = screen.getByTestId('visual-assembly-card');
    expect(dialog.className).toContain('z-[90]');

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

  it('M8: restores focus to triggering element when VisualAssemblyCard closes', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'trigger';
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { rerender } = render(
      <VisualAssemblyCard isOpen={true} onClose={() => {}} cardRecord={baseCard} />
    );

    await new Promise((r) => setTimeout(r, 15));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'סגור' }));

    rerender(<VisualAssemblyCard isOpen={false} onClose={() => {}} cardRecord={baseCard} />);
    await new Promise((r) => setTimeout(r, 15));
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('M9: tapping dish name preserves parent card tap while dedicated button opens assembly card (active, ready, history)', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 260, width: 465, top: 0, left: 0, bottom: 260, right: 465, x: 0, y: 0, toJSON: () => {},
    });

    for (const laneProps of [{}, { isReady: true }, { isHistory: true }]) {
      const onOpenAssembly = vi.fn();
      const onParentTap = vi.fn();

      const { unmount } = render(
        <div onClick={onParentTap}>
          <OrderCard
            order={{
              id: 'ord-1',
              orderNumber: '42',
              orderStatus: laneProps.isReady ? 'ready' : laneProps.isHistory ? 'completed' : 'in_progress',
              created_at: new Date().toISOString(),
              items: [
                { id: 'oi-1', menuItemId: 101, name: 'קערת סביח', quantity: 1, modifiers: [] },
              ],
            }}
            onOpenAssembly={onOpenAssembly}
            {...laneProps}
          />
        </div>
      );

      // Tapping dish name must NOT open assembly and MUST bubble to parent tap handler
      fireEvent.click(screen.getByText(/קערת סביח/));
      expect(onOpenAssembly).not.toHaveBeenCalled();
      expect(onParentTap).toHaveBeenCalledTimes(1);

      // Dedicated button opens assembly without triggering parent tap
      fireEvent.click(screen.getByTestId('kds-open-assembly-btn'));
      expect(onOpenAssembly).toHaveBeenCalledWith(101, expect.objectContaining({ menuItemId: 101 }));
      expect(onParentTap).toHaveBeenCalledTimes(1);
      unmount();
    }

    spy.mockRestore();
  });

  it('M7: KDS passes onOpenAssembly to every OrderCard lane in kds/index.jsx', () => {
    const kdsIndexPath = path.resolve(__dirname, '../index.jsx');
    const src = fs.readFileSync(kdsIndexPath, 'utf8');
    const orderCardCount = (src.match(/<OrderCard\b/g) || []).length;
    const assemblyPropCount = (src.match(/onOpenAssembly=\{/g) || []).length;
    expect(orderCardCount).toBe(3);
    expect(assemblyPropCount).toBe(3);
  });
});
