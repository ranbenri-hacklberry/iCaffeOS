/**
 * Ceiling-camera adapter — PURE functions, no I/O, no React. See docs/ceiling-camera-detection.md.
 *
 *   frame JSON (detectionSchema.json) → validateFrame() → trackFrame() (hysteresis) → fuseTable() with POS/KDS stage
 *   → { suggestions[], alerts[] }.  processFrame() does all three for a whole frame.
 *
 * Hard rules: POS/KDS stays authoritative for ordered / eating / bill; the camera only ADDS occupancy, guest count,
 * bussing-needed, bill-tray-seen and anomalies. Every suggestion needs a human tap (requiresConfirm:true). Nothing here
 * can close / pay / cancel a check — there is deliberately no such action.
 */
import schema from './detectionSchema.json';

export const CAMERA_STAGES = ['free', 'seated', 'ordered', 'eating', 'bill', 'bussing', 'unknown'];
/** Camera stage → host display status (hostState.js STATUS_META keys). */
export const CAMERA_TO_HOST = { free: 'free', seated: 'seated', ordered: 'ordered', eating: 'eating', bill: 'bill', bussing: 'dirty', unknown: null };
export const ATTENTION = ['waving_for_waiter', 'standing_waiting', 'spill_or_broken', 'other'];

export const DEFAULT_CONFIG = {
  minConfidence: 0.6,       // below this a table observation counts as "unknown"
  minZoneConfidence: 0.5,   // below this the zone is occluded / camera moved: no suggestions, soft alert after zoneAlertFrames
  zoneAlertFrames: 5,
  minFrames: 3,             // K consecutive agreeing frames before a camera stage is "stable"
  minFramesBussing: 4,
  minFramesBill: 2,         // bill tray is small and quick; one extra frame is enough
  historySize: 12,
  emptyGraceMs: 4 * 60000,  // POS says occupied but camera says empty: wait this long (stable) before the soft alert
  conflictGraceMs: 3 * 60000, // POS-vs-camera stage conflict must persist this long
  guestDiff: 2,             // |camera - POS| guests to raise a mismatch
  staleMs: 90000,           // no frame for this long → camera_stale
  maxFutureMs: 5 * 60000,
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const conf = (v) => num(v) !== null && v >= 0 && v <= 1;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * Schema without the fields the capture service adds itself — pass this as Ollama `format`.
 * Pass the zone ids of the camera to pin the output: exactly one entry per zone, table_id restricted to those ids
 * (without this, small models tend to stop after the first table).
 */
export function modelOutputSchema(zoneIds = null) {
  const s = JSON.parse(JSON.stringify(schema));
  if (Array.isArray(zoneIds) && zoneIds.length) {
    s.properties.tables.minItems = zoneIds.length;
    s.properties.tables.maxItems = zoneIds.length;
    s.definitions.table.properties.table_id = { type: 'string', enum: [...zoneIds] };
  }
  for (const k of ['camera_id', 'captured_at', 'model', 'frame_w', 'frame_h', 'schema_version']) delete s.properties[k];
  s.required = ['tables', 'unassigned_people_count'];
  return s;
}

/** Strip ```json fences / chatter and parse. Returns {ok, value} | {ok:false, error}. */
export function parseModelText(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'empty_response' };
  let t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return { ok: false, error: 'no_json_object' };
  try { return { ok: true, value: JSON.parse(t.slice(a, b + 1)) }; } catch (e) { return { ok: false, error: `json_parse: ${e.message}` }; }
}

/**
 * Props + people count → the stage a human would infer (deterministic, ordered by evidence strength).
 * Nobody at the table: dishes ⇒ bussing, otherwise free (a laid but empty table is still "free").
 * Someone at the table: bill tray ⇒ bill, food ⇒ eating, menus ⇒ seated, cutlery/napkins ⇒ ordered, else unknown.
 */
export function deriveStageFromProps(props, people) {
  const p = props || {};
  const dishes = (p.food_plates || 0) + (p.empty_dirty_plates || 0);
  if (people === 0) return dishes > 0 ? 'bussing' : 'free';
  if (p.bill_tray) return 'bill';
  if ((p.food_plates || 0) > 0) return 'eating';
  if ((p.menus || 0) > 0) return 'seated';
  if (p.set_cutlery) return 'ordered';
  return 'unknown';
}

