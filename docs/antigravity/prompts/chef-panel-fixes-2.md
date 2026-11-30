# Antigravity Task — Chef Panel: Re-review Fixes N1–N4 + Prep-Line View (G1) + Phone Gate for Chef & Assembly Views (G2)

Worktree: `/Users/rani/Projects/icaffeos-ag-chef-panel`, branch `ag/chef-panel` (HEAD at time of writing: `5c8f9423`).
Independent re-review verified B1–B3, H1–H2, M1–M11, L1–L4. Four follow-ups remain (N1–N4), plus two new items from Ran (G1, G2).
Migrations `20261130090000_chef_panel_bom.sql` and `20261130090100_orders_external_ref_idx.sql` are still **UNAPPLIED** — edit them in place; do not create new migration files unless unavoidable.

---

## 1. Follow-ups from re-review

### N1 — No retroactive shortfall deduction (Medium, must fix before migration)
Reproduced in a throwaway container: stock 0 → order needs 2 eggs → applied 0 (floored). Restock to 10 → KDS bumps the item to `ready` → `trg_order_items_bom_deduct` runs `deduct_inventory_for_order_v2` → stock drops to 8. Cause: `20261130090000_chef_panel_bom.sql:1844` `v_requested_delta := desired_stock - ledger_stock` (ledger_stock = `qty_stock_net`), so every later run retries the shortfall; the no-op at `:1885` only covers "stock still 0".
Fix:
- Decide "has anything changed?" against `qty_stock_requested` (what was asked last time), not `qty_stock_net`: `change := desired - coalesce(ledger_requested, ledger_net)`. If `change = 0` → no-op (never retry a shortfall).
- Positive change (quantity up / new mod): deduct `LEAST(change, current_stock)`, floor + flag as today, add the applied amount to `qty_stock_net`, set `qty_stock_requested = desired`.
- Negative change (quantity down / item cancel / whole-order cancel): return at most what was actually taken — `return := LEAST(-change, qty_stock_net)`; `qty_stock_net -= return`; `qty_stock_requested = desired`. Full cancel returns exactly `qty_stock_net`, never more.
- SQL test (in `02_deduction_v2.sql`): stock 0 → order (floored, net 0, requested 2) → restock to 10 → `UPDATE order_items SET item_status='ready'` and `update_order_status_v3(...,'completed')` → stock stays 10; then cancel → stock still 10 (nothing was taken). Second case: stock 1 → order wants 2 (net 1) → restock → bump → stock unchanged → cancel returns exactly 1.

### N2 — `order_items` trigger only on real stock changes (Low–Medium, performance)
`trg_order_items_bom_deduct` (`:2031–2045`) fires on every `item_status` change, so normal KDS flow (new → in_progress → ready → completed; `update_order_status_v3` updates N items) runs the full BOM computation N times and holds the order row lock. Change the `WHEN` to fire only when:
- `item_status` changes **to or from** `'cancelled'`, or
- `quantity IS DISTINCT FROM`, or
- `mods IS DISTINCT FROM`.
Keep the `chef_panel.in_submit_order_v3` suppression. Add a SQL test that a plain `ready`/`completed` bump creates **no** new rows in `inventory_deduction_events`.

### N3 — Dry-run reliability + real guard test (Low)
- `scripts/chef-panel/run_sql_dryrun.sh:22–29`: the first re-review run failed with `psql: error: connection to server on socket ... failed` (supabase/postgres restarts once during init after `anon` exists). Wait until `docker exec $CNAME pg_isready -U postgres -h localhost` succeeds **4 consecutive times** (1s apart, 60s cap) before loading DDL.
- The B1 guard check (`:178–203`) re-implements the guard loop instead of testing the migration. Instead: in a transaction, create an extra `USING (true)` policy on `public.recipes`, then **re-apply the migration file** (it is idempotent) and assert it fails with `Unsafe permissive policy`; `ROLLBACK`. Same for a permissive policy with no qual/with_check.

### N4 — Down drops only what up added; tidy numerics (Low)
- `migrations_down/20261130090000_chef_panel_bom.down.sql:343–381` drops columns blindly (e.g. `recipe_ingredients.business_id`, `recipes.updated_at`). Since up uses `ADD COLUMN IF NOT EXISTS`, a column that already existed in production would be destroyed on rollback. Fix: in up, **before** each `ADD COLUMN IF NOT EXISTS`, record in `chef_panel_migration_backup` (`kind='added_column'`, `name='table.column'`) only the columns that did not exist; down drops only those rows' columns. Same for added constraints/indexes if any pre-existed.
- `to_stock_units` (`:315`) returns unbounded-scale numerics (`current_stock` ends up as `8.0000000000000000000000000000000000000000`). Round the result to 4 decimals (`round(x, 4)`), and round ledger/event amounts the same way. Add a unit assertion.

