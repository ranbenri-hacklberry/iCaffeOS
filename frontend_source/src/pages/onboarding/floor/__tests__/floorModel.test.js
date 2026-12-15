import { describe, it, expect } from 'vitest';
import {
  TABLE_PRESETS, createRoom, createTable, moveTable, rotate90, resizeTable, setSeats, footprint, isInsideRoom,
  tablesOverlap, seatPositions, validateCodes, validateLayout, layoutHash, markEdited, approveLayout, canManageFloor,
  roomSketchSvg, toRegistryRows, emptyLayout, metresToCm,
} from '../floorModel';

const room = createRoom({ name: 'אולם', lengthM: '8', widthM: '6', id: 'r1' }).room;
const preset = (id) => TABLE_PRESETS.find((p) => p.id === id);

describe('rooms', () => {
  it('converts metres (dot or comma) to cm and validates bounds', () => {
    expect(metresToCm('4,5')).toBe(450);
    expect(room).toMatchObject({ lengthCm: 800, widthCm: 600, name: 'אולם' });
    expect(createRoom({ name: '', lengthM: '1', widthM: 'x' }).errors).toEqual(['room_name_empty', 'room_length_invalid', 'room_width_invalid']);
  });
});

describe('tables', () => {
  it('palette holds common sizes, round tables have w === d', () => {
    for (const p of TABLE_PRESETS) if (p.shape === 'round') expect(p.w).toBe(p.d);
    expect(TABLE_PRESETS.map((p) => p.id)).toEqual(expect.arrayContaining(['sq70', 'sq80', 're75x120', 'rd60', 'rd80', 'rd90', 'rd120']));
  });
  it('creates at the snapped position and clamps into the room', () => {
    const t = createTable(preset('re75x120'), room, { x: 3, y: 2 });
    expect(t).toMatchObject({ x: 60, y: 38, w: 120, d: 75 }); // ceil(75/2)
    expect(isInsideRoom(t, room)).toBe(true);
    const far = moveTable(t, room, 10000, -50);
    expect(far.x).toBe(800 - 60);
    expect(far.y).toBe(38); // ceil(75/2)
  });
  it('rotates rectangles by 90 degrees and swaps the footprint; round tables do not rotate', () => {
    const t = createTable(preset('re75x120'), room, { x: 400, y: 300 });
    const r = rotate90(t, room);
    expect(r.rot).toBe(90);
    expect(footprint(r)).toEqual({ fw: 75, fd: 120 });
    expect(rotate90(r, room).rot).toBe(0);
    const c = createTable(preset('rd90'), room, { x: 400, y: 300 });
    expect(rotate90(c, room)).toBe(c);
  });
  it('re-clamps after rotation near a wall', () => {
    const t = createTable(preset('re80x180'), room, { x: 400, y: 20 });
    expect(t.y).toBe(40);
    const r = rotate90(t, room);
    expect(r.y).toBe(90);
    expect(isInsideRoom(r, room)).toBe(true);
  });
  it('resize keeps round tables round and clamps sizes; seats are bounded', () => {
    const c = createTable(preset('rd90'), room, {});
    expect(resizeTable(c, room, { w: 120, d: 60 })).toMatchObject({ w: 120, d: 120 });
    const t = createTable(preset('sq80'), room, {});
    expect(resizeTable(t, room, { w: 5, d: 9999 })).toMatchObject({ w: 40, d: 400 });
    expect(setSeats(t, 0).seats).toBe(1);
    expect(setSeats(t, 99).seats).toBe(20);
  });
  it('detects overlap for rect/rect, round/round, round/rect and ignores other rooms', () => {
    const a = createTable(preset('sq80'), room, { x: 200, y: 200 });
    const b = createTable(preset('sq80'), room, { x: 270, y: 200 });
    const c = createTable(preset('sq80'), room, { x: 290, y: 200 });
    expect(tablesOverlap(a, b)).toBe(true);
    expect(tablesOverlap(a, c)).toBe(false);
    const r1 = createTable(preset('rd90'), room, { x: 500, y: 300 });
    const r2 = createTable(preset('rd90'), room, { x: 585, y: 300 });
    expect(tablesOverlap(r1, r2)).toBe(true);
    expect(tablesOverlap(r1, { ...r2, x: 595 })).toBe(false);
    expect(tablesOverlap(r1, createTable(preset('sq80'), room, { x: 500, y: 380 }))).toBe(true);
    expect(tablesOverlap(a, { ...b, roomId: 'other' })).toBe(false);
  });
  it('places seats around the table, 30 cm out', () => {
    const t = createTable(preset('re75x120'), room, { x: 400, y: 300 });
    const s = seatPositions(t);
    expect(s).toHaveLength(4);
    for (const p of s) expect(Math.abs(Math.abs(p.y - 300) - 67.5)).toBeLessThanOrEqual(0.5);
    const odd = seatPositions(setSeats(t, 5));
    expect(odd).toHaveLength(5);
    expect(odd[4]).toEqual({ x: 400 + 60 + 30, y: 300 });
    const round = seatPositions(createTable(preset('rd90'), room, { x: 400, y: 300 }));
    for (const p of round) expect(Math.round(Math.hypot(p.x - 400, p.y - 300))).toBe(75);
  });
});

