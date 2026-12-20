-- 009_rls_phase_b_DEFERRED.sql
-- PROPOSED, NOT APPLIED. DO NOT APPLY until the prerequisites in README.md ("Phase B") are met:
-- every POS/KDS/manager device must call Supabase with a business-scoped session (a JWT
-- carrying business_id) instead of the bare anon key, and PIN login must use
-- verify_employee_pin() (003) instead of reading employees.pin_code.
-- The file refuses to run until you record that explicitly:
--     UPDATE public.security_settings SET value = 'ready' WHERE key = 'rls_phase_b';
--     (INSERT the row first if it does not exist.)
--
-- For each staff-only table: saves and drops every policy that applies to anon or PUBLIC,
-- enables RLS, and adds a tenant_isolation policy for authenticated sessions of the same
-- business. Customer-app tables (customers, employees, businesses, ...) are not included; they
-- need their own design (see README).
-- Rollback: 009_rls_phase_b_DEFERRED.rollback.sql recreates the saved policies.

BEGIN;

DO $$
DECLARE
    t text;
    p record;
    v_rls boolean;
BEGIN
    IF to_regclass('public.security_settings') IS NULL
       OR COALESCE((SELECT value FROM public.security_settings WHERE key = 'rls_phase_b'), '') <> 'ready' THEN
        RAISE EXCEPTION 'Phase B is not marked ready (security_settings.rls_phase_b). Read README.md first.';
    END IF;

    FOREACH t IN ARRAY ARRAY[
        'orders', 'order_items', 'loyalty_cards', 'loyalty_transactions', 'business_secrets',
        'inventory_items', 'time_clock_events', 'clock_events', 'sms_queue', 'pending_approvals'
    ] LOOP
        IF to_regclass('public.' || t) IS NULL OR NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = t AND column_name = 'business_id'
        ) THEN
            RAISE NOTICE '%: missing table or business_id column; skipped', t;
            CONTINUE;
        END IF;

        SELECT c.relrowsecurity INTO v_rls FROM pg_class c WHERE c.oid = ('public.' || t)::regclass;
        IF NOT EXISTS (
            SELECT 1 FROM public.security_migration_log
            WHERE migration = '009_rls_phase_b' AND object = 'rls:' || t
        ) THEN
            INSERT INTO public.security_migration_log (migration, object, previous_definition)
            VALUES ('009_rls_phase_b', 'rls:' || t, CASE WHEN v_rls THEN 'enabled' ELSE 'disabled' END);
        END IF;

        FOR p IN
            SELECT * FROM pg_policies
            WHERE schemaname = 'public' AND tablename = t
              AND roles && ARRAY['anon', 'public']::name[]
        LOOP
            INSERT INTO public.security_migration_log (migration, object, previous_definition)
            VALUES (
                '009_rls_phase_b',
                'policy:' || t || ':' || p.policyname,
                format('CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s',
                    p.policyname, t, p.permissive, p.cmd, array_to_string(p.roles, ', '),
                    CASE WHEN p.qual IS NOT NULL THEN ' USING (' || p.qual || ')' ELSE '' END,
                    CASE WHEN p.with_check IS NOT NULL THEN ' WITH CHECK (' || p.with_check || ')' ELSE '' END)
            );
            EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
        END LOOP;

        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON public.%I FOR ALL TO authenticated
             USING (business_id = (SELECT public.caller_business_id()))
             WITH CHECK (business_id = (SELECT public.caller_business_id()))',
            t
        );
    END LOOP;

    UPDATE public.security_settings SET value = 'enforce', updated_at = now() WHERE key = 'tenant_enforcement';
END $$;

COMMIT;
