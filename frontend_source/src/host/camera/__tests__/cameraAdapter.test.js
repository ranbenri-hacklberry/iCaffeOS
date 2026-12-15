import { describe, it, expect } from 'vitest';
import Ajv from 'ajv';
import schema from '../detectionSchema.json';
import evening from '../examples/frame-evening.json';
import occluded from '../examples/frame-occluded.json';
import zones from '../examples/zones.example.json';
import {
  validateFrame, validateZones, pointInPolygon, zoneForPoint, trackFrame, emptyTracker, fuseTable, processFrame, cameraHealth,
  deriveStageFromProps, parseModelText, modelOutputSchema, renderPrompt, SUGGESTION_ACTIONS, CAMERA_TO_HOST,
} from '../cameraAdapter';

const T0 = Date.parse('2026-12-05T19:00:00+02:00');
const props = (o = {}) => ({ menus: 0, set_cutlery: false, food_plates: 0, empty_dirty_plates: 0, bill_tray: false, ...o });
const tbl = (id, stage, o = {}) => ({ table_id: id, zone_confidence: 0.9, people_count: 0, people_confidence: 0.9, props: props(), inferred_stage: stage, stage_confidence: 0.9, ...o });
const frame = (i, tables, o = {}) => ({ camera_id: 'c1', captured_at: new Date(T0 + i * 10000).toISOString(), model: 'm', frame_w: 1920, frame_h: 1080, tables, unassigned_people_count: 0, ...o });
const nowAt = (i) => T0 + i * 10000;
/** feed n identical frames starting at index `from`; returns {tracker, last result} */
function feed(n, tables, pos, { tracker = emptyTracker(), from = 0, config } = {}) {
  let r = null;
  for (let i = from; i < from + n; i++) { r = processFrame(tracker, frame(i, tables), pos, { now: nowAt(i), config }); tracker = r.tracker; }
  return { tracker, r, next: from + n };
}
const actions = (r) => r.suggestions.map((s) => `${s.action}:${s.tableId}`);
const alertTypes = (r) => r.alerts.map((a) => `${a.type}:${a.tableId}`);

describe('schema + examples', () => {
  const ajv = new Ajv({ strict: false, validateFormats: false });
  const validate = ajv.compile(schema);
  it('example payloads satisfy the JSON schema and the adapter validator', () => {
    for (const ex of [evening, occluded]) {
      expect(validate(ex), JSON.stringify(validate.errors)).toBe(true);
      expect(validateFrame(ex, { now: Date.parse(ex.captured_at) }).ok).toBe(true);
    }
  });
  it('schema rejects a bad stage, extra keys and missing props', () => {
    const bad = JSON.parse(JSON.stringify(evening)); bad.tables[0].inferred_stage = 'sleeping';
    expect(validate(bad)).toBe(false);
    const extra = JSON.parse(JSON.stringify(evening)); extra.tables[0].face = 'x';
    expect(validate(extra)).toBe(false);
    const noProps = JSON.parse(JSON.stringify(evening)); delete noProps.tables[0].props.bill_tray;
    expect(validate(noProps)).toBe(false);
  });
  it('model-output schema drops the fields the capture service adds', () => {
    const m = modelOutputSchema();
    expect(m.required).toEqual(['tables', 'unassigned_people_count']);
    expect(m.properties.camera_id).toBeUndefined();
    expect(schema.properties.camera_id).toBeDefined(); // original untouched
    const pinned = modelOutputSchema(['T1', 'T2']);
    expect(pinned.properties.tables).toMatchObject({ minItems: 2, maxItems: 2 });
    expect(pinned.definitions.table.properties.table_id.enum).toEqual(['T1', 'T2']);
    expect(schema.properties.tables.minItems).toBeUndefined();
  });
  it('every stage maps to a host status (bussing → dirty)', () => {
    expect(CAMERA_TO_HOST.bussing).toBe('dirty');
    expect(CAMERA_TO_HOST.unknown).toBeNull();
  });
});

