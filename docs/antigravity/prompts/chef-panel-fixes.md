# Antigravity Task — Chef & Admin Control Panel: Review Fixes (ag/chef-panel)

> **Status:** Approved by Ran (2026-11-29). Fix every finding below in the existing `ag/chef-panel` worktree.
> **Worktree:** `/Users/rani/Projects/icaffeos-ag-chef-panel` (branch `ag/chef-panel`, based on `preview/2026-11-29`).
> **Reviewed commits:** `0bd8f5ac`, `8d80199a`, `68ae3e62`, `e59a18ec`, `b1eaee12`, `e18ee513`.
> **Original spec:** `docs/antigravity/prompts/chef-admin-control-panel.md` (decisions D1–D5 still apply).
> **Migration under fix:** `frontend_source/supabase/migrations/20261130090000_chef_panel_bom.sql` (+ `migrations_down/20261130090000_chef_panel_bom.down.sql`).
> The migration stays **UNAPPLIED**. Read section 6 (Hard rules) before you start.

Line numbers below refer to the files as of commit `e18ee513`. If you shift lines, keep anchors by function/section name.

---

## 0. Context you need

- `recipes` currently has 0 rows. `recipe_ingredients` has 106 orphan rows (NULL `business_id`, 36 `recipe_id`s, 0 duplicates per your schema doc). Those rows stay untouched (D2).
- The repo base schema `frontend_source/supabase/migrations/20230101000000_base_schema.sql` defines **permissive legacy policies** that are inert while RLS is off, but become ACTIVE as soon as the migration runs `ENABLE ROW LEVEL SECURITY` (migration lines 473–474):
  - line 8950: `"Allow All Authenticated Ingredients"` ON `recipe_ingredients` TO authenticated USING (true) WITH CHECK (true)
  - line 8957: `"Allow All Authenticated Recipes"` ON `recipes` TO authenticated USING (true) WITH CHECK (true)
  - line 10052: `recipe_ingredients_access` ON `recipe_ingredients` (no role ⇒ PUBLIC incl. anon) USING (true) WITH CHECK (true)
  Postgres ORs permissive policies, so the new `chef_panel_*` policies give zero isolation while these exist.
- The POS does **not** deduct `inventory_items` client-side (see comment near `frontend_source/src/pages/menu-ordering-interface/index.jsx:2547`); server-side deduction inside `submit_order_v3` is the only path. Keep it that way.
- The deployed `submit_order_v3` signature already includes `p_metadata` — keep the signature byte-identical (no overloads).
- Whole-order cancel paths today: `frontend_source/src/components/manager/ManagerKDS.jsx:581` (direct `orders.update({ order_status: 'cancelled' })`) and `frontend_source/src/pages/kds/hooks/useKDSDataLocal.js:~850` (`supabase.rpc('update_order_status_v3', ...)`). Neither re-runs deduction.

---

## 1. Blockers (must fix)

### B1 — Legacy permissive policies defeat per-business RLS
**Where:** migration §6 (lines 469–601), RLS enable at 473–474.
**Fix (inside the same migration, before/alongside the new policies):**
- `DROP POLICY IF EXISTS "Allow All Authenticated Recipes" ON public.recipes;`
- `DROP POLICY IF EXISTS "Allow All Authenticated Ingredients" ON public.recipe_ingredients;`
- `DROP POLICY IF EXISTS recipe_ingredients_access ON public.recipe_ingredients;`
- Also add a defensive block that **lists** (RAISE NOTICE) any other remaining policy on `recipes` / `recipe_ingredients` that is not `chef_panel_*`, and fails the migration (RAISE EXCEPTION) if any remaining one is permissive with qual `true` — so an unknown prod-only policy can't silently reopen access.
- Keep the new policies business_id-scoped (`chef_panel_is_member` for SELECT, `can_edit_bom` for writes). **No policy for `anon` on either table** — anon reads go only through the SECURITY DEFINER RPCs (`get_recipe_lines_for_menu_item`, `get_assembly_cards_for_sync`). No anon write path at all.
- Before dropping, the migration must capture the dropped policies' definitions into a small table `public.chef_panel_migration_backup(kind text, name text, definition text, captured_at timestamptz)` (or equivalent) so the down file can restore them exactly (see M5).

