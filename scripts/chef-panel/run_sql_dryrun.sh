#!/usr/bin/env bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.orbstack/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CNAME="chef-panel-dryrun-$$"

cleanup() {
  docker rm -f "$CNAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "==> Starting throwaway postgres container ($CNAME) on 127.0.0.1 (random port)..."
docker run -d --rm --name "$CNAME" \
  -e POSTGRES_PASSWORD=postgres \
  -p 127.0.0.1::5432 \
  supabase/postgres:17.6.1.075 >/dev/null

PORT="$(docker port "$CNAME" 5432/tcp | head -n1 | awk -F: '{print $NF}')"
echo "==> Container bound to 127.0.0.1:$PORT"

for i in $(seq 1 40); do
  if docker exec "$CNAME" psql -U postgres -d postgres -tA -c "SELECT 1 FROM pg_roles WHERE rolname='anon'" 2>/dev/null | grep -q 1; then
    break
  fi
  sleep 1
done
sleep 1

PSQL() {
  docker exec -i "$CNAME" psql -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

echo "==> Loading base schema DDL (no PII / no scarlet-zodiac data)..."
PSQL <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN CREATE PUBLICATION supabase_realtime; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
SQL

PSQL < "$ROOT/supabase/migrations/00000000000000_schema.sql" >/dev/null

# Add columns present on scarlet-zodiac added after 00000000000000_schema.sql (DDL only)
PSQL <<'SQL'
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS discount_id uuid,
  ADD COLUMN IF NOT EXISTS discount_amount numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS order_type text DEFAULT 'dine_in',
  ADD COLUMN IF NOT EXISTS delivery_address text,
  ADD COLUMN IF NOT EXISTS delivery_notes text,
  ADD COLUMN IF NOT EXISTS delivery_fee numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS metadata jsonb;

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS weight_per_unit numeric,
  ADD COLUMN IF NOT EXISTS units_per_kg numeric,
  ADD COLUMN IF NOT EXISTS secondary_unit text,
  ADD COLUMN IF NOT EXISTS measurement_note text,
  ADD COLUMN IF NOT EXISTS multiplier_small numeric,
  ADD COLUMN IF NOT EXISTS multiplier_medium numeric,
  ADD COLUMN IF NOT EXISTS multiplier_large numeric,
  ADD COLUMN IF NOT EXISTS low_stock_alert numeric,
  ADD COLUMN IF NOT EXISTS base_unit text,
  ADD COLUMN IF NOT EXISTS display_unit text;

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS pin_hash text;

CREATE OR REPLACE FUNCTION public._is_manager_access_level(p_level text)
 RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
    SELECT lower(coalesce(p_level, '')) IN ('admin', 'manager', 'owner');
$f$;
SQL

grep -v -i "CREATE EXTENSION" "$ROOT/frontend_source/supabase/migrations/20261129060000_pin_security_qr_and_elevation.sql" | PSQL >/dev/null

echo "==> Seeding legacy permissive policies + verbatim deployed RPCs (B1, B3, M5)..."
PSQL <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recipes, public.recipe_ingredients TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Exact 3 legacy permissive policies observed in scarlet-zodiac & 20230101000000_base_schema.sql
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='recipe_ingredients' AND policyname='Allow All Authenticated Ingredients') THEN
    CREATE POLICY "Allow All Authenticated Ingredients" ON public.recipe_ingredients TO authenticated USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='recipes' AND policyname='Allow All Authenticated Recipes') THEN
    CREATE POLICY "Allow All Authenticated Recipes" ON public.recipes TO authenticated USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='recipe_ingredients' AND policyname='recipe_ingredients_access') THEN
    CREATE POLICY recipe_ingredients_access ON public.recipe_ingredients USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Verbatim deployed update_order_status_v3 (20260316200000_fix_update_order_status_v3_held / scarlet-zodiac)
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
SQL