describe('validateFrame', () => {
  it('rejects non-objects, bad time, future time', () => {
    expect(validateFrame(null).ok).toBe(false);
    expect(validateFrame({ ...evening, captured_at: 'yesterday' }).errors).toContain('captured_at');
    expect(validateFrame({ ...evening, captured_at: new Date(Date.now() + 3600e3).toISOString() }).errors).toContain('captured_at_in_future');
  });
  it('drops unknown / duplicate ids, fills missing zones as unknown', () => {
    const f = frame(0, [tbl('T1', 'free'), tbl('T1', 'free'), tbl('ZZ', 'free')]);
    const v = validateFrame(f, { zoneIds: ['T1', 'T2'], now: nowAt(0) });
    expect(v.ok).toBe(true);
    expect(v.frame.tables.map((t) => t.table_id)).toEqual(['T1', 'T2']);
    expect(v.frame.tables[1].inferred_stage).toBe('unknown');
    expect(v.warnings.join()).toMatch(/duplicate_table_id/);
    expect(v.warnings.join()).toMatch(/unknown_table_id/);
    expect(v.warnings.join()).toMatch(/missing_table/);
  });
  it('invalid table fields degrade to unknown instead of failing the frame', () => {
    const v = validateFrame(frame(0, [{ ...tbl('T1', 'eating'), people_count: -3 }]), { now: nowAt(0) });
    expect(v.ok).toBe(true);
    expect(v.frame.tables[0].inferred_stage).toBe('unknown');
  });
  it('props + people override a contradicting model stage (nobody can be eating at an empty table)', () => {
    const v = validateFrame(frame(0, [tbl('T1', 'eating', { people_count: 0, people_confidence: 0.02, props: props({ food_plates: 4, empty_dirty_plates: 4 }), stage_confidence: 0.97 })]), { now: nowAt(0) });
    expect(v.frame.tables[0]).toMatchObject({ inferred_stage: 'bussing', model_stage: 'eating', stage_source: 'props' });
    expect(v.frame.tables[0].stage_confidence).toBeCloseTo(0.81); // min(1, zone 0.9) * 0.9 — people_confidence ignored when count is 0
    expect(v.warnings.join()).toMatch(/stage_overridden_by_props/);
  });
  it('a hedging model (unknown / low confidence) is replaced by the props-derived stage', () => {
    const v = validateFrame(frame(0, [tbl('T1', 'unknown', { stage_confidence: 0.5 })]), { now: nowAt(0) });
    expect(v.frame.tables[0]).toMatchObject({ inferred_stage: 'free', stage_source: 'props' });
    expect(validateFrame(frame(0, [tbl('T1', 'free')]), { now: nowAt(0) }).frame.tables[0].stage_source).toBe('model');
  });
  it('no override when the zone is occluded or people count is unreliable', () => {
    const v = validateFrame(frame(0, [tbl('T1', 'unknown', { zone_confidence: 0.2, people_confidence: 0.9 }), tbl('T2', 'unknown', { people_count: 2, props: props({ menus: 2 }), people_confidence: 0.3 })]), { now: nowAt(0) });
    expect(v.frame.tables.map((t) => t.inferred_stage)).toEqual(['unknown', 'unknown']);
  });
  it('deriveStageFromProps follows Ran\'s stage model', () => {
    expect(deriveStageFromProps(props(), 0)).toBe('free');
    expect(deriveStageFromProps(props({ menus: 2 }), 2)).toBe('seated');
    expect(deriveStageFromProps(props({ set_cutlery: true }), 3)).toBe('ordered');
    expect(deriveStageFromProps(props({ food_plates: 3, set_cutlery: true }), 3)).toBe('eating');
    expect(deriveStageFromProps(props({ bill_tray: true }), 2)).toBe('bill');
    expect(deriveStageFromProps(props({ empty_dirty_plates: 4 }), 0)).toBe('bussing');
    expect(deriveStageFromProps(props({ food_plates: 3 }), 0)).toBe('bussing'); // food but nobody there = left-overs
    expect(deriveStageFromProps(props({ set_cutlery: true }), 0)).toBe('free'); // laid but empty table is free
    expect(deriveStageFromProps(props(), 2)).toBe('unknown');
  });
});