### B2 — A stock/deduction error must never fail the POS order
**Where:** migration `submit_order_v3` (lines 1533–1706): `PERFORM public.deduct_inventory_for_order_v2(...)` at line 1688 sits inside the function body whose `EXCEPTION WHEN OTHERS` (lines 1699–1704) returns `success:false` and rolls back the whole order.
**Fix:**
- Wrap the deduction call in its own inner block (implicit savepoint):
  ```sql
  BEGIN
    PERFORM public.deduct_inventory_for_order_v2(v_order_id, v_business_id);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.inventory_deduction_errors (business_id, order_id, sqlstate, message, context, created_at)
    VALUES (v_business_id, v_order_id, SQLSTATE, SQLERRM, 'submit_order_v3', now());
    RAISE WARNING 'deduct_inventory_for_order_v2 failed for order %: %', v_order_id, SQLERRM;
  END;
  ```
  The order, items, loyalty etc. must commit and the function must return `success:true` even when deduction fails.
- New table `public.inventory_deduction_errors` (bigserial id, business_id, order_id, order_item_id nullable, inventory_item_id nullable, sqlstate, message, context, created_at), RLS: SELECT for `chef_panel_is_member(business_id)`, no direct writes for authenticated/anon. Add to down file.
- Inside `deduct_inventory_for_order_v2` (lines 1288–1514): **missing or foreign inventory refs skip + log instead of FK failure.** Before inserting into `_tmp_desired_deductions` for both modifiers (lines 1366–1376) and recipe lines (1427–1436), verify `inventory_items.id` exists **and** `inventory_items.business_id = v_business_id`; otherwise insert an `inventory_deduction_events` row with a new reason `'inventory_ref_invalid'` (extend the CHECK at line 187) and `CONTINUE`. The ledger insert at 1473 must never raise an FK error in normal operation.
- Same treatment for `deduct_inventory_for_order` legacy wrapper (1517–1528): it must never raise to its caller for data problems.

### B3 — Whole-order cancel must return stock exactly
**Where:** deduction only zeroes lines with `item_status = 'cancelled'` (lines 1340–1349); order-level cancel never re-runs deduction.
**Fix:**
- In `deduct_inventory_for_order_v2`: read `orders.order_status`; if it is `'cancelled'` (and any other terminal "void/refund-full" status the codebase uses — grep and list them in the doc), desired stock for **every** line is 0, so the delta logic returns exactly what the ledger recorded.
- Add an `AFTER UPDATE OF order_status ON public.orders` trigger (`WHEN (NEW.order_status IS DISTINCT FROM OLD.order_status AND (NEW.order_status = 'cancelled' OR OLD.order_status = 'cancelled'))`) that calls the deduction v2 inside its own `BEGIN … EXCEPTION` block (log to `inventory_deduction_errors`, never block the status update). This covers `ManagerKDS.jsx:581`, `update_order_status_v3` (`useKDSDataLocal.js:~850`) and any other path. Also cover un-cancel (status back from cancelled ⇒ re-deduct).
- Also add an `AFTER UPDATE OF item_status, quantity, mods ON public.order_items` path **only if** it does not double-run with `submit_order_v3` in the same transaction (idempotency via the ledger makes a double run harmless — prove it in tests).
- Do **not** redefine `update_order_status_v3` unless strictly needed; if you must, dump the deployed body read-only and base on it verbatim (like you did for `submit_order_v3`), and add its exact restore to the down file.
- Idempotency: running the deduction N times for the same order state must produce the same stock (ledger-based). Concurrency: keep the `FOR UPDATE` on the order row.

---

## 2. High

### H1 — `save_dish_visual` / anchors: cross-business writes
**Where:** `save_dish_visual` lines 998–1081 (the `UPDATE dish_visuals SET is_current=false WHERE menu_item_id = p_menu_item_id` at 1025–1029 is not scoped by business), anchor inserts 1052–1072; `save_dish_anchors` 1083–1138 (anchor loop 1111–1132).
**Fix:**
- After the permission check, verify `menu_items.id = p_menu_item_id AND business_id = p_business_id`, else `RAISE EXCEPTION 'menu_item_not_found' USING ERRCODE='P0002'`.
- Scope the `is_current=false` update with `AND business_id = p_business_id`.
- For every anchor: verify `recipe_ingredient_id` belongs to the latest recipe of that menu item **and** `recipe_ingredients.business_id = p_business_id`; reject the call (or skip+report) otherwise. Same in `save_dish_anchors` using the visual's `business_id`/`menu_item_id`.
- Validate `p_image_url` is a `data:image/(webp|jpeg|png);base64,` URL or an https URL on our own storage (D5), with a max length.

