-- Rollback for 20261130090000_chef_panel_bom.sql
-- =============================================================================
-- WARNING — DESTRUCTIVE DATA LOSS GUARD (M5):
-- Rolling back drops recipe_steps, dish_visuals, dish_visual_anchors,
-- assembly_cards, inventory_deductions, inventory_deduction_events,
-- inventory_deduction_errors, and all Chef Panel BOM columns on
-- recipes / recipe_ingredients / inventory_items.
-- If any BOM rows/visuals/ledgers exist, this rollback ABORTS unless you run:
--   SET chef_panel.allow_data_loss = 'on';
-- before executing this file in the same session.
-- =============================================================================

SET lock_timeout = '5s';

DO $$
DECLARE
  v_has_data boolean := false;
BEGIN
  IF to_regclass('public.recipe_steps') IS NOT NULL AND EXISTS (SELECT 1 FROM public.recipe_steps LIMIT 1) THEN
    v_has_data := true;
  ELSIF to_regclass('public.dish_visuals') IS NOT NULL AND EXISTS (SELECT 1 FROM public.dish_visuals LIMIT 1) THEN
    v_has_data := true;
  ELSIF to_regclass('public.assembly_cards') IS NOT NULL AND EXISTS (SELECT 1 FROM public.assembly_cards LIMIT 1) THEN
    v_has_data := true;
  ELSIF to_regclass('public.inventory_deductions') IS NOT NULL AND EXISTS (SELECT 1 FROM public.inventory_deductions LIMIT 1) THEN
    v_has_data := true;
  ELSIF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'recipe_ingredients' AND column_name = 'qty_base'
  ) THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.recipe_ingredients WHERE qty_base IS NOT NULL LIMIT 1)' INTO v_has_data;
  END IF;

  IF v_has_data AND coalesce(current_setting('chef_panel.allow_data_loss', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Rollback aborted (M5): Chef Panel BOM data exists. Take a backup and run SET chef_panel.allow_data_loss = ''on''; to proceed.';
  END IF;
END $$;

-- 1. Restore deployed submit_order_v3 verbatim (scarlet-zodiac 2026-11-29)
CREATE OR REPLACE FUNCTION public.submit_order_v3(
  p_customer_phone text DEFAULT NULL::text,
  p_customer_name text DEFAULT NULL::text,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_is_paid boolean DEFAULT false,
  p_customer_id uuid DEFAULT NULL::uuid,
  p_payment_method text DEFAULT NULL::text,
  p_refund boolean DEFAULT false,
  p_refund_amount numeric DEFAULT 0,
  p_refund_method text DEFAULT NULL::text,
  p_edit_mode boolean DEFAULT false,
  p_order_id uuid DEFAULT NULL::uuid,
  p_original_total numeric DEFAULT 0,
  p_cancelled_items jsonb DEFAULT '[]'::jsonb,
  p_final_total numeric DEFAULT 0,
  p_original_coffee_count integer DEFAULT 0,
  p_is_quick_order boolean DEFAULT false,
  p_discount_id uuid DEFAULT NULL::uuid,
  p_discount_amount numeric DEFAULT 0,
  p_business_id uuid DEFAULT NULL::uuid,
  p_order_type text DEFAULT 'dine_in'::text,
  p_delivery_address text DEFAULT NULL::text,
  p_delivery_fee numeric DEFAULT 0,
  p_delivery_notes text DEFAULT NULL::text,
  p_metadata jsonb DEFAULT NULL::jsonb
) RETURNS jsonb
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
    IF p_business_id IS NOT NULL THEN
        v_business_id := p_business_id;
    ELSE
        SELECT business_id INTO v_business_id
        FROM employees
        WHERE auth_user_id = auth.uid()
        LIMIT 1;
    END IF;

    v_total_amount := COALESCE(p_final_total, 0);

    v_order_status := CASE
        WHEN p_order_type = 'delivery' THEN 'pending'
        ELSE 'in_progress'
    END;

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

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_item_id    := (v_item->>'item_id')::int;
        v_item_qty   := (v_item->>'quantity')::int;
        v_item_price := (v_item->>'price')::numeric;

        v_item_course_stage := COALESCE(NULLIF(v_item->>'course_stage', '')::int, 1);

        v_item_status := NULLIF(v_item->>'item_status', '');
        IF v_item_status IS NULL THEN
            IF v_item_course_stage >= 2 THEN
                v_item_status := 'held';
            ELSE
                v_item_status := v_order_status;
            END IF;
        END IF;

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
$function$;

-- 2. Restore deployed deduct_inventory_for_order verbatim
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
BEGIN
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
IF v_order_item.mods IS NOT NULL
AND jsonb_array_length(v_order_item.mods) > 0 THEN FOR v_mod_json IN
SELECT *
FROM jsonb_array_elements(v_order_item.mods) LOOP
    v_inhibits_id := (v_mod_json->>'inhibits_ingredient_id')::BIGINT;
IF v_inhibits_id IS NOT NULL THEN v_inhibited_ids := array_append(v_inhibited_ids, v_inhibits_id);
END IF;
v_inv_item_id_mod := (v_mod_json->>'inventory_item_id')::BIGINT;
IF v_inv_item_id_mod IS NOT NULL THEN
v_qty_to_deduct := COALESCE((v_mod_json->>'quantity')::NUMERIC, 1.0) * v_order_item.quantity;
UPDATE inventory_items
SET current_stock = GREATEST(0, current_stock - v_qty_to_deduct),
    last_updated = NOW()
WHERE id = v_inv_item_id_mod;
END IF;
END LOOP;
END IF;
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
$function$;

-- 3. Drop added triggers, functions, RLS policies, restore pre-migration RLS + legacy policies, drop tables & columns
DROP TRIGGER IF EXISTS trg_orders_bom_status_deduct ON public.orders;
DROP TRIGGER IF EXISTS trg_order_items_bom_deduct ON public.order_items;
DROP FUNCTION IF EXISTS public.orders_bom_status_deduct_au();
DROP FUNCTION IF EXISTS public.order_items_bom_deduct_au();

DROP FUNCTION IF EXISTS public.deduct_inventory_for_order_v2(uuid, uuid);
DROP FUNCTION IF EXISTS public.get_legacy_recipe_links(uuid, integer);
DROP FUNCTION IF EXISTS public.get_recipe_lines_for_menu_item(uuid, integer);
DROP FUNCTION IF EXISTS public.get_assembly_cards_for_sync(uuid);
DROP FUNCTION IF EXISTS public.create_inventory_item_for_bom(uuid, text, text, text, text, numeric, text, text);
DROP FUNCTION IF EXISTS public.save_inventory_pan_image(uuid, integer, text, text, text);
DROP FUNCTION IF EXISTS public.set_inventory_unit_conversion(uuid, integer, text, numeric, text, text);
DROP FUNCTION IF EXISTS public.save_dish_anchors(uuid, jsonb, text, text);
DROP FUNCTION IF EXISTS public.save_dish_visual(uuid, integer, text, text, jsonb, jsonb, text, text);
DROP FUNCTION IF EXISTS public.save_dish_bom(uuid, integer, jsonb, integer, text, text);
DROP FUNCTION IF EXISTS public.rebuild_assembly_card(integer);

DROP TRIGGER IF EXISTS trg_recipe_ingredients_bom_biu ON public.recipe_ingredients;
DROP FUNCTION IF EXISTS public.recipe_ingredients_bom_biu();

DROP POLICY IF EXISTS chef_panel_recipes_select ON public.recipes;
DROP POLICY IF EXISTS chef_panel_recipes_insert ON public.recipes;
DROP POLICY IF EXISTS chef_panel_recipes_update ON public.recipes;
DROP POLICY IF EXISTS chef_panel_recipes_delete ON public.recipes;
DROP POLICY IF EXISTS chef_panel_ri_select ON public.recipe_ingredients;
DROP POLICY IF EXISTS chef_panel_ri_insert ON public.recipe_ingredients;
DROP POLICY IF EXISTS chef_panel_ri_update ON public.recipe_ingredients;
DROP POLICY IF EXISTS chef_panel_ri_delete ON public.recipe_ingredients;

DO $$
DECLARE
  v_rls RECORD;
  v_pol RECORD;
BEGIN
  IF to_regclass('public.chef_panel_migration_backup') IS NOT NULL THEN
    -- Restore exact pre-migration relrowsecurity on recipes & recipe_ingredients
    FOR v_rls IN
      SELECT name, definition FROM public.chef_panel_migration_backup WHERE kind = 'rls_state'
    LOOP
      IF v_rls.definition = 'true' THEN
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_rls.name);
      ELSE
        EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', v_rls.name);
      END IF;
    END LOOP;

    -- Restore dropped legacy policies verbatim
    FOR v_pol IN
      SELECT name, definition FROM public.chef_panel_migration_backup WHERE kind = 'policy'
    LOOP
      BEGIN
        EXECUTE v_pol.definition;
      EXCEPTION WHEN duplicate_object THEN
        NULL;
      END;
    END LOOP;
  ELSE
    ALTER TABLE public.recipes DISABLE ROW LEVEL SECURITY;
    ALTER TABLE public.recipe_ingredients DISABLE ROW LEVEL SECURITY;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'assembly_cards'
    ) THEN
      ALTER PUBLICATION supabase_realtime DROP TABLE public.assembly_cards;
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS public.inventory_deduction_errors;
DROP TABLE IF EXISTS public.inventory_deduction_events;
DROP TABLE IF EXISTS public.inventory_deductions;
DROP TABLE IF EXISTS public.assembly_cards;
DROP TABLE IF EXISTS public.dish_visual_anchors;
DROP TABLE IF EXISTS public.dish_visuals;
DROP TABLE IF EXISTS public.recipe_steps;