/**
 * Validate one frame. opts: { zoneIds?: string[] (expected table ids, enables missing/unknown id checks), now?: ms }.
 * Returns { ok, errors[], warnings[], frame } — frame is normalized (defaults filled, confidences clamped, stage
 * confidence halved when it contradicts the props). On !ok frame is null and the whole frame must be discarded.
 */
export function validateFrame(raw, opts = {}) {
  const errors = []; const warnings = [];
  const now = opts.now ?? Date.now();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['not_an_object'], warnings, frame: null };
  if (typeof raw.camera_id !== 'string' || !raw.camera_id) errors.push('camera_id');
  const capMs = typeof raw.captured_at === 'string' ? Date.parse(raw.captured_at) : NaN;
  if (!Number.isFinite(capMs)) errors.push('captured_at');
  else if (capMs - now > (opts.maxFutureMs ?? DEFAULT_CONFIG.maxFutureMs)) errors.push('captured_at_in_future');
  if (typeof raw.model !== 'string' || !raw.model) errors.push('model');
  if (!isInt(raw.frame_w, 1, 1e5)) errors.push('frame_w');
  if (!isInt(raw.frame_h, 1, 1e5)) errors.push('frame_h');
  if (!isInt(raw.unassigned_people_count, 0, 100)) errors.push('unassigned_people_count');
  if (!Array.isArray(raw.tables)) errors.push('tables');
  if (errors.length) return { ok: false, errors, warnings, frame: null };

  const seen = new Set(); const tables = [];
  raw.tables.forEach((t, i) => {
    const at = `tables[${i}]`;
    if (!t || typeof t !== 'object') { warnings.push(`${at}: not_an_object`); return; }
    const id = typeof t.table_id === 'string' ? t.table_id.trim() : '';
    if (!id) { warnings.push(`${at}: table_id`); return; }
    if (seen.has(id)) { warnings.push(`${id}: duplicate_table_id`); return; }
    if (opts.zoneIds && !opts.zoneIds.includes(id)) { warnings.push(`${id}: unknown_table_id`); return; }
    const pr = t.props;
    const props = pr && typeof pr === 'object' ? {
      menus: isInt(pr.menus, 0, 20) ? pr.menus : null, set_cutlery: typeof pr.set_cutlery === 'boolean' ? pr.set_cutlery : null,
      food_plates: isInt(pr.food_plates, 0, 30) ? pr.food_plates : null, empty_dirty_plates: isInt(pr.empty_dirty_plates, 0, 40) ? pr.empty_dirty_plates : null,
      bill_tray: typeof pr.bill_tray === 'boolean' ? pr.bill_tray : null,
    } : null;
    const bad = !props || Object.values(props).includes(null) || !isInt(t.people_count, 0, 30) || !conf(t.zone_confidence) || !conf(t.people_confidence) || !conf(t.stage_confidence) || !CAMERA_STAGES.includes(t.inferred_stage);
    if (bad) { warnings.push(`${id}: invalid_fields → treated as unknown`); seen.add(id); tables.push(unknownTable(id)); return; }
    seen.add(id);
    // Props + people are more reliable than the model's own stage label (small models hedge or mislabel):
    // when they contradict it (or the model says unknown / is unsure) the props-derived stage wins.
    let stage = t.inferred_stage; let stageConfidence = t.stage_confidence; let stageSource = 'model';
    const derived = deriveStageFromProps(props, t.people_count);
    // Measured on Qwen3.5: for an empty table the model reports people_confidence ≈ 0.0–0.02 (it means "chance people are here"),
    // so a count of 0 is trusted whenever the zone itself is visible; a count > 0 needs people_confidence ≥ minConfidence.
    const peopleReliable = (t.people_count === 0 || t.people_confidence >= (opts.minConfidence ?? DEFAULT_CONFIG.minConfidence)) && t.zone_confidence >= (opts.minZoneConfidence ?? DEFAULT_CONFIG.minZoneConfidence);
    if (derived !== 'unknown' && derived !== stage && peopleReliable) {
      if (stage !== 'unknown') warnings.push(`${id}: stage_overridden_by_props (${stage} → ${derived})`);
      stage = derived; stageConfidence = Math.min(t.people_count === 0 ? 1 : t.people_confidence, t.zone_confidence) * 0.9; stageSource = 'props';
    }
    tables.push({
      table_id: id, zone_confidence: clamp01(t.zone_confidence), people_count: t.people_count, people_confidence: clamp01(t.people_confidence), props,
      inferred_stage: stage, model_stage: t.inferred_stage, stage_source: stageSource, stage_confidence: clamp01(stageConfidence),
      attention: Array.isArray(t.attention) ? [...new Set(t.attention.filter((a) => ATTENTION.includes(a)))].slice(0, 4) : [],
      notes: typeof t.notes === 'string' ? t.notes.slice(0, 120) : '',
    });
  });
  if (opts.zoneIds) for (const z of opts.zoneIds) if (!seen.has(z)) { warnings.push(`${z}: missing_table`); tables.push(unknownTable(z)); }
  return { ok: true, errors, warnings, frame: { schema_version: 1, camera_id: raw.camera_id, captured_at: new Date(capMs).toISOString(), capturedMs: capMs, model: raw.model, frame_w: raw.frame_w, frame_h: raw.frame_h, tables, unassigned_people_count: raw.unassigned_people_count } };
}
function unknownTable(id) {
  return { table_id: id, zone_confidence: 0, people_count: 0, people_confidence: 0, props: { menus: 0, set_cutlery: false, food_plates: 0, empty_dirty_plates: 0, bill_tray: false }, inferred_stage: 'unknown', stage_confidence: 0, attention: [], notes: '' };
}

