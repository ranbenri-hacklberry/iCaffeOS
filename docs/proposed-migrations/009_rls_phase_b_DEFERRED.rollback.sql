-- Rollback for 009_rls_phase_b_DEFERRED.sql: drops tenant_isolation, recreates the saved
-- anon/PUBLIC policies, restores each table's RLS on/off state and sets tenant_enforcement
-- back to report-only.

BEGIN;

DO $$
DECLARE
    r record;
    t text;
BEGIN
    FOR r IN
        SELECT id, object, previous_definition FROM public.security_migration_log
        WHERE migration = '009_rls_phase_b'
        ORDER BY id DESC
    LOOP
        IF r.object LIKE 'policy:%' THEN
            t := split_part(r.object, ':', 2);
            EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
            EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', split_part(r.object, ':', 3), t);
            EXECUTE r.previous_definition;
        ELSIF r.object LIKE 'rls:%' THEN
            t := substring(r.object FROM 5);
            EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
            IF r.previous_definition = 'disabled' THEN
                EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', t);
            END IF;
        END IF;
        DELETE FROM public.security_migration_log WHERE id = r.id;
    END LOOP;

    UPDATE public.security_settings SET value = 'report-only', updated_at = now() WHERE key = 'tenant_enforcement';
END $$;

COMMIT;
