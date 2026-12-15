// @vitest-environment jsdom
import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ArtAlignmentStep from '../ArtAlignmentStep';
import { demoRestaurantLayout } from '../demoLayout';
import { newArt } from '../artAlignment';

function setup({ inpaint } = {}) {
  const base = demoRestaurantLayout();
  const art = newArt({ artId: 'art_1', settings: { width: 576, height: 1024 } }, base, 'r_hall', '/api/floor-setup/art?art=art_1');
  const start = { ...base, rooms: base.rooms.map((r) => (r.id === 'r_hall' ? { ...r, art } : r)) };
  const seen = { layout: start };
  function Host() {
    const [l, setL] = useState(start);
    seen.layout = l;
    return <ArtAlignmentStep layout={l} roomId="r_hall" onLayout={setL} inpaint={inpaint} sketchPng={async () => new Uint8Array([1, 2])} />;
  }
  render(<Host />);
  return seen;
}

describe('ArtAlignmentStep (seat-alignment gate on the illustration)', () => {
  it('shows a hotspot per table over the picture; approval blocked until all are confirmed', () => {
    const seen = setup();
    expect(screen.getByTestId('align-image')).toHaveAttribute('href', '/api/floor-setup/art?art=art_1');
    expect(screen.getByTestId('align-progress')).toHaveTextContent('0/17');
    expect(screen.getByTestId('approve-art')).toBeDisabled();
    expect(screen.getByTestId('estimate-note')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('align-table-6'));
    fireEvent.click(screen.getByTestId('nudge-right'));
    fireEvent.click(screen.getByTestId('nudge-down'));
    expect(screen.getByTestId('align-table-6')).toHaveAttribute('data-hx', '475');
    expect(screen.getByTestId('align-table-6')).toHaveAttribute('data-hy', '425');
    fireEvent.click(screen.getByTestId('confirm-table'));
    expect(screen.getByTestId('align-table-6')).toHaveAttribute('data-confirmed', 'true');
    fireEvent.click(screen.getByTestId('confirm-all'));
    expect(screen.getByTestId('align-progress')).toHaveTextContent('17/17');
    fireEvent.click(screen.getByTestId('approve-art'));
    expect(screen.getByTestId('art-status')).toHaveTextContent('איור מאושר');
    expect(seen.layout.rooms[0].art.offsets.t6).toEqual({ dx: 5, dy: 5 });
  });
  it('edit on the picture: seats 2 -> 3 changes the model, marks the area, and inpaints only that region', async () => {
    const inpaint = vi.fn(async () => ({ artId: 'art_2', url: '/api/floor-setup/art?art=art_2' }));
    const seen = setup({ inpaint });
    fireEvent.click(screen.getByTestId('confirm-all'));
    fireEvent.click(screen.getByTestId('mode-edit'));
    fireEvent.click(screen.getByTestId('align-table-6'));
    fireEvent.click(screen.getByTestId('seats-plus'));
    expect(screen.getByTestId('seats-value')).toHaveTextContent('3');
    expect(seen.layout.tables.find((t) => t.id === 't6').seats).toBe(3);
    expect(screen.getByTestId('art-stale')).toBeInTheDocument();
    expect(screen.getByTestId('art-status')).toHaveTextContent('איור מוצע');
    fireEvent.click(screen.getByTestId('update-picture'));
    await waitFor(() => expect(inpaint).toHaveBeenCalled());
    const arg = inpaint.mock.calls[0][0];
    expect(arg).toMatchObject({ roomId: 'r_hall', artId: 'art_1' });
    expect(arg.regions).toHaveLength(2); // old + new footprint of the same table
    await waitFor(() => expect(screen.getByTestId('align-image')).toHaveAttribute('href', '/api/floor-setup/art?art=art_2'));
    // the edited table must be re-confirmed, the others keep their confirmation
    expect(screen.getByTestId('align-table-6')).toHaveAttribute('data-confirmed', 'false');
    expect(screen.getByTestId('align-table-7')).toHaveAttribute('data-confirmed', 'true');
    expect(screen.queryByTestId('art-stale')).toBeNull();
  });
  it('delete and add on the picture', () => {
    const seen = setup();
    fireEvent.click(screen.getByTestId('mode-edit'));
    fireEvent.click(screen.getByTestId('align-table-17'));
    fireEvent.click(screen.getByTestId('edit-delete'));
    expect(screen.queryByTestId('align-table-17')).toBeNull();
    fireEvent.click(screen.getByTestId('edit-add'));
    expect(seen.layout.tables.some((t) => t.code === '18' || t.code === '17')).toBe(true);
    expect(screen.getByTestId('update-picture')).toBeInTheDocument();
  });
});
