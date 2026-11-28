-- Rollback for 20261128150000_cloud_menu_translations.sql
-- STATUS: NOT APPLIED. Destroys any translations stored in the columns that
-- this migration actually created. Take / keep the restore point first.
--
-- IMPORTANT: only drop a column if the preflight snapshot (saved next to the
-- restore point) showed that it did NOT already exist before apply.
--
--   item_category.name_en / name_ar
--     Added locally on 2026-11-28. Expected to be new on the cloud. Safe to drop
--     if preflight confirmed they were missing.
--
--   menu_items.name_ar
--     Added locally by 20261128090000. Drop only if preflight showed it was missing.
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

-- Expected-new columns (still: confirm against the preflight snapshot).
ALTER TABLE public.item_category DROP COLUMN IF EXISTS name_en;
ALTER TABLE public.item_category DROP COLUMN IF EXISTS name_ar;
ALTER TABLE public.menu_items    DROP COLUMN IF EXISTS name_ar;

-- Do NOT drop english_name unless preflight showed it was absent before apply:
-- ALTER TABLE public.menu_items DROP COLUMN IF EXISTS english_name;

NOTIFY pgrst, 'reload schema';
