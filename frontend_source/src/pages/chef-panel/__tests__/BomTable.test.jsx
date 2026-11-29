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
});
