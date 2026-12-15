# Chapter 10 seating: onboarding "dining room" step (uncommitted, 4 Dec 2026)

Decisions (Ran, 4 Dec 2026): local only (no cloud image API); the in-app floor-plan editor is the geometric
source of truth; a side-angle photo of the EMPTY room is only a style reference for an optional local FLUX
redraw; the source photo is kept locally (outside `public/` and git, metadata stripped). Homography/corner
marking from a photo is deferred (the SQL keeps an optional `calibration` field for it).

## What is here
| Path | What |
|---|---|
| `frontend_source/src/pages/onboarding/floor/floorModel.js` | Pure geometry: rooms (cm), table palette (common sizes, editable defaults), snap/clamp, rotate 90°, resize, seats, overlap, code validation (unique per business, case-insensitive, whitelist), layout validation, hash, approval, manager gate, clean sketch SVG for FLUX, registry row mapping |
| `.../floor/FloorPlanEditor.jsx` | Editor UI: multiple rooms by L×W (m), 50 cm grid + 1 m scale bar, palette, drag, rotate, size, seats, delete, per-table code |
| `.../floor/DiningRoomStep.jsx` | Wizard step 4 "חדר האוכל" (optional): privacy checklist gate, up to 2 style photos, editor, validation list, save draft, owner/manager approve, FLUX redraw button |
| `.../floor/zones.js` | Seating zone kinds (inside, terrace, garden, bar, other); each zone = room with own dims, tables, style photo (max 2) and FLUX redraw |
| `.../floor/tableQr.js`, `TableQrSheet.jsx` | Table QR payload `ICAFFE-TABLE:1:<business>:<tableId>:<code>` (no secrets, no URL), parse/resolve (other business rejected, id then code fallback), printable sticker sheet generated locally with `qrcode` |
| `.../floor/TableMapView.jsx`, `QrScanner.jsx` | Waiter iPad map: zone tabs, scan button in the corner (rear camera, local `jsqr` decode, frames never stored), tap-table fallback; `onOpenTable(table, {via})` is the POS hook. No NFC/BLE proximity (not available to iPad web apps) |
| `.../floor/floorPersistence.js` | Persistence interface: loopback service (`/api/floor-setup`) or browser-local mock fallback |
| `.../floor/photoMetadata.js` | Strip EXIF/GPS/XMP/comments (JPEG) and text/eXIf chunks (PNG) without re-encoding |
| `.../floor/__tests__/*` | Vitest: model, metadata, persistence, privacy source scan, step UI |
| `.../floor/preview/main.jsx`, `floor-setup-preview.html`, `vite.floor-preview.config.mjs` | DEV-ONLY preview harness (port 4181, loopback, mock owner) |
| `services/floor-setup/` | Node service, 127.0.0.1:8806 only: layout GET/PUT, photo POST (stripped, max 2), photos GET, redraw POST (local ComfyUI 8188 → `art/proposed/*.png|json`, status `proposed`, seat alignment + human review `pending`). Data in `data/floor-setup/<business>/` (git-ignored). `node --test test/*.test.mjs` |
| `frontend_source/supabase/migrations/20261204120000_floor_rooms_tables_seats.sql` (+ `migrations_down/…down.sql`) | **UNAPPLIED**: `floor_rooms`, `dining_tables`, `dining_seats`, `floor_layout_approvals`, RLS (members read, owner/manager/admin write). No change to existing tables; `orders.table_id` is a later migration |
| `WizardLayout.tsx`, `vite.config.mjs`, `.gitignore` | Step 4 wired in; `/api/floor-setup` proxy to 127.0.0.1:8806; `/data/floor-setup/` ignored |

## Run
```bash
cd frontend_source && npx vitest run --config vitest.config.cjs src/pages/onboarding/floor
cd services/floor-setup && node --test test/*.test.mjs
cd frontend_source && npx vite --config vite.floor-preview.config.mjs   # http://127.0.0.1:4181/floor-setup-preview.html?demo=1
node services/floor-setup/server.mjs                                    # optional, 127.0.0.1:8806
```

## Not done / open
- SQL not applied, not dry-run. The editor saves through the service or the browser mock, not Supabase yet.
- The FLUX redraw output is never used by the host map until the P2-G seat-alignment gate and a human review exist for it.
- Redraw defaults (`services/floor-setup/comfy.mjs`) are unvalidated starting values from one experiment.
- `onOpenTable` is not yet wired to the POS order screen: needs `orders.table_id` (separate, later migration) and a route decision.
- Camera scanning needs HTTPS (or localhost) on iPadOS Safari; not tested on a real iPad (headless Chrome has no camera, so only the fallback was screenshotted). QR encode→decode round-trip is unit-tested (qrcode → jsQR).
- No ESLint is installed in the repo's node_modules; lint not run.

## 5 Dec 2026 — end-to-end demo with Ran's real side photo (local only)
- Demo plan (ESTIMATE ~9x16 m): `pages/onboarding/floor/demoLayout.js` — אולם ראשי 17 tables (2 booths, 3 loose 2-tops, 5 centre, 7 along the right bench) + fixtures (banquettes, bench, bar, back bar, stools, kitchen door, POS); zone בר with stools B1..B10.
- FLUX 'ref' (sketch + photo refs, empty latent) through the service: hall 576x1024 in ~4.5 min, bar ~2 min. Chosen: hall seed 703, bar seed 704 with a bar-specific prompt (generic prompt made dining tables out of the bar counter).
- Alignment gate: `artAlignment.js` (cm<->px, per-table nudges, confirm, stale detection via roomHash); `ArtAlignmentStep.jsx`.
- Edit on the illustration + masked inpaint: `services/floor-setup/inpaint.mjs` + `/inpaint`. Verified: only the masked box changed (4.7% of pixels), outside pixel-identical. Table 9 2->4 seats: region redrawn seamlessly, but the 4 chairs came out as wood blocks, not clean chairs.
- Photo -> plan detection: `services/floor-setup/detect.mjs` + `/detect` (Ollama loopback). qwen3.5:9b: 10 tables, 8 stools, benches, bar, kitchen door; floor quad given without perspective -> positions unusable. gemma4:e4b: 19 tables, 10 stools, 2 benches, bar, door, no booths; same perspective problem. Inventory roughly right, geometry needs manual placement.
- Host /tables + waiter /waiter (waiter-devices worktree): `src/floor/IllustratedRoom.jsx`; approved non-stale art replaces the schematic; landscape iPad rotates portrait rooms.
