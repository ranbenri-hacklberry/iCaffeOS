-- Cloud-pending: menu name translations for the customer kiosk / menu editor.
-- Target project: gxzsxvbercpkgxraiaex
-- STATUS: NOT APPLIED. Local commit only. Do not run against the cloud project
-- until Ran approves, a restore point has been taken, and preflight.sql has been saved.
--
-- ADDITIVE ONLY:
--   item_category.name_en   nullable text
--   item_category.name_ar   nullable text
--   menu_items.name_ar      nullable text
--   menu_items.english_name nullable text
-- ADD COLUMN IF NOT EXISTS: a no-op if the column is already there (english_name
-- is long-standing locally and is very likely already on the cloud).
-- No defaults (a default would rewrite existing rows), no data changes, no
-- trigger or RPC changes, no drops.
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

COMMENT ON COLUMN public.item_category.name_en IS 'English display name (optional, kiosk/customer-facing)';
COMMENT ON COLUMN public.item_category.name_ar IS 'Arabic display name (optional, kiosk/customer-facing)';
COMMENT ON COLUMN public.menu_items.name_ar    IS 'Arabic display name (optional, kiosk/customer-facing)';
COMMENT ON COLUMN public.menu_items.english_name IS 'English display name (optional, kiosk/customer-facing)';

-- Refresh PostgREST so the new columns are accepted on the next upsert.
NOTIFY pgrst, 'reload schema';
