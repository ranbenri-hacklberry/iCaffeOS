-- 008_rls_phase_a_authenticated.sql
-- PROPOSED, NOT APPLIED. Requires 001. See README.md.
--
-- The POS, KDS and manager screens use the anon key (PIN login is local), so the database
-- cannot tell businesses apart for them yet; that needs device sessions (phase B, 009).
-- What can be closed now are "authenticated" sessions: the backend issues them to customer-app
-- users after OTP login, and the many USING (true) policies give those customers every
-- business's orders, loyalty data and secrets.
-- This adds a RESTRICTIVE policy for the authenticated role on staff-only tables:
--     business_id = caller_business_id()
-- Customers (no business) see nothing in these tables; staff with a linked Supabase account or
-- a business_id claim see their own business. anon and service_role are not affected.
-- Tables the customer app reads (customers, businesses, employees, pagers, promotions,
-- store_subscriptions, regions, profiles) are left alone.
-- Only tables that already have RLS enabled get the policy: enabling RLS where it is off
-- would also lock out the anon devices. Those tables are listed with a NOTICE.
-- Idempotent. Rollback: 008_rls_phase_a_authenticated.rollback.sql

BEGIN;

DO $$
DECLARE
    t text;
    v_rls boolean;
BEGIN
    IF to_regprocedure('public.caller_business_id()') IS NULL THEN
        RAISE EXCEPTION 'Apply 001_tenant_guard_foundation.sql first';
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
        IF NOT v_rls THEN
            RAISE NOTICE '%: RLS is disabled, so policies have no effect; left for phase B', t;
            CONTINUE;
        END IF;

        EXECUTE format('DROP POLICY IF EXISTS tenant_guard_authenticated ON public.%I', t);
        EXECUTE format(
            'CREATE POLICY tenant_guard_authenticated ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
             USING (business_id = (SELECT public.caller_business_id()))
             WITH CHECK (business_id = (SELECT public.caller_business_id()))',
            t
        );
    END LOOP;
END $$;

COMMIT;
