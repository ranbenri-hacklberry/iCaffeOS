-- UNAPPLIED — needs Ran's approval + backup.
-- Chef & Admin Control Panel (BOM micro-gram architecture, visuals, RLS, idempotent deduction v2).
-- Do NOT apply to scarlet-zodiac or cloud Supabase without explicit approval and a verified restore point.
-- Rollback: frontend_source/supabase/migrations_down/20261130090000_chef_panel_bom.down.sql

SET lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Schema extensions (additive only; zero UPDATE/DELETE of existing rows)
--    N4: Record every newly added column/constraint/index before creating it so
--    .down.sql drops only what this migration actually added.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.chef_panel_migration_backup (
  kind text NOT NULL,
  name text NOT NULL,
  definition text NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, name)
);

-- Capture pre-existing non-existent columns on recipe_ingredients, inventory_items, recipes (N4)
INSERT INTO public.chef_panel_migration_backup (kind, name, definition)
SELECT 'added_column', v.tbl || '.' || v.col, v.tbl
FROM (VALUES
  ('recipe_ingredients', 'business_id'),
  ('recipe_ingredients', 'qty_base'),
  ('recipe_ingredients', 'base_unit'),
  ('recipe_ingredients', 'yield_percent'),
  ('recipe_ingredients', 'waste_percent'),
  ('recipe_ingredients', 'is_optional'),
  ('recipe_ingredients', 'sort_order'),
  ('recipe_ingredients', 'display_name_he'),
  ('recipe_ingredients', 'prep_note'),
  ('recipe_ingredients', 'updated_at'),
  ('recipe_ingredients', 'updated_by'),
  ('inventory_items', 'bom_base_unit'),
  ('inventory_items', 'base_per_stock_unit'),
  ('inventory_items', 'pan_image_url'),
  ('recipes', 'updated_at'),
  ('recipes', 'bom_version'),
  ('recipes', 'yield_percent'),
  ('recipes', 'visual_prompt_en'),
  ('recipes', 'source')
) AS v(tbl, col)
WHERE NOT EXISTS (
  SELECT 1 FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = v.tbl AND c.column_name = v.col
)
ON CONFLICT (kind, name) DO NOTHING;

INSERT INTO public.chef_panel_migration_backup (kind, name, definition)
SELECT 'added_constraint', v.tbl || '.' || v.con, v.tbl
FROM (VALUES
  ('recipe_ingredients', 'recipe_ingredients_qty_base_check'),
  ('recipe_ingredients', 'recipe_ingredients_base_unit_check'),
  ('recipe_ingredients', 'recipe_ingredients_yield_percent_check'),
  ('recipe_ingredients', 'recipe_ingredients_waste_percent_check'),
  ('inventory_items', 'inventory_items_bom_base_unit_check'),
  ('inventory_items', 'inventory_items_base_per_stock_unit_check'),
  ('recipes', 'recipes_source_check')
) AS v(tbl, con)
WHERE NOT EXISTS (
  SELECT 1 FROM pg_constraint pc
  JOIN pg_class cl ON cl.oid = pc.conrelid
  JOIN pg_namespace ns ON ns.oid = cl.relnamespace
  WHERE ns.nspname = 'public' AND cl.relname = v.tbl AND pc.conname = v.con
)
ON CONFLICT (kind, name) DO NOTHING;

INSERT INTO public.chef_panel_migration_backup (kind, name, definition)
SELECT 'added_index', v.idx, v.idx
FROM (VALUES
  ('recipe_ingredients_recipe_sort_idx'),
  ('recipe_ingredients_recipe_inv_uidx')
) AS v(idx)
WHERE to_regclass('public.' || v.idx) IS NULL
ON CONFLICT (kind, name) DO NOTHING;