describe('parseModelText / zones / prompt', () => {
  it('parses fenced JSON and rejects garbage', () => {
    expect(parseModelText('```json\n{"a":1}\n```').value).toEqual({ a: 1 });
    expect(parseModelText('Sure! {"a":1} hope it helps').value).toEqual({ a: 1 });
    expect(parseModelText('no json here').ok).toBe(false);
    expect(parseModelText('{"a":').ok).toBe(false);
    expect(parseModelText('').ok).toBe(false);
  });
  it('zones: validates polygons and maps points', () => {
    expect(validateZones(zones).ok).toBe(true);
    expect(validateZones({ ...zones, tables: [{ table_id: 'A', polygon: [[0, 0], [1, 1]] }] }).ok).toBe(false);
    expect(validateZones({ ...zones, tables: [{ table_id: 'A', polygon: [[0, 0], [5000, 1], [1, 9]] }] }).ok).toBe(false);
    expect(pointInPolygon([300, 300], zones.tables[0].polygon)).toBe(true);
    expect(zoneForPoint([620, 250], zones)).toBe('T2');
    expect(zoneForPoint([5, 5], zones)).toBeNull();
  });
  it('renderPrompt fills placeholders and strips the doc header', () => {
    const p = renderPrompt('doc\n---PROMPT---\nSize {{FRAME_W}}x{{FRAME_H}} {{CAMERA_ID}}\n{{ZONE_LIST}}', { cameraId: 'c1', frameW: 10, frameH: 20, zones });
    expect(p).toMatch(/^Size 10x20 c1\n- T1/);
    expect(p).not.toMatch(/doc|\{\{/);
  });
});

describe('hysteresis', () => {
  it('needs K consecutive confident frames; a single flicker never becomes stable', () => {
    const seatedT = [tbl('T1', 'seated', { people_count: 2, props: props({ menus: 2 }) })];
    let { tracker, r } = feed(2, seatedT, {});
    expect(r.perTable.T1.cameraStable).toBeNull();
    ({ tracker, r } = feed(1, seatedT, {}, { tracker, from: 2 }));
    expect(r.perTable.T1.cameraStable.stage).toBe('seated');
    expect(r.perTable.T1.cameraStable.people).toBe(2);
    // one empty flicker: stable stage is held
    ({ tracker, r } = feed(1, [tbl('T1', 'free')], {}, { tracker, from: 3 }));
    expect(r.perTable.T1.cameraStable.stage).toBe('seated');
  });
  it('low confidence counts as unknown and never builds a streak', () => {
    const { r } = feed(6, [tbl('T1', 'eating', { stage_confidence: 0.4, people_count: 2, props: props({ food_plates: 2 }) })], {});
    expect(r.perTable.T1.cameraStable).toBeNull();
  });
  it('bussing needs more frames than bill, bill fewer than seated', () => {
    const bus = [tbl('T1', 'bussing', { props: props({ empty_dirty_plates: 3 }) })];
    expect(feed(3, bus, {}).r.perTable.T1.cameraStable).toBeNull();
    expect(feed(4, bus, {}).r.perTable.T1.cameraStable.stage).toBe('bussing');
    const bill = [tbl('T1', 'bill', { people_count: 2, props: props({ bill_tray: true }) })];
    expect(feed(2, bill, {}).r.perTable.T1.cameraStable.stage).toBe('bill');
  });
  it('people count is the median of recent confident frames (one miscount is ignored)', () => {
    let tr = emptyTracker(); let r;
    [3, 3, 9, 3].forEach((n, i) => { r = processFrame(tr, frame(i, [tbl('T1', 'seated', { people_count: n, props: props({ menus: 1 }) })]), {}, { now: nowAt(i) }); tr = r.tracker; });
    expect(r.perTable.T1.cameraStable.people).toBe(3);
  });
  it('tracker is immutable (input state unchanged)', () => {
    const t0 = emptyTracker();
    processFrame(t0, frame(0, [tbl('T1', 'free')]), {}, { now: nowAt(0) });
    expect(t0).toEqual({ cameras: {}, tables: {} });
  });
  it('a long blind period (all unknown) drops the stable state', () => {
    const f = [tbl('T1', 'free')];
    let { tracker, next } = feed(3, f, {});
    const hidden = [tbl('T1', 'unknown', { zone_confidence: 0.1, stage_confidence: 0.1 })];
    let r; ({ tracker, r } = feed(12, hidden, {}, { tracker, from: next }));
    expect(r.perTable.T1.cameraStable).toBeNull();
    expect(alertTypes(r)).toContain('zone_hidden:T1');
  });
});

describe('fusion scenarios', () => {
  it('walk-in: POS free, camera sees guests → suggest seating with the guest count (needs confirm)', () => {
    const { r } = feed(3, [tbl('T2', 'seated', { people_count: 3, props: props({ menus: 3 }) })], { T2: { stage: 'free' } });
    expect(actions(r)).toEqual(['seat_table:T2']);
    expect(r.suggestions[0]).toMatchObject({ requiresConfirm: true, params: { guests: 3 } });
    expect(r.perTable.T2.displayStage).toBe('free'); // POS stays the displayed truth
  });
  it('POS eating + camera eating: no noise', () => {
    const { r } = feed(5, [tbl('T4', 'eating', { people_count: 3, props: props({ food_plates: 3 }) })], { T4: { stage: 'eating', guests: 3 } });
    expect(r.suggestions).toEqual([]); expect(r.alerts).toEqual([]);
  });
  it('POS eating but camera sees only menus for >3 min → soft stage_conflict, nothing auto-changed', () => {
    const t = [tbl('T4', 'seated', { people_count: 2, props: props({ menus: 2 }) })];
    let res = feed(3, t, { T4: { stage: 'eating', guests: 2 } });
    expect(alertTypes(res.r)).not.toContain('stage_conflict:T4'); // too early
    res = feed(20, t, { T4: { stage: 'eating', guests: 2 } }, { tracker: res.tracker, from: res.next });
    expect(alertTypes(res.r)).toContain('stage_conflict:T4');
    expect(res.r.perTable.T4.displayStage).toBe('eating');
  });
  it('empty but POS open: alert only after the grace period, never a close action', () => {
    const empty = [tbl('T5', 'free')];
    let res = feed(3, empty, { T5: { stage: 'ordered', guests: 2 } });
    expect(alertTypes(res.r)).not.toContain('empty_but_pos_open:T5');
    res = feed(30, empty, { T5: { stage: 'ordered', guests: 2 } }, { tracker: res.tracker, from: res.next });
    expect(alertTypes(res.r)).toContain('empty_but_pos_open:T5');
    expect(res.r.alerts.find((a) => a.type === 'empty_but_pos_open').severity).toBe('soft');
    expect(res.r.suggestions).toEqual([]);
    for (const s of res.r.suggestions) expect(SUGGESTION_ACTIONS).toContain(s.action);
    expect(SUGGESTION_ACTIONS.join()).not.toMatch(/close|pay|cancel|delete/);
  });
  it('bill tray seen while POS has no bill → suggest marking bill', () => {
    const { r } = feed(2, [tbl('T5', 'bill', { people_count: 2, props: props({ bill_tray: true }) })], { T5: { stage: 'eating', guests: 2 } });
    expect(actions(r)).toContain('mark_bill:T5');
  });
  it('guests left, dishes remain: POS bill → suggest dirty; POS ordered → only a soft alert', () => {
    const bus = [tbl('T6', 'bussing', { props: props({ empty_dirty_plates: 4 }) })];
    expect(actions(feed(4, bus, { T6: { stage: 'bill' } }).r)).toEqual(['mark_dirty:T6']);
    const r2 = feed(4, bus, { T6: { stage: 'ordered', guests: 2 } }).r;
    expect(r2.suggestions).toEqual([]);
    expect(alertTypes(r2)).toContain('empty_but_pos_open:T6');
  });
  it('POS free + dirty dishes → suggest marking dirty; POS dirty + clean empty → suggest marking clean', () => {
    expect(actions(feed(4, [tbl('T6', 'bussing', { props: props({ empty_dirty_plates: 2 }) })], { T6: { stage: 'free' } }).r)).toEqual(['mark_dirty:T6']);
    expect(actions(feed(3, [tbl('T6', 'free')], { T6: { stage: 'dirty' } }).r)).toEqual(['mark_clean:T6']);
  });
  it('guests sitting at a table marked dirty → soft alert', () => {
    const { r } = feed(3, [tbl('T6', 'seated', { people_count: 2, props: props({ menus: 2 }) })], { T6: { stage: 'dirty' } });
    expect(alertTypes(r)).toContain('guests_at_dirty_table:T6');
  });
  it('guest count: missing in POS → suggest; differs by ≥2 → alert + suggestion; differs by 1 → nothing', () => {
    const t = (n) => [tbl('T3', 'ordered', { people_count: n, props: props({ set_cutlery: true }) })];
    expect(actions(feed(3, t(4), { T3: { stage: 'ordered', guests: null } }).r)).toEqual(['update_guests:T3']);
    const r = feed(3, t(5), { T3: { stage: 'ordered', guests: 2 } }).r;
    expect(alertTypes(r)).toContain('guest_count_mismatch:T3');
    expect(feed(3, t(3), { T3: { stage: 'ordered', guests: 2 } }).r.alerts).toEqual([]);
  });
  it('camera sees food but kitchen has not marked it out → info alert only', () => {
    const { r } = feed(3, [tbl('T3', 'eating', { people_count: 2, props: props({ food_plates: 2 }) })], { T3: { stage: 'ordered', guests: 2 } });
    expect(r.alerts.map((a) => [a.type, a.severity])).toEqual([['camera_sees_food_pos_not_eating', 'info']]);
    expect(r.suggestions).toEqual([]);
  });
  it('camera "ordered" while POS "seated" (table already set) is NOT a conflict', () => {
    const { r } = feed(5, [tbl('T3', 'ordered', { people_count: 2, props: props({ set_cutlery: true }) })], { T3: { stage: 'seated', guests: 2 } });
    expect(r.alerts).toEqual([]); expect(r.suggestions).toEqual([]);
  });
  it('occluded zone: no suggestions even when the last stable view disagreed with POS', () => {
    const hidden = [tbl('T1', 'unknown', { zone_confidence: 0.1, stage_confidence: 0.1 })];
    let res = feed(3, [tbl('T1', 'seated', { people_count: 2, props: props({ menus: 2 }) })], { T1: { stage: 'free' } });
    res = feed(1, hidden, { T1: { stage: 'free' } }, { tracker: res.tracker, from: res.next });
    expect(res.r.suggestions).toEqual([]);
  });
  it('waving guests raise an info attention alert only after K frames', () => {
    const t = [tbl('T4', 'eating', { people_count: 2, props: props({ food_plates: 1 }), attention: ['waving_for_waiter'] })];
    expect(feed(2, t, { T4: { stage: 'eating', guests: 2 } }).r.alerts).toEqual([]);
    expect(alertTypes(feed(3, t, { T4: { stage: 'eating', guests: 2 } }).r)).toContain('guest_attention:T4');
  });
  it('fuseTable with no camera state returns the POS stage untouched', () => {
    expect(fuseTable('T9', undefined, { stage: 'bill' })).toEqual({ tableId: 'T9', displayStage: 'bill', suggestions: [], alerts: [] });
  });
});

describe('processFrame guards + health', () => {
  it('rejects invalid, stale and out-of-order frames without touching state', () => {
    const t0 = emptyTracker();
    expect(processFrame(t0, { nope: 1 }, {}, { now: T0 }).ok).toBe(false);
    expect(processFrame(t0, frame(0, [tbl('T1', 'free')]), {}, { now: T0 + 10 * 60000 }).errors).toEqual(['frame_too_old']);
    const ok = processFrame(t0, frame(5, [tbl('T1', 'free')]), {}, { now: nowAt(5) });
    expect(ok.ok).toBe(true);
    const old = processFrame(ok.tracker, frame(4, [tbl('T1', 'free')]), {}, { now: nowAt(5) });
    expect(old.errors).toEqual(['frame_out_of_order']);
    expect(old.tracker).toBe(ok.tracker);
  });
  it('camera_stale alert when frames stop', () => {
    const { tracker } = feed(3, [tbl('T1', 'free')], {});
    expect(cameraHealth(tracker, nowAt(3))).toEqual([]);
    expect(cameraHealth(tracker, nowAt(3) + 5 * 60000)[0]).toMatchObject({ type: 'camera_stale', tableId: 'c1' });
  });
  it('the shipped example frame flows end to end', () => {
    const now = Date.parse(evening.captured_at);
    const r = processFrame(emptyTracker(), evening, { T1: { stage: 'free' } }, { now, zoneIds: zones.tables.map((z) => z.table_id) });
    expect(r.ok).toBe(true);
    expect(r.summary).toMatchObject({ tables: 6, unassignedPeople: 1 });
    expect(r.suggestions).toEqual([]); // single frame: nothing is stable yet
  });
});
