-- Rollback for 20261204120000_floor_rooms_tables_seats.sql
-- WARNING: drops the floor registry. Aborts if any rows exist unless, in the same session:
--   SET floor.allow_data_loss = 'on';
SET lock_timeout = '5s';
DO $$
BEGIN
  IF coalesce(current_setting('floor.allow_data_loss', true), 'off') <> 'on' AND (
       (to_regclass('public.floor_rooms') IS NOT NULL AND EXISTS (SELECT 1 FROM public.floor_rooms))
    OR (to_regclass('public.floor_layout_approvals') IS NOT NULL AND EXISTS (SELECT 1 FROM public.floor_layout_approvals))) THEN
    RAISE EXCEPTION 'floor registry has data; SET floor.allow_data_loss = ''on'' to roll back';
  END IF;
END $$;
DROP TABLE IF EXISTS public.floor_layout_approvals;
DROP TABLE IF EXISTS public.dining_seats;
DROP TABLE IF EXISTS public.dining_tables;
DROP TABLE IF EXISTS public.floor_rooms;
DROP FUNCTION IF EXISTS public.floor_can_edit(uuid);
DROP FUNCTION IF EXISTS public.floor_is_member(uuid);