ALTER TABLE public.recipe_ingredients
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES public.businesses(id),
  ADD COLUMN IF NOT EXISTS qty_base numeric(12, 3),
  ADD COLUMN IF NOT EXISTS base_unit text,
  ADD COLUMN IF NOT EXISTS yield_percent numeric(5, 2),
  ADD COLUMN IF NOT EXISTS waste_percent numeric(5, 2),
  ADD COLUMN IF NOT EXISTS is_optional boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS display_name_he text,
  ADD COLUMN IF NOT EXISTS prep_note text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.employees(id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_ingredients_qty_base_check') THEN
    ALTER TABLE public.recipe_ingredients ADD CONSTRAINT recipe_ingredients_qty_base_check CHECK (qty_base IS NULL OR qty_base >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_ingredients_base_unit_check') THEN
    ALTER TABLE public.recipe_ingredients ADD CONSTRAINT recipe_ingredients_base_unit_check CHECK (base_unit IS NULL OR base_unit IN ('g', 'ml', 'unit'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_ingredients_yield_percent_check') THEN
    ALTER TABLE public.recipe_ingredients ADD CONSTRAINT recipe_ingredients_yield_percent_check CHECK (yield_percent IS NULL OR (yield_percent > 0 AND yield_percent <= 100));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_ingredients_waste_percent_check') THEN
    ALTER TABLE public.recipe_ingredients ADD CONSTRAINT recipe_ingredients_waste_percent_check CHECK (waste_percent IS NULL OR (waste_percent >= 0 AND waste_percent < 100));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS recipe_ingredients_recipe_sort_idx
  ON public.recipe_ingredients (recipe_id, sort_order);

DO $$
DECLARE
  v_dups text;
BEGIN
  SELECT string_agg(format('(recipe_id=%s, inventory_item_id=%s, count=%s)', recipe_id, inventory_item_id, cnt), ', ')
  INTO v_dups
  FROM (
    SELECT recipe_id, inventory_item_id, count(*) AS cnt
    FROM public.recipe_ingredients
    GROUP BY 1, 2
    HAVING count(*) > 1
  ) s;

  IF v_dups IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate (recipe_id, inventory_item_id) rows prevent unique index creation: %', v_dups;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS recipe_ingredients_recipe_inv_uidx
  ON public.recipe_ingredients (recipe_id, inventory_item_id);

-- inventory_items.base_unit already exists with legacy Hebrew values; add bom_base_unit + pan_image_url instead.
ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS bom_base_unit text,
  ADD COLUMN IF NOT EXISTS base_per_stock_unit numeric(14, 4),
  ADD COLUMN IF NOT EXISTS pan_image_url text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_bom_base_unit_check') THEN
    ALTER TABLE public.inventory_items ADD CONSTRAINT inventory_items_bom_base_unit_check CHECK (bom_base_unit IS NULL OR bom_base_unit IN ('g', 'ml', 'unit'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_base_per_stock_unit_check') THEN
    ALTER TABLE public.inventory_items ADD CONSTRAINT inventory_items_base_per_stock_unit_check CHECK (base_per_stock_unit IS NULL OR base_per_stock_unit > 0);
  END IF;
END $$;

ALTER TABLE public.recipes
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS bom_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS yield_percent numeric(5, 2),
  ADD COLUMN IF NOT EXISTS visual_prompt_en text,
  ADD COLUMN IF NOT EXISTS source text DEFAULT 'manual';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipes_source_check') THEN
    ALTER TABLE public.recipes ADD CONSTRAINT recipes_source_check CHECK (source IS NULL OR source IN ('manual', 'byo_ai', 'master_push'));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. New tables: recipe_steps, dish_visuals, dish_visual_anchors, assembly_cards, deduction ledgers
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.recipe_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipe_id integer NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  phase text NOT NULL CHECK (phase IN ('prep', 'assembly')),
  step_order integer NOT NULL,
  title text,
  instruction text NOT NULL,
  quantity_grams numeric(12, 3),
  duration_seconds integer,
  CONSTRAINT recipe_steps_recipe_phase_order_key UNIQUE (recipe_id, phase, step_order)
);

CREATE TABLE IF NOT EXISTS public.dish_visuals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  menu_item_id integer NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('knolling', 'plated')),
  image_url text NOT NULL,
  width integer,
  height integer,
  prompt text,
  seed bigint,
  workflow_hash text,
  layout text NOT NULL DEFAULT 'grid' CHECK (layout IN ('grid', 'free')),
  grid_cols integer,
  grid_rows integer,
  surface text CHECK (surface IS NULL OR surface IN ('stainless', 'wood')),
  is_current boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.employees(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS dish_visuals_current_uidx
  ON public.dish_visuals (menu_item_id, kind)
  WHERE is_current;

CREATE TABLE IF NOT EXISTS public.dish_visual_anchors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visual_id uuid NOT NULL REFERENCES public.dish_visuals(id) ON DELETE CASCADE,
  recipe_ingredient_id integer NOT NULL REFERENCES public.recipe_ingredients(id) ON DELETE CASCADE,
  instance_no smallint NOT NULL DEFAULT 1 CHECK (instance_no >= 1 AND instance_no <= 8),
  show_label boolean NOT NULL DEFAULT true,
  x numeric(6, 5) NOT NULL CHECK (x >= 0 AND x <= 1),
  y numeric(6, 5) NOT NULL CHECK (y >= 0 AND y <= 1),
  label_side text NOT NULL DEFAULT 'end' CHECK (label_side IN ('start', 'end', 'top', 'bottom')),
  placement text NOT NULL DEFAULT 'grid' CHECK (placement IN ('manual', 'grid', 'auto')),
  hidden boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dish_visual_anchors_visual_ing_inst_key UNIQUE (visual_id, recipe_ingredient_id, instance_no)
);

ALTER TABLE public.dish_visual_anchors
  ADD COLUMN IF NOT EXISTS instance_no smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS show_label boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dish_visual_anchors_visual_ing_key') THEN
    ALTER TABLE public.dish_visual_anchors DROP CONSTRAINT dish_visual_anchors_visual_ing_key;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dish_visual_anchors_instance_no_check') THEN
    ALTER TABLE public.dish_visual_anchors
      ADD CONSTRAINT dish_visual_anchors_instance_no_check CHECK (instance_no >= 1 AND instance_no <= 8);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dish_visual_anchors_visual_ing_inst_key') THEN
    ALTER TABLE public.dish_visual_anchors
      ADD CONSTRAINT dish_visual_anchors_visual_ing_inst_key UNIQUE (visual_id, recipe_ingredient_id, instance_no);
  END IF;
END $$;

-- Exact column contract of 20261117120000_remote_chef_architecture.sql (master_* FK constraints added when master_* is applied).
CREATE TABLE IF NOT EXISTS public.assembly_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  menu_item_id integer NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  master_recipe_id uuid,
  master_version_id uuid,
  version_no integer,
  target_prep_seconds integer,
  plating_media_url text,
  card jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assembly_cards_menu_item_key UNIQUE (menu_item_id)
);

CREATE INDEX IF NOT EXISTS assembly_cards_business_idx
  ON public.assembly_cards (business_id, updated_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'assembly_cards'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.assembly_cards;
    END IF;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.inventory_deductions (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  inventory_item_id integer NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('recipe', 'modifier')),
  qty_stock_net numeric NOT NULL,
  qty_stock_requested numeric,
  qty_base numeric(12, 3),
  base_unit text,
  bom_version integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_deductions_line_key UNIQUE (order_item_id, inventory_item_id, source)
);

ALTER TABLE public.inventory_deductions
  ADD COLUMN IF NOT EXISTS qty_stock_requested numeric;

CREATE INDEX IF NOT EXISTS inventory_deductions_order_idx
  ON public.inventory_deductions (order_id);

CREATE TABLE IF NOT EXISTS public.inventory_deduction_events (
  id bigserial PRIMARY KEY,
  business_id uuid,
  order_id uuid,
  order_item_id uuid,
  inventory_item_id integer,
  source text,
  delta_stock numeric NOT NULL,
  requested_delta_stock numeric,
  floored boolean NOT NULL DEFAULT false,
  reason text NOT NULL CHECK (reason IN ('new', 'edit', 'cancel', 'bom_unresolved', 'inventory_ref_invalid', 'floored')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.inventory_deduction_events
  ADD COLUMN IF NOT EXISTS requested_delta_stock numeric,
  ADD COLUMN IF NOT EXISTS floored boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_deduction_events_reason_check') THEN
    ALTER TABLE public.inventory_deduction_events DROP CONSTRAINT inventory_deduction_events_reason_check;
  END IF;
  ALTER TABLE public.inventory_deduction_events
    ADD CONSTRAINT inventory_deduction_events_reason_check
    CHECK (reason IN ('new', 'edit', 'cancel', 'bom_unresolved', 'inventory_ref_invalid', 'floored'));
END $$;

CREATE INDEX IF NOT EXISTS inventory_deduction_events_order_idx
  ON public.inventory_deduction_events (order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.inventory_deduction_errors (
  id bigserial PRIMARY KEY,
  business_id uuid,
  order_id uuid,
  order_item_id uuid,
  inventory_item_id integer,
  sqlstate text,
  message text,
  context text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_deduction_errors_order_idx
  ON public.inventory_deduction_errors (order_id, created_at DESC);



-- ---------------------------------------------------------------------------
-- 3. Unit normalization & conversion helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.chef_panel_normalize_unit(p_unit text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE lower(btrim(coalesce(p_unit, '')))
    WHEN 'g' THEN 'g'
    WHEN 'gr' THEN 'g'
    WHEN 'gram' THEN 'g'
    WHEN 'grams' THEN 'g'
    WHEN 'גרם' THEN 'g'
    WHEN 'ג׳' THEN 'g'
    WHEN 'kg' THEN 'g'
    WHEN 'ק"ג' THEN 'g'
    WHEN 'ק״ג' THEN 'g'
    WHEN 'קג' THEN 'g'
    WHEN 'ml' THEN 'ml'
    WHEN 'מ"ל' THEN 'ml'
    WHEN 'מ״ל' THEN 'ml'
    WHEN 'מל' THEN 'ml'
    WHEN 'l' THEN 'ml'
    WHEN 'liter' THEN 'ml'
    WHEN 'liters' THEN 'ml'
    WHEN 'ליטר' THEN 'ml'
    WHEN 'unit' THEN 'unit'
    WHEN 'units' THEN 'unit'
    WHEN 'pcs' THEN 'unit'
    WHEN 'יח' THEN 'unit'
    WHEN 'יח׳' THEN 'unit'
    WHEN 'יחידה' THEN 'unit'
    WHEN 'יחידות' THEN 'unit'
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.to_stock_units(
  p_qty_base numeric,
  p_base_unit text,
  p_inventory_item_id integer
) RETURNS numeric
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_inv RECORD;
  v_unit_norm text;
  v_unit_dim text;
  v_factor numeric;
BEGIN
  IF p_qty_base IS NULL OR p_qty_base < 0 OR p_base_unit NOT IN ('g', 'ml', 'unit') THEN
    RETURN NULL;
  END IF;

  SELECT id, unit, base_unit, bom_base_unit, base_per_stock_unit, weight_per_unit, units_per_kg
  INTO v_inv
  FROM public.inventory_items
  WHERE id = p_inventory_item_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_unit_norm := lower(btrim(coalesce(nullif(btrim(v_inv.unit), ''), v_inv.base_unit, '')));
  v_unit_dim := coalesce(
    v_inv.bom_base_unit,
    public.chef_panel_normalize_unit(v_inv.unit),
    public.chef_panel_normalize_unit(v_inv.base_unit)
  );

  -- 1. Explicit base_per_stock_unit override (packages, cartons, etc.)
  IF v_inv.base_per_stock_unit IS NOT NULL AND v_inv.base_per_stock_unit > 0 THEN
    IF v_inv.bom_base_unit IS NOT NULL THEN
      IF v_inv.bom_base_unit <> p_base_unit THEN
        RETURN NULL;
      END IF;
      RETURN round((p_qty_base / v_inv.base_per_stock_unit)::numeric, 4);
    END IF;
    -- Never cross-convert g <-> ml if the stock unit dimension is known
    IF v_unit_dim IN ('g', 'ml') AND v_unit_dim <> p_base_unit THEN
      RETURN NULL;
    END IF;
    RETURN round((p_qty_base / v_inv.base_per_stock_unit)::numeric, 4);
  END IF;

  -- 2. Direct unit inference
  v_factor := CASE
    WHEN v_unit_norm IN ('גרם', 'ג׳', 'g', 'gr', 'gram', 'grams') AND p_base_unit = 'g' THEN 1
    WHEN v_unit_norm IN ('ק"ג', 'ק״ג', 'קג', 'kg') AND p_base_unit = 'g' THEN 1000
    WHEN v_unit_norm IN ('מ"ל', 'מ״ל', 'מל', 'ml') AND p_base_unit = 'ml' THEN 1
    WHEN v_unit_norm IN ('ליטר', 'liter', 'liters', 'l') AND p_base_unit = 'ml' THEN 1000
    WHEN v_unit_norm IN ('יח׳', 'יח', 'יחידה', 'יחידות', 'unit', 'units', 'pcs') AND p_base_unit = 'unit' THEN 1
    ELSE NULL
  END;

  IF v_factor IS NOT NULL THEN
    RETURN round((p_qty_base / v_factor)::numeric, 4);
  END IF;

  -- Check base_unit column if unit column was non-standard (e.g. 'חבילה' with base_unit = 'גרם')
  IF nullif(btrim(v_inv.base_unit), '') IS NOT NULL AND lower(btrim(v_inv.base_unit)) <> v_unit_norm THEN
    v_unit_norm := lower(btrim(v_inv.base_unit));
    v_factor := CASE
      WHEN v_unit_norm IN ('גרם', 'ג׳', 'g', 'gr', 'gram', 'grams') AND p_base_unit = 'g' THEN 1
      WHEN v_unit_norm IN ('ק"ג', 'ק״ג', 'קג', 'kg') AND p_base_unit = 'g' THEN 1000
      WHEN v_unit_norm IN ('מ"ל', 'מ״ל', 'מל', 'ml') AND p_base_unit = 'ml' THEN 1
      WHEN v_unit_norm IN ('ליטר', 'liter', 'liters', 'l') AND p_base_unit = 'ml' THEN 1000
      WHEN v_unit_norm IN ('יח׳', 'יח', 'יחידה', 'יחידות', 'unit', 'units', 'pcs') AND p_base_unit = 'unit' THEN 1
      ELSE NULL
    END;
    IF v_factor IS NOT NULL THEN
      RETURN round((p_qty_base / v_factor)::numeric, 4);
    END IF;
  END IF;

  -- 3. Weight fallbacks (grams only — never ml)
  IF p_base_unit = 'g' THEN
    IF v_inv.weight_per_unit IS NOT NULL AND v_inv.weight_per_unit > 0 THEN
      RETURN round((p_qty_base / v_inv.weight_per_unit)::numeric, 4);
    END IF;
    IF v_inv.units_per_kg IS NOT NULL AND v_inv.units_per_kg > 0 THEN
      RETURN round((p_qty_base / (1000.0 / v_inv.units_per_kg))::numeric, 4);
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Authorization helpers (D1: admin/manager/owner only; no chef role)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.chef_panel_is_member(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_business_id IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.auth_user_id = auth.uid()
        AND e.is_super_admin IS TRUE
    )
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.auth_user_id = auth.uid()
        AND e.business_id = p_business_id
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_bom(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_business_id IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.auth_user_id = auth.uid()
        AND e.is_super_admin IS TRUE
    )
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.auth_user_id = auth.uid()
        AND e.business_id = p_business_id
        AND (
          e.is_admin IS TRUE
          OR public._is_manager_access_level(e.access_level)
        )
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_bom_with_elevation(
  p_business_id uuid,
  p_elevation_token text DEFAULT NULL,
  p_device_id text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_val jsonb;
BEGIN
  IF public.can_edit_bom(p_business_id) THEN
    RETURN true;
  END IF;

  IF p_elevation_token IS NOT NULL AND btrim(p_elevation_token) <> '' THEN
    v_val := public.validate_manager_elevation(p_elevation_token, coalesce(nullif(p_device_id, ''), 'unknown'));
    IF (v_val->>'valid') = 'true'
       AND (v_val->>'business_id')::uuid = p_business_id
       AND public._is_manager_access_level(v_val->>'access_level') THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Triggers on recipe_ingredients (business_id sync + qty_base -> quantity_used)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recipe_ingredients_bom_biu()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_rec_biz uuid;
  v_inv_unit text;
  v_stock numeric;
BEGIN
  SELECT r.business_id INTO v_rec_biz
  FROM public.recipes r
  WHERE r.id = NEW.recipe_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'recipe_not_found' USING ERRCODE = '23503';
  END IF;

  IF NEW.business_id IS NULL THEN
    NEW.business_id := v_rec_biz;
  ELSIF v_rec_biz IS NOT NULL AND NEW.business_id <> v_rec_biz THEN
    RAISE EXCEPTION 'recipe_ingredient_business_mismatch' USING ERRCODE = '23514';
  END IF;

  IF NEW.qty_base IS NOT NULL THEN
    IF NEW.base_unit IS NULL OR NEW.base_unit NOT IN ('g', 'ml', 'unit') THEN
      RAISE EXCEPTION 'invalid_base_unit' USING ERRCODE = '23514';
    END IF;

    v_stock := public.to_stock_units(NEW.qty_base, NEW.base_unit, NEW.inventory_item_id);
    IF v_stock IS NULL THEN
      RAISE EXCEPTION 'unresolved_stock_unit:%', NEW.inventory_item_id USING ERRCODE = 'P0001';
    END IF;

    SELECT coalesce(nullif(btrim(unit), ''), base_unit, NEW.base_unit)
    INTO v_inv_unit
    FROM public.inventory_items
    WHERE id = NEW.inventory_item_id;

    NEW.quantity_used := v_stock;
    NEW.unit_of_measure := coalesce(v_inv_unit, NEW.base_unit);
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recipe_ingredients_bom_biu ON public.recipe_ingredients;
CREATE TRIGGER trg_recipe_ingredients_bom_biu
  BEFORE INSERT OR UPDATE ON public.recipe_ingredients
  FOR EACH ROW
  EXECUTE FUNCTION public.recipe_ingredients_bom_biu();

-- ---------------------------------------------------------------------------
-- 6. RLS on recipes, recipe_ingredients, and all new tables (D4)
--    NOTE: Do NOT alter RLS on orders, order_items, menu_items, inventory_items.
-- ---------------------------------------------------------------------------

-- Capture pre-migration RLS state and legacy permissive policies before changing them (B1 + M5)
INSERT INTO public.chef_panel_migration_backup (kind, name, definition)
SELECT 'rls_state', c.relname, c.relrowsecurity::text
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('recipes', 'recipe_ingredients')
ON CONFLICT (kind, name) DO NOTHING;

DO $$
DECLARE
  v_pol RECORD;
  v_roles text;
  v_cmd text;
  v_def text;
BEGIN
  FOR v_pol IN
    SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('recipes', 'recipe_ingredients')
      AND policyname IN (
        'Allow All Authenticated Recipes',
        'Allow All Authenticated Ingredients',
        'recipe_ingredients_access'
      )
  LOOP
    v_roles := CASE
      WHEN v_pol.roles IS NULL OR array_length(v_pol.roles, 1) IS NULL OR 'public' = ANY(v_pol.roles)
        THEN 'PUBLIC'
      ELSE array_to_string(ARRAY(SELECT quote_ident(r) FROM unnest(v_pol.roles) AS r), ', ')
    END;
    v_cmd := CASE WHEN v_pol.cmd = 'ALL' THEN 'ALL' ELSE v_pol.cmd END;
    v_def := format(
      'CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s',
      v_pol.policyname,
      v_pol.schemaname,
      v_pol.tablename,
      CASE WHEN v_pol.permissive = 'RESTRICTIVE' THEN 'RESTRICTIVE' ELSE 'PERMISSIVE' END,
      v_cmd,
      v_roles
    );
    IF v_pol.qual IS NOT NULL THEN
      v_def := v_def || format(' USING (%s)', v_pol.qual);
    END IF;
    IF v_pol.with_check IS NOT NULL THEN
      v_def := v_def || format(' WITH CHECK (%s)', v_pol.with_check);
    END IF;
    v_def := v_def || ';';

    INSERT INTO public.chef_panel_migration_backup (kind, name, definition)
    VALUES ('policy', v_pol.tablename || '.' || v_pol.policyname, v_def)
    ON CONFLICT (kind, name) DO NOTHING;
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Allow All Authenticated Recipes" ON public.recipes;
DROP POLICY IF EXISTS "Allow All Authenticated Ingredients" ON public.recipe_ingredients;
DROP POLICY IF EXISTS recipe_ingredients_access ON public.recipe_ingredients;

ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dish_visuals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dish_visual_anchors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assembly_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_deductions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_deduction_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_deduction_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chef_panel_migration_backup ENABLE ROW LEVEL SECURITY;

-- recipes
DROP POLICY IF EXISTS chef_panel_recipes_select ON public.recipes;
CREATE POLICY chef_panel_recipes_select ON public.recipes
  FOR SELECT TO authenticated
  USING (public.chef_panel_is_member(business_id));

DROP POLICY IF EXISTS chef_panel_recipes_insert ON public.recipes;
CREATE POLICY chef_panel_recipes_insert ON public.recipes
  FOR INSERT TO authenticated
  WITH CHECK (public.can_edit_bom(business_id));

DROP POLICY IF EXISTS chef_panel_recipes_update ON public.recipes;
CREATE POLICY chef_panel_recipes_update ON public.recipes
  FOR UPDATE TO authenticated
  USING (public.can_edit_bom(business_id))
  WITH CHECK (public.can_edit_bom(business_id));

DROP POLICY IF EXISTS chef_panel_recipes_delete ON public.recipes;
CREATE POLICY chef_panel_recipes_delete ON public.recipes
  FOR DELETE TO authenticated
  USING (public.can_edit_bom(business_id));

-- recipe_ingredients (orphans with NULL business_id remain invisible)
DROP POLICY IF EXISTS chef_panel_ri_select ON public.recipe_ingredients;
CREATE POLICY chef_panel_ri_select ON public.recipe_ingredients
  FOR SELECT TO authenticated
  USING (public.chef_panel_is_member(business_id));

DROP POLICY IF EXISTS chef_panel_ri_insert ON public.recipe_ingredients;
CREATE POLICY chef_panel_ri_insert ON public.recipe_ingredients
  FOR INSERT TO authenticated
  WITH CHECK (public.can_edit_bom(business_id));

DROP POLICY IF EXISTS chef_panel_ri_update ON public.recipe_ingredients;
CREATE POLICY chef_panel_ri_update ON public.recipe_ingredients
  FOR UPDATE TO authenticated
  USING (public.can_edit_bom(business_id))
  WITH CHECK (public.can_edit_bom(business_id));

DROP POLICY IF EXISTS chef_panel_ri_delete ON public.recipe_ingredients;
CREATE POLICY chef_panel_ri_delete ON public.recipe_ingredients
  FOR DELETE TO authenticated
  USING (public.can_edit_bom(business_id));

-- recipe_steps
DROP POLICY IF EXISTS chef_panel_steps_select ON public.recipe_steps;
CREATE POLICY chef_panel_steps_select ON public.recipe_steps
  FOR SELECT TO authenticated
  USING (public.chef_panel_is_member(business_id));

DROP POLICY IF EXISTS chef_panel_steps_write ON public.recipe_steps;
CREATE POLICY chef_panel_steps_write ON public.recipe_steps
  FOR ALL TO authenticated
  USING (public.can_edit_bom(business_id))
  WITH CHECK (public.can_edit_bom(business_id));

-- dish_visuals
DROP POLICY IF EXISTS chef_panel_visuals_select ON public.dish_visuals;
CREATE POLICY chef_panel_visuals_select ON public.dish_visuals
  FOR SELECT TO authenticated
  USING (public.chef_panel_is_member(business_id));

DROP POLICY IF EXISTS chef_panel_visuals_write ON public.dish_visuals;
CREATE POLICY chef_panel_visuals_write ON public.dish_visuals
  FOR ALL TO authenticated
  USING (public.can_edit_bom(business_id))
  WITH CHECK (public.can_edit_bom(business_id));

-- dish_visual_anchors (scoped via parent dish_visuals)
DROP POLICY IF EXISTS chef_panel_anchors_select ON public.dish_visual_anchors;
CREATE POLICY chef_panel_anchors_select ON public.dish_visual_anchors
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.dish_visuals dv
      WHERE dv.id = dish_visual_anchors.visual_id
        AND public.chef_panel_is_member(dv.business_id)
    )
  );

DROP POLICY IF EXISTS chef_panel_anchors_write ON public.dish_visual_anchors;
CREATE POLICY chef_panel_anchors_write ON public.dish_visual_anchors
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.dish_visuals dv
      WHERE dv.id = dish_visual_anchors.visual_id
        AND public.can_edit_bom(dv.business_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.dish_visuals dv
      WHERE dv.id = dish_visual_anchors.visual_id
        AND public.can_edit_bom(dv.business_id)
    )
  );

-- assembly_cards
DROP POLICY IF EXISTS chef_panel_cards_select ON public.assembly_cards;
CREATE POLICY chef_panel_cards_select ON public.assembly_cards
  FOR SELECT TO authenticated
  USING (public.chef_panel_is_member(business_id));

DROP POLICY IF EXISTS chef_panel_cards_write ON public.assembly_cards;
CREATE POLICY chef_panel_cards_write ON public.assembly_cards
  FOR ALL TO authenticated
  USING (public.can_edit_bom(business_id))
  WITH CHECK (public.can_edit_bom(business_id));

-- inventory_deductions & inventory_deduction_events (read for members; written by SECURITY DEFINER deduction)
DROP POLICY IF EXISTS chef_panel_deductions_select ON public.inventory_deductions;
CREATE POLICY chef_panel_deductions_select ON public.inventory_deductions
  FOR SELECT TO authenticated
  USING (public.chef_panel_is_member(business_id));

DROP POLICY IF EXISTS chef_panel_deduction_events_select ON public.inventory_deduction_events;
CREATE POLICY chef_panel_deduction_events_select ON public.inventory_deduction_events
  FOR SELECT TO authenticated
  USING (public.chef_panel_is_member(business_id));

DROP POLICY IF EXISTS chef_panel_deduction_errors_select ON public.inventory_deduction_errors;
CREATE POLICY chef_panel_deduction_errors_select ON public.inventory_deduction_errors
  FOR SELECT TO authenticated
  USING (public.chef_panel_is_member(business_id));

-- Defensive guard (B1): fail migration if any unknown permissive qual=true policy remains on recipes or recipe_ingredients
DO $$
DECLARE
  v_rem RECORD;
BEGIN
  FOR v_rem IN
    SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('recipes', 'recipe_ingredients')
      AND policyname NOT LIKE 'chef_panel_%'
  LOOP
    RAISE NOTICE 'Non-chef_panel policy on public.%: % (permissive=%, roles=%, cmd=%, qual=%, with_check=%)',
      v_rem.tablename, v_rem.policyname, v_rem.permissive, v_rem.roles, v_rem.cmd, v_rem.qual, v_rem.with_check;

    IF v_rem.permissive = 'PERMISSIVE'
       AND (
         lower(btrim(coalesce(v_rem.qual, ''))) = 'true'
         OR lower(btrim(coalesce(v_rem.with_check, ''))) = 'true'
         OR (v_rem.qual IS NULL AND v_rem.with_check IS NULL)
       ) THEN
      RAISE EXCEPTION 'Unsafe permissive policy "%" on public.% would defeat tenant RLS',
        v_rem.policyname, v_rem.tablename;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Assembly card builder + Chef Panel RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rebuild_assembly_card(p_menu_item_id integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_menu RECORD;
  v_recipe RECORD;
  v_ingredients jsonb := '[]'::jsonb;
  v_steps jsonb := '[]'::jsonb;
  v_knolling jsonb := NULL;
  v_plated jsonb := NULL;
  v_visuals jsonb := '{}'::jsonb;
  v_complete boolean := true;
  v_target_seconds integer := NULL;
  v_plating_url text := NULL;
  v_card jsonb;
  v_bom_version integer := 1;
  v_yield_qty numeric := 1;
  v_yield_unit text := 'portion';
  v_yield_pct numeric := NULL;
BEGIN
  SELECT id, business_id, name, image_url
  INTO v_menu
  FROM public.menu_items
  WHERE id = p_menu_item_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'menu_item_not_found:%', p_menu_item_id USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_recipe
  FROM public.recipes
  WHERE menu_item_id = p_menu_item_id
    AND (business_id = v_menu.business_id OR business_id IS NULL)
  ORDER BY id DESC
  LIMIT 1;

  IF FOUND THEN
    v_bom_version := coalesce(v_recipe.bom_version, 1);
    v_yield_qty := coalesce(v_recipe.preparation_quantity, 1);
    v_yield_unit := coalesce(nullif(btrim(v_recipe.quantity_unit), ''), 'portion');
    v_yield_pct := v_recipe.yield_percent;

    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'recipe_ingredient_id', ri.id,
        'inventory_item_id', ri.inventory_item_id,
        'display_name_he', coalesce(nullif(btrim(ri.display_name_he), ''), ii.name),
        'canonical_name', coalesce(nullif(btrim(ri.display_name_he), ''), ii.name),
        'canonical_key', ri.inventory_item_id::text,
        'qty_base', ri.qty_base,
        'base_unit', ri.base_unit,
        'quantity_grams', coalesce(ri.qty_base, ri.quantity_used),
        'quantity_used', ri.quantity_used,
        'unit_of_measure', ri.unit_of_measure,
        'yield_percent', ri.yield_percent,
        'waste_percent', ri.waste_percent,
        'is_optional', ri.is_optional,
        'sort_order', ri.sort_order,
        'prep_note', ri.prep_note,
        'pan_image_url', ii.pan_image_url,
        'mapped', (ri.qty_base IS NULL OR public.to_stock_units(ri.qty_base, ri.base_unit, ri.inventory_item_id) IS NOT NULL),
        'reason', CASE
          WHEN ri.qty_base IS NOT NULL AND public.to_stock_units(ri.qty_base, ri.base_unit, ri.inventory_item_id) IS NULL
          THEN 'unresolved_stock_unit'
          ELSE NULL
        END
      ) ORDER BY ri.sort_order, ri.id
    ), '[]'::jsonb),
    coalesce(bool_and(ri.qty_base IS NULL OR public.to_stock_units(ri.qty_base, ri.base_unit, ri.inventory_item_id) IS NOT NULL), false)
    INTO v_ingredients, v_complete
    FROM public.recipe_ingredients ri
    JOIN public.inventory_items ii ON ii.id = ri.inventory_item_id
    WHERE ri.recipe_id = v_recipe.id;

    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'phase', rs.phase,
        'step_order', rs.step_order,
        'title', rs.title,
        'instruction', rs.instruction,
        'quantity_grams', rs.quantity_grams,
        'duration_seconds', rs.duration_seconds,
        'media_url', NULL
      ) ORDER BY CASE WHEN rs.phase = 'prep' THEN 0 ELSE 1 END, rs.step_order
    ), '[]'::jsonb),
    NULLIF(sum(coalesce(rs.duration_seconds, 0)), 0)
    INTO v_steps, v_target_seconds
    FROM public.recipe_steps rs
    WHERE rs.recipe_id = v_recipe.id;
  ELSE
    v_complete := false;
  END IF;

  -- Knolling visual + anchors
  SELECT jsonb_build_object(
    'id', dv.id,
    'image_url', dv.image_url,
    'width', dv.width,
    'height', dv.height,
    'layout', dv.layout,
    'grid_cols', dv.grid_cols,
    'grid_rows', dv.grid_rows,
    'surface', dv.surface,
    'anchors', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'recipe_ingredient_id', dva.recipe_ingredient_id,
          'instance_no', dva.instance_no,
          'show_label', dva.show_label,
          'x', dva.x,
          'y', dva.y,
          'label_side', dva.label_side,
          'placement', dva.placement,
          'hidden', dva.hidden
        ) ORDER BY dva.recipe_ingredient_id, dva.instance_no
      )
      FROM public.dish_visual_anchors dva
      WHERE dva.visual_id = dv.id
    ), '[]'::jsonb)
  )
  INTO v_knolling
  FROM public.dish_visuals dv
  WHERE dv.menu_item_id = p_menu_item_id
    AND dv.kind = 'knolling'
    AND dv.is_current = true
  LIMIT 1;

  -- Plated visual + anchors
  SELECT jsonb_build_object(
    'id', dv.id,
    'image_url', dv.image_url,
    'width', dv.width,
    'height', dv.height,
    'layout', dv.layout,
    'grid_cols', dv.grid_cols,
    'grid_rows', dv.grid_rows,
    'surface', dv.surface,
    'anchors', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'recipe_ingredient_id', dva.recipe_ingredient_id,
          'instance_no', dva.instance_no,
          'show_label', dva.show_label,
          'x', dva.x,
          'y', dva.y,
          'label_side', dva.label_side,
          'placement', dva.placement,
          'hidden', dva.hidden
        ) ORDER BY dva.recipe_ingredient_id, dva.instance_no
      )
      FROM public.dish_visual_anchors dva
      WHERE dva.visual_id = dv.id
    ), '[]'::jsonb)
  ),
  dv.image_url
  INTO v_plated, v_plating_url
  FROM public.dish_visuals dv
  WHERE dv.menu_item_id = p_menu_item_id
    AND dv.kind = 'plated'
    AND dv.is_current = true
  LIMIT 1;

  IF v_knolling IS NOT NULL THEN
    v_visuals := v_visuals || jsonb_build_object('knolling', v_knolling);
  END IF;
  IF v_plated IS NOT NULL THEN
    v_visuals := v_visuals || jsonb_build_object('plated', v_plated);
  END IF;

  v_card := jsonb_build_object(
    'recipe_name', v_menu.name,
    'version_no', v_bom_version,
    'bom_version', v_bom_version,
    'complete', v_complete,
    'yield_quantity', v_yield_qty,
    'yield_unit', v_yield_unit,
    'yield_percent', v_yield_pct,
    'allergen_tags', '[]'::jsonb,
    'target_prep_seconds', v_target_seconds,
    'plating_media_url', coalesce(v_plating_url, v_menu.image_url),
    'steps', v_steps,
    'ingredients', v_ingredients,
    'visuals', v_visuals
  );
  v_card := v_card - ARRAY['cost', 'unit_cost', 'cost_per_unit', 'price', 'supplier', 'supplier_id'];

  INSERT INTO public.assembly_cards (
    business_id, menu_item_id, master_recipe_id, master_version_id,
    version_no, target_prep_seconds, plating_media_url, card, updated_at
  ) VALUES (
    v_menu.business_id, p_menu_item_id, NULL, NULL,
    v_bom_version, v_target_seconds, coalesce(v_plating_url, v_menu.image_url), v_card, now()
  )
  ON CONFLICT (menu_item_id) DO UPDATE SET
    business_id = EXCLUDED.business_id,
    version_no = EXCLUDED.version_no,
    target_prep_seconds = EXCLUDED.target_prep_seconds,
    plating_media_url = EXCLUDED.plating_media_url,
    card = EXCLUDED.card,
    updated_at = now();

  RETURN v_card;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_dish_bom(
  p_business_id uuid,
  p_menu_item_id integer,
  p_payload jsonb,
  p_expected_bom_version integer DEFAULT NULL,
  p_elevation_token text DEFAULT NULL,
  p_device_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipe_id integer;
  v_bom_version integer;
  v_menu_biz uuid;
  v_ing jsonb;
  v_step jsonb;
  v_keep_ids integer[] := '{}';
  v_row_id integer;
  v_existing_id integer;
  v_inv_id integer;
  v_idx integer := 0;
  v_card jsonb;
BEGIN
  IF NOT public.can_edit_bom_with_elevation(p_business_id, p_elevation_token, p_device_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT business_id INTO v_menu_biz
  FROM public.menu_items
  WHERE id = p_menu_item_id;

  IF NOT FOUND OR v_menu_biz <> p_business_id THEN
    RAISE EXCEPTION 'menu_item_not_found' USING ERRCODE = 'P0002';
  END IF;

  -- Validate recipe yield_percent & every ingredient / step upfront before writing (H2)
  IF p_payload ? 'yield_percent' AND NULLIF(p_payload->>'yield_percent', '') IS NOT NULL THEN
    IF (p_payload->>'yield_percent')::numeric <= 0 OR (p_payload->>'yield_percent')::numeric > 100 THEN
      RAISE EXCEPTION 'invalid_recipe_yield_percent' USING ERRCODE = '22023';
    END IF;
  END IF;

  FOR v_ing IN SELECT * FROM jsonb_array_elements(coalesce(p_payload->'ingredients', '[]'::jsonb))
  LOOP
    v_inv_id := NULLIF(v_ing->>'inventory_item_id', '')::integer;
    IF v_inv_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.inventory_items ii
      WHERE ii.id = v_inv_id AND ii.business_id = p_business_id
    ) THEN
      RAISE EXCEPTION 'inventory_item_not_in_business:%', coalesce(v_inv_id::text, 'null') USING ERRCODE = '42501';
    END IF;

    IF coalesce(v_ing->>'base_unit', '') NOT IN ('g', 'ml', 'unit') THEN
      RAISE EXCEPTION 'invalid_base_unit:%', coalesce(v_ing->>'base_unit', 'null') USING ERRCODE = '22023';
    END IF;

    IF NULLIF(v_ing->>'qty_base', '') IS NULL OR (v_ing->>'qty_base')::numeric < 0 THEN
      RAISE EXCEPTION 'invalid_qty_base' USING ERRCODE = '22023';
    END IF;

    IF v_ing ? 'yield_percent' AND NULLIF(v_ing->>'yield_percent', '') IS NOT NULL THEN
      IF (v_ing->>'yield_percent')::numeric <= 0 OR (v_ing->>'yield_percent')::numeric > 100 THEN
        RAISE EXCEPTION 'invalid_yield_percent' USING ERRCODE = '22023';
      END IF;
    END IF;

    IF v_ing ? 'waste_percent' AND NULLIF(v_ing->>'waste_percent', '') IS NOT NULL THEN
      IF (v_ing->>'waste_percent')::numeric < 0 OR (v_ing->>'waste_percent')::numeric >= 100 THEN
        RAISE EXCEPTION 'invalid_waste_percent' USING ERRCODE = '22023';
      END IF;
    END IF;
  END LOOP;

  FOR v_step IN SELECT * FROM jsonb_array_elements(coalesce(p_payload->'steps', '[]'::jsonb))
  LOOP
    IF coalesce(nullif(v_step->>'phase', ''), 'prep') NOT IN ('prep', 'assembly') THEN
      RAISE EXCEPTION 'invalid_step_phase:%', coalesce(v_step->>'phase', '') USING ERRCODE = '22023';
    END IF;
  END LOOP;

  SELECT id, bom_version
  INTO v_recipe_id, v_bom_version
  FROM public.recipes
  WHERE menu_item_id = p_menu_item_id
    AND business_id = p_business_id
  ORDER BY id DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    IF p_expected_bom_version IS NOT NULL AND p_expected_bom_version <> 0 THEN
      RAISE EXCEPTION 'stale_bom' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.recipes (
      menu_item_id, business_id, preparation_quantity, quantity_unit,
      instructions, bom_version, yield_percent, visual_prompt_en, source, updated_at
    ) VALUES (
      p_menu_item_id,
      p_business_id,
      1,
      coalesce(nullif(btrim(p_payload->>'quantity_unit'), ''), 'portion'),
      p_payload->>'instructions',
      1,
      (p_payload->>'yield_percent')::numeric,
      p_payload->>'visual_prompt_en',
      coalesce(nullif(btrim(p_payload->>'source'), ''), 'manual'),
      now()
    )
    RETURNING id, bom_version INTO v_recipe_id, v_bom_version;
  ELSE
    IF p_expected_bom_version IS NOT NULL AND coalesce(v_bom_version, 1) <> p_expected_bom_version THEN
      RAISE EXCEPTION 'stale_bom' USING ERRCODE = 'P0001';
    END IF;
    v_bom_version := coalesce(v_bom_version, 1) + 1;
    UPDATE public.recipes
    SET
      instructions = COALESCE(p_payload->>'instructions', instructions),
      yield_percent = CASE WHEN p_payload ? 'yield_percent' THEN (p_payload->>'yield_percent')::numeric ELSE yield_percent END,
      visual_prompt_en = CASE WHEN p_payload ? 'visual_prompt_en' THEN p_payload->>'visual_prompt_en' ELSE visual_prompt_en END,
      source = coalesce(nullif(btrim(p_payload->>'source'), ''), source),
      bom_version = v_bom_version,
      updated_at = now()
    WHERE id = v_recipe_id;
  END IF;

  -- Delete obsolete lines first so (recipe_id, inventory_item_id) unique index never collides during replacements
  DELETE FROM public.recipe_ingredients ri
  WHERE ri.recipe_id = v_recipe_id
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(coalesce(p_payload->'ingredients', '[]'::jsonb)) elem
      WHERE (NULLIF(elem->>'id', '') ~ '^\d+$' AND (elem->>'id')::integer = ri.id)
         OR ((elem->>'inventory_item_id')::integer = ri.inventory_item_id)
    );

  -- Preserve existing recipe_ingredient IDs when possible so dish_visual_anchors stay attached.
  FOR v_ing IN SELECT * FROM jsonb_array_elements(coalesce(p_payload->'ingredients', '[]'::jsonb))
  LOOP
    v_inv_id := (v_ing->>'inventory_item_id')::integer;
    v_existing_id := NULL;

    IF NULLIF(v_ing->>'id', '') ~ '^\d+$' THEN
      SELECT id INTO v_existing_id
      FROM public.recipe_ingredients
      WHERE id = (v_ing->>'id')::integer
        AND recipe_id = v_recipe_id;
    END IF;

    IF v_existing_id IS NULL THEN
      SELECT id INTO v_existing_id
      FROM public.recipe_ingredients
      WHERE recipe_id = v_recipe_id
        AND inventory_item_id = v_inv_id;
    END IF;

    IF v_existing_id IS NOT NULL THEN
      UPDATE public.recipe_ingredients
      SET
        business_id = p_business_id,
        inventory_item_id = v_inv_id,
        qty_base = (v_ing->>'qty_base')::numeric,
        base_unit = v_ing->>'base_unit',
        yield_percent = (v_ing->>'yield_percent')::numeric,
        waste_percent = (v_ing->>'waste_percent')::numeric,
        is_optional = coalesce((v_ing->>'is_optional')::boolean, false),
        sort_order = coalesce((v_ing->>'sort_order')::integer, v_idx),
        display_name_he = nullif(btrim(v_ing->>'display_name_he'), ''),
        prep_note = nullif(btrim(v_ing->>'prep_note'), '')
      WHERE id = v_existing_id
      RETURNING id INTO v_row_id;
    ELSE
      INSERT INTO public.recipe_ingredients (
        recipe_id, business_id, inventory_item_id, quantity_used, unit_of_measure,
        qty_base, base_unit, yield_percent, waste_percent, is_optional,
        sort_order, display_name_he, prep_note
      ) VALUES (
        v_recipe_id,
        p_business_id,
        v_inv_id,
        0,
        coalesce(v_ing->>'base_unit', 'g'),
        (v_ing->>'qty_base')::numeric,
        v_ing->>'base_unit',
        (v_ing->>'yield_percent')::numeric,
        (v_ing->>'waste_percent')::numeric,
        coalesce((v_ing->>'is_optional')::boolean, false),
        coalesce((v_ing->>'sort_order')::integer, v_idx),
        nullif(btrim(v_ing->>'display_name_he'), ''),
        nullif(btrim(v_ing->>'prep_note'), '')
      )
      RETURNING id INTO v_row_id;
    END IF;

    v_keep_ids := array_append(v_keep_ids, v_row_id);
    v_idx := v_idx + 1;
  END LOOP;

  DELETE FROM public.recipe_ingredients
  WHERE recipe_id = v_recipe_id
    AND NOT (id = ANY(v_keep_ids));

  -- Replace recipe steps
  DELETE FROM public.recipe_steps WHERE recipe_id = v_recipe_id;
  v_idx := 1;
  FOR v_step IN SELECT * FROM jsonb_array_elements(coalesce(p_payload->'steps', '[]'::jsonb))
  LOOP
    INSERT INTO public.recipe_steps (
      business_id, recipe_id, phase, step_order, title, instruction, quantity_grams, duration_seconds
    ) VALUES (
      p_business_id,
      v_recipe_id,
      coalesce(nullif(v_step->>'phase', ''), 'prep'),
      coalesce((v_step->>'step_order')::integer, (v_step->>'order')::integer, v_idx),
      nullif(btrim(v_step->>'title'), ''),
      v_step->>'instruction',
      (v_step->>'quantity_grams')::numeric,
      (v_step->>'duration_seconds')::integer
    );
    v_idx := v_idx + 1;
  END LOOP;

  v_card := public.rebuild_assembly_card(p_menu_item_id);

  RETURN jsonb_build_object(
    'recipe_id', v_recipe_id,
    'bom_version', v_bom_version,
    'card', v_card
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_dish_visual(
  p_business_id uuid,
  p_menu_item_id integer,
  p_kind text,
  p_image_url text,
  p_meta jsonb DEFAULT '{}'::jsonb,
  p_anchors jsonb DEFAULT '[]'::jsonb,
  p_elevation_token text DEFAULT NULL,
  p_device_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_menu_biz uuid;
  v_latest_recipe_id integer;
  v_anchor_ri_id integer;
  v_visual_id uuid;
  v_anchor jsonb;
  v_card jsonb;
BEGIN
  IF NOT public.can_edit_bom_with_elevation(p_business_id, p_elevation_token, p_device_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT business_id INTO v_menu_biz
  FROM public.menu_items
  WHERE id = p_menu_item_id;

  IF NOT FOUND OR v_menu_biz <> p_business_id THEN
    RAISE EXCEPTION 'menu_item_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF p_kind NOT IN ('knolling', 'plated') THEN
    RAISE EXCEPTION 'invalid_visual_kind' USING ERRCODE = '22023';
  END IF;

  IF p_image_url IS NULL
     OR length(p_image_url) = 0
     OR length(p_image_url) > 8388608
     OR NOT (
       p_image_url ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=\s]+$'
       OR p_image_url ~ '^https://[^/\s]+/storage/v1/object/'
     ) THEN
    RAISE EXCEPTION 'invalid_image_url' USING ERRCODE = '22023';
  END IF;

  SELECT r.id INTO v_latest_recipe_id
  FROM public.recipes r
  WHERE r.menu_item_id = p_menu_item_id
    AND r.business_id = p_business_id
  ORDER BY r.id DESC
  LIMIT 1;

  FOR v_anchor IN SELECT * FROM jsonb_array_elements(coalesce(p_anchors, '[]'::jsonb))
  LOOP
    v_anchor_ri_id := NULLIF(v_anchor->>'recipe_ingredient_id', '')::integer;
    IF v_anchor_ri_id IS NULL OR v_latest_recipe_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.recipe_ingredients ri
      WHERE ri.id = v_anchor_ri_id
        AND ri.recipe_id = v_latest_recipe_id
        AND ri.business_id = p_business_id
    ) THEN
      RAISE EXCEPTION 'anchor_ingredient_not_in_recipe:%', coalesce(v_anchor_ri_id::text, 'null') USING ERRCODE = '42501';
    END IF;
  END LOOP;

  UPDATE public.dish_visuals
  SET is_current = false
  WHERE menu_item_id = p_menu_item_id
    AND business_id = p_business_id
    AND kind = p_kind
    AND is_current = true;

  INSERT INTO public.dish_visuals (
    business_id, menu_item_id, kind, image_url, width, height,
    prompt, seed, workflow_hash, layout, grid_cols, grid_rows, surface, is_current
  ) VALUES (
    p_business_id,
    p_menu_item_id,
    p_kind,
    p_image_url,
    (p_meta->>'width')::integer,
    (p_meta->>'height')::integer,
    p_meta->>'prompt',
    (p_meta->>'seed')::bigint,
    p_meta->>'workflow_hash',
    coalesce(nullif(p_meta->>'layout', ''), 'grid'),
    (p_meta->>'grid_cols')::integer,
    (p_meta->>'grid_rows')::integer,
    nullif(p_meta->>'surface', ''),
    true
  )
  RETURNING id INTO v_visual_id;

  FOR v_anchor IN SELECT * FROM jsonb_array_elements(coalesce(p_anchors, '[]'::jsonb))
  LOOP
    INSERT INTO public.dish_visual_anchors (
      visual_id, recipe_ingredient_id, instance_no, show_label, x, y, label_side, placement, hidden
    ) VALUES (
      v_visual_id,
      (v_anchor->>'recipe_ingredient_id')::integer,
      coalesce(NULLIF(v_anchor->>'instance_no', '')::smallint, 1),
      coalesce((v_anchor->>'show_label')::boolean, coalesce(NULLIF(v_anchor->>'instance_no', '')::smallint, 1) = 1),
      (v_anchor->>'x')::numeric,
      (v_anchor->>'y')::numeric,
      coalesce(nullif(v_anchor->>'label_side', ''), 'end'),
      coalesce(nullif(v_anchor->>'placement', ''), 'grid'),
      coalesce((v_anchor->>'hidden')::boolean, false)
    )
    ON CONFLICT (visual_id, recipe_ingredient_id, instance_no) DO UPDATE SET
      show_label = EXCLUDED.show_label,
      x = EXCLUDED.x,
      y = EXCLUDED.y,
      label_side = EXCLUDED.label_side,
      placement = EXCLUDED.placement,
      hidden = EXCLUDED.hidden,
      updated_at = now();
  END LOOP;

  v_card := public.rebuild_assembly_card(p_menu_item_id);

  RETURN jsonb_build_object(
    'visual_id', v_visual_id,
    'card', v_card
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_dish_anchors(
  p_visual_id uuid,
  p_anchors jsonb,
  p_elevation_token text DEFAULT NULL,
  p_device_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vis RECORD;
  v_latest_recipe_id integer;
  v_anchor_ri_id integer;
  v_anchor jsonb;
  v_card jsonb;
BEGIN
  SELECT id, business_id, menu_item_id
  INTO v_vis
  FROM public.dish_visuals
  WHERE id = p_visual_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'visual_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.can_edit_bom_with_elevation(v_vis.business_id, p_elevation_token, p_device_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT r.id INTO v_latest_recipe_id
  FROM public.recipes r
  WHERE r.menu_item_id = v_vis.menu_item_id
    AND r.business_id = v_vis.business_id
  ORDER BY r.id DESC
  LIMIT 1;

  FOR v_anchor IN SELECT * FROM jsonb_array_elements(coalesce(p_anchors, '[]'::jsonb))
  LOOP
    v_anchor_ri_id := NULLIF(v_anchor->>'recipe_ingredient_id', '')::integer;
    IF v_anchor_ri_id IS NULL OR v_latest_recipe_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.recipe_ingredients ri
      WHERE ri.id = v_anchor_ri_id
        AND ri.recipe_id = v_latest_recipe_id
        AND ri.business_id = v_vis.business_id
    ) THEN
      RAISE EXCEPTION 'anchor_ingredient_not_in_recipe:%', coalesce(v_anchor_ri_id::text, 'null') USING ERRCODE = '42501';
    END IF;
  END LOOP;

  DELETE FROM public.dish_visual_anchors WHERE visual_id = p_visual_id;

  FOR v_anchor IN SELECT * FROM jsonb_array_elements(coalesce(p_anchors, '[]'::jsonb))
  LOOP
    INSERT INTO public.dish_visual_anchors (
      visual_id, recipe_ingredient_id, instance_no, show_label, x, y, label_side, placement, hidden, updated_at
    ) VALUES (
      p_visual_id,
      (v_anchor->>'recipe_ingredient_id')::integer,
      coalesce(NULLIF(v_anchor->>'instance_no', '')::smallint, 1),
      coalesce((v_anchor->>'show_label')::boolean, coalesce(NULLIF(v_anchor->>'instance_no', '')::smallint, 1) = 1),
      (v_anchor->>'x')::numeric,
      (v_anchor->>'y')::numeric,
      coalesce(nullif(v_anchor->>'label_side', ''), 'end'),
      coalesce(nullif(v_anchor->>'placement', ''), 'manual'),
      coalesce((v_anchor->>'hidden')::boolean, false),
      now()
    )
    ON CONFLICT (visual_id, recipe_ingredient_id, instance_no) DO UPDATE SET
      show_label = EXCLUDED.show_label,
      x = EXCLUDED.x,
      y = EXCLUDED.y,
      label_side = EXCLUDED.label_side,
      placement = EXCLUDED.placement,
      hidden = EXCLUDED.hidden,
      updated_at = now();
  END LOOP;

  v_card := public.rebuild_assembly_card(v_vis.menu_item_id);

  RETURN jsonb_build_object('ok', true, 'card', v_card);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_inventory_unit_conversion(
  p_business_id uuid,
  p_inventory_item_id integer,
  p_bom_base_unit text,
  p_base_per_stock_unit numeric,
  p_elevation_token text DEFAULT NULL,
  p_device_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_edit_bom_with_elevation(p_business_id, p_elevation_token, p_device_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_bom_base_unit NOT IN ('g', 'ml', 'unit') OR p_base_per_stock_unit IS NULL OR p_base_per_stock_unit <= 0 THEN
    RAISE EXCEPTION 'invalid_conversion' USING ERRCODE = '22023';
  END IF;

  UPDATE public.inventory_items
  SET
    bom_base_unit = p_bom_base_unit,
    base_per_stock_unit = p_base_per_stock_unit,
    last_updated = now()
  WHERE id = p_inventory_item_id
    AND business_id = p_business_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'inventory_item_not_found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('ok', true, 'inventory_item_id', p_inventory_item_id);
END;
$$;

-- G1: Save per-ingredient GN pan photo (validated data URL or storage URL; business-scoped)
CREATE OR REPLACE FUNCTION public.save_inventory_pan_image(
  p_business_id uuid,
  p_inventory_item_id integer,
  p_image_url text,
  p_elevation_token text DEFAULT NULL,
  p_device_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_edit_bom_with_elevation(p_business_id, p_elevation_token, p_device_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_image_url IS NOT NULL AND length(btrim(p_image_url)) > 0 THEN
    IF length(p_image_url) > 8388608
       OR NOT (
         p_image_url ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=\s]+$'
         OR p_image_url ~ '^https://[^/\s]+/storage/v1/object/'
       ) THEN
      RAISE EXCEPTION 'invalid_image_url' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.inventory_items
  SET pan_image_url = NULLIF(btrim(coalesce(p_image_url, '')), ''),
      last_updated = now()
  WHERE id = p_inventory_item_id
    AND business_id = p_business_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'inventory_item_not_found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('ok', true, 'inventory_item_id', p_inventory_item_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_inventory_item_for_bom(
  p_business_id uuid,
  p_name text,
  p_category text,
  p_unit text,
  p_bom_base_unit text DEFAULT NULL,
  p_base_per_stock_unit numeric DEFAULT NULL,
  p_elevation_token text DEFAULT NULL,
  p_device_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.inventory_items%ROWTYPE;
BEGIN
  IF NOT public.can_edit_bom_with_elevation(p_business_id, p_elevation_token, p_device_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.inventory_items (
    business_id, name, category, unit, current_stock, bom_base_unit, base_per_stock_unit, last_updated
  ) VALUES (
    p_business_id,
    btrim(p_name),
    coalesce(nullif(btrim(p_category), ''), 'כללי'),
    coalesce(nullif(btrim(p_unit), ''), 'גרם'),
    0,
    p_bom_base_unit,
    p_base_per_stock_unit,
    now()
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

-- Exact contract and anon guard from 20261117120000_remote_chef_architecture.sql
CREATE OR REPLACE FUNCTION public.get_assembly_cards_for_sync(p_business_id uuid)
RETURNS SETOF public.assembly_cards
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NOT public.chef_panel_is_member(p_business_id) THEN
      RAISE EXCEPTION 'Not authorized to sync assembly_cards for business %', p_business_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.assembly_cards
  WHERE business_id = p_business_id;
END;
$$;

-- POS / Kiosk safe recipe reader (no cost columns; same anon guard as get_assembly_cards_for_sync)
CREATE OR REPLACE FUNCTION public.get_recipe_lines_for_menu_item(
  p_business_id uuid,
  p_menu_item_id integer
) RETURNS TABLE (
  inventory_item_id integer,
  qty_base numeric,
  base_unit text,
  quantity_used numeric,
  unit_of_measure text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipe_id integer;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NOT public.chef_panel_is_member(p_business_id) THEN
      RAISE EXCEPTION 'Not authorized to read recipes for business %', p_business_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT r.id INTO v_recipe_id
  FROM public.recipes r
  WHERE r.menu_item_id = p_menu_item_id
    AND r.business_id = p_business_id
  ORDER BY r.id DESC
  LIMIT 1;

  IF v_recipe_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT ri.inventory_item_id, ri.qty_base, ri.base_unit, ri.quantity_used, ri.unit_of_measure
  FROM public.recipe_ingredients ri
  WHERE ri.recipe_id = v_recipe_id
  ORDER BY ri.sort_order, ri.id;
END;
$$;

-- Legacy single-ingredient link reader (L2): matches legacy recipe_id = menu_item_id scoped by inventory_items.business_id (no costs)
CREATE OR REPLACE FUNCTION public.get_legacy_recipe_links(
  p_business_id uuid,
  p_menu_item_id integer
) RETURNS TABLE (
  inventory_item_id integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_business_id IS NULL OR p_menu_item_id IS NULL THEN
    RETURN;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    IF NOT public.chef_panel_is_member(p_business_id) THEN
      RAISE EXCEPTION 'Not authorized to read legacy recipe links for business %', p_business_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  SELECT DISTINCT ri.inventory_item_id
  FROM public.recipe_ingredients ri
  JOIN public.inventory_items ii ON ii.id = ri.inventory_item_id
  WHERE ri.recipe_id = p_menu_item_id
    AND ii.business_id = p_business_id
  ORDER BY ri.inventory_item_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Idempotent Delta Inventory Deduction v2 (D3 + B2 + B3 + M1 + M2)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.deduct_inventory_for_order_v2(
  p_order_id uuid,
  p_business_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_business_id uuid;
  v_order_cancelled boolean := false;
  v_oi RECORD;
  v_mod jsonb;
  v_inhibited integer[];
  v_inhibits_id integer;
  v_mod_inv_id integer;
  v_ing RECORD;
  v_recipe_id integer;
  v_bom_version integer;
  v_effective_base numeric;
  v_stock_qty numeric;
  v_rec RECORD;
  v_curr_stock numeric;
  v_desired numeric;
  v_prev_requested numeric;
  v_change numeric;
  v_return numeric;
  v_applied_delta numeric;
  v_new_ledger_net numeric;
  v_floored boolean;
  v_applied jsonb := '[]'::jsonb;
  v_unresolved jsonb := '[]'::jsonb;
  v_unchanged integer := 0;
  v_reason text;
BEGIN
  -- Serialize concurrent retries / offline replays / edits on the same order
  SELECT id, business_id, order_status
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('applied', '[]'::jsonb, 'unchanged_count', 0, 'unresolved', '[]'::jsonb);
  END IF;

  v_business_id := coalesce(p_business_id, v_order.business_id);
  v_order_cancelled := lower(coalesce(v_order.order_status, '')) IN ('cancelled', 'void', 'refunded');

  CREATE TEMP TABLE IF NOT EXISTS _tmp_desired_deductions (
    order_item_id uuid NOT NULL,
    inventory_item_id integer NOT NULL,
    source text NOT NULL,
    qty_stock numeric NOT NULL,
    qty_base numeric(12, 3),
    base_unit text,
    bom_version integer,
    PRIMARY KEY (order_item_id, inventory_item_id, source)
  ) ON COMMIT DROP;
  TRUNCATE _tmp_desired_deductions;

  -- Whole-order cancel/void leaves _tmp_desired_deductions empty so all lines reverse to 0 (B3)
  IF NOT v_order_cancelled THEN
    FOR v_oi IN
      SELECT oi.id, oi.menu_item_id, oi.quantity, oi.mods, oi.item_status
      FROM public.order_items oi
      WHERE oi.order_id = p_order_id
        AND (oi.business_id = v_business_id OR oi.business_id IS NULL)
    LOOP
      -- Cancelled lines contribute 0 desired stock (so delta reverses prior ledger deduction)
      IF v_oi.item_status = 'cancelled' OR coalesce(v_oi.quantity, 0) <= 0 THEN
        CONTINUE;
      END IF;

      v_inhibited := '{}';

      -- A. Modifiers
      IF v_oi.mods IS NOT NULL AND jsonb_typeof(v_oi.mods) = 'array' AND jsonb_array_length(v_oi.mods) > 0 THEN
        FOR v_mod IN SELECT * FROM jsonb_array_elements(v_oi.mods)
        LOOP
          IF jsonb_typeof(v_mod) <> 'object' THEN
            CONTINUE;
          END IF;

          IF NULLIF(v_mod->>'inhibits_ingredient_id', '') ~ '^\d+$' THEN
            v_inhibits_id := (v_mod->>'inhibits_ingredient_id')::integer;
            v_inhibited := array_append(v_inhibited, v_inhibits_id);
          END IF;

          IF NULLIF(v_mod->>'inventory_item_id', '') ~ '^\d+$' THEN
            v_mod_inv_id := (v_mod->>'inventory_item_id')::integer;

            -- B2: verify inventory_item exists and belongs to this business before inserting
            IF NOT EXISTS (
              SELECT 1 FROM public.inventory_items ii
              WHERE ii.id = v_mod_inv_id AND ii.business_id = v_business_id
            ) THEN
              INSERT INTO public.inventory_deduction_events (
                business_id, order_id, order_item_id, inventory_item_id, source, delta_stock, reason
              ) VALUES (
                v_business_id, p_order_id, v_oi.id, v_mod_inv_id, 'modifier', 0, 'inventory_ref_invalid'
              );
              v_unresolved := v_unresolved || jsonb_build_array(jsonb_build_object(
                'order_item_id', v_oi.id,
                'inventory_item_id', v_mod_inv_id,
                'source', 'modifier',
                'reason', 'inventory_ref_invalid'
              ));
              CONTINUE;
            END IF;

            v_stock_qty := round(coalesce(NULLIF(v_mod->>'quantity', '')::numeric, 1.0) * v_oi.quantity, 4);
            INSERT INTO _tmp_desired_deductions (
              order_item_id, inventory_item_id, source, qty_stock, qty_base, base_unit, bom_version
            ) VALUES (
              v_oi.id, v_mod_inv_id, 'modifier', v_stock_qty, NULL, NULL, NULL
            )
            ON CONFLICT (order_item_id, inventory_item_id, source) DO UPDATE SET
              qty_stock = _tmp_desired_deductions.qty_stock + EXCLUDED.qty_stock;
          END IF;
        END LOOP;
      END IF;

      -- B. Latest BOM recipe for this menu_item & business
      SELECT r.id, coalesce(r.bom_version, 1)
      INTO v_recipe_id, v_bom_version
      FROM public.recipes r
      WHERE r.menu_item_id = v_oi.menu_item_id
        AND r.business_id = v_business_id
      ORDER BY r.id DESC
      LIMIT 1;

      IF v_recipe_id IS NOT NULL THEN
        FOR v_ing IN
          SELECT ri.id AS ri_id, ri.inventory_item_id, ri.qty_base, ri.base_unit,
                 ri.quantity_used, ri.yield_percent, ri.waste_percent
          FROM public.recipe_ingredients ri
          WHERE ri.recipe_id = v_recipe_id
        LOOP
          IF v_ing.inventory_item_id = ANY(v_inhibited) THEN
            CONTINUE;
          END IF;

          -- B2: verify inventory_item exists and belongs to this business
          IF NOT EXISTS (
            SELECT 1 FROM public.inventory_items ii
            WHERE ii.id = v_ing.inventory_item_id AND ii.business_id = v_business_id
          ) THEN
            INSERT INTO public.inventory_deduction_events (
              business_id, order_id, order_item_id, inventory_item_id, source, delta_stock, reason
            ) VALUES (
              v_business_id, p_order_id, v_oi.id, v_ing.inventory_item_id, 'recipe', 0, 'inventory_ref_invalid'
            );
            v_unresolved := v_unresolved || jsonb_build_array(jsonb_build_object(
              'order_item_id', v_oi.id,
              'inventory_item_id', v_ing.inventory_item_id,
              'source', 'recipe',
              'reason', 'inventory_ref_invalid'
            ));
            CONTINUE;
          END IF;

          IF v_ing.qty_base IS NOT NULL AND v_ing.base_unit IS NOT NULL THEN
            v_effective_base := v_ing.qty_base
              / (coalesce(v_ing.yield_percent, 100.0) / 100.0)
              * (1.0 + coalesce(v_ing.waste_percent, 0.0) / 100.0);
            v_stock_qty := public.to_stock_units(v_effective_base, v_ing.base_unit, v_ing.inventory_item_id);

            IF v_stock_qty IS NULL THEN
              INSERT INTO public.inventory_deduction_events (
                business_id, order_id, order_item_id, inventory_item_id, source, delta_stock, reason
              ) VALUES (
                v_business_id, p_order_id, v_oi.id, v_ing.inventory_item_id, 'recipe', 0, 'bom_unresolved'
              );
              v_unresolved := v_unresolved || jsonb_build_array(jsonb_build_object(
                'order_item_id', v_oi.id,
                'inventory_item_id', v_ing.inventory_item_id,
                'base_unit', v_ing.base_unit,
                'qty_base', v_ing.qty_base
              ));
              CONTINUE;
            END IF;

            v_stock_qty := round(v_stock_qty * v_oi.quantity, 4);
          ELSE
            v_effective_base := NULL;
            v_stock_qty := round(coalesce(v_ing.quantity_used, 0) * v_oi.quantity, 4);
          END IF;

          INSERT INTO _tmp_desired_deductions (
            order_item_id, inventory_item_id, source, qty_stock, qty_base, base_unit, bom_version
          ) VALUES (
            v_oi.id, v_ing.inventory_item_id, 'recipe', v_stock_qty,
            CASE WHEN v_effective_base IS NOT NULL THEN round(v_effective_base * v_oi.quantity, 3) ELSE NULL END,
            v_ing.base_unit,
            v_bom_version
          )
          ON CONFLICT (order_item_id, inventory_item_id, source) DO UPDATE SET
            qty_stock = _tmp_desired_deductions.qty_stock + EXCLUDED.qty_stock;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- C. Apply deltas against ledger (M2: filter inventory_deductions by order_id via CTE before join;
  --    M1 + N1 + N4: detect changes vs qty_stock_requested so shortfalls are never retried on restock,
  --    returns never exceed qty_stock_net, and amounts are rounded cleanly to 4 decimals)
  FOR v_rec IN
    WITH order_ledger AS MATERIALIZED (
      SELECT id, order_item_id, inventory_item_id, source, qty_stock_net, qty_stock_requested
      FROM public.inventory_deductions
      WHERE order_id = p_order_id
    )
    SELECT
      coalesce(d.order_item_id, l.order_item_id) AS order_item_id,
      coalesce(d.inventory_item_id, l.inventory_item_id) AS inventory_item_id,
      coalesce(d.source, l.source) AS source,
      round(coalesce(d.qty_stock, 0), 4) AS desired_stock,
      round(coalesce(l.qty_stock_net, 0), 4) AS ledger_stock,
      l.qty_stock_requested AS ledger_requested_stock,
      (l.id IS NULL) AS is_new_ledger,
      d.qty_base,
      d.base_unit,
      d.bom_version
    FROM _tmp_desired_deductions d
    FULL OUTER JOIN order_ledger l
      ON l.order_item_id = d.order_item_id
     AND l.inventory_item_id = d.inventory_item_id
     AND l.source = d.source
    ORDER BY 2, 1, 3
  LOOP
    v_desired := round(v_rec.desired_stock, 4);
    v_prev_requested := CASE
      WHEN v_rec.is_new_ledger THEN 0
      ELSE round(coalesce(v_rec.ledger_requested_stock, v_rec.ledger_stock), 4)
    END;
    v_change := round(v_desired - v_prev_requested, 4);

    -- N1: If desired amount equals last requested amount, do nothing (never retry prior shortfall after restock)
    IF v_change = 0 THEN
      v_unchanged := v_unchanged + 1;
      CONTINUE;
    END IF;

    SELECT current_stock
    INTO v_curr_stock
    FROM public.inventory_items
    WHERE id = v_rec.inventory_item_id
      AND business_id = v_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.inventory_deduction_events (
        business_id, order_id, order_item_id, inventory_item_id, source, delta_stock, reason
      ) VALUES (
        v_business_id, p_order_id, v_rec.order_item_id, v_rec.inventory_item_id, v_rec.source, 0, 'inventory_ref_invalid'
      );
      CONTINUE;
    END IF;

    v_curr_stock := round(GREATEST(0, coalesce(v_curr_stock, 0)), 4);

    IF v_change > 0 THEN
      v_applied_delta := round(LEAST(v_change, v_curr_stock), 4);
      v_floored := (v_applied_delta < v_change);
      v_new_ledger_net := round(GREATEST(0, v_rec.ledger_stock + v_applied_delta), 4);
    ELSE
      -- Negative change (qty down / item cancel / whole-order cancel): return at most qty_stock_net
      v_return := round(LEAST(-v_change, GREATEST(0, v_rec.ledger_stock)), 4);
      v_applied_delta := -v_return;
      v_floored := false;
      v_new_ledger_net := round(GREATEST(0, v_rec.ledger_stock - v_return), 4);
    END IF;

    IF v_applied_delta <> 0 THEN
      UPDATE public.inventory_items
      SET current_stock = round(GREATEST(0, coalesce(current_stock, 0) - v_applied_delta), 4),
          last_updated = now()
      WHERE id = v_rec.inventory_item_id
        AND business_id = v_business_id;
    END IF;

    INSERT INTO public.inventory_deductions (
      business_id, order_id, order_item_id, inventory_item_id, source,
      qty_stock_net, qty_stock_requested, qty_base, base_unit, bom_version, updated_at
    ) VALUES (
      v_business_id, p_order_id, v_rec.order_item_id, v_rec.inventory_item_id, v_rec.source,
      v_new_ledger_net, v_desired, v_rec.qty_base, v_rec.base_unit, v_rec.bom_version, now()
    )
    ON CONFLICT (order_item_id, inventory_item_id, source) DO UPDATE SET
      qty_stock_net = EXCLUDED.qty_stock_net,
      qty_stock_requested = EXCLUDED.qty_stock_requested,
      qty_base = coalesce(EXCLUDED.qty_base, public.inventory_deductions.qty_base),
      base_unit = coalesce(EXCLUDED.base_unit, public.inventory_deductions.base_unit),
      bom_version = coalesce(EXCLUDED.bom_version, public.inventory_deductions.bom_version),
      updated_at = now();

    -- Only record audit event if stock changed, newly requested, or floored (or cancel adjusted ledger)
    IF v_applied_delta <> 0 OR v_floored OR v_rec.is_new_ledger OR v_desired = 0 THEN
      v_reason := CASE
        WHEN v_floored THEN 'floored'
        WHEN v_rec.is_new_ledger THEN 'new'
        WHEN v_desired = 0 THEN 'cancel'
        ELSE 'edit'
      END;

      INSERT INTO public.inventory_deduction_events (
        business_id, order_id, order_item_id, inventory_item_id, source,
        delta_stock, requested_delta_stock, floored, reason
      ) VALUES (
        v_business_id, p_order_id, v_rec.order_item_id, v_rec.inventory_item_id, v_rec.source,
        v_applied_delta, v_change, v_floored, v_reason
      );

      v_applied := v_applied || jsonb_build_array(jsonb_build_object(
        'order_item_id', v_rec.order_item_id,
        'inventory_item_id', v_rec.inventory_item_id,
        'source', v_rec.source,
        'delta_stock', v_applied_delta,
        'requested_delta_stock', v_change,
        'floored', v_floored,
        'reason', v_reason
      ));
    ELSE
      v_unchanged := v_unchanged + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'applied', v_applied,
    'unchanged_count', v_unchanged,
    'unresolved', v_unresolved
  );
END;
$$;

-- Legacy wrapper so any existing caller becomes idempotent and never fails callers on data errors (B2)
CREATE OR REPLACE FUNCTION public.deduct_inventory_for_order(
  p_order_id uuid,
  p_business_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    PERFORM public.deduct_inventory_for_order_v2(p_order_id, p_business_id);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.inventory_deduction_errors (
      business_id, order_id, sqlstate, message, context, created_at
    ) VALUES (
      p_business_id, p_order_id, SQLSTATE, SQLERRM, 'deduct_inventory_for_order', now()
    );
    RAISE WARNING 'deduct_inventory_for_order failed for order %: %', p_order_id, SQLERRM;
  END;
END;
$$;

-- Whole-order cancel & un-cancel trigger on public.orders (B3)
CREATE OR REPLACE FUNCTION public.orders_bom_status_deduct_au()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    PERFORM public.deduct_inventory_for_order_v2(NEW.id, NEW.business_id);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.inventory_deduction_errors (
      business_id, order_id, sqlstate, message, context, created_at
    ) VALUES (
      NEW.business_id, NEW.id, SQLSTATE, SQLERRM, 'trg_orders_bom_status_deduct', now()
    );
    RAISE WARNING 'orders_bom_status_deduct_au failed for order %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_bom_status_deduct ON public.orders;
CREATE TRIGGER trg_orders_bom_status_deduct
  AFTER UPDATE OF order_status ON public.orders
  FOR EACH ROW
  WHEN (
    NEW.order_status IS DISTINCT FROM OLD.order_status
    AND (
      lower(coalesce(NEW.order_status, '')) IN ('cancelled', 'void', 'refunded')
      OR lower(coalesce(OLD.order_status, '')) IN ('cancelled', 'void', 'refunded')
    )
  )
  EXECUTE FUNCTION public.orders_bom_status_deduct_au();

-- Line-item edit/cancel trigger outside submit_order_v3 (B3)
CREATE OR REPLACE FUNCTION public.order_items_bom_deduct_au()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    PERFORM public.deduct_inventory_for_order_v2(NEW.order_id, NEW.business_id);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.inventory_deduction_errors (
      business_id, order_id, order_item_id, sqlstate, message, context, created_at
    ) VALUES (
      NEW.business_id, NEW.order_id, NEW.id, SQLSTATE, SQLERRM, 'trg_order_items_bom_deduct', now()
    );
    RAISE WARNING 'order_items_bom_deduct_au failed for order %: %', NEW.order_id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_items_bom_deduct ON public.order_items;
CREATE TRIGGER trg_order_items_bom_deduct
  AFTER UPDATE OF item_status, quantity, mods ON public.order_items
  FOR EACH ROW
  WHEN (
    coalesce(current_setting('chef_panel.in_submit_order_v3', true), '') <> 'on'
    AND (
      (NEW.item_status IS DISTINCT FROM OLD.item_status AND (NEW.item_status = 'cancelled' OR OLD.item_status = 'cancelled'))
      OR NEW.quantity IS DISTINCT FROM OLD.quantity
      OR NEW.mods IS DISTINCT FROM OLD.mods
    )
  )
  EXECUTE FUNCTION public.order_items_bom_deduct_au();

-- Based verbatim on deployed submit_order_v3 on scarlet-zodiac (2026-11-29), adding:
--   1. p_metadata persisted on INSERT into orders (for external_ref dedupe)
--   2. PERFORM public.deduct_inventory_for_order_v2(v_order_id, v_business_id) wrapped in BEGIN..EXCEPTION (B2)
--      so deduction errors log cleanly and never roll back the POS order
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
SET search_path = public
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

    -- Suppress per-row order_items trigger while submit_order_v3 batches item updates (re-enabled before step 5)
    PERFORM set_config('chef_panel.in_submit_order_v3', 'on', true);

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
            payment_method, order_type, metadata
        )
        VALUES (
            v_business_id, p_customer_id, p_customer_name, p_customer_phone,
            v_order_status, p_is_paid, v_total_amount, p_discount_id, p_discount_amount,
            p_payment_method, COALESCE(p_order_type, 'dine_in'), p_metadata
        )
        RETURNING id, order_number INTO v_order_id, v_order_number;
    END IF;

    -- 3. Process Items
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

    PERFORM set_config('chef_panel.in_submit_order_v3', 'off', true);

    -- 5. Idempotent delta inventory deduction (B2: isolated inner savepoint never fails the POS order)
    BEGIN
        PERFORM public.deduct_inventory_for_order_v2(v_order_id, v_business_id);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.inventory_deduction_errors (
            business_id, order_id, sqlstate, message, context, created_at
        ) VALUES (
            v_business_id, v_order_id, SQLSTATE, SQLERRM, 'submit_order_v3', now()
        );
        RAISE WARNING 'deduct_inventory_for_order_v2 failed for order %: %', v_order_id, SQLERRM;
    END;

    -- Return full object
    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'total_amount', v_total_amount,
        'new_points_count', v_new_points_count
    );

EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('chef_panel.in_submit_order_v3', 'off', true);
    RETURN jsonb_build_object(
        'success', false,
        'error', SQLERRM,
        'hint', 'Failed in submit_order_v3'
    );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 9. Function privileges
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.save_dish_bom(uuid, integer, jsonb, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_dish_visual(uuid, integer, text, text, jsonb, jsonb, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_dish_anchors(uuid, jsonb, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_inventory_unit_conversion(uuid, integer, text, numeric, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_inventory_pan_image(uuid, integer, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_inventory_item_for_bom(uuid, text, text, text, text, numeric, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rebuild_assembly_card(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_assembly_cards_for_sync(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_recipe_lines_for_menu_item(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_legacy_recipe_links(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.deduct_inventory_for_order_v2(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.orders_bom_status_deduct_au() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_items_bom_deduct_au() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.save_dish_bom(uuid, integer, jsonb, integer, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_dish_visual(uuid, integer, text, text, jsonb, jsonb, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_dish_anchors(uuid, jsonb, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_inventory_unit_conversion(uuid, integer, text, numeric, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_inventory_pan_image(uuid, integer, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_inventory_item_for_bom(uuid, text, text, text, text, numeric, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rebuild_assembly_card(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_assembly_cards_for_sync(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_recipe_lines_for_menu_item(uuid, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_legacy_recipe_links(uuid, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.deduct_inventory_for_order_v2(uuid, uuid) TO service_role;