describe('table codes', () => {
  const T = (id, code) => ({ id, code });
  it('flags empty, invalid and duplicate codes (case-insensitive, across rooms)', () => {
    const e = validateCodes([T('a', '4'), T('b', ''), T('c', 'A3'), T('d', 'a3'), T('e', '<script>'), T('f', 'שולחן 12'), T('g', 'x'.repeat(13))]);
    expect(e).toEqual({ b: 'code_empty', c: 'code_duplicate', d: 'code_duplicate', e: 'code_invalid', g: 'code_invalid' });
  });
});

describe('layout validation, hash and approval', () => {
  const mk = () => {
    const l = emptyLayout();
    l.rooms = [room];
    l.tables = [createTable(preset('sq80'), room, { x: 100, y: 100, code: '1', id: 't1' }), createTable(preset('rd90'), room, { x: 400, y: 300, code: '2', id: 't2' })];
    return l;
  };
  it('blocks empty layouts and tables outside their room, warns on overlap', () => {
    expect(validateLayout(emptyLayout()).blocking.map((b) => b.code)).toEqual(['no_rooms', 'no_tables']);
    const l = mk();
    expect(validateLayout(l).ok).toBe(true);
    l.tables[0] = { ...l.tables[0], x: 10 };
    expect(validateLayout(l).blocking).toEqual([{ code: 'table_outside_room', tableId: 't1' }]);
    const l2 = mk();
    l2.tables[1] = { ...l2.tables[1], x: 120, y: 120 };
    const v = validateLayout(l2);
    expect(v.ok).toBe(true);
    expect(v.warnings[0].code).toBe('tables_overlap');
  });
  it('hash is stable and changes on any geometric edit', () => {
    const l = mk();
    expect(layoutHash(l)).toBe(layoutHash(JSON.parse(JSON.stringify(l))));
    expect(layoutHash({ ...l, tables: [{ ...l.tables[0], x: 105 }, l.tables[1]] })).not.toBe(layoutHash(l));
  });
  it('approval needs the manager gate, an approver and a valid layout; editing resets it to draft', () => {
    const l = mk();
    expect(approveLayout(l, { approvedBy: 'Ran', canApprove: false }).error).toBe('not_allowed');
    expect(approveLayout(l, { approvedBy: ' ', canApprove: true }).error).toBe('approver_missing');
    expect(approveLayout({ ...l, tables: [{ ...l.tables[0], code: '' }] }, { approvedBy: 'Ran', canApprove: true }).error).toBe('invalid');
    const ok = approveLayout(l, { approvedBy: 'Ran', canApprove: true });
    expect(ok.layout).toMatchObject({ status: 'approved', approvedBy: 'Ran', approvedHash: layoutHash(l) });
    expect(markEdited(ok.layout)).toMatchObject({ status: 'draft', approvedBy: null, approvedHash: null });
  });
  it('manager gate', () => {
    expect(canManageFloor({ role: 'Owner' })).toBe(true);
    expect(canManageFloor({ access_level: 'manager' })).toBe(true);
    expect(canManageFloor({ role: 'staff' })).toBe(false);
    expect(canManageFloor(null)).toBe(false);
  });
  it('sketch SVG is drawn to scale and has no text unless asked', () => {
    const l = mk();
    const svg = roomSketchSvg(l, 'r1', { pxPerM: 120 });
    expect(svg).toContain('width="960" height="720"');
    expect(svg).not.toContain('<text');
    expect(svg).toContain('<circle cx="480" cy="360" r="54"');
    expect(roomSketchSvg(l, 'r1', { labels: true, scaleBar: true })).toContain('1 m');
    expect(roomSketchSvg(l, 'nope')).toBeNull();
    const big = { rooms: [{ id: 'b', name: 'x', lengthCm: 2735, widthCm: 1210 }], tables: [] };
    const m = roomSketchSvg(big, 'b').match(/width="(\d+)" height="(\d+)"/);
    expect(Number(m[1]) % 16).toBe(0);
    expect(Number(m[2]) % 16).toBe(0);
    expect(Number(m[1])).toBeLessThanOrEqual(1024);
  });
  it('maps to registry rows', () => {
    const rows = toRegistryRows(mk(), 'biz-1');
    expect(rows.rooms[0]).toMatchObject({ business_id: 'biz-1', length_cm: 800, width_cm: 600 });
    expect(rows.tables[1]).toMatchObject({ code: '2', shape: 'round', width_cm: 90, center_x_cm: 400, source: 'editor' });
    expect(rows.seats).toHaveLength(8);
  });
});
