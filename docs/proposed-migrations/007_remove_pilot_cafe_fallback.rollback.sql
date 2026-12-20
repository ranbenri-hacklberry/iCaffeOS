-- Rollback for 007_remove_pilot_cafe_fallback.sql: restores the previous definitions
-- (including the Pilot Cafe fallback).

BEGIN;

DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT id, previous_definition FROM public.security_migration_log
        WHERE migration = '007_remove_pilot_cafe_fallback'
        ORDER BY id DESC
    LOOP
        EXECUTE r.previous_definition;
        DELETE FROM public.security_migration_log WHERE id = r.id;
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
