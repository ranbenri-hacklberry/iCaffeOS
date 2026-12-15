# Ceiling camera → table state (detection format & fusion)

Status: **format + pure logic only**. No camera is connected, no capture service exists yet, no SQL, no UI change, nothing committed.
Files: `src/host/camera/{detectionSchema.json, vlmPrompt.md, cameraAdapter.js, examples/*, __tests__/cameraAdapter.test.js}`.

## 1. Architecture

```
ceiling camera ──every N s──▶ capture service (Max, local) ──▶ calibration overlay (zones + ids drawn on frame)
   (RTSP / ESP32-CAM / USB)        │                                   │
                                   │                                   ▼
                                   │                local VLM on Max (Ollama 127.0.0.1:11434, e.g. qwen3.5:9b-q8_0,
                                   │                think:false, temperature 0, format = modelOutputSchema())
                                   │                                   │  JSON text
                                   ▼                                   ▼
                          frame discarded  ◀──────  parseModelText() → add camera_id/captured_at/model/frame size
                                                                       │
                                                      validateFrame()  │ bad frame ⇒ dropped, counted, never shown
                                                                       ▼
                                  POS/KDS stage per table  ──▶  trackFrame() hysteresis ──▶ fuseTable()
                                  (hostState.tableStatus)                                      │
                                                                                               ▼
                                                              { suggestions[], alerts[] }  → host screen (soft chips, tap to accept)
```

* **N** (snapshot interval): 10 s default. Hysteresis is counted in frames, so N × K is the reaction time (10 s × 3 = 30 s).
* The model only returns `tables[]` + `unassigned_people_count`; the capture service fills `camera_id`, `captured_at`, `model`, `frame_w/h` (the model never invents timestamps).
* One VLM call per frame (all zones at once, numbered overlay). Fallback if a model is weak at multi-table frames: one call per table on a masked crop of the zone (same JSON, one-element `tables`).
* Transport to the host UI: the capture service posts `{suggestions, alerts, perTable}` to the same LAN sync channel the host screen already uses (or the host screen polls a tiny local endpoint). Not built yet.

## 2. Table stage model (Ran's decision)

| stage | what the camera sees | host status (`CAMERA_TO_HOST`) | authority |
|---|---|---|---|
| `free` | empty clean table, nobody | פנוי `free` | POS |
| `seated` | people + menus on the table (host hands menus) | הושבו `seated` | POS (host seats) |
| `ordered` | people + table set (cutlery/napkins), no menus, no food | הוזמן `ordered` | POS (order placed) |
| `eating` | food plates on the table | אוכלים `eating` | **KDS** (dish left kitchen) |
| `bill` | only the small bill tray / folder | בתשלום `bill` | POS |
| `bussing` | nobody seated, dirty dishes | פונה `dirty` | host / waiter |
| `unknown` | cannot tell / occluded | — (ignored) | — |

## 3. Calibration (one-time per camera)

A zone map ties camera pixels to table ids: `examples/zones.example.json`

```json
{ "camera_id": "ceiling-1", "frame_w": 1920, "frame_h": 1080,
  "tables": [ { "table_id": "T1", "label": "1", "polygon": [[210,180],[420,180],[420,380],[210,380]] } ] }
```

1. Grab a frame of the empty room. 2. In a small admin page (to build) the manager clicks the corners of each table zone and picks the table from the floor map (`table_id` = the id used in the layout). 3. Store the map on Max (not in the cloud). 4. `validateZones()` checks ≥3 points, inside the frame, unique ids. 5. Re-calibrate when the camera is moved — the model reports low `zone_confidence`, which raises a `zone_hidden` alert after 5 frames (≈50 s).
Polygons cover the tabletop **plus the seats around it** (people are counted from the chairs). `pointInPolygon()/zoneForPoint()` are included for a future person-detector fallback.
Multiple cameras: one zone map per `camera_id`; a table seen by two cameras is fused by taking the higher-confidence stable observation (not built yet).