/** Validate zone map (calibration). Polygons are in camera pixels. */
export function validateZones(zones) {
  const errors = [];
  if (!zones || !isInt(zones.frame_w, 1, 1e5) || !isInt(zones.frame_h, 1, 1e5) || !Array.isArray(zones.tables)) return { ok: false, errors: ['zones_shape'] };
  const ids = new Set();
  zones.tables.forEach((z, i) => {
    if (!z?.table_id) errors.push(`tables[${i}]: table_id`);
    else if (ids.has(z.table_id)) errors.push(`${z.table_id}: duplicate`); else ids.add(z.table_id);
    const poly = z?.polygon;
    if (!Array.isArray(poly) || poly.length < 3) errors.push(`${z?.table_id}: polygon needs ≥3 points`);
    else if (poly.some((p) => !Array.isArray(p) || p.length !== 2 || !(p[0] >= 0 && p[0] <= zones.frame_w) || !(p[1] >= 0 && p[1] <= zones.frame_h))) errors.push(`${z.table_id}: point outside frame`);
  });
  return { ok: errors.length === 0, errors };
}
export function pointInPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export const zoneForPoint = (pt, zones) => zones.tables.find((z) => pointInPolygon(pt, z.polygon))?.table_id ?? null;

/** Fill vlmPrompt.md placeholders. `template` is the file text (everything after ---PROMPT---). */
export function renderPrompt(template, { cameraId, frameW, frameH, zones }) {
  const body = template.includes('---PROMPT---') ? template.split('---PROMPT---')[1].trim() : template;
  const list = zones.tables.map((z) => `- ${z.table_id}${z.label ? ` (label "${z.label}" on the image)` : ''}`).join('\n');
  return body.replace('{{CAMERA_ID}}', cameraId).replace('{{FRAME_W}}', String(frameW)).replace('{{FRAME_H}}', String(frameH)).replace('{{ZONE_LIST}}', list);
}

/* ───────────── hysteresis ───────────── */
export const emptyTracker = () => ({ cameras: {}, tables: {} });
const OCCUPIED = ['seated', 'ordered', 'eating', 'bill'];
const kFor = (stage, cfg) => (stage === 'bussing' ? cfg.minFramesBussing : stage === 'bill' ? cfg.minFramesBill : cfg.minFrames);
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