DROP FUNCTION IF EXISTS public.can_edit_bom_with_elevation(uuid, text, text);
DROP FUNCTION IF EXISTS public.can_edit_bom(uuid);
DROP FUNCTION IF EXISTS public.chef_panel_is_member(uuid);
DROP FUNCTION IF EXISTS public.to_stock_units(numeric, text, integer);
DROP FUNCTION IF EXISTS public.chef_panel_normalize_unit(text);

-- N4: Drop ONLY indexes, constraints, and columns that 20261130090000_chef_panel_bom.sql actually added
DO $$
DECLARE
  v_rec RECORD;
  v_tbl text;
  v_obj text;
BEGIN
  IF to_regclass('public.chef_panel_migration_backup') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.chef_panel_migration_backup
       WHERE kind IN ('added_index', 'added_constraint', 'added_column')
     ) THEN
    FOR v_rec IN
      SELECT name FROM public.chef_panel_migration_backup WHERE kind = 'added_index'
    LOOP
      EXECUTE format('DROP INDEX IF EXISTS public.%I', v_rec.name);
    END LOOP;

    FOR v_rec IN
      SELECT name, definition FROM public.chef_panel_migration_backup WHERE kind = 'added_constraint'
    LOOP
      v_obj := split_part(v_rec.name, '.', 2);
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', v_rec.definition, v_obj);
    END LOOP;

    FOR v_rec IN
      SELECT name, definition FROM public.chef_panel_migration_backup WHERE kind = 'added_column'
    LOOP
      v_obj := split_part(v_rec.name, '.', 2);
      EXECUTE format('ALTER TABLE public.%I DROP COLUMN IF EXISTS %I', v_rec.definition, v_obj);
    END LOOP;
  ELSE
    DROP INDEX IF EXISTS public.recipe_ingredients_recipe_inv_uidx;
    DROP INDEX IF EXISTS public.recipe_ingredients_recipe_sort_idx;

    ALTER TABLE public.recipes
      DROP CONSTRAINT IF EXISTS recipes_source_check,
      DROP COLUMN IF EXISTS source,
      DROP COLUMN IF EXISTS visual_prompt_en,
      DROP COLUMN IF EXISTS yield_percent,
      DROP COLUMN IF EXISTS bom_version,
      DROP COLUMN IF EXISTS updated_at;

    ALTER TABLE public.inventory_items
      DROP CONSTRAINT IF EXISTS inventory_items_base_per_stock_unit_check,
      DROP CONSTRAINT IF EXISTS inventory_items_bom_base_unit_check,
      DROP COLUMN IF EXISTS pan_image_url,
      DROP COLUMN IF EXISTS base_per_stock_unit,
      DROP COLUMN IF EXISTS bom_base_unit;

    ALTER TABLE public.recipe_ingredients
      DROP CONSTRAINT IF EXISTS recipe_ingredients_waste_percent_check,
      DROP CONSTRAINT IF EXISTS recipe_ingredients_yield_percent_check,
      DROP CONSTRAINT IF EXISTS recipe_ingredients_base_unit_check,
      DROP CONSTRAINT IF EXISTS recipe_ingredients_qty_base_check,
      DROP COLUMN IF EXISTS updated_by,
      DROP COLUMN IF EXISTS updated_at,
      DROP COLUMN IF EXISTS prep_note,
      DROP COLUMN IF EXISTS display_name_he,
      DROP COLUMN IF EXISTS sort_order,
      DROP COLUMN IF EXISTS is_optional,
      DROP COLUMN IF EXISTS waste_percent,
      DROP COLUMN IF EXISTS yield_percent,
      DROP COLUMN IF EXISTS base_unit,
      DROP COLUMN IF EXISTS qty_base,
      DROP COLUMN IF EXISTS business_id;
  END IF;
END $$;

DROP TABLE IF EXISTS public.chef_panel_migration_backup;