## 4. Privacy

* Local only: frames go camera → Max → local model. No cloud call, no cloud storage.
* **Frames are discarded right after inference** (kept only in RAM for the single call). Optional debug snapshots are OFF by default; if ever enabled they auto-delete after 24 h and must be announced to staff.
* The schema has no face / identity / clothing field; the prompt forbids describing them; `notes` is capped at 120 chars. Only counts and prop flags are stored (and even those only in memory unless a later migration is approved).
* Camera must not cover restrooms/kitchen; sign at the entrance (Israeli privacy law: notice required for recording; this system does not record, but inform anyway).

## 5. Fusion rules (`fuseTable`)

**Principle:** the host always displays the POS/KDS stage. The camera never overrides it; it produces *suggestions* (one tap to accept, `requiresConfirm: true`) and *soft alerts*. There is no suggestion type that closes, pays, cancels or deletes a check (`SUGGESTION_ACTIONS` is `seat_table, mark_dirty, mark_clean, mark_bill, update_guests`, tested).

| POS says | camera (stable) says | result |
|---|---|---|
| free | guests present (seated/ordered/eating/bill) | suggest `seat_table` with `guests = people` (walk-in nobody seated) |
| free | bussing | suggest `mark_dirty` |
| dirty | free (clean, empty) | suggest `mark_clean` |
| dirty | guests present | soft alert `guests_at_dirty_table` |
| seated/ordered/eating/bill | free for ≥ 4 min | soft alert `empty_but_pos_open` (never auto-closes) |
| bill | bussing | suggest `mark_dirty` (guests left, dishes remain) |
| seated/ordered/eating | bussing | soft alert `empty_but_pos_open` (left without bill?) |
| not bill | bill tray seen | suggest `mark_bill` |
| seated/ordered | eating | info alert (food on table, KDS not marked out) |
| eating | seated/ordered/free for ≥ 3 min | soft alert `stage_conflict` (kitchen says out, table has no dishes) |
| bill | eating/seated for ≥ 3 min | soft alert `stage_conflict` |
| seated | ordered (table set) | nothing — normal |
| any open | people differ from POS guests by ≥ 2 | info alert `guest_count_mismatch` + suggest `update_guests`; POS guests missing ⇒ suggest `update_guests` |
| any | waving / standing-waiting for K frames | info alert `guest_attention` |
| any | zone hidden (zone_confidence < 0.5) | no suggestions; `zone_hidden` after 5 frames |
| any | no frame for 90 s | `camera_stale` (from `cameraHealth`), suggestions pause |

## 6. Hysteresis & confidence

* An observation with `zone_confidence < 0.5` or `stage_confidence < 0.6` counts as `unknown` and never builds a streak.
* A camera stage becomes **stable** after K consecutive identical observations: K = 3 (default), 2 for `bill` (small, short-lived), 4 for `bussing` (avoid flagging a waiter carrying plates).
* Stable state is **held** through flickers/`unknown`; it is dropped only after 12 frames (≈2 min) of blindness.
* `people` = median of the last 3 confident counts (one miscount is ignored).
* When the model's `inferred_stage` contradicts its own `props` + people count (`deriveStageFromProps`), or it says `unknown`, the props-derived stage replaces it (`stage_source: "props"`, confidence = min(people, zone) × 0.9, warning `stage_overridden_by_props`) — see §8.
* Frames older than 90 s, out of order, from the future (>5 min), or schema-invalid are dropped whole; invalid single tables degrade to `unknown`; missing/unknown/duplicate `table_id`s are reported as warnings.
* All thresholds live in `DEFAULT_CONFIG` and can be overridden per venue.

## 7. Model call settings

Ollama `/api/chat`, `stream:false`, `think:false`, `options.temperature:0`, `format: modelOutputSchema()` (constrained decoding), one image, prompt from `vlmPrompt.md` via `renderPrompt()`. Downscale to ≈1280 px wide with the zone outlines + ids drawn on the frame.

