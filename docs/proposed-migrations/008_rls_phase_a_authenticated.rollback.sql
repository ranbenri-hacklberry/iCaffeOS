-- Rollback for 008_rls_phase_a_authenticated.sql: drops the restrictive policies.

BEGIN;

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'orders', 'order_items', 'loyalty_cards', 'loyalty_transactions', 'business_secrets',
        'inventory_items', 'time_clock_events', 'clock_events', 'sms_queue', 'pending_approvals'
    ] LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('DROP POLICY IF EXISTS tenant_guard_authenticated ON public.%I', t);
        END IF;
    END LOOP;
END $$;

COMMIT;
