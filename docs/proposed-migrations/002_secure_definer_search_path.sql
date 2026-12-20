-- 002_secure_definer_search_path.sql
-- PROPOSED, NOT APPLIED. Requires 001. See README.md.
--
-- SECURITY DEFINER functions run with the owner's rights. Without a fixed search_path, a
-- caller who can create objects in a schema earlier on the path (pg_temp, by default) can make
-- such a function resolve its unqualified table or function names to objects of their own.
-- This pins search_path = public, extensions, pg_temp on every SECURITY DEFINER function in
-- public that has none. public and extensions are what the Supabase default path resolves for
-- these functions today; pg_temp last removes the hijack.
-- Extension-owned functions are skipped. Each change is recorded in security_migration_log.
-- Idempotent: functions that already have a search_path are left alone.
-- Rollback: 002_secure_definer_search_path.rollback.sql

BEGIN;

DO $$
DECLARE
    r record;
BEGIN
    IF to_regclass('public.security_migration_log') IS NULL THEN
        RAISE EXCEPTION 'Apply 001_tenant_guard_foundation.sql first';
    END IF;

    FOR r IN
        SELECT format('%I.%I(%s)', n.nspname, p.proname, oidvectortypes(p.proargtypes)) AS signature
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef
          AND p.prokind = 'f'
          AND NOT EXISTS (
              SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}'::text[])) AS cfg
              WHERE cfg LIKE 'search_path=%'
          )
          AND NOT EXISTS (
              SELECT 1 FROM pg_depend d
              WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
          )
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions, pg_temp', r.signature);
        INSERT INTO public.security_migration_log (migration, object)
        VALUES ('002_secure_definer_search_path', r.signature);
    END LOOP;
END $$;

COMMIT;
