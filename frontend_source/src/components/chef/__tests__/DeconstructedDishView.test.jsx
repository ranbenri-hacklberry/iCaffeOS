import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import DeconstructedDishView, { computeGridAnchors, autoPlaceAnchors } from '../DeconstructedDishView';

describe('DeconstructedDishView.jsx', () => {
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
});
