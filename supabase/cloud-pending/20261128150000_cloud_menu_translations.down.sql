-- Rollback for 20261128150000_cloud_menu_translations.sql
-- STATUS: NOT APPLIED. Destroys values stored in columns that this migration
-- actually created. Take / keep the restore point first.
--
-- IMPORTANT: only drop an object if the preflight snapshot (saved next to the
-- restore point) showed that it did NOT already exist before apply. Comment
-- out any line whose object preflight already listed.
--
--   item_category.name_en / name_ar
--     Added locally on 2026-11-28. Expected to be new on the cloud.
--
--   menu_items.name_ar, sku, vat_rate
--     Added locally by 20261128090000. Drop only if preflight showed them missing.
--     Drop the vat_rate check and the sku index first, and only if preflight
--     showed those objects were also missing (do not drop a pre-existing
--     same-named constraint/index that this migration left untouched).
--
--   menu_items.english_name
--     Long-standing local column (default '' locally; present in every stuck
--     menu_items sync_queue INSERT from May 2026). Very likely already on the
--     cloud. The DROP below is COMMENTED OUT on purpose. Uncomment only if
--     preflight proved this migration created it.
--
-- If in doubt, restore the pg_dump of item_category + menu_items instead of
-- running this file.

SET lock_timeout = '5s';

-- Expected-new supporting objects (still: confirm against the preflight snapshot).
DROP INDEX IF EXISTS public.menu_items_business_sku_idx;
ALTER TABLE public.menu_items DROP CONSTRAINT IF EXISTS menu_items_vat_rate_range;

-- Expected-new columns (still: confirm against the preflight snapshot).
ALTER TABLE public.item_category DROP COLUMN IF EXISTS name_en;
ALTER TABLE public.item_category DROP COLUMN IF EXISTS name_ar;
ALTER TABLE public.menu_items    DROP COLUMN IF EXISTS name_ar;
ALTER TABLE public.menu_items    DROP COLUMN IF EXISTS sku;
ALTER TABLE public.menu_items    DROP COLUMN IF EXISTS vat_rate;

-- Do NOT drop english_name unless preflight showed it was absent before apply:
-- ALTER TABLE public.menu_items DROP COLUMN IF EXISTS english_name;

NOTIFY pgrst, 'reload schema';
