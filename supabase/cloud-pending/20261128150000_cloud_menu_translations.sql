-- Cloud-pending: menu translations + SKU/VAT for the kiosk / menu editor / menu import.
-- Target project: gxzsxvbercpkgxraiaex
-- STATUS: NOT APPLIED. Local commit only. Do not run against the cloud project
-- until Ran approves, a restore point has been taken, and preflight.sql has been saved.
--
-- ADDITIVE ONLY, mirrors local scarlet-zodiac exactly (checked 2026-11-28):
--   item_category.name_en      nullable text, no default
--   item_category.name_ar      nullable text, no default
--   menu_items.name_ar         nullable text, no default
--   menu_items.english_name    nullable text, no default
--                              (local also has a long-standing default ''::text on this
--                               column; this file does NOT add that default, so a newly
--                               created cloud column stays NULL and existing rows are
--                               not rewritten. If the column already exists, IF NOT EXISTS
--                               leaves its current default alone.)
--   menu_items.sku             nullable text, no default
--   menu_items.vat_rate        nullable numeric(5,2), no default
--   CHECK menu_items_vat_rate_range: vat_rate IS NULL OR (vat_rate >= 0 AND vat_rate <= 100)
--     added NOT VALID then VALIDATE, same as the local 20261128090000 migration
--   INDEX menu_items_business_sku_idx on (business_id, sku) WHERE sku IS NOT NULL
--     not unique — a business may repeat a SKU
--
-- ADD COLUMN / CREATE INDEX / constraint IF NOT EXISTS: a no-op if already there.
-- No defaults that would rewrite rows, no data changes, no trigger or RPC changes, no drops.
--
-- Why no trigger/RPC change: local push_to_remote_worker() already posts
-- to_jsonb(NEW) to PostgREST /rest/v1/<table> with Prefer: resolution=merge-duplicates.
-- There is no column allow-list. Once these columns exist on the cloud table,
-- menu_items payloads that include them will be accepted. item_category is not
-- synced today (no trigger, nothing in sync_queue) — see README.md.
--
-- After apply, reload the PostgREST schema cache (included below).

SET lock_timeout = '5s';

ALTER TABLE public.item_category ADD COLUMN IF NOT EXISTS name_en text;
ALTER TABLE public.item_category ADD COLUMN IF NOT EXISTS name_ar text;
ALTER TABLE public.menu_items    ADD COLUMN IF NOT EXISTS name_ar text;
ALTER TABLE public.menu_items    ADD COLUMN IF NOT EXISTS english_name text;
ALTER TABLE public.menu_items    ADD COLUMN IF NOT EXISTS sku text;
ALTER TABLE public.menu_items    ADD COLUMN IF NOT EXISTS vat_rate numeric(5,2);

-- vat_rate is a percentage (e.g. 17.00). A brand-new column is all-NULL and
-- satisfies the check. If vat_rate already exists with out-of-range values,
-- VALIDATE will fail and the transaction will roll back — see preflight.sql
-- (query 4) and README.md.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'menu_items_vat_rate_range'
       AND conrelid = 'public.menu_items'::regclass
  ) THEN
    ALTER TABLE public.menu_items
      ADD CONSTRAINT menu_items_vat_rate_range
      CHECK (vat_rate IS NULL OR (vat_rate >= 0 AND vat_rate <= 100)) NOT VALID;
    ALTER TABLE public.menu_items VALIDATE CONSTRAINT menu_items_vat_rate_range;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS menu_items_business_sku_idx
  ON public.menu_items (business_id, sku)
  WHERE sku IS NOT NULL;

COMMENT ON COLUMN public.item_category.name_en     IS 'English display name (optional, kiosk/customer-facing)';
COMMENT ON COLUMN public.item_category.name_ar     IS 'Arabic display name (optional, kiosk/customer-facing)';
COMMENT ON COLUMN public.menu_items.name_ar        IS 'Arabic display name (optional, kiosk/customer-facing)';
COMMENT ON COLUMN public.menu_items.english_name   IS 'English display name (optional, kiosk/customer-facing)';
COMMENT ON COLUMN public.menu_items.sku            IS 'Merchant SKU / item code (optional, not unique)';
COMMENT ON COLUMN public.menu_items.vat_rate       IS 'Item VAT rate in percent 0..100 (optional; NULL = use business default)';

-- Refresh PostgREST so the new columns are accepted on the next upsert.
NOTIFY pgrst, 'reload schema';
