> **UNAPPLIED — needs Ran's approval + backup**
>
> Do NOT apply `frontend_source/supabase/migrations/20261130090000_chef_panel_bom.sql` to `scarlet-zodiac` or cloud Supabase until Ran explicitly approves it and takes a verified backup/restore point.

# Chef & Admin Control Panel — Schema & Deduction Architecture

## 1. Ground-Truth Findings (`scarlet-zodiac`, 2026-11-29)

1. **`inventory_items.base_unit` already exists** with mixed Hebrew/English values (`יח׳`, `גרם`, `ק"ג`, `מ"ל`, `קרטון 2`, `L`, `grams`, etc.) written by `InventoryScreen.jsx` and `InventoryItemCard.jsx`. Adding a strict `CHECK (base_unit IN ('g','ml','unit'))` on `inventory_items.base_unit` would break existing rows and UI writes.
   - **Resolution:** Add nullable `bom_base_unit text CHECK (bom_base_unit IN ('g','ml','unit'))` and `base_per_stock_unit numeric(14,4)` on `inventory_items`. Both `to_stock_units` (SQL) and `toStock` (TS) check `bom_base_unit` first, then normalize `unit` / `base_unit`. Zero existing rows are modified.
2. **`recipes` & `recipe_ingredients`**: `recipes` has 0 rows; `recipe_ingredients` has 106 orphaned rows across 36 `recipe_id`s with 0 `(recipe_id, inventory_item_id)` duplicates. Per **D2**, those 106 rows are left untouched (`business_id` remains `NULL`), making them invisible under RLS.
3. **`orders.metadata`**: Column `metadata jsonb` already exists on `public.orders` with 0 rows containing `external_ref`. Partial unique index `orders_external_ref_uidx` is scoped per business `(business_id, (metadata->>'external_ref')) WHERE metadata ? 'external_ref'` in standalone `20261130090100_orders_external_ref_idx.sql` using `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS`.
4. **Auth helpers**: `_is_manager_access_level(text)` and `validate_manager_elevation(text, text)` are deployed on `scarlet-zodiac`; `staff_is_member` / `is_super_admin` from the unapplied `20261117120000_remote_chef_architecture.sql` are not. This migration defines `public.chef_panel_is_member(uuid)`, `public.can_edit_bom(uuid)`, and `public.can_edit_bom_with_elevation(uuid, text, text)`. Never calls `current_user_business_id()` and never adds a `chef` role (**D1**).
5. **Compatibility with `20261117120000_remote_chef_architecture.sql`**: `assembly_cards` is created with the exact column set of the remote-chef migration, leaving `master_recipe_id` and `master_version_id` as nullable `uuid` columns without FK constraints (since `master_recipes` / `master_recipe_versions` do not exist yet). `get_assembly_cards_for_sync(uuid)` preserves the exact signature and `anon` guard.
6. **Mid-service BOM edit policy**: Saving a new BOM increments `recipes.bom_version` and rebuilds `assembly_cards` immediately, updating KDS cards in real time. Already-deducted orders are **not** retroactively re-deducted when a recipe changes; only if an existing order is later edited or cancelled does `deduct_inventory_for_order_v2` compute deltas against the current BOM. KDS tickets display the `bom_version` from `inventory_deductions` alongside the live card version.
7. **`bom_version` increment mechanism**: `bom_version` is incremented atomically inside `save_dish_bom` (when `recipes` is updated) rather than via a per-row `recipe_ingredients` trigger, avoiding N increments during a multi-line save and keeping optimistic concurrency deterministic.

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
  businesses ||--o{ recipes : owns
  menu_items ||--o{ recipes : has
  recipes ||--o{ recipe_ingredients : contains
  inventory_items ||--o{ recipe_ingredients : referenced_by
  recipes ||--o{ recipe_steps : has
  menu_items ||--o{ dish_visuals : has
  dish_visuals ||--o{ dish_visual_anchors : positions
  recipe_ingredients ||--o{ dish_visual_anchors : anchored_at
  menu_items ||--|| assembly_cards : materialized_as
  orders ||--o{ inventory_deductions : net_ledger
  order_items ||--o{ inventory_deductions : per_line
  inventory_items ||--o{ inventory_deductions : deducts
  orders ||--o{ inventory_deduction_events : audit_log
```

## 3. Deployed vs Repo SQL (`submit_order_v3` & `deduct_inventory_for_order`)

### Observations on `scarlet-zodiac` (read-only dump, 2026-11-29)
- **Deployed `submit_order_v3`** does **not** call `deduct_inventory_for_order` at all, does **not** persist `p_metadata` into `orders.metadata`, and does **not** contain the auto-complete logic from repo `frontend_source/supabase/migrations/20260712200500_fundamental_auto_complete_logic.sql`.
- **Repo `20260712200500_fundamental_auto_complete_logic.sql`** calls `deduct_inventory_for_order` unconditionally (causing double deduction on edits) and checks `v_has_prep_items` to auto-complete paid Grab-and-Go orders.
- **Our migration (`20261130090000_chef_panel_bom.sql`)** bases `CREATE OR REPLACE FUNCTION public.submit_order_v3` verbatim on the **deployed** function body, adding only:
  1. Saving `p_metadata` on `INSERT INTO orders (..., metadata)` (needed for Edge OCR `external_ref` deduplication).
  2. Calling `PERFORM public.deduct_inventory_for_order_v2(v_order_id, v_business_id);` inside an isolated `BEGIN ... EXCEPTION` savepoint after section 4 (cancellations) for both new orders and edits (**D3** + **B2**), so a deduction failure logs to `public.inventory_deduction_errors` and never rolls back the POS order.
  3. Re-defining `deduct_inventory_for_order(uuid, uuid)` as a thin wrapper calling `deduct_inventory_for_order_v2`.
- **Modifier stock rule**: Deployed `deduct_inventory_for_order` uses `COALESCE((v_mod_json->>'quantity')::NUMERIC, 1.0) * v_order_item.quantity` (never reading `price` in NIS as a stock quantity). `deduct_inventory_for_order_v2` preserves this exact rule.

## 4. Apply & Rollback Steps (For Ran — After Approval + Backup)

1. Take a verified restore point / backup of `scarlet-zodiac` before applying and test-restore it.
2. **Pre-apply duplicate checks (L4 & M3):**
   - `SELECT recipe_id, inventory_item_id, count(*) FROM public.recipe_ingredients GROUP BY 1, 2 HAVING count(*) > 1;` (must return 0 rows; migration aborts automatically if any exist).
   - `SELECT business_id, metadata->>'external_ref' AS external_ref, count(*) FROM public.orders WHERE metadata ? 'external_ref' GROUP BY 1, 2 HAVING count(*) > 1;` (must return 0 rows; index migration aborts automatically if any exist).
3. Apply `frontend_source/supabase/migrations/20261130090000_chef_panel_bom.sql` inside a single transaction.
4. **Apply M3 concurrent index OUTSIDE a transaction (M3):**
   - Run `frontend_source/supabase/migrations/20261130090100_orders_external_ref_idx.sql` directly (`psql` autocommit, NOT inside `BEGIN`/`COMMIT`), because `CREATE UNIQUE INDEX CONCURRENTLY` cannot execute inside a transaction block.
5. Run `scripts/chef-panel/sql-tests/01_schema_rls.sql` and `02_deduction_v2.sql` on a restored clone (or inside rollback transaction).
6. Verify one dish end-to-end (BOM → visual → KDS → POS order → stock → cancel).
7. **Rollback (M5 data-loss guard):**
   - Take a fresh dump before rolling back. `20261130090000_chef_panel_bom.down.sql` aborts if any Chef Panel BOM rows (`recipe_steps`, `dish_visuals`, `assembly_cards`, `inventory_deductions`, or non-null `recipe_ingredients.qty_base`) exist unless `SET chef_panel.allow_data_loss = 'on';` is run in the session.
   - Roll back M3 first (`20261130090100_orders_external_ref_idx.down.sql`, outside a transaction), then set `chef_panel.allow_data_loss = 'on'` and run `20261130090000_chef_panel_bom.down.sql` — this drops new tables/columns/triggers/errors, restores the captured `relrowsecurity` state and dropped legacy policies from `chef_panel_migration_backup`, and restores the exact deployed `submit_order_v3` and `deduct_inventory_for_order` definitions.

## 4A. Security Notes, Terminal Statuses & Legacy Bridge (M4, B1, B3, L2)

- **RLS isolation on `recipes` & `recipe_ingredients` (B1):** Before enabling RLS, `20261130090000_chef_panel_bom.sql` backs up `relrowsecurity` and drops the 3 permissive legacy policies (`"Allow All Authenticated Recipes"`, `"Allow All Authenticated Ingredients"`, `recipe_ingredients_access`), then verifies no remaining permissive `qual=true` non-`chef_panel_*` policy exists. Direct table access for `anon` is disabled (`anon` has no policies).
- **Anon RPC exposure rationale & surface (M4):** Self-service kiosks operate unauthenticated (`auth.uid() IS NULL`). Accordingly, `get_assembly_cards_for_sync(uuid)`, `get_recipe_lines_for_menu_item(uuid, integer)`, and `get_legacy_recipe_links(uuid, integer)` are granted `EXECUTE` to `anon` (matching `20261117120000_remote_chef_architecture.sql` contract). If an authenticated caller invokes any of them for a foreign `business_id`, `chef_panel_is_member(p_business_id)` rejects with SQLSTATE `42501`. Zero cost, supplier, or purchase-price fields (`cost_per_unit`, `unit_cost`, `supplier`, etc.) exist in the return columns or `assembly_cards.card` JSON (stripped defensively in `rebuild_assembly_card`).
- **Legacy single-ingredient links (L2):** Pre-BOM `ModifierModal.jsx` linked menu items via `recipe_ingredients.recipe_id = menu_item_id` without a `recipes` header row. When `get_recipe_lines_for_menu_item` returns empty, `fetchRecipeLinesSafe` (`src/lib/bom/legacyRecipeBridge.js`) calls `get_legacy_recipe_links(p_business_id, p_menu_item_id)`, which returns only `inventory_item_id` joined to `inventory_items.business_id = p_business_id` (no cost columns, read-only).
- **Multi-instance visual anchors (M11):** `public.dish_visual_anchors` supports multiple physical spots per ingredient via `(visual_id, recipe_ingredient_id, instance_no)` (`instance_no smallint NOT NULL DEFAULT 1`, `show_label boolean NOT NULL DEFAULT true`; secondary instances default to `show_label = false` so duplicated items show dots without duplicating text labels/legend rows). `save_dish_anchors` replaces anchors atomically after validating all belong to the latest recipe and business.
- **Prep-line GN pan images (G1 Choice A):** Per-ingredient overhead GN pan images (`buildPanPrompt` in `services/menu-import/dishVisuals.mjs`, local FLUX only) are cached in nullable `public.inventory_items.pan_image_url text` and updated via SECURITY DEFINER `public.save_inventory_pan_image(...)` (reused across every dish sharing the ingredient; same `data:image/(webp|jpeg|png)` / `/storage/v1/object/` validation as `save_dish_visual`). Tracked in `chef_panel_migration_backup` (`added_column`) so rollback drops it cleanly.
- **Deduction shortfall retention & narrow triggers (N1, N2, N4):** `deduct_inventory_for_order_v2` tracks requested vs applied amounts (`qty_stock_requested` vs `qty_stock_net`) and only acts when `desired_stock` differs from the previously requested amount (`v_change <> 0`), so a restocked item is never retroactively deducted on KDS status bumps; returns never exceed `qty_stock_net`. `trg_order_items_bom_deduct` fires only when `item_status` changes to/from `'cancelled'` (or `quantity`/`mods` changes). `to_stock_units` and ledger math round to 4 decimals (`round(..., 4)`). Rollback drops only columns/constraints/indexes recorded as newly added in `chef_panel_migration_backup`.
- **Terminal cancel statuses (B3):** `scarlet-zodiac` distinct `orders.order_status` values (checked 2026-11-29) are `archived`, `cancelled`, `completed`, `in_progress`, `ready`. Codebase checks (`ManagerKDS.jsx`, `useKDSDataLocal.js`, `reportAggregation.js`) use `'cancelled'` as the sole full-order cancel/void status (`trg_orders_bom_status_deduct` and `deduct_inventory_for_order_v2` also treat `'void'` / `'refunded'` defensively). Re-activating a cancelled order triggers re-deduction via `trg_orders_bom_status_deduct`.

## 5. Verbatim Read-Only Function Dumps (, 2026-11-29)

### `public.deduct_inventory_for_order(uuid, uuid)`

```sql
CREATE OR REPLACE FUNCTION public.deduct_inventory_for_order(p_order_id uuid, p_business_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE v_order_item RECORD;
v_mod_json JSONB;
v_ing RECORD;
v_qty_to_deduct NUMERIC;
v_inhibited_ids BIGINT [];
v_inv_item_id_mod BIGINT;
v_inhibits_id BIGINT;
BEGIN -- Loop through all active items in the order
FOR v_order_item IN
SELECT oi.id,
    oi.menu_item_id,
    oi.quantity,
    oi.mods
FROM order_items oi
WHERE oi.order_id = p_order_id
    AND oi.item_status != 'cancelled'
    AND (
        oi.business_id = p_business_id
        OR oi.business_id IS NULL
    ) LOOP v_inhibited_ids := '{}';
-- A. Identify Inhibition Logic & Deduct Modifiers
IF v_order_item.mods IS NOT NULL
AND jsonb_array_length(v_order_item.mods) > 0 THEN FOR v_mod_json IN
SELECT *
FROM jsonb_array_elements(v_order_item.mods) LOOP -- Track Inhibition
    v_inhibits_id := (v_mod_json->>'inhibits_ingredient_id')::BIGINT;
IF v_inhibits_id IS NOT NULL THEN v_inhibited_ids := array_append(v_inhibited_ids, v_inhibits_id);
END IF;
-- Deduct Modifier Stock
v_inv_item_id_mod := (v_mod_json->>'inventory_item_id')::BIGINT;
IF v_inv_item_id_mod IS NOT NULL THEN -- Use provided quantity, or price (if quantity missing but relevant), fallback to 1 unit
v_qty_to_deduct := COALESCE((v_mod_json->>'quantity')::NUMERIC, 1.0) * v_order_item.quantity;
UPDATE inventory_items
SET current_stock = GREATEST(0, current_stock - v_qty_to_deduct),
    last_updated = NOW()
WHERE id = v_inv_item_id_mod;
END IF;
END LOOP;
END IF;
-- B. Deduct Base Ingredients (Skip if inhibited)
FOR v_ing IN
SELECT ri.inventory_item_id,
    ri.quantity_used
FROM recipe_ingredients ri
    JOIN recipes r ON r.id = ri.recipe_id
WHERE r.menu_item_id = v_order_item.menu_item_id LOOP IF NOT (v_ing.inventory_item_id = ANY(v_inhibited_ids)) THEN v_qty_to_deduct := v_ing.quantity_used * v_order_item.quantity;
UPDATE inventory_items
SET current_stock = GREATEST(0, current_stock - v_qty_to_deduct),
    last_updated = NOW()
WHERE id = v_ing.inventory_item_id;
END IF;
END LOOP;
END LOOP;
END;
$function$

```

### `public.submit_order_v3(...)`

```sql
CREATE OR REPLACE FUNCTION public.submit_order_v3(p_customer_phone text DEFAULT NULL::text, p_customer_name text DEFAULT NULL::text, p_items jsonb DEFAULT '[]'::jsonb, p_is_paid boolean DEFAULT false, p_customer_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_refund boolean DEFAULT false, p_refund_amount numeric DEFAULT 0, p_refund_method text DEFAULT NULL::text, p_edit_mode boolean DEFAULT false, p_order_id uuid DEFAULT NULL::uuid, p_original_total numeric DEFAULT 0, p_cancelled_items jsonb DEFAULT '[]'::jsonb, p_final_total numeric DEFAULT 0, p_original_coffee_count integer DEFAULT 0, p_is_quick_order boolean DEFAULT false, p_discount_id uuid DEFAULT NULL::uuid, p_discount_amount numeric DEFAULT 0, p_business_id uuid DEFAULT NULL::uuid, p_order_type text DEFAULT 'dine_in'::text, p_delivery_address text DEFAULT NULL::text, p_delivery_fee numeric DEFAULT 0, p_delivery_notes text DEFAULT NULL::text, p_metadata jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE 
    v_order_id uuid;
    v_order_number text;
    v_total_amount numeric;
    v_item jsonb;
    v_order_status text;
    v_business_id uuid;
    v_new_points_count integer := 0;
    v_item_id int;
    v_item_qty int;
    v_item_price numeric;
    v_item_status text;
    v_item_course_stage int;
    v_cancelled_item jsonb;
BEGIN 
    -- 1. Identify Business
    IF p_business_id IS NOT NULL THEN
        v_business_id := p_business_id;
    ELSE
        SELECT business_id INTO v_business_id 
        FROM employees 
        WHERE auth_user_id = auth.uid() 
        LIMIT 1;
    END IF;

    v_total_amount := COALESCE(p_final_total, 0);

    -- Order status: delivery stays 'pending', everything else is 'in_progress'
    v_order_status := CASE 
        WHEN p_order_type = 'delivery' THEN 'pending'
        ELSE 'in_progress'
    END;

    -- 2. Create/Update Order
    IF p_edit_mode THEN
        v_order_id := p_order_id;
        UPDATE orders 
        SET 
            customer_id    = p_customer_id,
            customer_name  = p_customer_name,
            customer_phone = p_customer_phone,
            total_amount   = v_total_amount,
            is_paid        = p_is_paid,
            updated_at     = NOW()
        WHERE id = v_order_id 
          AND business_id = v_business_id
        RETURNING order_number INTO v_order_number;
    ELSE
        INSERT INTO orders (
            business_id, customer_id, customer_name, customer_phone, 
            order_status, is_paid, total_amount, discount_id, discount_amount, 
            payment_method, order_type
        ) 
        VALUES (
            v_business_id, p_customer_id, p_customer_name, p_customer_phone, 
            v_order_status, p_is_paid, v_total_amount, p_discount_id, p_discount_amount, 
            p_payment_method, COALESCE(p_order_type, 'dine_in')
        )
        RETURNING id, order_number INTO v_order_id, v_order_number;
    END IF;

    -- 3. Process Items
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_item_id    := (v_item->>'item_id')::int;
        v_item_qty   := (v_item->>'quantity')::int;
        v_item_price := (v_item->>'price')::numeric;
        
        -- 🔑 KEY FIX: Read course_stage from payload (default 1)
        v_item_course_stage := COALESCE(NULLIF(v_item->>'course_stage', '')::int, 1);
        
        -- 🔑 KEY FIX: Read item_status from payload; only force 'held' if payload didn't provide one
        v_item_status := NULLIF(v_item->>'item_status', '');
        IF v_item_status IS NULL THEN
            IF v_item_course_stage >= 2 THEN
                v_item_status := 'held';
            ELSE
                v_item_status := v_order_status;
            END IF;
        END IF;

        -- Count Hot Drinks
        IF (v_item->>'is_hot_drink')::boolean = true OR (v_item->>'is_hot_drink') = 'true' THEN
            v_new_points_count := v_new_points_count + COALESCE(v_item_qty, 1);
        END IF;

        IF p_edit_mode 
            AND (v_item->>'order_item_id') IS NOT NULL 
            AND (v_item->>'order_item_id') != 'null' 
        THEN
            UPDATE order_items 
            SET 
                quantity     = v_item_qty,
                mods         = v_item->'mods',
                notes        = v_item->>'notes',
                item_status  = v_item_status,
                course_stage = v_item_course_stage
            WHERE id = (v_item->>'order_item_id')::uuid;
        ELSE
            INSERT INTO order_items (
                order_id, menu_item_id, quantity, price, mods, 
                item_status, notes, course_stage, business_id
            ) 
            VALUES (
                v_order_id, v_item_id, v_item_qty, v_item_price, v_item->'mods', 
                v_item_status, v_item->>'notes', v_item_course_stage, v_business_id
            );
        END IF;
    END LOOP;

    -- 4. Process Cancellations
    IF p_edit_mode AND jsonb_array_length(p_cancelled_items) > 0 THEN
        FOR v_cancelled_item IN SELECT * FROM jsonb_array_elements(p_cancelled_items)
        LOOP
            IF (v_cancelled_item->>'id') IS NOT NULL AND (v_cancelled_item->>'id') != 'null' THEN
                UPDATE order_items 
                SET 
                    item_status = 'cancelled',
                    updated_at  = NOW()
                WHERE id = (v_cancelled_item->>'id')::uuid;
            END IF;
        END LOOP;
    END IF;

    -- Return full object
    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'total_amount', v_total_amount,
        'new_points_count', v_new_points_count
    );

EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'success', false,
        'error', SQLERRM,
        'hint', 'Failed in submit_order_v3'
    );
END;
$function$

```

## 5. Verbatim Read-Only Function Dumps (`scarlet-zodiac`, 2026-11-29)

### `public.deduct_inventory_for_order(uuid, uuid)`

```sql
CREATE OR REPLACE FUNCTION public.deduct_inventory_for_order(p_order_id uuid, p_business_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE v_order_item RECORD;
v_mod_json JSONB;
v_ing RECORD;
v_qty_to_deduct NUMERIC;
v_inhibited_ids BIGINT [];
v_inv_item_id_mod BIGINT;
v_inhibits_id BIGINT;
BEGIN -- Loop through all active items in the order
FOR v_order_item IN
SELECT oi.id,
    oi.menu_item_id,
    oi.quantity,
    oi.mods
FROM order_items oi
WHERE oi.order_id = p_order_id
    AND oi.item_status != 'cancelled'
    AND (
        oi.business_id = p_business_id
        OR oi.business_id IS NULL
    ) LOOP v_inhibited_ids := '{}';
-- A. Identify Inhibition Logic & Deduct Modifiers
IF v_order_item.mods IS NOT NULL
AND jsonb_array_length(v_order_item.mods) > 0 THEN FOR v_mod_json IN
SELECT *
FROM jsonb_array_elements(v_order_item.mods) LOOP -- Track Inhibition
    v_inhibits_id := (v_mod_json->>'inhibits_ingredient_id')::BIGINT;
IF v_inhibits_id IS NOT NULL THEN v_inhibited_ids := array_append(v_inhibited_ids, v_inhibits_id);
END IF;
-- Deduct Modifier Stock
v_inv_item_id_mod := (v_mod_json->>'inventory_item_id')::BIGINT;
IF v_inv_item_id_mod IS NOT NULL THEN -- Use provided quantity, or price (if quantity missing but relevant), fallback to 1 unit
v_qty_to_deduct := COALESCE((v_mod_json->>'quantity')::NUMERIC, 1.0) * v_order_item.quantity;
UPDATE inventory_items
SET current_stock = GREATEST(0, current_stock - v_qty_to_deduct),
    last_updated = NOW()
WHERE id = v_inv_item_id_mod;
END IF;
END LOOP;
END IF;
-- B. Deduct Base Ingredients (Skip if inhibited)
FOR v_ing IN
SELECT ri.inventory_item_id,
    ri.quantity_used
FROM recipe_ingredients ri
    JOIN recipes r ON r.id = ri.recipe_id
WHERE r.menu_item_id = v_order_item.menu_item_id LOOP IF NOT (v_ing.inventory_item_id = ANY(v_inhibited_ids)) THEN v_qty_to_deduct := v_ing.quantity_used * v_order_item.quantity;
UPDATE inventory_items
SET current_stock = GREATEST(0, current_stock - v_qty_to_deduct),
    last_updated = NOW()
WHERE id = v_ing.inventory_item_id;
END IF;
END LOOP;
END LOOP;
END;
$function$

```

### `public.submit_order_v3(...)`

```sql
CREATE OR REPLACE FUNCTION public.submit_order_v3(p_customer_phone text DEFAULT NULL::text, p_customer_name text DEFAULT NULL::text, p_items jsonb DEFAULT '[]'::jsonb, p_is_paid boolean DEFAULT false, p_customer_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_refund boolean DEFAULT false, p_refund_amount numeric DEFAULT 0, p_refund_method text DEFAULT NULL::text, p_edit_mode boolean DEFAULT false, p_order_id uuid DEFAULT NULL::uuid, p_original_total numeric DEFAULT 0, p_cancelled_items jsonb DEFAULT '[]'::jsonb, p_final_total numeric DEFAULT 0, p_original_coffee_count integer DEFAULT 0, p_is_quick_order boolean DEFAULT false, p_discount_id uuid DEFAULT NULL::uuid, p_discount_amount numeric DEFAULT 0, p_business_id uuid DEFAULT NULL::uuid, p_order_type text DEFAULT 'dine_in'::text, p_delivery_address text DEFAULT NULL::text, p_delivery_fee numeric DEFAULT 0, p_delivery_notes text DEFAULT NULL::text, p_metadata jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE 
    v_order_id uuid;
    v_order_number text;
    v_total_amount numeric;
    v_item jsonb;
    v_order_status text;
    v_business_id uuid;
    v_new_points_count integer := 0;
    v_item_id int;
    v_item_qty int;
    v_item_price numeric;
    v_item_status text;
    v_item_course_stage int;
    v_cancelled_item jsonb;
BEGIN 
    -- 1. Identify Business
    IF p_business_id IS NOT NULL THEN
        v_business_id := p_business_id;
    ELSE
        SELECT business_id INTO v_business_id 
        FROM employees 
        WHERE auth_user_id = auth.uid() 
        LIMIT 1;
    END IF;

    v_total_amount := COALESCE(p_final_total, 0);

    -- Order status: delivery stays 'pending', everything else is 'in_progress'
    v_order_status := CASE 
        WHEN p_order_type = 'delivery' THEN 'pending'
        ELSE 'in_progress'
    END;

    -- 2. Create/Update Order
    IF p_edit_mode THEN
        v_order_id := p_order_id;
        UPDATE orders 
        SET 
            customer_id    = p_customer_id,
            customer_name  = p_customer_name,
            customer_phone = p_customer_phone,
            total_amount   = v_total_amount,
            is_paid        = p_is_paid,
            updated_at     = NOW()
        WHERE id = v_order_id 
          AND business_id = v_business_id
        RETURNING order_number INTO v_order_number;
    ELSE
        INSERT INTO orders (
            business_id, customer_id, customer_name, customer_phone, 
            order_status, is_paid, total_amount, discount_id, discount_amount, 
            payment_method, order_type
        ) 
        VALUES (
            v_business_id, p_customer_id, p_customer_name, p_customer_phone, 
            v_order_status, p_is_paid, v_total_amount, p_discount_id, p_discount_amount, 
            p_payment_method, COALESCE(p_order_type, 'dine_in')
        )
        RETURNING id, order_number INTO v_order_id, v_order_number;
    END IF;

    -- 3. Process Items
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_item_id    := (v_item->>'item_id')::int;
        v_item_qty   := (v_item->>'quantity')::int;
        v_item_price := (v_item->>'price')::numeric;
        
        -- 🔑 KEY FIX: Read course_stage from payload (default 1)
        v_item_course_stage := COALESCE(NULLIF(v_item->>'course_stage', '')::int, 1);
        
        -- 🔑 KEY FIX: Read item_status from payload; only force 'held' if payload didn't provide one
        v_item_status := NULLIF(v_item->>'item_status', '');
        IF v_item_status IS NULL THEN
            IF v_item_course_stage >= 2 THEN
                v_item_status := 'held';
            ELSE
                v_item_status := v_order_status;
            END IF;
        END IF;

        -- Count Hot Drinks
        IF (v_item->>'is_hot_drink')::boolean = true OR (v_item->>'is_hot_drink') = 'true' THEN
            v_new_points_count := v_new_points_count + COALESCE(v_item_qty, 1);
        END IF;

        IF p_edit_mode 
            AND (v_item->>'order_item_id') IS NOT NULL 
            AND (v_item->>'order_item_id') != 'null' 
        THEN
            UPDATE order_items 
            SET 
                quantity     = v_item_qty,
                mods         = v_item->'mods',
                notes        = v_item->>'notes',
                item_status  = v_item_status,
                course_stage = v_item_course_stage
            WHERE id = (v_item->>'order_item_id')::uuid;
        ELSE
            INSERT INTO order_items (
                order_id, menu_item_id, quantity, price, mods, 
                item_status, notes, course_stage, business_id
            ) 
            VALUES (
                v_order_id, v_item_id, v_item_qty, v_item_price, v_item->'mods', 
                v_item_status, v_item->>'notes', v_item_course_stage, v_business_id
            );
        END IF;
    END LOOP;

    -- 4. Process Cancellations
    IF p_edit_mode AND jsonb_array_length(p_cancelled_items) > 0 THEN
        FOR v_cancelled_item IN SELECT * FROM jsonb_array_elements(p_cancelled_items)
        LOOP
            IF (v_cancelled_item->>'id') IS NOT NULL AND (v_cancelled_item->>'id') != 'null' THEN
                UPDATE order_items 
                SET 
                    item_status = 'cancelled',
                    updated_at  = NOW()
                WHERE id = (v_cancelled_item->>'id')::uuid;
            END IF;
        END LOOP;
    END IF;

    -- Return full object
    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'total_amount', v_total_amount,
        'new_points_count', v_new_points_count
    );

EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'success', false,
        'error', SQLERRM,
        'hint', 'Failed in submit_order_v3'
    );
END;
$function$

```


### `public.update_order_status_v3(text, text, uuid, text, timestamptz)` (scarlet-zodiac, read-only check 2026-11-29)

Deployed on `scarlet-zodiac` (not modified by `20261130090000_chef_panel_bom.sql`; `trg_orders_bom_status_deduct` hooks `AFTER UPDATE OF order_status ON public.orders` to handle both `ManagerKDS.jsx` direct updates and `update_order_status_v3` cancels/un-cancels):

```sql
CREATE OR REPLACE FUNCTION public.update_order_status_v3(p_order_id text, p_new_status text, p_business_id uuid, p_item_status text DEFAULT NULL::text, p_seen_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE 
    v_current_status TEXT;
    v_now TIMESTAMP WITH TIME ZONE DEFAULT NOW();
    v_rows_affected INT;
BEGIN 
    SELECT order_status INTO v_current_status
    FROM orders
    WHERE id = p_order_id::UUID
      AND (p_business_id IS NULL OR business_id = p_business_id);

    IF NOT FOUND THEN 
        RETURN jsonb_build_object('success', false, 'error', 'Order not found');
    END IF;

    UPDATE orders
    SET order_status = p_new_status,
        ready_at = (CASE WHEN p_new_status = 'ready' THEN v_now ELSE ready_at END),
        completed_at = (CASE WHEN p_new_status = 'completed' THEN v_now ELSE completed_at END),
        fired_at = (CASE WHEN p_new_status = 'in_progress' AND fired_at IS NULL THEN v_now ELSE fired_at END),
        updated_at = v_now
    WHERE id = p_order_id::UUID;

    GET DIAGNOSTICS v_rows_affected = ROW_COUNT;

    IF p_item_status IS NOT NULL THEN 
        UPDATE order_items
        SET item_status = p_item_status, updated_at = v_now
        WHERE order_id = p_order_id::UUID
            AND item_status != 'cancelled'
            AND (p_item_status IN ('completed', 'cancelled') OR item_status != 'held');
    ELSE 
        IF p_new_status = 'ready' THEN
            UPDATE order_items SET item_status = 'ready', updated_at = v_now
            WHERE order_id = p_order_id::UUID AND item_status NOT IN ('cancelled', 'completed', 'held');
        ELSIF p_new_status = 'completed' THEN
            UPDATE order_items SET item_status = 'completed', updated_at = v_now
            WHERE order_id = p_order_id::UUID AND item_status != 'cancelled';
        ELSIF p_new_status = 'in_progress' THEN
            UPDATE order_items SET item_status = 'in_progress', updated_at = v_now
            WHERE order_id = p_order_id::UUID AND item_status NOT IN ('cancelled', 'completed', 'held');
        ELSIF p_new_status = 'new' THEN
            UPDATE order_items SET item_status = 'new', updated_at = v_now
            WHERE order_id = p_order_id::UUID AND item_status NOT IN ('cancelled', 'held');
        END IF;
    END IF;

    RETURN jsonb_build_object('success', v_rows_affected > 0, 'order_id', p_order_id, 'new_status', p_new_status, 'rows_affected', v_rows_affected);
END;
$function$;
```
