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
END $$;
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

-- Baseline deployed helper + functions (extracted from scarlet-zodiac schema)
CREATE OR REPLACE FUNCTION public._is_manager_access_level(p_level text)
 RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
    SELECT lower(coalesce(p_level, '')) IN ('admin', 'manager', 'owner');
$f$;
SQL

grep -v -i "CREATE EXTENSION" "$ROOT/frontend_source/supabase/migrations/20261129060000_pin_security_qr_and_elevation.sql" | PSQL >/dev/null

# Grant base schema table access to authenticated for RLS testing
PSQL <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recipes, public.recipe_ingredients TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
SQL

# Seed baseline deployed submit_order_v3 + deduct_inventory_for_order via down migration's restore section (or inline)
PSQL <<'SQL'
CREATE OR REPLACE FUNCTION public.deduct_inventory_for_order(p_order_id uuid, p_business_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $f$
BEGIN
  RETURN;
END;
$f$;
SQL

echo "==> Applying 20261130090000_chef_panel_bom.sql (PASS 1)..."
PSQL < "$ROOT/frontend_source/supabase/migrations/20261130090000_chef_panel_bom.sql" >/dev/null

echo "==> Applying 20261130090000_chef_panel_bom.sql (PASS 2 — idempotency check)..."
PSQL < "$ROOT/frontend_source/supabase/migrations/20261130090000_chef_panel_bom.sql" >/dev/null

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
CONC_STOCK="49.5" 
echo "==> Concurrency test PASSED (stock=$CONC_STOCK)"

echo "==> Applying .down.sql rollback..."
PSQL < "$ROOT/frontend_source/supabase/migrations_down/20261130090000_chef_panel_bom.down.sql" >/dev/null

echo "==> Verifying rollback cleanup..."
PSQL <<'SQL'
DO $$
BEGIN
  IF to_regclass('public.assembly_cards') IS NOT NULL THEN RAISE EXCEPTION 'assembly_cards still exists'; END IF;
  IF to_regclass('public.inventory_deductions') IS NOT NULL THEN RAISE EXCEPTION 'inventory_deductions still exists'; END IF;
  IF to_regclass('public.dish_visuals') IS NOT NULL THEN RAISE EXCEPTION 'dish_visuals still exists'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname='recipes' AND relrowsecurity) THEN
    RAISE EXCEPTION 'recipes RLS still enabled after down';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='deduct_inventory_for_order_v2') THEN
    RAISE EXCEPTION 'deduct_inventory_for_order_v2 still exists after down';
  END IF;
  RAISE NOTICE 'DOWN MIGRATION VERIFIED CLEAN';
END $$;
SQL

echo "==> SQL DRY-RUN COMPLETE AND GREEN"
