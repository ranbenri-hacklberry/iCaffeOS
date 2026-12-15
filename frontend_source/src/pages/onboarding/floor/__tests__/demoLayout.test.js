import { describe, it, expect } from 'vitest';
import { demoRestaurantLayout } from '../demoLayout';
import { validateLayout, roomSketchSvg, isInsideRoom } from '../floorModel';

describe('demo restaurant layout (estimated from the side photo)', () => {
  const l = demoRestaurantLayout();
  it('has the main hall and the bar zone, marked as estimates', () => {
    expect(l.rooms.map((r) => r.name)).toEqual(['אולם ראשי', 'בר']);
    expect(l.rooms.every((r) => r.estimate)).toBe(true);
  });
  it('validates with no overlaps and unique codes', () => {
    const v = validateLayout(l);
    expect(v.blocking).toEqual([]);
    expect(v.warnings).toEqual([]);
    expect(l.tables.filter((t) => t.roomId === 'r_hall')).toHaveLength(17);
    expect(l.tables.filter((t) => t.roomId === 'r_bar')).toHaveLength(10);
  });
  it('keeps fixtures inside their room', () => {
    const rooms = Object.fromEntries(l.rooms.map((r) => [r.id, r]));
    for (const f of l.fixtures) expect(isInsideRoom({ ...f, shape: 'rect', rot: 0 }, rooms[f.roomId])).toBe(true);
  });
  it('draws fixtures on the sketch and skips chairs for stools', () => {
    const svg = roomSketchSvg(l, 'r_bar');
    expect(svg).toContain('#6b6b6b');
    expect((svg.match(/<circle/g) || []).length).toBe(10);
    expect(roomSketchSvg(l, 'r_hall')).toMatch(/width="576" height="1024"/);
  });
});