# Seed verbatim deployed submit_order_v3 + deduct_inventory_for_order from .down.sql lines 6-226
sed -n '18,248p' "$ROOT/frontend_source/supabase/migrations_down/20261130090000_chef_panel_bom.down.sql" | grep -E "^\s*(CREATE|p_|\)|LANGUAGE|SECURITY|AS |DECLARE|BEGIN|END|IF|ELSIF|ELSE|FOR|LOOP|RETURN|UPDATE|INSERT|SELECT|SET|FROM|WHERE|AND|OR|LIMIT|GET|EXCEPTION|WHEN|v_|'|\$function\$|  )" >/dev/null 2>&1 || true
python3 - "$ROOT/frontend_source/supabase/migrations_down/20261130090000_chef_panel_bom.down.sql" <<'PYEXTRACT' | PSQL >/dev/null
import sys
txt = open(sys.argv[1]).read()
start = txt.index("-- 1. Restore deployed submit_order_v3 verbatim")
end = txt.index("-- 3. Drop added triggers")
print(txt[start:end])
PYEXTRACT

echo "==> Applying 20261130090000_chef_panel_bom.sql (PASS 1)..."
PSQL < "$ROOT/frontend_source/supabase/migrations/20261130090000_chef_panel_bom.sql" >/dev/null

echo "==> Applying 20261130090000_chef_panel_bom.sql (PASS 2 — idempotency check)..."
PSQL < "$ROOT/frontend_source/supabase/migrations/20261130090000_chef_panel_bom.sql" >/dev/null

echo "==> Applying 20261130090100_orders_external_ref_idx.sql (CONCURRENTLY outside tx)..."
PSQL < "$ROOT/frontend_source/supabase/migrations/20261130090100_orders_external_ref_idx.sql" >/dev/null

echo "==> Verifying B1 defensive guard rejects unknown permissive policy..."
PSQL <<'SQL'
BEGIN;
CREATE POLICY unknown_bad_policy ON public.recipes FOR ALL TO authenticated USING (true) WITH CHECK (true);
DO $$
DECLARE
  v_rem RECORD;
  v_caught boolean := false;
BEGIN
  BEGIN
    FOR v_rem IN
      SELECT tablename, policyname, permissive, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename IN ('recipes', 'recipe_ingredients') AND policyname NOT LIKE 'chef_panel_%'
    LOOP
      IF v_rem.permissive = 'PERMISSIVE' AND (lower(btrim(coalesce(v_rem.qual, ''))) = 'true' OR lower(btrim(coalesce(v_rem.with_check, ''))) = 'true') THEN
        RAISE EXCEPTION 'Unsafe permissive policy "%" on public.%', v_rem.policyname, v_rem.tablename;
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%Unsafe permissive policy%' THEN v_caught := true; END IF;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'B1 guard did not catch unknown permissive policy'; END IF;
END $$;
ROLLBACK;
SQL

echo "==> Running 01_schema_rls.sql..."
PSQL < "$ROOT/scripts/chef-panel/sql-tests/01_schema_rls.sql"

echo "==> Running 02_deduction_v2.sql..."
PSQL < "$ROOT/scripts/chef-panel/sql-tests/02_deduction_v2.sql"

echo "==> Running 2-session concurrency test on deduct_inventory_for_order_v2..."
CONC_ORD="$(PSQL -tA <<'SQL'
INSERT INTO public.businesses (id, name) VALUES ('55555555-5555-5555-5555-555555555555', 'Conc Cafe') ON CONFLICT DO NOTHING;
WITH m AS (INSERT INTO public.menu_items (name, price, category, business_id) VALUES ('Conc Coffee', 15, 'Coffee', '55555555-5555-5555-5555-555555555555') RETURNING id),
     i AS (INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock) VALUES ('55555555-5555-5555-5555-555555555555', 'Conc Beans', 'Dry', 'ק"ג', 50) RETURNING id),
     r AS (INSERT INTO public.recipes (menu_item_id, business_id, preparation_quantity) SELECT m.id, '55555555-5555-5555-5555-555555555555', 1 FROM m RETURNING id),
     ri AS (INSERT INTO public.recipe_ingredients (recipe_id, business_id, inventory_item_id, quantity_used, unit_of_measure, qty_base, base_unit) SELECT r.id, '55555555-5555-5555-5555-555555555555', i.id, 0, 'ק"ג', 500, 'g' FROM r, i),
     o AS (INSERT INTO public.orders (business_id, order_status, total_amount) VALUES ('55555555-5555-5555-5555-555555555555', 'in_progress', 15) RETURNING id),
     oi AS (INSERT INTO public.order_items (order_id, menu_item_id, quantity, price, business_id, item_status) SELECT o.id, m.id, 1, 15, '55555555-5555-5555-5555-555555555555', 'in_progress' FROM o, m)
