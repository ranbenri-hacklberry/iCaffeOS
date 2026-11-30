import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import DeconstructedDishView, { computeGridAnchors, autoPlaceAnchors, resolveLabelLayouts } from '../DeconstructedDishView';

describe('DeconstructedDishView.jsx', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k) => (k === 'chef_view_mode' ? 'knolling' : null),
        setItem: () => {},
        removeItem: () => {},
      },
      configurable: true,
    });
  });
  const baseIngredients = [
    { recipe_ingredient_id: 1, display_name_he: 'טחינה גולמית', qty_base: 60, base_unit: 'g', is_optional: false },
    { recipe_ingredient_id: 2, display_name_he: 'עלי רוקט', qty_base: 25, base_unit: 'g', is_optional: true },
  ];

  it('renders live Hebrew labels from props and updates without changing img src', () => {
    const { rerender } = render(
      <DeconstructedDishView
        imageUrl="data:image/webp;base64,KNOLLING"
        dishName="קערת סביח"
        ingredients={baseIngredients}
        anchors={[
          { recipe_ingredient_id: 1, x: 0.25, y: 0.5, label_side: 'end', hidden: false },
          { recipe_ingredient_id: 2, x: 0.75, y: 0.5, label_side: 'end', hidden: false },
        ]}
      />
    );

    const imgBefore = screen.getByAltText('קערת סביח');
    expect(imgBefore.getAttribute('src')).toBe('data:image/webp;base64,KNOLLING');
    expect(screen.getByTestId('callout-1').textContent).toBe('טחינה גולמית — 60 גרם');
    expect(screen.getByTestId('callout-2').textContent).toContain('(אופציונלי)');

    rerender(
      <DeconstructedDishView
        imageUrl="data:image/webp;base64,KNOLLING"
        dishName="קערת סביח"
        ingredients={[
          { recipe_ingredient_id: 1, display_name_he: 'טחינה גולמית', qty_base: 65, base_unit: 'g', is_optional: false },
          { recipe_ingredient_id: 2, display_name_he: 'עלי רוקט', qty_base: 25, base_unit: 'g', is_optional: true },
        ]}
        anchors={[
          { recipe_ingredient_id: 1, x: 0.25, y: 0.5, label_side: 'end', hidden: false },
          { recipe_ingredient_id: 2, x: 0.75, y: 0.5, label_side: 'end', hidden: false },
        ]}
      />
    );

    expect(screen.getByAltText('קערת סביח').getAttribute('src')).toBe('data:image/webp;base64,KNOLLING');
    expect(screen.getByTestId('callout-1').textContent).toBe('טחינה גולמית — 65 גרם');
  });

  it('omits hidden anchors', () => {
    render(
      <DeconstructedDishView
        imageUrl="data:image/webp;base64,KNOLLING"
        ingredients={baseIngredients}
        anchors={[
          { recipe_ingredient_id: 1, x: 0.25, y: 0.5, hidden: false },
          { recipe_ingredient_id: 2, x: 0.75, y: 0.5, hidden: true },
        ]}
      />
    );
    expect(screen.getByTestId('callout-1')).toBeInTheDocument();
    expect(screen.queryByTestId('callout-2')).not.toBeInTheDocument();
  });

  it('computes grid anchors left-to-right for n = 1..12 regardless of RTL', () => {
    for (let n = 1; n <= 12; n++) {
      const ings = Array.from({ length: n }, (_, i) => ({ recipe_ingredient_id: i + 1 }));
      const anchors = computeGridAnchors(ings);
      expect(anchors).toHaveLength(n);
      // Left-to-right invariant on first row: x[1] > x[0] when cols > 1
      if (n >= 2) {
        expect(anchors[1].x).toBeGreaterThan(anchors[0].x);
      }
      for (const a of anchors) {
        expect(a.x).toBeGreaterThan(0);
        expect(a.x).toBeLessThan(1);
        expect(a.y).toBeGreaterThan(0);
        expect(a.y).toBeLessThan(1);
      }
    }
  });

  it('supports keyboard nudging clamped to 0..1 in edit mode', () => {
    const onAnchorsChange = vi.fn();
    render(
      <DeconstructedDishView
        imageUrl="data:image/webp;base64,KNOLLING"
        ingredients={[baseIngredients[0]]}
        anchors={[{ recipe_ingredient_id: 1, x: 0.99, y: 0.5, hidden: false }]}
        mode="edit"
        onAnchorsChange={onAnchorsChange}
      />
    );

    const btn = screen.getByRole('button', { name: 'טחינה גולמית — 60 גרם' });
    fireEvent.keyDown(btn, { key: 'ArrowRight', shiftKey: true });
    expect(onAnchorsChange).toHaveBeenCalledWith([
      expect.objectContaining({ recipe_ingredient_id: 1, x: 1, y: 0.5, placement: 'manual' }),
    ]);
  });

  it('renders numbered legend in compact variant and toggles plated callouts', async () => {
    render(
      <DeconstructedDishView
        imageUrl="data:image/webp;base64,KNOLLING"
        platedImageUrl="data:image/webp;base64,PLATED"
        ingredients={baseIngredients}
        variant="compact"
      />
    );
    expect(screen.queryByTestId('callout-1')).not.toBeInTheDocument();
    expect(screen.getAllByText('טחינה גולמית — 60 גרם').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByText('מנה מוגשת'));
    expect(screen.getByAltText('תמונת מנה').getAttribute('src')).toBe('data:image/webp;base64,PLATED');
    expect(screen.getByText('הצג כמויות')).toBeInTheDocument();
    expect(await autoPlaceAnchors(null, baseIngredients)).toBeNull();
  });


  it('M10: resolves overlapping label boxes inside container bounds at 1280 (800px stage) and 390 (330px stage)', () => {
    // 9 densely clustered sabich ingredients around center
    const crowdedItems = Array.from({ length: 9 }, (_, i) => ({
      key: `${i + 1}:1`,
      id: i + 1,
      instanceNo: 1,
      showLabel: true,
      labelText: `מרכיב מספר ${i + 1} — 50 גרם`,
      x: 0.45 + (i % 3) * 0.04,
      y: 0.45 + Math.floor(i / 3) * 0.04,
      labelSide: i % 2 === 0 ? 'end' : 'start',
    }));

    for (const [w, h] of [[800, 600], [330, 248]]) {
      const layouts = resolveLabelLayouts(crowdedItems, w, h, {});
      const boxes = Object.values(layouts).map((pos) => ({
        left: pos.leftPx,
        right: pos.leftPx + pos.widthPx,
        top: pos.topPx,
        bottom: pos.topPx + pos.heightPx,
      }));
      expect(boxes).toHaveLength(9);

      // Every label strictly inside bounds
      for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(6);
        expect(box.right).toBeLessThanOrEqual(w - 6);
        expect(box.top).toBeGreaterThanOrEqual(6);
        expect(box.bottom).toBeLessThanOrEqual(h - 6);
      }

      // No two resolved label rects intersect
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const intersects = !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
          expect(intersects).toBe(false);
        }
      }
    }
  });

  it('M10: enters mobile numbered-dots + live legend mode below 640px via ResizeObserver', () => {
    const origRO = globalThis.ResizeObserver;
    let triggerResize;
    globalThis.ResizeObserver = class {
      constructor(cb) { triggerResize = cb; }
      observe(target) {
        triggerResize?.([{ target, contentRect: { width: 330, height: 248 } }]);
      }
      disconnect() {}
    };

    try {
      const { rerender } = render(
        <DeconstructedDishView
          imageUrl="data:image/webp;base64,KNOLLING"
          dishName="קערת סביח"
          ingredients={baseIngredients}
          anchors={[
            { recipe_ingredient_id: 1, instance_no: 1, show_label: true, x: 0.2, y: 0.5 },
            { recipe_ingredient_id: 2, instance_no: 1, show_label: true, x: 0.8, y: 0.5 },
          ]}
        />
      );

      // No overlapping pill overlays in mobile mode; legend & numbered dots rendered instead
      expect(screen.queryByTestId('callout-1')).not.toBeInTheDocument();
      const dot1 = screen.getByTestId('dot-1');
      expect(dot1.className).toContain('min-w-[28px]');
      expect(dot1.textContent).toBe('1');

      const legend = screen.getByTestId('deconstructed-legend');
      expect(legend).toHaveTextContent('טחינה גולמית — 60 גרם');
      expect(legend).toHaveTextContent('עלי רוקט — 25 גרם (אופציונלי)');

      // Clicking dot 2 highlights legend row 2
      fireEvent.pointerDown(screen.getByTestId('dot-2'));
      expect(screen.getByTestId('legend-row-2').className).toContain('border-[#F97316]');

      // Live BOM quantity update reflects immediately in legend
      rerender(
        <DeconstructedDishView
          imageUrl="data:image/webp;base64,KNOLLING"
          dishName="קערת סביח"
          ingredients={[
            { ...baseIngredients[0], qty_base: 95 },
            baseIngredients[1],
          ]}
          anchors={[
            { recipe_ingredient_id: 1, instance_no: 1, show_label: true, x: 0.2, y: 0.5 },
            { recipe_ingredient_id: 2, instance_no: 1, show_label: true, x: 0.8, y: 0.5 },
          ]}
        />
      );
      expect(screen.getByTestId('deconstructed-legend')).toHaveTextContent('טחינה גולמית — 95 גרם');
    } finally {
      globalThis.ResizeObserver = origRO;
    }
  });

  it('M11: supports multi-instance anchors with secondary show_label=false dot and editor add/toggle', () => {
    const onAnchorsChange = vi.fn();
    render(
      <DeconstructedDishView
        imageUrl="data:image/webp;base64,KNOLLING"
        dishName="קערת סביח"
        ingredients={[baseIngredients[0]]}
        anchors={[
          { recipe_ingredient_id: 1, instance_no: 1, show_label: true, x: 0.25, y: 0.5 },
          { recipe_ingredient_id: 1, instance_no: 2, show_label: false, x: 0.7, y: 0.7 },
        ]}
        mode="edit"
        onAnchorsChange={onAnchorsChange}
      />
    );

    // Primary renders callout pill; secondary renders outlined dot without callout pill
    expect(screen.getByTestId('dot-1')).toBeInTheDocument();
    expect(screen.getByTestId('dot-1-2')).toBeInTheDocument();
    expect(screen.getByTestId('callout-1')).toBeInTheDocument();
    expect(screen.queryByTestId('callout-1-2')).not.toBeInTheDocument();
    // Draggable dot uses touch-none
    expect(screen.getByTestId('dot-1').className).toContain('touch-none');

    // Add a 3rd instance spot
    fireEvent.click(screen.getByRole('button', { name: /הוסף מיקום נוסף טחינה גולמית/ }));
    expect(onAnchorsChange).toHaveBeenLastCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ recipe_ingredient_id: 1, instance_no: 3, show_label: false }),
      ])
    );

    // Toggle secondary instance label
    const noLabelBtns = screen.getAllByRole('button', { name: 'ללא תווית' });
    fireEvent.click(noLabelBtns[0]);
    expect(onAnchorsChange).toHaveBeenLastCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ recipe_ingredient_id: 1, instance_no: 2, show_label: true }),
      ])
    );
  });
});