### H2 — `save_dish_bom`: inventory items from another business
**Where:** `save_dish_bom` lines 810–996 (ingredient loop 903–962).
**Fix:** for each payload line, require `inventory_items.id = v_inv_id AND business_id = p_business_id`; otherwise `RAISE EXCEPTION 'inventory_item_not_in_business:%'` (whole save rolls back, nothing partial). Validate `base_unit IN ('g','ml','unit')`, `qty_base >= 0`, percent ranges, before writing. Also validate `steps[].phase IN ('prep','assembly')`.

---

## 3. Medium

- **M1 — Phantom stock.** Line 1469 `current_stock = GREATEST(0, current_stock - delta)` floors silently; a later cancel/edit then returns the full ledger amount. Fix: compute the *actual* applied delta (`applied = LEAST(delta, current_stock)` for positive deltas) and store it in the ledger (`qty_stock_net` must reflect what was really taken, plus a `qty_stock_requested` column for reporting) and in `inventory_deduction_events`. Returns use the actual recorded amount only. Add a `'floored'` flag/reason in events.
- **M2 — Ledger join performance.** Lines 1442–1459 `FULL OUTER JOIN public.inventory_deductions l` scans the whole ledger. Fix: build the ledger side as a CTE/temp table filtered `WHERE order_id = p_order_id` first, then full-join the two small sets. Ensure index `inventory_deductions (order_id)` (exists, line 176) is used; add `EXPLAIN` output for a 100k-row ledger in the SQL test log.
- **M3 — `orders_external_ref_uidx`.** Lines 194–196 make `metadata->>'external_ref'` unique across all businesses and build with a lock on `orders`. Fix: unique on `(business_id, (metadata->>'external_ref')) WHERE metadata ? 'external_ref'`. Move it to a separate file `frontend_source/supabase/migrations/20261130090100_orders_external_ref_idx.sql` using `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS` (cannot run inside a transaction — note this at the top of the file) plus a pre-check query for existing duplicates.
- **M4 — Document anon RPC exposure.** `get_recipe_lines_for_menu_item` and `get_assembly_cards_for_sync` (lines 1216–1282; grants to anon at 1728–1729) let anyone with the public anon key read any business's recipe quantities/cards if they know the business UUID. Keep the behavior (kiosk needs it) but: confirm no cost/price/supplier fields are returned (also inside `assembly_cards.card` JSON — strip any cost keys in `rebuild_assembly_card`), and document the exposure + rationale in `docs/antigravity/chef-panel-schema.md` under a "Security notes" heading.
- **M5 — Down file.** `migrations_down/20261130090000_chef_panel_bom.down.sql:251–252` disables RLS unconditionally and drops all new columns. Fix: (a) at up-time record previous `relrowsecurity` for `recipes`/`recipe_ingredients` and the dropped legacy policies (B1 backup table); down restores the exact previous RLS state and policies; (b) before dropping BOM columns/tables, down must either export them (`CREATE TABLE public.chef_panel_bom_export_<timestamp> AS SELECT …`) or abort unless a session flag `SET chef_panel.allow_data_loss = 'on'` is set — with a clear header warning about BOM data loss; (c) drop the new `inventory_deduction_errors` table and triggers; (d) restore deployed `submit_order_v3` / `deduct_inventory_for_order` (and `update_order_status_v3` if you changed it) verbatim.
- **M6 — Commit the SQL tests.** `scripts/chef-panel/sql-tests/*.sql` are ignored by the repo-root `.gitignore` (`*.sql` at line 11). Add `!scripts/chef-panel/sql-tests/*.sql` next to the existing exceptions (lines 12–13) and commit the tests.
- **M7 — Assembly card in every KDS lane.** In `frontend_source/src/pages/kds/index.jsx` only the `<OrderCard>` at line 850 receives `onOpenAssembly`; the ready lane (line 893) and the other view (line 958) don't. Pass the same handler to all three.
- **M8 — Mobile z-index.** `KdsMobileManagerOverview.jsx:228` bottom sheet is `z-[80]`, while `VisualAssemblyCard.jsx:96` overlay is `z-50`, so on mobile the card opens **behind** the order sheet (seen in review screenshot at 390x844). Fix: give the assembly overlay a higher layer (e.g. `z-[90]`) or render it via portal, and make sure closing it returns focus to the sheet.
- **M9 — Don't swallow existing taps.** `OrderCard.jsx:316` and `:342` call `e.stopPropagation()` on the dish-name span. Check what the parent card tap does today (e.g. edit / ready / select at lines ~434/495) and keep that behavior: open the assembly card via a dedicated small icon button (e.g. 📋/ChefHat) next to the name with `aria-label`, or only on long-press — not by hijacking the name tap. No other visual changes to OrderCard.

