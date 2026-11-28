-- Read-only preflight for the cloud translation migration.
-- Run against gxzsxvbercpkgxraiaex BEFORE apply, and save the output next to
-- the restore-point dump. No writes.
--
-- Usage (credentials via env / ~/.pgpass — never paste or echo them):
--   psql "$CLOUD_DSN" -v ON_ERROR_STOP=1 -f preflight.sql > preflight-$(date +%Y%m%d-%H%M%S).out

-- 1. Which of the four columns already exist?
SELECT table_schema, table_name, column_name, data_type, is_nullable, column_default
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND (
         (table_name = 'item_category' AND column_name IN ('name_en', 'name_ar'))
      OR (table_name = 'menu_items'    AND column_name IN ('name_ar', 'english_name'))
       )
 ORDER BY table_name, column_name;

-- 2. Table row counts (for dump verification).
SELECT 'item_category' AS table_name, count(*) AS n FROM public.item_category
UNION ALL
SELECT 'menu_items', count(*) FROM public.menu_items;

-- 3. Postgres version (ADD COLUMN nullable without a default is metadata-only on PG 11+).
SELECT version();