### Route note (optional, no change unless Ran decides)
`frontend_source/src/Routes.jsx:152` — `/chef-panel` is not in `DEVICE_MODE_EXEMPT`, so a direct URL without `kiosk_mode` redirects to `/mode-selection`. Leave as-is. (G2 below adds its own phone gate inside the chef panel page; do not change the router for it.)

---

## 2. G1 — Prep-line view ("תצוגת פס") — tablet & desktop only

Goal: show the dish's BOM ingredients the way they stand on the kitchen prep line — a single row of gastronorm (GN) pans seen from above, with the name and live quantity under each pan. More practical for the kitchen than the knolling photo; must fit iPad width.

**Where:** chef panel deconstructed section (`VisualsPanel` / `DeconstructedDishView`) and the KDS `VisualAssemblyCard` (next to the existing "תמונה מפורקת" / "מנה מוגשת" tabs).

**View-mode toggle:** `פס` / `מפורק` / `מוגש`.
- `פס` is offered **only when the container width ≥ 768px** (ResizeObserver on the container). Below 768px the `פס` option is not rendered; if a tablet window shrinks below 768px while `פס` is selected, fall back to `מפורק`. (On phones the whole chef panel and the KDS assembly card are blocked anyway — see G2; the M10 numbered-dots layout remains only as the narrow-container fallback inside tablet/desktop windows.)
- Default mode on tablet/desktop: `פס` if the dish has a BOM; remember the last choice per device in `localStorage` (`chef_view_mode`).

