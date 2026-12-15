import { describe, it, expect } from 'vitest';
import { demoRestaurantLayout } from '../demoLayout';
import { roomHash, newArt, cmToArtPx, artPxToCm, hotspot, nudge, placeHotspot, confirmTable, confirmAll, alignmentGate, approveArt, displayArt, viewTransform, shouldRotate, MAX_NUDGE_CM } from '../artAlignment';

const layout = demoRestaurantLayout();
const hall = layout.rooms[0];
const hallTables = layout.tables.filter((t) => t.roomId === hall.id);
const t1 = hallTables[0];
const art0 = () => newArt({ artId: 'art_x', settings: { width: 576, height: 1024 } }, layout, hall.id, '/api/floor-setup/art?art=art_x');

describe('hotspot mapping', () => {
  it('maps cm to illustration pixels and back (picture spans the room)', () => {
    const a = art0();
    expect(cmToArtPx(hall, a, { x: 900, y: 1600 })).toEqual({ x: 576, y: 1024 });
    expect(cmToArtPx(hall, a, { x: 450, y: 800 })).toEqual({ x: 288, y: 512 });
    const back = artPxToCm(hall, a, cmToArtPx(hall, a, { x: 140, y: 560 }));
    expect(back.x).toBeCloseTo(140); expect(back.y).toBeCloseTo(560);
  });
  it('hotspot = table centre + owner nudge, with the rotated footprint', () => {
    let a = art0();
    expect(hotspot(t1, a)).toMatchObject({ x: 140, y: 560, fw: 140, fd: 70 });
    a = nudge(a, t1, hall, 10, -20);
    a = nudge(a, t1, hall, 5, 0);
    expect(hotspot(t1, a)).toMatchObject({ x: 155, y: 540 });
    expect(hotspot({ ...t1, rot: 90 }, a)).toMatchObject({ fw: 70, fd: 140 });
  });
  it('clamps nudges to ±150 cm and inside the room', () => {
    let a = nudge(art0(), t1, hall, 999, 0);
    expect(a.offsets[t1.id].dx).toBe(MAX_NUDGE_CM);
    a = placeHotspot(art0(), t1, hall, -50, 560);
    expect(hotspot(t1, a).x).toBe(0);
  });
  it('rotated view maps (x, y) -> (W - y, x) and swaps footprints', () => {
    const v = viewTransform(hall, { rotate: true, pad: 30 });
    expect([v.vw, v.vh]).toEqual([1660, 960]);
    expect(v.pt(0, 0)).toEqual({ x: 1630, y: 30 });
    expect(v.pt(900, 1600)).toEqual({ x: 30, y: 930 });
    expect(v.size(140, 70)).toEqual({ fw: 70, fd: 140 });
    expect(viewTransform(hall).pt(5, 6)).toEqual({ x: 5, y: 6 });
    expect(shouldRotate(hall, 1194, 834)).toBe(true);  // portrait room on landscape iPad
    expect(shouldRotate(hall, 390, 844)).toBe(false);  // phone portrait
  });
});

describe('seat-alignment gate', () => {
  it('blocks approval until every table is confirmed; a nudge un-confirms', () => {
    let a = art0();
    expect(alignmentGate(a, layout, hall.id).pending).toHaveLength(17);
    expect(approveArt(a, layout, hall.id).error).toBe('pending');
    a = confirmAll(a, hallTables);
    expect(alignmentGate(a, layout, hall.id).ok).toBe(true);
    a = nudge(a, t1, hall, 5, 5);
    expect(alignmentGate(a, layout, hall.id).pending).toEqual(['1']);
    a = confirmTable(a, t1.id);
    const r = approveArt(a, layout, hall.id, { approvedBy: 'רן', now: () => 'T' });
    expect(r.error).toBeNull();
    expect(r.art).toMatchObject({ status: 'approved', approvedBy: 'רן', approvedAt: 'T' });
    expect(approveArt(a, layout, hall.id, { canApprove: false }).error).toBe('not_allowed');
  });
  it('an edited room makes the approved picture stale, so maps fall back to the schematic', () => {
    const a = approveArt(confirmAll(art0(), hallTables), layout, hall.id, { approvedBy: 'x' }).art;
    const room = { ...hall, art: a };
    expect(displayArt(room, layout)).toBe(a);
    const moved = { ...layout, tables: layout.tables.map((t) => (t.id === t1.id ? { ...t, x: t.x + 20 } : t)) };
    expect(roomHash(moved, hall.id)).not.toBe(roomHash(layout, hall.id));
    expect(displayArt(room, moved)).toBeNull();
    expect(alignmentGate(a, moved, hall.id).stale).toBe(true);
    expect(displayArt({ ...hall, art: { ...a, status: 'proposed' } }, layout)).toBeNull();
  });
});