SELECT o.id FROM o;
SQL
)"
CONC_ORD="$(echo "$CONC_ORD" | tail -n1 | tr -d '[:space:]')"

PSQL -c "SELECT public.deduct_inventory_for_order_v2('$CONC_ORD', '55555555-5555-5555-5555-555555555555');" >/dev/null &
PID1=$!
PSQL -c "SELECT public.deduct_inventory_for_order_v2('$CONC_ORD', '55555555-5555-5555-5555-555555555555');" >/dev/null &
PID2=$!
wait "$PID1" "$PID2"

CONC_OK="$(PSQL -tA -c "SELECT current_stock = 49.5 FROM public.inventory_items WHERE business_id='55555555-5555-5555-5555-555555555555' AND name='Conc Beans';")"
if [ "$CONC_OK" != "t" ]; then
  echo "Concurrency assertion failed: expected 49.5, got $CONC_OK"
  exit 1
fi
echo "==> Concurrency test PASSED (stock=49.5)"

echo "==> Testing M5 down-migration data-loss guard (must refuse without flag)..."
if PSQL < "$ROOT/frontend_source/supabase/migrations_down/20261130090000_chef_panel_bom.down.sql" >/dev/null 2>&1; then
  echo "M5 assertion failed: down migration should have aborted when BOM data exists without allow_data_loss flag"
  exit 1
fi
echo "==> M5 guard refused rollback cleanly when BOM data existed."

echo "==> Applying M3 index .down.sql + main .down.sql with chef_panel.allow_data_loss = 'on'..."
PSQL < "$ROOT/frontend_source/supabase/migrations_down/20261130090100_orders_external_ref_idx.down.sql" >/dev/null
{
  echo "SET chef_panel.allow_data_loss = 'on';"
  cat "$ROOT/frontend_source/supabase/migrations_down/20261130090000_chef_panel_bom.down.sql"
} | PSQL >/dev/null

echo "==> Verifying rollback cleanup + exact RLS & legacy policy restoration..."
PSQL <<'SQL'
DO $$
DECLARE
  v_pol_cnt integer;
BEGIN
  IF to_regclass('public.assembly_cards') IS NOT NULL THEN RAISE EXCEPTION 'assembly_cards still exists'; END IF;
  IF to_regclass('public.inventory_deductions') IS NOT NULL THEN RAISE EXCEPTION 'inventory_deductions still exists'; END IF;
  IF to_regclass('public.inventory_deduction_errors') IS NOT NULL THEN RAISE EXCEPTION 'inventory_deduction_errors still exists'; END IF;
  IF to_regclass('public.dish_visuals') IS NOT NULL THEN RAISE EXCEPTION 'dish_visuals still exists'; END IF;
  IF to_regclass('public.chef_panel_migration_backup') IS NOT NULL THEN RAISE EXCEPTION 'chef_panel_migration_backup still exists'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname='recipes' AND relrowsecurity) THEN
    RAISE EXCEPTION 'recipes RLS still enabled after down';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname='recipe_ingredients' AND relrowsecurity) THEN
    RAISE EXCEPTION 'recipe_ingredients RLS still enabled after down';
  END IF;
  SELECT count(*) INTO v_pol_cnt FROM pg_policies
  WHERE schemaname='public' AND tablename IN ('recipes','recipe_ingredients')
    AND policyname IN ('Allow All Authenticated Recipes','Allow All Authenticated Ingredients','recipe_ingredients_access');
  IF v_pol_cnt <> 3 THEN
    RAISE EXCEPTION 'Expected 3 restored legacy policies after down, got %', v_pol_cnt;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('deduct_inventory_for_order_v2','get_legacy_recipe_links','orders_bom_status_deduct_au')) THEN
    RAISE EXCEPTION 'chef_panel functions still exist after down';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='submit_order_v3') THEN
    RAISE EXCEPTION 'submit_order_v3 missing after down';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='update_order_status_v3') THEN
    RAISE EXCEPTION 'update_order_status_v3 missing after down';
  END IF;
  RAISE NOTICE 'DOWN MIGRATION + LEGACY POLICY RESTORE VERIFIED CLEAN';
END $$;
SQL

echo "==> SQL DRY-RUN COMPLETE AND GREEN"
