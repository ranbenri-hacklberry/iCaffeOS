-- Customer kiosk: translated menu text.
-- ADDITIVE ONLY: nullable text columns, no defaults, no data changed or deleted, no triggers touched.
--   item_category.name_en, item_category.name_ar  (new)
--   menu_items.name_ar                            (already added by 20261128090000_menu_items_ar_sku_vat; only created here if missing,
--                                                  so this file is safe on environments that did not get that migration)
-- menu_items English name already exists as menu_items.english_name (no change).
-- The app feature-detects / falls back to the Hebrew name when a translation is NULL.
-- Rollback: supabase/migrations_down/20261128140000_menu_translations_ar_en.down.sql (kept outside migrations/ on purpose).
--
-- Triggers: item_category has none. menu_items has tr_sync_menu_items (push_to_remote_worker) and
-- trigger_set_business_id_menu_items; ADD COLUMN does not fire row triggers and this file never UPDATEs rows,
-- so nothing is queued into sync_queue. Cloud parity: the same columns must exist on the cloud project
-- BEFORE row sync resumes, because push_to_remote_worker upserts to_jsonb(NEW) (all columns) to the remote REST API.

SET lock_timeout = '5s';

ALTER TABLE public.item_category ADD COLUMN IF NOT EXISTS name_en text;
ALTER TABLE public.item_category ADD COLUMN IF NOT EXISTS name_ar text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'menu_items' AND column_name = 'name_ar') THEN
    ALTER TABLE public.menu_items ADD COLUMN name_ar text;
  END IF;
END $$;

COMMENT ON COLUMN public.item_category.name_en IS 'English display name (optional, kiosk/customer-facing)';
COMMENT ON COLUMN public.item_category.name_ar IS 'Arabic display name (optional, kiosk/customer-facing)';
