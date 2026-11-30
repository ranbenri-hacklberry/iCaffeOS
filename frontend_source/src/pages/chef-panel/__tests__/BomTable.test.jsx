import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import BomTable from '../BomTable';

describe('BomTable.jsx', () => {
  const inventoryItems = [
    { id: 1, name: 'טחינה גולמית', unit: 'ק"ג', cost_per_unit: 40 },
    { id: 2, name: 'קרטון כוסות', unit: 'קרטון 300', cost_per_unit: 60 },
  ];

  it('updates quantity and emits onChange with qty_base and recalculated totals', () => {
    const onChange = vi.fn();
    render(
      <BomTable
        inventoryItems={inventoryItems}
        menuPrice={50}
        ingredients={[
          { id: 10, inventory_item_id: 1, name: 'טחינה גולמית', display_name_he: 'טחינה גולמית', qty_base: 60, base_unit: 'g', yield_percent: 100, waste_percent: 0 },
        ]}
        onChange={onChange}
      />
    );

    expect(screen.getAllByText(/60 גרם/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('₪2.40')).toBeInTheDocument();

    const input = screen.getByLabelText(/כמות טחינה גולמית/);
    fireEvent.change(input, { target: { value: '100' } });
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ qty_base: 100, quantity: 100 }),
    ]);
  });

  it('flags unresolved package units and shows inline conversion button', () => {
    render(
      <BomTable
        inventoryItems={inventoryItems}
        menuPrice={50}
        ingredients={[
          { id: 11, inventory_item_id: 2, name: 'קרטון כוסות', display_name_he: 'קרטון כוסות', qty_base: 2, base_unit: 'unit' },
        ]}
        onChange={() => {}}
      />
    );

    expect(screen.getByText(/יחידה לא מזוהה/)).toBeInTheDocument();
    expect(screen.getByText('הגדר המרה')).toBeInTheDocument();
    expect(screen.getByText(/יש להסדיר יחידות המרה לפני שמירה/)).toBeInTheDocument();
  });

  it('L3: separates yield, waste, optional checkbox, and cost into distinct non-overlapping cells with min-w-[68px] tabular-nums', () => {
    const { container } = render(
      <BomTable
        inventoryItems={inventoryItems}
        menuPrice={50}
        ingredients={[
          { id: 10, inventory_item_id: 1, name: 'טחינה גולמית', display_name_he: 'טחינה גולמית', qty_base: 60, base_unit: 'g', yield_percent: 100, waste_percent: 5, is_optional: true },
        ]}
        onChange={() => {}}
      />
    );

    const yieldCell = screen.getByTestId('bom-yield-cell-0');
    const wasteCell = screen.getByTestId('bom-waste-cell-0');
    const optCell = screen.getByTestId('bom-optional-cell-0');
    const costCell = screen.getByTestId('bom-cost-cell-0');

    expect(yieldCell.contains(optCell)).toBe(false);
    expect(optCell.contains(costCell)).toBe(false);

    const yieldInput = screen.getByLabelText(/תפוקה %/);
    const wasteInput = screen.getByLabelText(/פחת %/);
    expect(yieldInput.className).toContain('min-w-[68px]');
    expect(yieldInput.className).toContain('tabular-nums');
    expect(wasteInput.className).toContain('min-w-[68px]');
    expect(wasteInput.className).toContain('tabular-nums');

    expect(optCell).toHaveTextContent('אופצ׳');
    expect(costCell).toHaveTextContent('₪');
    expect(container.querySelector('.grid')).toBeTruthy();
  });
});
