import { describe, it, expect } from 'vitest';
import { applyProposal, proposalSummary } from '../photoProposal';

const layout = { version: 1, status: 'approved', rooms: [{ id: 'r1', name: 'אולם', kind: 'inside', lengthCm: 800, widthCm: 800, art: { artId: 'a' } }, { id: 'r2', name: 'בר', kind: 'bar', lengthCm: 400, widthCm: 300 }],
  tables: [{ id: 'old', roomId: 'r1', code: '9', shape: 'rect', w: 70, d: 70, seats: 2, rot: 0, x: 100, y: 100 }, { id: 'b', roomId: 'r2', code: '1', shape: 'rect', w: 70, d: 70, seats: 2, rot: 0, x: 100, y: 100 }], fixtures: [] };
const proposal = { tables: [{ id: 'auto_t1', code: '1', shape: 'rect', w: 140, d: 70, seats: 4, rot: 0, x: 2000, y: 300, bench: 'both' }, { id: 'auto_t2', code: '2', shape: 'rect', w: 70, d: 70, seats: 2, rot: 0, x: 400, y: 400 }],
  fixtures: [{ id: 'auto_f1', kind: 'bench', x: 100, y: 220, w: 160, d: 45 }, { id: 'auto_f2', kind: 'stool', x: 300, y: 50, w: 30, d: 30 }, { id: 'auto_f3', kind: 'door', x: 600, y: 12, w: 130, d: 24 }] };

describe('photo proposal', () => {
  it('replaces the zone tables, keeps codes unique across zones, clamps, confirms the size, drops the stale picture', () => {
    const l = applyProposal(layout, 'r1', proposal, { lengthCm: 900, widthCm: 1600 });
    const r1 = l.tables.filter((t) => t.roomId === 'r1');
    expect(r1.map((t) => t.code)).toEqual(['3', '2']); // '1' is taken by the bar zone -> next free number
    expect(r1[0].x).toBe(900 - 70);
    expect(l.rooms[0]).toMatchObject({ lengthCm: 900, widthCm: 1600, estimate: true });
    expect(l.rooms[0].art).toBeUndefined();
    expect(l.status).toBe('draft');
    expect(l.tables.find((t) => t.roomId === 'r2').code).toBe('1');
    expect(l.fixtures).toHaveLength(3);
  });
  it('summarises what was detected', () => {
    expect(proposalSummary(proposal)).toEqual({ tables: 2, seats: 6, booths: 1, benches: 1, bar: false, stools: 1, door: true });
  });
});
