-- Rollback for 003_auth_functions.sql.
-- WARNING: this restores the previous definitions, including the master password in
-- authenticate_employee and the pin_hash leak in verify_employee_pin. Use only if a login flow
-- breaks, and re-apply 003 once it is fixed.

BEGIN;

DROP FUNCTION IF EXISTS public.verify_manager_pin(text, uuid);

DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT id, object, previous_definition FROM public.security_migration_log
        WHERE migration = '003_auth_functions'
        ORDER BY id DESC
    LOOP
        IF r.object = 'public.verify_employee_pin(text,uuid)' THEN
            DROP FUNCTION IF EXISTS public.verify_employee_pin(text, uuid);
        END IF;
        EXECUTE r.previous_definition;
        DELETE FROM public.security_migration_log WHERE id = r.id;
    END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.verify_employee_pin(text, uuid) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