## 8. Experiment 1 — synthetic ceiling images + Qwen3.5 9B (2026-12-05)

Setup: 8 synthetic fisheye-CCTV images of a café (FLUX.2 klein 9B on Max, local ComfyUI; 1280×720; 34 table zones; 5 stages + 2 mixed scenes), ground truth set by manual review of each image (`ground_truth.json`; 2 zones flagged ambiguous, e.g. menus + one food plate). Model `qwen3.5:9b-q8_0` on the default Ollama (11434), `think:false`, temperature 0, schema-constrained output pinned to the zone ids (`modelOutputSchema(zoneIds)`), `vlmPrompt.md` v1.1. Runner: `src/host/camera/tools/evalCeilingCam.mjs`. Images/results: `~/ceiling-cam-test` on Max (+ copy in `/workspace/seating-room/ceiling-cam-test`). Synthetic images are an optimistic proxy for a real venue camera.

| mode | valid JSON | schema-valid | stage acc. | people exact / ±1 / MAE | s / image |
|---|---|---|---|---|---|
| one call per frame, **model label only** | 8/8 | 8/8 | 44.1 % (15/34) | 73.5 % / 97.1 % / 0.29 | 18.3 |
| one call per frame, **props-derived stage (adapter)** | 8/8 | 8/8 | **82.4 % (28/34)** | same | 18.3 |
| one call per table (crops), props-derived | 8/8 | 8/8 | 70.6 % | **91.2 %** / 97.1 % / 0.18 | 39.5 |

Per stage (frame mode, adapter): free 6/7, seated 4/4, ordered 4/4, eating 11/11, **bill 0/4**, bussing 3/4.

Findings → changes already made in the adapter/prompt:
1. The model's own `inferred_stage` is weak (says `unknown` for empty tables, `seated` for set tables, `eating` for dirty plates with nobody there) while its **props and counts are good**. So `validateFrame` derives the stage from props + people (`deriveStageFromProps`) and lets it override the model label when they disagree (`stage_source: "props"`, warning `stage_overridden_by_props`). Stage accuracy 44 % → 82 %.
2. For an empty table the model returns `people_confidence ≈ 0` (it reports "chance of people"). A count of 0 is therefore trusted whenever the zone is visible.
3. Without pinning the schema to the zone ids the model returned only the first table; `modelOutputSchema(zoneIds)` now forces exactly one entry per zone.
4. **Bill tray (small black folder) was never detected**, in both modes — it is tiny at 1280 px in a wide-angle view. Until proven otherwise treat `bill_tray` as unavailable: the bill stage must come from POS (it does: POS is authoritative). Needs a higher-resolution camera, a per-table crop at native resolution, or a different model; re-test on real footage.
5. People counting is good on tables (±1 on 97 %) but crops are better (91 % exact) at 2× the time; the frame mode over-counts neighbours near zone borders and over-counts `unassigned_people_count`. Use crops only for tables whose count matters (guest-count suggestions) or a bigger model.
6. Latency ≈ 18 s/frame (model resident, whole room) → N = 20–30 s is realistic on Max; hysteresis K = 3 gives ≈ 1–1.5 min reaction. Cold model load can take minutes under memory pressure (keep the model resident, `keep_alive` long; do not run FLUX at the same time).

Known limits of the test: synthetic images, one café layout, ground truth by a single reviewer, the first run's prompt (v1) was edited to v1.1 and ground truth for one zone (`bussing_a/T3`, a partly visible person at the zone corner) was corrected to ambiguous after seeing the output.

## 9. Not built yet (next steps)

Capture service (RTSP/USB grab + overlay + Ollama call + scheduler), calibration admin page, host-screen chips for suggestions/alerts, transport channel, multi-camera fusion, optional `camera_observations` table (needs migration approval), accuracy evaluation on real footage from the venue.
