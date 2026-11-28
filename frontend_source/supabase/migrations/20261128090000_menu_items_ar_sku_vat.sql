-- Menu import: persist Arabic name, SKU and VAT rate for menu items.
-- ADDITIVE ONLY: three nullable columns, no defaults that rewrite rows, no data is changed or deleted.
-- NOT APPLIED anywhere yet. Take a restore point first (see docs/menu-import-migration.md).
-- The app feature-detects these columns, so code works both before and after this migration.
-- Rollback: supabase/migrations_down/20261128090000_menu_items_ar_sku_vat.down.sql (kept outside migrations/ on purpose).

ALTER TABLE public.menu_items ADD COLUMN IF NOT EXISTS name_ar  text;
ALTER TABLE public.menu_items ADD COLUMN IF NOT EXISTS sku      text;
ALTER TABLE public.menu_items ADD COLUMN IF NOT EXISTS vat_rate numeric(5,2);

-- vat_rate is a percentage (e.g. 17.00). Column is new, so every existing row is NULL and satisfies the check.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'menu_items_vat_rate_range' AND conrelid = 'public.menu_items'::regclass) THEN
    ALTER TABLE public.menu_items
      ADD CONSTRAINT menu_items_vat_rate_range CHECK (vat_rate IS NULL OR (vat_rate >= 0 AND vat_rate <= 100)) NOT VALID;
    ALTER TABLE public.menu_items VALIDATE CONSTRAINT menu_items_vat_rate_range;
  END IF;
END $$;

-- Lookup by SKU inside a business (not unique: imported files may legitimately repeat a SKU).
CREATE INDEX IF NOT EXISTS menu_items_business_sku_idx ON public.menu_items (business_id, sku) WHERE sku IS NOT NULL;

COMMENT ON COLUMN public.menu_items.name_ar  IS 'Arabic display name (optional)';
COMMENT ON COLUMN public.menu_items.sku      IS 'Merchant SKU / item code (optional, not unique)';
COMMENT ON COLUMN public.menu_items.vat_rate IS 'Item VAT rate in percent 0..100 (optional; NULL = use business default)';
