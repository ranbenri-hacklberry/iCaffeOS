-- Rollback for 004_loyalty.sql: restores the previous function definitions.
-- Card balances already normalised to 0-9 stay as they are; the POS reads them the same way.

BEGIN;

DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT id, previous_definition FROM public.security_migration_log
        WHERE migration = '004_loyalty'
        ORDER BY id DESC
    LOOP
        EXECUTE r.previous_definition;
        DELETE FROM public.security_migration_log WHERE id = r.id;
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