/** Fold one VALID frame into the per-table history. Returns a new tracker (input untouched). */
export function trackFrame(tracker, frame, config = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const next = { cameras: { ...tracker.cameras, [frame.camera_id]: { lastFrameMs: frame.capturedMs } }, tables: { ...tracker.tables } };
  for (const t of frame.tables) {
    const prev = next.tables[t.table_id] || { history: [], stable: null, lowZoneStreak: 0 };
    const zoneOk = t.zone_confidence >= cfg.minZoneConfidence;
    const stage = !zoneOk || t.stage_confidence < cfg.minConfidence ? 'unknown' : t.inferred_stage;
    const peopleOk = zoneOk && t.people_confidence >= cfg.minConfidence;
    const entry = { ts: frame.capturedMs, stage, stageConf: t.stage_confidence, people: peopleOk ? t.people_count : null, zoneOk, attention: t.attention || [] };
    const history = [...prev.history, entry].slice(-cfg.historySize);
    let stable = prev.stable;
    if (stage !== 'unknown') {
      const k = kFor(stage, cfg);
      let n = 0; for (let i = history.length - 1; i >= 0 && history[i].stage === stage; i--) n++;
      if (n >= k) {
        const run = history.slice(-n);
        const ppl = run.slice(-cfg.minFrames).map((h) => h.people).filter((p) => p !== null);
        stable = {
          stage, since: stable?.stage === stage ? stable.since : run[0].ts, lastTs: entry.ts,
          people: ppl.length ? median(ppl) : null, confidence: +(run.slice(-k).reduce((s, h) => s + h.stageConf, 0) / k).toFixed(3),
        };
      }
    } else if (history.length >= cfg.historySize && history.every((h) => h.stage === 'unknown')) stable = null; // camera blind on this table for a long time
    next.tables[t.table_id] = { history, stable, lowZoneStreak: zoneOk ? 0 : prev.lowZoneStreak + 1 };
  }
  return next;
}

/* ───────────── fusion ───────────── */
const A = (type, tableId, severity, message, details = {}) => ({ id: `${type}:${tableId ?? '*'}`, type, tableId, severity, message, details });
const S = (tableId, action, reason, confidence, params = {}) => ({ id: `${action}:${tableId}`, tableId, action, params, reason, confidence, requiresConfirm: true });
export const SUGGESTION_ACTIONS = ['seat_table', 'mark_dirty', 'mark_clean', 'mark_bill', 'update_guests']; // NOTE: no close/pay/cancel action exists on purpose

/**
 * Fuse ONE table. pos = { stage: free|seated|ordered|eating|bill|dirty, guests?: number|null } from hostState.tableStatus()
 * (undefined → free). `ts` = frame time (ms). Returns { displayStage, suggestions, alerts }.
 * displayStage = what the host shows; ALWAYS the POS stage — the camera never overrides it, it only suggests.
 */
export function fuseTable(tableId, tstate, pos, { ts = Date.now(), config = {} } = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const posStage = pos?.stage ?? 'free';
  const out = { tableId, displayStage: posStage, suggestions: [], alerts: [] };
  if (!tstate) return out;
  if (tstate.lowZoneStreak >= cfg.zoneAlertFrames) out.alerts.push(A('zone_hidden', tableId, 'soft', 'המצלמה לא רואה את השולחן (חסום או שהמצלמה זזה) — בדקו כיול', { frames: tstate.lowZoneStreak }));
  const recent = tstate.history.slice(-cfg.minFrames);
  if (recent.length >= cfg.minFrames && recent.every((h) => h.attention.includes('waving_for_waiter') || h.attention.includes('standing_waiting'))) out.alerts.push(A('guest_attention', tableId, 'info', 'נראה שהאורחים מחכים למלצר', {}));
  const st = tstate.stable;
  if (!st || tstate.lowZoneStreak > 0) return out;
  const cs = st.stage; const age = ts - st.since; const people = st.people; const conf = st.confidence;
  const posOpen = OCCUPIED.includes(posStage);

  if (posStage === 'free') {
    if (OCCUPIED.includes(cs) && people >= 1) out.suggestions.push(S(tableId, 'seat_table', 'camera_sees_guests_pos_free', conf, { guests: people, cameraStage: cs }));
    else if (cs === 'bussing') out.suggestions.push(S(tableId, 'mark_dirty', 'dirty_dishes_no_guests', conf));
  } else if (posStage === 'dirty') {
    if (cs === 'free') out.suggestions.push(S(tableId, 'mark_clean', 'table_empty_and_clean', conf));
    else if (OCCUPIED.includes(cs) && people >= 1) out.alerts.push(A('guests_at_dirty_table', tableId, 'soft', 'יושבים אנשים בשולחן שמסומן "פונה"', { cameraStage: cs, people }));
  } else if (posOpen) {
    if (cs === 'free' && age >= cfg.emptyGraceMs) out.alerts.push(A('empty_but_pos_open', tableId, 'soft', 'השולחן נראה ריק אבל בקופה עדיין פתוח — לבדוק (לא נסגר אוטומטית)', { posStage, emptyForMs: age }));
    if (cs === 'bussing') {
      if (posStage === 'bill') out.suggestions.push(S(tableId, 'mark_dirty', 'guests_left_dishes_remain', conf));
      else out.alerts.push(A('empty_but_pos_open', tableId, 'soft', 'האורחים עזבו והכלים נשארו, אבל החשבון עדיין לא בתשלום — לבדוק (לא נסגר אוטומטית)', { posStage, cameraStage: cs }));
    }
    if (cs === 'bill' && posStage !== 'bill') out.suggestions.push(S(tableId, 'mark_bill', 'bill_tray_seen', conf));
    if (cs === 'eating' && (posStage === 'seated' || posStage === 'ordered')) out.alerts.push(A('camera_sees_food_pos_not_eating', tableId, 'info', 'המצלמה רואה אוכל על השולחן אבל במטבח עוד לא סומן שיצא', { posStage }));
    if (posStage === 'eating' && ['seated', 'ordered', 'free'].includes(cs) && age >= cfg.conflictGraceMs) out.alerts.push(A('stage_conflict', tableId, 'soft', 'במטבח סומן שהאוכל יצא אבל על השולחן אין מנות', { posStage, cameraStage: cs }));
    if (posStage === 'bill' && (cs === 'eating' || cs === 'seated') && age >= cfg.conflictGraceMs) out.alerts.push(A('stage_conflict', tableId, 'soft', 'סומן חשבון אבל על השולחן עדיין יש מנות/תפריטים', { posStage, cameraStage: cs }));
    if (OCCUPIED.includes(cs) && people >= 1 && posStage !== 'bill') {
      const g = pos?.guests;
      if (g == null) out.suggestions.push(S(tableId, 'update_guests', 'pos_guest_count_missing', conf, { guests: people }));
      else if (Math.abs(people - g) >= cfg.guestDiff) {
        out.alerts.push(A('guest_count_mismatch', tableId, 'info', `בקופה ${g} סועדים, במצלמה ${people}`, { pos: g, camera: people }));
        out.suggestions.push(S(tableId, 'update_guests', 'camera_guest_count_differs', conf, { guests: people, was: g }));
      }
    }
  }
  return out;
}

