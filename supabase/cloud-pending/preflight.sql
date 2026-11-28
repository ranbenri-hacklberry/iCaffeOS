-- Read-only preflight for the cloud translation + SKU/VAT migration.
-- Run against gxzsxvbercpkgxraiaex BEFORE apply, and save the output next to
-- the restore-point dump. No writes.
--
-- Usage (credentials via env / ~/.pgpass — never paste or echo them):
--   psql "$CLOUD_DSN" -v ON_ERROR_STOP=1 -f preflight.sql > preflight-$(date +%Y%m%d-%H%M%S).out 2>&1

-- 1. Which of the six columns already exist? (types, nullability, defaults)
SELECT table_schema, table_name, column_name, data_type,
       numeric_precision, numeric_scale, is_nullable, column_default
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND (
         (table_name = 'item_category' AND column_name IN ('name_en', 'name_ar'))
      OR (table_name = 'menu_items'    AND column_name IN ('name_ar', 'english_name', 'sku', 'vat_rate'))
       )
 ORDER BY table_name, column_name;

-- 2. Table row counts (for dump verification).
SELECT 'item_category' AS table_name, count(*) AS n FROM public.item_category
UNION ALL
SELECT 'menu_items', count(*) FROM public.menu_items;

-- 3. Postgres version (ADD COLUMN nullable without a default is metadata-only on PG 11+).
SELECT version();

-- 4. Does vat_rate already exist? (always safe — no direct column reference)
SELECT EXISTS (
  SELECT 1 FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'menu_items' AND column_name = 'vat_rate'
) AS vat_rate_exists;

-- 4b. Value range via dynamic SQL so a missing column does not abort preflight.
--     VALIDATE of menu_items_vat_rate_range will fail (and roll back the apply
--     transaction) if out_of_range > 0. Results appear as a NOTICE (also on stderr).
DO $$
DECLARE
  n bigint; nn bigint; mn numeric; mx numeric; oor bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'menu_items' AND column_name = 'vat_rate'
  ) THEN
    RAISE NOTICE 'vat_rate: column absent — VALIDATE will see all-NULL after ADD COLUMN and succeed';
    RETURN;
  END IF;
  EXECUTE $q$
    SELECT count(*), count(vat_rate), min(vat_rate), max(vat_rate),
           count(*) FILTER (WHERE vat_rate IS NOT NULL AND (vat_rate < 0 OR vat_rate > 100))
      FROM public.menu_items
  $q$ INTO n, nn, mn, mx, oor;
  RAISE NOTICE 'vat_rate: rows=% nonnull=% min=% max=% out_of_range=%', n, nn, mn, mx, oor;
END $$;

-- 5. Does the vat_rate check already exist? (name, definition, already validated?)
SELECT conname, pg_get_constraintdef(oid) AS def, convalidated
  FROM pg_constraint
 WHERE conrelid = 'public.menu_items'::regclass
   AND conname = 'menu_items_vat_rate_range';

-- 6. Does the SKU index already exist? (name + definition)
SELECT indexname, indexdef
  FROM pg_indexes
 WHERE schemaname = 'public'
   AND tablename = 'menu_items'
   AND indexname = 'menu_items_business_sku_idx';
