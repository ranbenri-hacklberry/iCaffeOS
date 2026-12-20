-- Rollback for 001_tenant_guard_foundation.sql.
-- Roll back every later file first (they use these objects), newest first.

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.security_migration_log') IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.security_migration_log) THEN
        RAISE EXCEPTION 'Later files are still applied (security_migration_log is not empty); roll them back first';
    END IF;
END $$;

DROP FUNCTION IF EXISTS public.assert_business_access(uuid, text);
DROP FUNCTION IF EXISTS public.caller_business_id();
DROP TABLE IF EXISTS public.security_settings;
DROP TABLE IF EXISTS public.security_migration_log;

COMMIT;