**Rendering:**
- One horizontal row of GN pans, RTL order (step order 1 on the right), driven by the same BOM data (`ingredients` with `display_name_he`, `qty_base`, `base_unit`, `sort_order`, `is_optional`, and step order from `recipe_steps` when an ingredient is referenced; otherwise `sort_order`).
- Pan size per ingredient: `1/3`, `1/6` or `1/9` GN, chosen by quantity/importance (e.g. main components by weight → 1/3; sauces/garnish → 1/9; rest 1/6). Keep the real GN aspect ratios (1/3 = 176×325, 1/6 = 176×162, 1/9 = 176×108 mm, scaled), so pans line up like a real counter rail. Allow a per-ingredient override later (not required now).
- Pans drawn with CSS/SVG (brushed stainless rim + inner well). Inside each pan: the ingredient image (see "Images" below) with `object-fit: cover`, or a neutral colour fill + emoji/initial when no image.
- Under each pan: step number badge, `display_name_he`, and **live quantity + unit** (same formatter as the BOM table / labels; updates immediately when the BOM table changes). Optional ingredients marked like elsewhere ("(אופציונלי)", dashed outline).
- Must fit **one row** at 1180×820 and 1024×768 (iPad landscape) and 820×1180 (iPad portrait) for up to 9 pans; pans scale down to a sensible minimum (labels ≥ 13px, no truncation of quantities). Above that count, or if still too narrow, horizontal scroll with snap and a fade hint at the edge — never wrap to a second row, never shrink text below the minimum.
- RTL throughout; accessible: each pan is a `button`/`li` with `aria-label` = name + quantity; keyboard focus order follows step order.
- Tap a pan in KDS → highlights the matching step in the assembly card's step strip (nice-to-have).
- **Non-refrigerated items are not in a GN pan** (Ran: pitas don't sit in the refrigerated rail). Bread/pita/laffa/buns and any other ambient or warm item are shown in a **separate, larger container** outside the GN row — a bread basket / tray, or a warmer drawer for hot items — placed at the **start of the assembly order (the right end of the line in RTL)**, just beyond the rail, visually separated (gap + different surface). It may be drawn partly cropped (only its edge/half visible) so the GN row keeps the space. It gets the **same label** under it (step number, name, live quantity + unit). It counts toward the one-row fit rule.
  - **How an item is marked:** a container/station type per ingredient: `gn` (default, refrigerated rail), `basket` (bread/ambient), `warmer` (hot drawer). Prefer **config, not schema**: a small map in the frontend keyed by inventory item (e.g. stored with the existing chef-panel settings / `localStorage` per business for the demo, or derived from the inventory item's category such as "לחמים/מאפים"), with a manual override in the BOM row ("כלי: פס / סל / מחמם"). Only if it must persist server-side, add a nullable `station_type text CHECK (station_type IN ('gn','basket','warmer'))` on `recipe_ingredients` (or `inventory_items`) **inside the unapplied migration**, with the N4 `added_column` record and down handling. Explain the choice in the schema doc.
  - GN size rule (1/3, 1/6, 1/9) applies only to `gn` items.

**Images (choose the simplest that works; document the choice):**
- **Log every generation prompt.** Every FLUX generation (per-ingredient pan photos, basket/warmer photos, line images) must be logged like the review's `gen-log.json`: prompt text, negative/extra text if any, seed, width × height, steps, sampler/scheduler/guider, model/text-encoder/VAE file names, workflow hash (`computeWorkflowHash`), duration, output file/storage path, and the inventory item id. Store it with the cached image (e.g. a JSON sidecar next to the storage object, or a log table only if it already exists — no new schema just for this) and expose "show prompt" in the chef panel so a chef can regenerate the same image. Never log secrets.
- **A (preferred):** per-ingredient top-down "ingredient in a GN pan" photos generated with the existing FLUX workflow (`services/menu-import/images.mjs` `buildWorkflow`), one image per inventory item, cached in storage exactly like menu images (same bucket/path convention, keyed by inventory item + prompt hash so it is reused across dishes). Add `buildPanPrompt({ ingredientEn })` next to `buildKnollingPrompt` in `services/menu-import/dishVisuals.mjs`: "top-down photo of a single stainless steel gastronorm pan filled with <ingredient>, pan fills the frame, plain, no text/labels/hands/utensils", square ~512×512; for `basket`/`warmer` items use a `buildContainerPrompt` (e.g. "top-down photo of a wicker bread basket lined with linen, filled with <item>, on stainless counter, only one basket, no text…"). Generation is on demand from the chef panel ("צור תמונות לפס"), local-only like the existing generator; no external APIs.
- **B (fallback):** one FLUX-generated prep-line image with fixed slots (the reference test below), with labels positioned in fixed slots. Less flexible (slot count fixed by the image), so only as a demo.
- **Schema:** avoid new schema. If per-ingredient image URLs need to be stored, add a nullable `pan_image_url text` (data URL or storage URL, same validation as `save_dish_visual`) to `inventory_items` **inside the unapplied migration** (with matching down + N4 "added_column" record), or reuse `dish_visuals` with a new `kind = 'prep_line'` (extend the CHECK at `:115`). Explain the choice in `docs/antigravity/chef-panel-schema.md`.

**Reference:** a real FLUX test and a static HTML mock are in Ran's box at `/workspace/uploads/chef-panel/gn-line/` (prep-line photo candidates + mock renders at 1180×820, 1024×768, 820×1180). The mock shows the intended layout: one row of GN pans with a label under each, and the pita in a separate larger bread basket at the right (start) end, partly cropped, outside the rail. A FLUX pita-basket example and the full prompt/seed log (`gen-log.json`) are in the same folder.

**Tests (Vitest):**
- Toggle shows `פס` at container width 1180/1024/820 and **does not render it** at 767/390; falls back to `מפורק` when shrinking.
- One row: all 9 sabich pans' bounding rects share the same top at 1180, 1024 and 820; no label overlaps; quantities not truncated.
- Live quantity: changing a BOM quantity updates the label under the pan.
- Pan-size selection rule (1/3, 1/6, 1/9) unit-tested; `basket`/`warmer` items render outside the GN row at the start (right in RTL) end with the same label, and never get a GN size.
- Generation log entry is written for each generated image (prompt, seed, settings).
- RTL order matches step order.
- KDS assembly card renders the prep line at ≥768px (on phones the card is blocked — G2).

**Screenshots:** `1180x820`, `1024x768`, `820x1180` of the chef panel prep-line view and the KDS assembly card in prep-line mode. **No phone screenshots of chef or assembly views** except the G2 block screens.

---

## 3. G2 — Chef panel and assembly views are unavailable on phones

Ran's decision: on phones (< 768px) there is **no chef panel and no assembly views at all** (מסכי הרכבה — the KDS visual assembly / deconstructed card included). The regular KDS order list on phones stays exactly as before.

- **Detection:** "phone" = viewport/container width < 768px (primary, via `matchMedia('(max-width: 767px)')` + resize listener), with a phone user-agent check as backup (`/iPhone|Android.+Mobile|Mobile Safari/` and not iPad/tablet). An iPad (including iPadOS desktop UA) is never treated as a phone. Put this in one small hook, e.g. `useIsPhone()`, with unit tests.
- **Entry points hidden on phones:** the chef-panel home tile, and every way to open the KDS assembly card — the ChefHat `kds-open-assembly-btn` in `OrderCard.jsx` (all lanes), the opener in `OrderBottomSheet` / `KdsMobileManagerOverview`, and any other `onOpenAssembly` caller. Simplest: in `pages/kds/index.jsx` pass `onOpenAssembly={isPhone ? undefined : handler}` (OrderCard already hides the button when the prop is missing) and never mount `VisualAssemblyCard` on phones. No other visual change to the KDS order list.
- **Direct visit to `/chef-panel` (and `/chef-panel/:id`) on a phone:** render a friendly blocked screen **before any data load** (no Supabase calls, no demo store, no PIN gate): icon, title "פאנל השף זמין רק באייפד או במחשב", one-line explanation, and a "חזרה" button (`navigate(-1)`, fallback to home). Do this inside the chef panel page; do **not** change `Routes.jsx`.
- **KDS assembly card reached on a phone** (e.g. via a deep link, a stale state, or an open card when the window shrinks below 768px): render the same block ("זמין רק באייפד או במחשב" + "חזרה"/close that returns to the order list) instead of the card, with no assembly-card data load (no `assembly_cards` read / Dexie fetch for the card).
- Shared component: one `TabletOnlyBlock` component (title, explanation, back/close) used by both the chef panel and the KDS assembly card.
- If a tablet window is resized below 768px while the panel or card is open, show the block without losing unsaved chef-panel edits (keep state in memory; when width returns ≥768px, the editor comes back as it was).
- **Acceptance criteria / tests:**
  - At 390×844 (and with a phone UA at 800px wide): `/chef-panel` and `/chef-panel/:id` show the block and make **zero** network/API calls; the home tile is hidden.
  - At 390×844 the KDS order list renders as before (existing KDS mobile tests stay green), **no** `kds-open-assembly-btn` is present in any lane or in the bottom sheet, and forcing the assembly card open renders the block, not the card, with no `assembly_cards`/Dexie card read.
  - At 820×1180, 1024×768, 1180×820 and with an iPad UA: chef panel and assembly card work as today (including G1 `פס`).
  - Resize down/up keeps unsaved chef-panel edits.
  - Remove/adjust the earlier mobile assembly-card tests (M8 z-index over the bottom sheet at 390×844) — on phones the card no longer opens; keep the z-index rule for tablets.
- **Screenshots:** for phones only the block — `chef-panel-blocked-390x844.png` and `kds-assembly-blocked-390x844.png` (plus `kds-list-390x844.png` showing the order list unchanged with no ChefHat button). Tablet sizes for everything else.

---

## 4. Tests to run & report

- SQL dry-run (`scripts/chef-panel/run_sql_dryrun.sh`, throwaway container on 127.0.0.1, destroyed after) — all green including the new N1/N2/N3 tests; run it **twice in a row** to show N3 is stable.
- Vitest targeted (chef/KDS/bom/chefPanel) + full `npx vitest run --exclude "src/test/auto/**"` (pre-existing `ErrorBoundary.test.jsx` failure may remain; say so), `services/menu-import` `node --test test/*.test.mjs`, `npm run build`.
- Screenshots to `docs/antigravity/screenshots/chef-panel-fixes-2/`.

## 5. Hard rules (unchanged)

- Do **not** apply any migration (local Supabase, scarlet-zodiac, or cloud). SQL only in a throwaway container bound to `127.0.0.1`, destroyed after.
- No push, no merge, no force-push. Local commits on `ag/chef-panel` only.
- No secrets, keys or tokens in code, logs, screenshots or commits.
- Do not touch the main checkout `/Users/rani/Projects/icaffeos`, port 4028 / the approved preview, port 3001, protected PIDs 15637/21157/749, or `/Users/rani/Projects/icaffeos-ag-social-hub`.
- Never run the vite **dev** server; never bind `0.0.0.0`. `vite preview --host 127.0.0.1` on a free port for screenshots, closed afterwards.
- Do not change `Routes.jsx` or unrelated UI (OrderCard, POS, kiosk) beyond what is listed.
- Report: commits, files changed, test numbers, screenshot paths, and anything you could not do.