/** Camera-level health: call on a timer (e.g. every 30 s) with wall-clock `now`. */
export function cameraHealth(tracker, now, config = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  return Object.entries(tracker.cameras).filter(([, c]) => now - c.lastFrameMs > cfg.staleMs)
    .map(([id, c]) => A('camera_stale', id, 'soft', 'המצלמה לא שלחה תמונה לאחרונה — ההצעות מהמצלמה מושהות', { silentForMs: now - c.lastFrameMs }));
}

/**
 * One call for a whole frame. pos = { [tableId]: {stage, guests} } (host + KDS truth). opts: { zoneIds, config, now }.
 * Returns { ok, errors, warnings, tracker, suggestions, alerts, perTable, summary }.
 */
export function processFrame(tracker, raw, pos = {}, opts = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...(opts.config || {}) };
  const now = opts.now ?? Date.now();
  const v = validateFrame(raw, { zoneIds: opts.zoneIds, now, maxFutureMs: cfg.maxFutureMs });
  const fail = (errors) => ({ ok: false, errors, warnings: v.warnings, tracker, suggestions: [], alerts: [], perTable: {}, summary: null });
  if (!v.ok) return fail(v.errors);
  const f = v.frame;
  if (now - f.capturedMs > cfg.staleMs) return fail(['frame_too_old']);
  const last = tracker.cameras[f.camera_id]?.lastFrameMs;
  if (last != null && f.capturedMs <= last) return fail(['frame_out_of_order']);
  const next = trackFrame(tracker, f, cfg);
  const suggestions = []; const alerts = []; const perTable = {};
  for (const t of f.tables) {
    const r = fuseTable(t.table_id, next.tables[t.table_id], pos[t.table_id], { ts: f.capturedMs, config: cfg });
    perTable[t.table_id] = { displayStage: r.displayStage, cameraStable: next.tables[t.table_id].stable };
    suggestions.push(...r.suggestions); alerts.push(...r.alerts);
  }
  return { ok: true, errors: [], warnings: v.warnings, tracker: next, suggestions, alerts, perTable, summary: { cameraId: f.camera_id, capturedAt: f.captured_at, tables: f.tables.length, unassignedPeople: f.unassigned_people_count } };
}
