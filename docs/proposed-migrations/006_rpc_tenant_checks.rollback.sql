-- Rollback for 006_rpc_tenant_checks.sql: drops each wrapper, renames <name>_unchecked back to
-- <name> and restores the grants the app relies on. order_price_audit is dropped too; export it
-- first if you want to keep the rows.

BEGIN;

DO $$
DECLARE
    v_sig text;
    v_unchecked text;
BEGIN
    FOREACH v_sig IN ARRAY ARRAY[
        'public.update_order_status_v3(text,text,uuid,text,timestamp with time zone)',
        'public.get_orders_history(timestamp with time zone,timestamp with time zone,uuid)',
        'public.submit_order_v3(text,text,jsonb,boolean,uuid,text,boolean,numeric,text,boolean,uuid,numeric,jsonb,numeric,integer,boolean,uuid,numeric,uuid,text,text,numeric,text,jsonb)',
        'public.confirm_order_payment(uuid,text)',
        'public.toggle_early_delivered(uuid,boolean)',
        'public.refire_item(uuid)',
        'public.close_business_day(uuid)',
        'public.approve_pending_request(uuid,uuid)',
        'public.reject_pending_request(uuid,uuid)',
        'public.get_customers_for_sync(uuid)',
        'public.get_loyalty_cards_for_sync(uuid)',
        'public.upsert_business_secret(uuid,text,text)'
    ] LOOP
        v_unchecked := regexp_replace(v_sig, '^public\.([a-z0-9_]+)\(', 'public.\1_unchecked(');
        IF to_regprocedure(v_unchecked) IS NULL THEN
            CONTINUE;
        END IF;
        IF to_regprocedure(v_sig) IS NOT NULL THEN
            EXECUTE format('DROP FUNCTION %s', v_sig);
        END IF;
        EXECUTE format('ALTER FUNCTION %s RENAME TO %I', v_unchecked, substring(v_sig FROM '^public\.([a-z0-9_]+)\('));
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated, service_role', v_sig);
    END LOOP;

    IF to_regprocedure('public.get_business_secrets(uuid)') IS NOT NULL THEN
        GRANT EXECUTE ON FUNCTION public.get_business_secrets(uuid) TO authenticated, service_role;
    END IF;
END $$;

DROP TABLE IF EXISTS public.order_price_audit;

NOTIFY pgrst, 'reload schema';

COMMIT;
