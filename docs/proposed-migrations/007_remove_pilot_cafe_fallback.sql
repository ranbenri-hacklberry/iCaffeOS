-- 007_remove_pilot_cafe_fallback.sql
-- PROPOSED, NOT APPLIED. Requires 001; apply after 006. Run the diagnostics in README.md first.
--
-- current_user_business_id() returns the Pilot Cafe business (11111111-1111-1111-1111-111111111111)
-- for every caller it cannot identify, which today is every device (they use the anon key).
-- Consequences:
--   * the set_business_id_automatically() trigger files every insert that lacks business_id
--     (orders, menu_items, inventory_items, optiongroups, optionvalues, recipes, suppliers,
--     prepared_items_inventory) under Pilot Cafe, whichever business sent it;
--   * verify_manager_pin(p_pin) checks Pilot Cafe's managers on every business's devices
--     (the app stopped calling it in the same PR as this file);
--   * close_business_day(NULL) closes Pilot Cafe's day (006 now requires a business);
--   * the "Menu isolation" / "Prepared items isolation" policies match Pilot Cafe's rows.
-- It now returns the caller's verified business (JWT claim or linked employee) or NULL.
-- send_kds_heartbeat(NULL) no longer marks Pilot Cafe as active.
-- Effect to expect: inserts without business_id get NULL instead of Pilot Cafe's id. The
-- columns are nullable, so nothing fails, but such rows no longer appear in Pilot Cafe.
-- Idempotent. Previous definitions are saved for 007_remove_pilot_cafe_fallback.rollback.sql.

BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.caller_business_id()') IS NULL THEN
        RAISE EXCEPTION 'Apply 001_tenant_guard_foundation.sql first';
    END IF;

    INSERT INTO public.security_migration_log (migration, object, previous_definition)
    SELECT '007_remove_pilot_cafe_fallback', sig, pg_get_functiondef(to_regprocedure(sig))
    FROM unnest(ARRAY['public.current_user_business_id()', 'public.send_kds_heartbeat(uuid)']) AS sig
    WHERE to_regprocedure(sig) IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.security_migration_log l
          WHERE l.migration = '007_remove_pilot_cafe_fallback' AND l.object = sig
      );
END $$;

CREATE OR REPLACE FUNCTION public.current_user_business_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    RETURN public.caller_business_id();
END;
$$;

DO $$
BEGIN
    IF to_regprocedure('public.send_kds_heartbeat(uuid)') IS NULL THEN
        RAISE NOTICE 'send_kds_heartbeat(uuid) not found; skipped';
        RETURN;
    END IF;
    EXECUTE $fn$
    CREATE OR REPLACE FUNCTION public.send_kds_heartbeat(p_business_id uuid DEFAULT NULL::uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, extensions, pg_temp
    AS $body$
    DECLARE
        v_business_id uuid := COALESCE(p_business_id, public.caller_business_id());
    BEGIN
        IF v_business_id IS NULL THEN
            RETURN false;
        END IF;
        UPDATE public.businesses SET last_active_at = now() WHERE id = v_business_id;
        RETURN true;
    END;
    $body$;
    $fn$;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
