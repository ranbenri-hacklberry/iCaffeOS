-- ROLLBACK for 20261128090000_menu_items_ar_sku_vat.sql
-- WARNING: this DROPS the three columns and the values stored in them. Dump them first if you want to keep them:
--   \copy (SELECT id, business_id, name_ar, sku, vat_rate FROM public.menu_items WHERE name_ar IS NOT NULL OR sku IS NOT NULL OR vat_rate IS NOT NULL) TO 'menu_items_ar_sku_vat.csv' CSV HEADER
-- The app keeps working after the rollback (it feature-detects the columns).

DROP INDEX IF EXISTS public.menu_items_business_sku_idx;
ALTER TABLE public.menu_items DROP CONSTRAINT IF EXISTS menu_items_vat_rate_range;
ALTER TABLE public.menu_items DROP COLUMN IF EXISTS vat_rate;
ALTER TABLE public.menu_items DROP COLUMN IF EXISTS sku;
ALTER TABLE public.menu_items DROP COLUMN IF EXISTS name_ar;
