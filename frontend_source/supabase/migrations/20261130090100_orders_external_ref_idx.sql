-- UNAPPLIED — needs Ran's approval + backup.
-- IMPORTANT: CREATE INDEX CONCURRENTLY CANNOT run inside a transaction block (BEGIN / COMMIT).
-- Run this file as a standalone statement outside the main transactional migration.
-- Rollback: frontend_source/supabase/migrations_down/20261130090100_orders_external_ref_idx.down.sql

-- Pre-apply duplicate check query (must return 0 rows before creating the unique index):
-- SELECT business_id, metadata->>'external_ref' AS external_ref, count(*)
-- FROM public.orders
-- WHERE metadata ? 'external_ref'
-- GROUP BY 1, 2
-- HAVING count(*) > 1;

DO $$
DECLARE
  v_dups text;
BEGIN
  SELECT string_agg(format('(business_id=%s, external_ref=%s, count=%s)', business_id, ext_ref, cnt), ', ')
  INTO v_dups
  FROM (
    SELECT business_id, metadata->>'external_ref' AS ext_ref, count(*) AS cnt
    FROM public.orders
    WHERE metadata ? 'external_ref'
    GROUP BY 1, 2
    HAVING count(*) > 1
  ) s;

  IF v_dups IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate (business_id, metadata->>''external_ref'') rows prevent unique index creation: %', v_dups;
  END IF;
END $$;

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS orders_external_ref_uidx
  ON public.orders (business_id, (metadata->>'external_ref'))
  WHERE metadata ? 'external_ref';
