import { describe, it, expect } from 'vitest';
import { memStorage, layout } from './fixtures';
import { pickInitialRoom, loadZoneChoice, saveZoneChoice } from '../zonePick';

describe('pickInitialRoom', () => {
  it('opens the zone with the most open tables', () => {
    expect(pickInitialRoom(layout, { t7: { orderId: 'o' } })).toBe('r_out');
    expect(pickInitialRoom(layout, { t1: {}, t2: {}, t7: {} })).toBe('r_in');
  });
  it('ties go to the first zone in layout order', () => {
    expect(pickInitialRoom(layout, { t1: {}, t7: {} })).toBe('r_in');
  });
  it('with no open tables picks the zone with the most tables', () => {
    expect(pickInitialRoom(layout, {})).toBe('r_in');
    const l = { rooms: layout.rooms, tables: layout.tables.filter((t) => t.id !== 't1' && t.id !== 't2') };
    expect(pickInitialRoom(l, {})).toBe('r_out');
  });
  it('a remembered manual choice wins; unknown ids are ignored; empty layout → null', () => {
    expect(pickInitialRoom(layout, { t7: {} }, 'r_in')).toBe('r_in');
    expect(pickInitialRoom(layout, { t7: {} }, 'gone')).toBe('r_out');
    expect(pickInitialRoom({ rooms: [], tables: [] }, {})).toBeNull();
  });
  it('stores the choice per business for the session', () => {
    const s = memStorage();
    saveZoneChoice('b1', 'r_out', { storage: s });
    expect(loadZoneChoice('b1', { storage: s })).toBe('r_out');
    expect(loadZoneChoice('b2', { storage: s })).toBeNull();
  });
});
