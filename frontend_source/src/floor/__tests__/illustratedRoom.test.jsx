// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import WaiterTableMap from '@/waiter/WaiterTableMap';
import { RoomMap } from '@/host/HostTableMap';
import { chairSpots, peopleSpots, placeSettings } from '@/floor/IllustratedRoom';
import { seatPositions } from '@/waiter/floor/floorModel';
import { roomHash, confirmAll, approveArt, newArt, nudge, viewTransform, hotspot } from '@/waiter/floor/artAlignment';
import { layout as base, BIZ, installStorages } from '@/waiter/__tests__/fixtures';
installStorages();

/** fixture layout with an approved picture on 'פנים' and table 1 nudged 20 cm right / 10 cm down */
function withArt(l = base) {
  const room = l.rooms[0];
  let art = newArt({ artId: 'art_a', settings: { width: 768, height: 480 } }, l, room.id, '/demo-floor/hall.jpg');
  art = nudge(art, l.tables[0], room, 20, 10);
  art = approveArt(confirmAll(art, l.tables.filter((t) => t.roomId === room.id)), l, room.id, { approvedBy: 'x' }).art;
  return { ...l, rooms: [{ ...room, art }, ...l.rooms.slice(1)] };
}

describe('hotspot mapping on the illustration', () => {
  it('waiter map draws the picture and puts the hotspot at table + nudge', () => {
    const l = withArt();
    render(<WaiterTableMap layout={l} businessId={BIZ} links={{ t2: { orderId: 'o', orderNumber: 41 } }} />);
    expect(screen.getByTestId('art-image')).toHaveAttribute('href', '/demo-floor/hall.jpg');
    const t1 = screen.getByTestId('map-table-1');
    expect([t1.getAttribute('data-hx'), t1.getAttribute('data-hy')]).toEqual(['170', '160']);
    expect(screen.getByTestId('map-table-2')).toHaveAttribute('data-status', 'ordered');
    expect(screen.getByTestId('badge-2')).toHaveTextContent('#41');
  });
  it('tapping a hotspot on the picture opens the table; zone tabs still switch (schematic for a zone without a picture)', () => {
    const onChoose = vi.fn();
    render(<WaiterTableMap layout={withArt()} businessId={BIZ} onChoose={onChoose} />);
    fireEvent.click(screen.getByTestId('map-table-1'));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), { via: 'tap' });
    fireEvent.click(screen.getByTestId('zone-tab-חצר'));
    expect(screen.queryByTestId('art-image')).toBeNull();
    expect(screen.getByTestId('map-table-7')).toBeInTheDocument();
  });
  it('falls back to the schematic when the room changed after approval (stale picture)', () => {
    const l = withArt();
    const moved = { ...l, tables: l.tables.map((t) => (t.id === 't2' ? { ...t, x: t.x + 50 } : t)) };
    expect(roomHash(moved, 'r_in')).not.toBe(l.rooms[0].art.roomHash);
    render(<WaiterTableMap layout={moved} businessId={BIZ} />);
    expect(screen.queryByTestId('art-image')).toBeNull();
  });
  it('host map: status by colour only, guests as realistic people on the chairs, no pills/labels', () => {
    const l = withArt();
    const now = Date.now();
    const host = { tables: { t1: { status: 'seated', guests: 3, seatedAt: now - 12 * 60000, waiter: { id: 'w', name: 'דנה כהן' } } }, waitlist: [], ts: {} };
    const onTap = vi.fn();
    render(<RoomMap room={l.rooms[0]} layout={l} host={host} links={{}} now={now} onTap={onTap} />);
    const g = screen.getByTestId('host-table-1');
    expect(g).toHaveAttribute('data-status', 'seated');
    expect(g.textContent.trim()).toBe(''); // no pills, no digits, no timer
    const people = screen.getByTestId('people-1');
    expect(people).toHaveAttribute('data-count', '3');
    const figs = people.querySelectorAll('[data-testid="person"] image');
    expect(figs).toHaveLength(3);
    figs.forEach((f) => expect(f.getAttribute('href')).toMatch(/^\/floor-people\/person-\d\.png$/));
    fireEvent.click(g);
    expect(onTap).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), 'seated');
  });
  it('focus mode highlights the chosen table without dimming the room', () => {
    const l = withArt();
    render(<RoomMap room={l.rooms[0]} layout={l} host={{ tables: {}, waitlist: [], ts: {} }} links={{}} now={Date.now()} focusId="t1" />);
    expect(screen.queryByTestId('focus-dim')).toBeNull();
    expect(screen.getByTestId('host-table-1')).toHaveAttribute('data-focus', 'true');
    const others = l.tables.filter((t) => t.roomId === l.rooms[0].id && t.id !== 't1');
    others.forEach((t) => {
      expect(screen.getByTestId(`host-table-${t.code}`)).toHaveAttribute('data-focus', 'none');
      expect(screen.getByTestId(`host-table-${t.code}`)).not.toHaveAttribute('opacity', '0.28');
    });
  });
  it('guests sit on the actual chairs (seatPositions + nudge), facing the table', () => {
    const tb = { id: 'tx', code: 'X', shape: 'rect', w: 120, d: 80, seats: 4, rot: 0, x: 300, y: 200 };
    const spots = chairSpots(tb, 3, { x: 310, y: 205, fw: 120, fd: 80 });
    const seats = seatPositions(tb).map((s) => ({ x: s.x + 10, y: s.y + 5 }));
    expect(spots).toEqual(seats.slice(0, 3));
    expect(chairSpots(tb, 6)).toHaveLength(4); // guests sit ON chairs: never more people than the table has chairs
    const stool = { id: 's1', code: 'B1', shape: 'round', w: 40, d: 40, seats: 1, rot: 0, x: 100, y: 80 };
    expect(chairSpots(stool, 1)).toEqual([{ x: 100, y: 80, face: 0 }]); // on the stool, facing the counter
    expect(placeSettings(stool, 1, { x: 100, y: 80 })).toEqual([]); // no table-top props on a stool
  });
  it('people spots sit outside the table, evenly spread', () => {
    const s = peopleSpots(4, { cx: 0, cy: 0, fw: 100, fd: 60, gap: 10 });
    expect(s).toHaveLength(4);
    s.forEach((p) => expect(Math.abs(p.x) >= 60 - 1e-6 || Math.abs(p.y) >= 40 - 1e-6).toBe(true));
    expect(s[0]).toEqual({ x: 0, y: -40 }); // top-centre first
  });
  it('rotated (landscape iPad) view keeps hotspots on the same picture point', () => {
    const l = withArt(); const room = l.rooms[0]; const t = l.tables[0];
    const h = hotspot(t, room.art);
    const v = viewTransform(room, { rotate: true, pad: 16 });
    // image point (h.x, h.y) after translate(W+pad, pad) rotate(90) lands at (W + pad - h.y, pad + h.x)
    expect(v.pt(h.x, h.y)).toEqual({ x: room.widthCm + 16 - h.y, y: 16 + h.x });
  });
});
