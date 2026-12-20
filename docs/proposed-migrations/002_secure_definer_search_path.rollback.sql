-- Rollback for 002_secure_definer_search_path.sql: removes the search_path setting from the
-- functions 002 changed (and only those).

BEGIN;

DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT id, object FROM public.security_migration_log
        WHERE migration = '002_secure_definer_search_path'
        ORDER BY id DESC
    LOOP
        IF to_regprocedure(r.object) IS NOT NULL THEN
            EXECUTE format('ALTER FUNCTION %s RESET search_path', r.object);
        END IF;
        DELETE FROM public.security_migration_log WHERE id = r.id;
    END LOOP;
END $$;

COMMIT;