- **M10 — Deconstructed view on narrow screens (<640px).** Real FLUX test (seed 777031, 1280x800, generated with the `services/menu-import/images.mjs` `buildWorkflow` — FLUX.2 klein 9B Q8 GGUF, 4 steps, euler) shown in `DeconstructedDishView` with 9 hand-placed anchors: at 1280x800 every label sits correctly on its ingredient, but at 390x844 the image is only ~330px wide and labels collide and get clipped ("טחינה" hidden under "עמבה", "סלט ישראלי קצוץ" and "מלפפון חמוץ" cut at the image edges). Reference screenshot: `/workspace/uploads/chef-panel/flux/flux-deconstructed-view-390x844.png` (desktop: `flux-deconstructed-view-1280x800.png`, same folder; on Ran's box, not in the repo). Fix in `frontend_source/src/components/chef/DeconstructedDishView.jsx`:
  - **Collision avoidance** (all widths): measure label boxes after layout and resolve overlaps (flip `label_side` start/end, then nudge vertically with a leader line); deterministic, no layout jitter on re-render.
  - **Keep labels inside the image bounds**: clamp every label box to the image container (no clipping by `overflow-hidden`, no text past the edges); flip side automatically near the left/right edge.
  - **Mobile mode (container width < 640px, use a ResizeObserver on the container rather than the window)**: replace text labels on the image with **numbered dots** (1..N, ≥ 28px touch target, `aria-label` = ingredient name + quantity) and render a **legend list below the image**: number, `display_name_he`, and the **live quantity** (`qty_base` + unit, same formatter as the desktop label, updates immediately when the BOM table changes). Tapping a dot highlights its legend row and vice-versa. Optional ingredients marked the same way as on desktop.
  - Edit mode on mobile: dragging dots still works (pointer events, no page scroll while dragging); anchors are stored in the same normalized 0–1 coordinates, so desktop/mobile share one anchor set.
  - Same behavior in the KDS `VisualAssemblyCard` if it reuses this view.
- **M11 — Knolling generation: one instance per ingredient + multi-instance anchors.** The same FLUX test drew the eggplant slices in **two** separate groups and the potato in **two** bowls, so one anchor per ingredient leaves unlabeled duplicates (the earlier seeds 1201/48213 also placed tahini inside/on the egg). Fix:
  - **Prompt** (`services/menu-import/dishVisuals.mjs` ~line 45 knolling prompt builder): list each component exactly once with an explicit count ("exactly one bowl of …", "a single group of …"), add "each ingredient appears exactly once, no duplicates, no repeated items, no item placed inside another item's bowl, nothing overlapping", and the total count ("exactly N separate components"). If the workflow supports it, add a negative prompt / conditioning for "duplicate items, repeated bowls, extra components, text, labels, hands"; FLUX.2 klein guidance is weak on negatives, so the positive wording is mandatory either way.
  - **Data model**: allow more than one anchor per ingredient. Today `dish_visual_anchors` has `UNIQUE (visual_id, recipe_ingredient_id)` (migration line ~145). Change to an `instance_no smallint NOT NULL DEFAULT 1` column with unique `(visual_id, recipe_ingredient_id, instance_no)` plus `show_label boolean NOT NULL DEFAULT true`; secondary instances default to `show_label=false` (a dot/outline only, no text, not counted twice in the legend). Update `save_dish_anchors`, `get_chef_panel_bom` anchor JSON, `rebuild_assembly_card`, `api.js saveDishAnchors`, and the editor ("+ הוסף מיקום נוסף" / "ללא תווית" per ingredient). This is part of the not-yet-applied migration, so change it in place; no new migration needed.
  - Tests: Vitest for collision resolution (no two label rects intersect, all inside bounds) at 1280 and 390 widths, mobile numbered dots + legend with live quantity update, secondary instance renders without a label; SQL test that two anchors for the same ingredient with different `instance_no` save and cross-business anchor writes are still rejected; unit test for the knolling prompt text (contains "exactly once"/count).

---

## 4. Low

- **L1 — Demo fallback only for a missing migration.** `frontend_source/src/lib/chefPanel/api.js:170–172` falls back to demo on *any* error (it only skips the warning when `isMissingMigrationError`, lines 8–20). Fix: enter demo mode only when `isMissingMigrationError(err)` is true (codes `42P01`, `42883`, `PGRST202`, `PGRST205`); for any other error show a real error state ("שגיאה בטעינת פאנל השף" + retry) and never show demo data as if it were real. Tighten `msg.includes('does not exist')` so it doesn't match unrelated errors (e.g. column/role).
- **L2 — Keep legacy single-ingredient stock display.** `ModifierModal.jsx:~1177` and `~1388` used to read `recipe_ingredients` by `recipe_id = menuId` (legacy convention that likely matches the 106 orphans). Now `fetchRecipeLinesSafe` (`lib/bom/legacyRecipeBridge.js`) only finds real recipes, so the single-ingredient stock display silently disappears. Fix: if the RPC returns no lines, fall back to a SECURITY DEFINER read-only RPC `get_legacy_recipe_links(p_business_id, p_menu_item_id)` that returns only `inventory_item_id` for rows where `recipe_id = p_menu_item_id` **and** the inventory item belongs to `p_business_id` (no cost columns, no writes). Document it in the schema doc.
- **L3 — BOM table layout at 1280.** In `frontend_source/src/pages/chef-panel/BomTable.jsx`: yield input (~line 288) is too narrow ("100" shows as "00", "85" as "35") — widen / use `tabular-nums` and min width; the `אופצ׳` checkbox label (~line 308) overlaps the cost column (₪2,28) — give it its own column/spacing; also the chef-panel header shows the **iCaffe "פתוח" badge twice** (business info bar duplicated) — render it once. Verify at 1280x800 and 390x844.
- **L4 — Pre-apply duplicate check.** Add to the schema doc and to the top of the migration a guard: if `SELECT recipe_id, inventory_item_id FROM recipe_ingredients GROUP BY 1,2 HAVING count(*)>1` returns rows, `RAISE EXCEPTION` with the list (before `CREATE UNIQUE INDEX recipe_ingredients_recipe_inv_uidx`, line 44). Same guard style for `(business_id, external_ref)` in the M3 file.

---

## 5. Tests required

**SQL (in `scripts/chef-panel/sql-tests/`, run by `scripts/chef-panel/run_sql_dryrun.sh` in a throwaway container only):**
- Load the base schema **including the legacy permissive policies** from `20230101000000_base_schema.sql` (or at least those three policies + RLS state) and the **verbatim deployed** `submit_order_v3`, `deduct_inventory_for_order` and `update_order_status_v3` bodies (from your read-only dumps) before applying the migration — the current dry-run seeds an empty stub instead.
- B1: after migration, as an `authenticated` user of business A: cannot SELECT/INSERT/UPDATE/DELETE B's recipes/recipe_ingredients; `anon` cannot read or write either table directly; the legacy policies are gone; the guard raises if an extra permissive policy exists.
- B2: full `submit_order_v3` new order succeeds with (a) a valid BOM, (b) a modifier pointing at a non-existent inventory item, (c) an inventory item of another business, (d) a forced deduction exception — in all cases `success:true`, order + items persisted, error logged in `inventory_deduction_errors` / events.
- Edit order via `submit_order_v3` edit mode: delta only (quantity up, down, mod swap).
- Item cancel (`p_cancelled_items`): stock returned exactly.
- Whole-order cancel via direct `UPDATE orders SET order_status='cancelled'` **and** via `update_order_status_v3`: stock returned exactly once; repeating the cancel changes nothing; un-cancel re-deducts.
- M1: stock floored at 0 then cancel ⇒ only the actually-taken amount is returned.
- Anonymous kiosk order (`auth.uid()` NULL, `p_business_id` set): succeeds and deducts; `get_recipe_lines_for_menu_item` works for anon and returns no cost fields.
- Cross-business attack attempts: `save_dish_bom` with B's inventory item, `save_dish_visual` on B's menu item, anchors with B's recipe_ingredient_id, `save_dish_anchors` on B's visual, `set_inventory_unit_conversion` on B's item, `get_*` RPCs as authenticated member of A for B — all rejected.
- Idempotency (run v2 twice) and the existing 2-session concurrency test stay green.
- Down migration: restores previous RLS state + legacy policies + deployed function bodies; refuses to drop BOM data without the flag (or exports first).
- M3: per-business uniqueness (same external_ref in two businesses allowed; duplicate in one business rejected).

**Vitest (frontend_source):**
- `api.js` demo fallback only on missing-migration codes; real error UI otherwise.
- KDS: assembly opener present in all three lanes; parent card tap behavior unchanged (test the existing handler still fires); mobile: assembly overlay renders above the bottom sheet.
- ModifierModal legacy stock fallback.
- BomTable layout regression (snapshot or DOM width assertions where practical).
- All existing suites stay green: chef/KDS/kiosk suites (currently 17 files / 112 tests), full `npx vitest run --exclude "src/test/auto/**"` (currently 357 pass; the pre-existing `src/components/ErrorBoundary.test.jsx` failure is unrelated — leave it or fix it in a separate commit and say so), `services/menu-import` `node --test test/*.test.mjs` (30/30), and `npm run build`.

---

## 6. Hard rules for Antigravity

1. Work **only** in `/Users/rani/Projects/icaffeos-ag-chef-panel` on branch `ag/chef-panel`. Small, focused local commits (one per finding group is fine). Do not touch `/Users/rani/Projects/icaffeos` (main checkout) or `/Users/rani/Projects/icaffeos-ag-social-hub` (another agent is working there).
2. **Never apply any migration to any database** — not scarlet-zodiac, not the local Supabase on the Studio, not cloud. SQL runs only inside a throwaway Docker container bound to `127.0.0.1` (as `run_sql_dryrun.sh` does) that you destroy afterwards. Read-only `pg_get_functiondef` / `pg_policies` dumps are allowed; no writes.
3. **No `git push`, no merge, no rebase onto other branches, no force operations.**
4. **No secrets in git** (no keys, tokens, passwords, `.env` contents). Don't print secrets in logs or reports.
5. Don't touch port **4028**, port **3001**, PIDs 15637/21157/749, or anything production. Don't deploy.
6. Never run `vite dev`, and never bind `0.0.0.0`. For screenshots use `vite preview --host 127.0.0.1 --port 4199 --strictPort` on the worktree's `dist`, mock/block all Supabase network in the browser (no real DB reads/writes), and shut it down after.
7. Keep the `submit_order_v3` signature identical to the deployed one. Don't change product architecture beyond what these fixes need.
8. If something requires a real DB change, a router/exposure change, or could break the POS/KDS, **stop and report** instead of doing it.

**Final report must include:** list of commits (hash + subject), SQL dry-run output summary, Vitest/node/build results with counts, and new screenshots at **1280x800 and 390x844** (BOM editor incl. table row layout, BYO-AI modal with sabich fixture, deconstructed view, KDS assembly card in desktop lanes and on mobile above the sheet, PIN gate, home tile), saved under the worktree in a non-temp folder (e.g. `docs/antigravity/screenshots/chef-panel-fixes/`, not `/tmp`). Mark the migration as still UNAPPLIED.

---

## Appendix A — Pre-migration checklist (for Ran / Natasha, NOT for Antigravity)

1. **Read-only checks on scarlet-zodiac:**
   - `SELECT * FROM pg_policies WHERE schemaname='public' AND tablename IN ('recipes','recipe_ingredients');`
   - `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname IN ('recipes','recipe_ingredients');`
   - Duplicates: `(recipe_id, inventory_item_id)` in `recipe_ingredients`; `(business_id, metadata->>'external_ref')` in `orders`.
   - Save `pg_get_functiondef` of `submit_order_v3`, `deduct_inventory_for_order`, `update_order_status_v3` to a file.
2. **Backups:** full `pg_dump` (schema + data) of the target; targeted dumps of `recipes`, `recipe_ingredients`, `inventory_items`, `orders`, `order_items`; **test-restore** into a throwaway container and verify row counts.
3. **Dry-run on the restored copy** (not an empty schema): apply up migration, run all SQL tests incl. full POS order / edit / item cancel / whole-order cancel / anon kiosk order, then apply down and verify restoration.
4. **Apply** only outside a shift, with Ran's explicit approval, in one transaction (the `CONCURRENTLY` index file separately). Then smoke-test: POS order, kiosk order, KDS assembly card, stock levels, cancel. Keep the down file and dump ready.
