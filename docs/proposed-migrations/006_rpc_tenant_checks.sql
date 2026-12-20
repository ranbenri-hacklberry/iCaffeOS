-- 006_rpc_tenant_checks.sql
-- PROPOSED, NOT APPLIED. Requires 001 and 004. See README.md.
--
-- Tenant checks for the RPCs the app calls with a client-supplied business or row id.
-- Each function is renamed to <name>_unchecked (body untouched, so drift between this repo and
-- production does not matter), and a wrapper with the identical signature takes its place:
--   1. it resolves the business from the row when there is one (order, item, approval) and
--      refuses rows of another business with the function's usual "not found" result;
--   2. it calls assert_business_access(): with tenant_enforcement = report-only (the default)
--      anonymous devices are only logged, so nothing breaks; enforce rejects them;
--   3. it calls the original.
-- submit_order_v3 additionally:
--   * logs new lines priced below the menu price, or unknown to this business's menu, in
--     public.order_price_audit (report-only, never blocks an order);
--   * credits loyalty in the same request (handle_loyalty_purchase, made idempotent per order
--     by 004) and returns loyalty_points_added, so the POS skips its own credit. Its built-in
--     PERFORM handle_loyalty_purchase(text, uuid, int, uuid, int) matches no overload and has
--     always failed silently. Drinks are counted from menu_items.is_hot_drink, not from the
--     client's flag.
-- get_business_secrets() is revoked from anon and authenticated: only the backend
-- (service_role) reads secrets, and customer-app sessions are "authenticated" too.
--
-- After this file, change these RPCs by editing <name>_unchecked; a CREATE OR REPLACE of the
-- public name replaces the wrapper and silently drops the checks.
-- Idempotent. Rollback: 006_rpc_tenant_checks.rollback.sql

BEGIN;

DO $$
DECLARE
    v_required text[] := ARRAY[
        'public.update_order_status_v3(text,text,uuid,text,timestamp with time zone)',
        'public.get_orders_history(timestamp with time zone,timestamp with time zone,uuid)',
        'public.submit_order_v3(text,text,jsonb,boolean,uuid,text,boolean,numeric,text,boolean,uuid,numeric,jsonb,numeric,integer,boolean,uuid,numeric,uuid,text,text,numeric,text,jsonb)',
        'public.confirm_order_payment(uuid,text)',
        'public.toggle_early_delivered(uuid,boolean)',
        'public.close_business_day(uuid)',
        'public.approve_pending_request(uuid,uuid)',
        'public.reject_pending_request(uuid,uuid)',
        'public.get_customers_for_sync(uuid)',
        'public.get_loyalty_cards_for_sync(uuid)',
        'public.upsert_business_secret(uuid,text,text)'
    ];
    v_sig text;
    v_unchecked text;
    v_missing text[] := '{}';
BEGIN
    IF to_regprocedure('public.assert_business_access(uuid,text)') IS NULL THEN
        RAISE EXCEPTION 'Apply 001_tenant_guard_foundation.sql first';
    END IF;

    FOREACH v_sig IN ARRAY v_required LOOP
        v_unchecked := regexp_replace(v_sig, '^public\.([a-z0-9_]+)\(', 'public.\1_unchecked(');
        IF to_regprocedure(v_sig) IS NULL AND to_regprocedure(v_unchecked) IS NULL THEN
            v_missing := v_missing || v_sig;
        END IF;
    END LOOP;
    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Deployed signatures differ from this file, nothing changed. Missing: %', v_missing;
    END IF;

    FOREACH v_sig IN ARRAY v_required LOOP
        v_unchecked := regexp_replace(v_sig, '^public\.([a-z0-9_]+)\(', 'public.\1_unchecked(');
        IF to_regprocedure(v_unchecked) IS NULL THEN
            EXECUTE format('ALTER FUNCTION %s RENAME TO %I',
                v_sig, substring(v_unchecked FROM '^public\.([a-z0-9_]+)\('));
        END IF;
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_unchecked);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_unchecked);
    END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS public.order_price_audit (
    id bigserial PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    business_id uuid,
    order_id uuid,
    client_final_total numeric,
    client_items_total numeric,
    menu_items_total numeric,
    discount_amount numeric,
    mismatches jsonb NOT NULL
);
ALTER TABLE public.order_price_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_price_audit FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_price_audit TO service_role;

-- ── Orders ──────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.update_order_status_v3(
    p_order_id text,
    p_new_status text,
    p_business_id uuid,
    p_item_status text DEFAULT NULL::text,
    p_seen_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_order_business uuid;
    v_found boolean := false;
BEGIN
    IF p_order_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT o.business_id, true INTO v_order_business, v_found
        FROM public.orders o WHERE o.id = p_order_id::uuid;
    END IF;
    IF v_found AND v_order_business IS NOT NULL THEN
        IF p_business_id IS NOT NULL AND p_business_id <> v_order_business THEN
            RETURN jsonb_build_object('success', false, 'error', 'Order not found');
        END IF;
        PERFORM public.assert_business_access(v_order_business, 'update_order_status_v3');
    ELSE
        PERFORM public.assert_business_access(p_business_id, 'update_order_status_v3');
    END IF;
    RETURN public.update_order_status_v3_unchecked(p_order_id, p_new_status, p_business_id, p_item_status, p_seen_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_orders_history(
    p_from_date timestamp with time zone,
    p_to_date timestamp with time zone DEFAULT now(),
    p_business_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    PERFORM public.assert_business_access(p_business_id, 'get_orders_history');
    RETURN public.get_orders_history_unchecked(p_from_date, p_to_date, p_business_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_order_v3(
    p_customer_phone text DEFAULT NULL::text,
    p_customer_name text DEFAULT NULL::text,
    p_items jsonb DEFAULT '[]'::jsonb,
    p_is_paid boolean DEFAULT false,
    p_customer_id uuid DEFAULT NULL::uuid,
    p_payment_method text DEFAULT NULL::text,
    p_refund boolean DEFAULT false,
    p_refund_amount numeric DEFAULT 0,
    p_refund_method text DEFAULT NULL::text,
    p_edit_mode boolean DEFAULT false,
    p_order_id uuid DEFAULT NULL::uuid,
    p_original_total numeric DEFAULT 0,
    p_cancelled_items jsonb DEFAULT '[]'::jsonb,
    p_final_total numeric DEFAULT 0,
    p_original_coffee_count integer DEFAULT 0,
    p_is_quick_order boolean DEFAULT false,
    p_discount_id uuid DEFAULT NULL::uuid,
    p_discount_amount numeric DEFAULT 0,
    p_business_id uuid DEFAULT NULL::uuid,
    p_order_type text DEFAULT 'dine_in'::text,
    p_delivery_address text DEFAULT NULL::text,
    p_delivery_fee numeric DEFAULT 0,
    p_delivery_notes text DEFAULT NULL::text,
    p_metadata jsonb DEFAULT NULL::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_result jsonb;
    v_order_id uuid;
    v_business uuid := p_business_id;
    v_phone text;
    v_drinks integer;
    v_loyalty jsonb;
    v_mismatches jsonb;
    v_client_total numeric;
    v_menu_total numeric;
BEGIN
    IF p_edit_mode AND p_order_id IS NOT NULL THEN
        SELECT o.business_id INTO v_business FROM public.orders o WHERE o.id = p_order_id;
        IF v_business IS NOT NULL AND p_business_id IS NOT NULL AND v_business <> p_business_id THEN
            RETURN jsonb_build_object('success', false, 'error', 'Order not found', 'hint', 'submit_order_v3 tenant check');
        END IF;
        v_business := COALESCE(v_business, p_business_id);
    END IF;
    PERFORM public.assert_business_access(v_business, 'submit_order_v3');

    v_result := public.submit_order_v3_unchecked(
        p_customer_phone, p_customer_name, p_items, p_is_paid, p_customer_id, p_payment_method,
        p_refund, p_refund_amount, p_refund_method, p_edit_mode, p_order_id, p_original_total,
        p_cancelled_items, p_final_total, p_original_coffee_count, p_is_quick_order, p_discount_id,
        p_discount_amount, p_business_id, p_order_type, p_delivery_address, p_delivery_fee,
        p_delivery_notes, p_metadata
    );

    IF NOT COALESCE((v_result ->> 'success')::boolean, false) THEN
        RETURN v_result;
    END IF;
    v_order_id := NULLIF(v_result ->> 'order_id', '')::uuid;
    v_business := COALESCE(v_business, (SELECT o.business_id FROM public.orders o WHERE o.id = v_order_id));

    -- Price audit (report-only): new lines below the menu price or not on this business's menu.
    BEGIN
        SELECT
            COALESCE(jsonb_agg(jsonb_build_object(
                'item_id', x.item_id, 'quantity', x.qty, 'client_price', x.client_price,
                'menu_price', x.menu_price, 'reason', x.reason
            )) FILTER (WHERE x.reason IS NOT NULL), '[]'::jsonb),
            COALESCE(sum(x.client_price * x.qty), 0),
            COALESCE(sum(x.menu_price * x.qty), 0)
        INTO v_mismatches, v_client_total, v_menu_total
        FROM (
            SELECT i.item_id, i.qty, i.client_price, m.price AS menu_price,
                   CASE
                       WHEN m.id IS NULL THEN 'not_on_menu'
                       WHEN i.client_price < LEAST(m.price, COALESCE(NULLIF(m.sale_price, 0), m.price)) - 0.01 THEN 'below_menu_price'
                   END AS reason
            FROM (
                SELECT (e ->> 'item_id')::integer AS item_id,
                       CASE WHEN e ->> 'quantity' ~ '^\d+$' THEN (e ->> 'quantity')::integer ELSE 1 END AS qty,
                       CASE WHEN e ->> 'price' ~ '^-?\d+(\.\d+)?$' THEN (e ->> 'price')::numeric ELSE 0 END AS client_price
                FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) AS e
                WHERE e ->> 'item_id' ~ '^\d+$'
                  AND COALESCE(NULLIF(e ->> 'order_item_id', 'null'), '') = ''
            ) i
            LEFT JOIN public.menu_items m ON m.id = i.item_id AND m.business_id = v_business
        ) x;

        IF jsonb_array_length(v_mismatches) > 0 THEN
            INSERT INTO public.order_price_audit (
                business_id, order_id, client_final_total, client_items_total, menu_items_total, discount_amount, mismatches
            ) VALUES (
                v_business, v_order_id, p_final_total, v_client_total, v_menu_total, p_discount_amount, v_mismatches
            );
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE LOG 'submit_order_v3 price audit failed for order %: %', v_order_id, SQLERRM;
    END;

    -- Loyalty, credited once per order (new orders only; edits keep using the POS adjustment).
    IF NOT COALESCE(p_edit_mode, false) AND v_order_id IS NOT NULL AND v_business IS NOT NULL THEN
        v_phone := regexp_replace(COALESCE(p_customer_phone, ''), '\D', '', 'g');
        IF v_phone LIKE '9725%' THEN
            v_phone := '0' || substring(v_phone FROM 4);
        END IF;
        IF v_phone LIKE '05%' AND length(v_phone) >= 10 THEN
            BEGIN
                SELECT COALESCE(sum(CASE WHEN e ->> 'quantity' ~ '^\d+$' THEN (e ->> 'quantity')::integer ELSE 1 END), 0)
                INTO v_drinks
                FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) AS e
                JOIN public.menu_items m ON e ->> 'item_id' ~ '^\d+$' AND m.id = (e ->> 'item_id')::integer
                WHERE m.is_hot_drink IS TRUE AND m.business_id = v_business;

                IF v_drinks > 0 THEN
                    v_loyalty := public.handle_loyalty_purchase(v_phone, v_order_id, v_drinks, 0, v_business);
                    IF COALESCE((v_loyalty ->> 'success')::boolean, false) THEN
                        v_result := v_result || jsonb_build_object(
                            'loyalty_points_added', COALESCE((v_loyalty ->> 'added_points')::integer, 0)
                        );
                    END IF;
                END IF;
            EXCEPTION WHEN OTHERS THEN
                RAISE LOG 'submit_order_v3 loyalty credit failed for order %: %', v_order_id, SQLERRM;
            END;
        END IF;
    END IF;

    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_order_payment(p_order_id uuid, p_payment_method text DEFAULT 'cash'::text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_business uuid;
BEGIN
    SELECT o.business_id INTO v_business FROM public.orders o WHERE o.id = p_order_id;
    PERFORM public.assert_business_access(v_business, 'confirm_order_payment');
    PERFORM public.confirm_order_payment_unchecked(p_order_id, p_payment_method);
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_early_delivered(p_item_id uuid, p_value boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_business uuid;
BEGIN
    SELECT COALESCE(oi.business_id, o.business_id) INTO v_business
    FROM public.order_items oi
    LEFT JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.id = p_item_id;
    PERFORM public.assert_business_access(v_business, 'toggle_early_delivered');
    PERFORM public.toggle_early_delivered_unchecked(p_item_id, p_value);
END;
$$;

-- refire_item is called by the KDS but is not defined in this repo's SQL; wrap it only if it
-- exists with the expected argument.
DO $$
DECLARE
    v_result_type text;
BEGIN
    IF to_regprocedure('public.refire_item(uuid)') IS NULL AND to_regprocedure('public.refire_item_unchecked(uuid)') IS NULL THEN
        RAISE NOTICE 'refire_item(uuid) not found; skipped';
        RETURN;
    END IF;
    IF to_regprocedure('public.refire_item_unchecked(uuid)') IS NULL THEN
        ALTER FUNCTION public.refire_item(uuid) RENAME TO refire_item_unchecked;
    END IF;
    REVOKE ALL ON FUNCTION public.refire_item_unchecked(uuid) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.refire_item_unchecked(uuid) TO service_role;

    v_result_type := pg_get_function_result('public.refire_item_unchecked(uuid)'::regprocedure);
    EXECUTE format($fn$
        CREATE OR REPLACE FUNCTION public.refire_item(p_item_id uuid)
        RETURNS %s
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = public, extensions, pg_temp
        AS $body$
        DECLARE
            v_business uuid;
        BEGIN
            SELECT COALESCE(oi.business_id, o.business_id) INTO v_business
            FROM public.order_items oi
            LEFT JOIN public.orders o ON o.id = oi.order_id
            WHERE oi.id = p_item_id;
            PERFORM public.assert_business_access(v_business, 'refire_item');
            %s public.refire_item_unchecked(p_item_id);
        END;
        $body$;
    $fn$, v_result_type, CASE WHEN v_result_type = 'void' THEN 'PERFORM' ELSE 'RETURN' END);
    GRANT EXECUTE ON FUNCTION public.refire_item(uuid) TO anon, authenticated, service_role;
END $$;

CREATE OR REPLACE FUNCTION public.close_business_day(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    -- The original falls back to current_user_business_id() for NULL, which for anonymous
    -- devices was the Pilot Cafe business.
    IF p_business_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'business_id is required');
    END IF;
    PERFORM public.assert_business_access(p_business_id, 'close_business_day');
    RETURN public.close_business_day_unchecked(p_business_id);
END;
$$;

-- ── Approvals ───────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.approve_pending_request(p_approval_id uuid, p_manager_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_business uuid;
BEGIN
    SELECT a.business_id INTO v_business FROM public.pending_approvals a WHERE a.id = p_approval_id;
    IF v_business IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Approval not found or already resolved');
    END IF;
    PERFORM public.assert_business_access(v_business, 'approve_pending_request');
    IF NOT EXISTS (
        SELECT 1 FROM public.employees e
        WHERE e.id = p_manager_id
          AND e.business_id = v_business
          AND COALESCE((to_jsonb(e) ->> 'is_deleted')::boolean, false) = false
          AND (lower(COALESCE(e.access_level, '')) IN ('owner', 'admin', 'manager', 'super-admin', 'super_admin')
               OR e.is_admin IS TRUE OR e.is_super_admin IS TRUE)
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Manager not authorized for this business');
    END IF;
    RETURN public.approve_pending_request_unchecked(p_approval_id, p_manager_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_pending_request(p_approval_id uuid, p_manager_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_business uuid;
BEGIN
    SELECT a.business_id INTO v_business FROM public.pending_approvals a WHERE a.id = p_approval_id;
    IF v_business IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Approval not found or already resolved');
    END IF;
    PERFORM public.assert_business_access(v_business, 'reject_pending_request');
    IF NOT EXISTS (
        SELECT 1 FROM public.employees e
        WHERE e.id = p_manager_id
          AND e.business_id = v_business
          AND COALESCE((to_jsonb(e) ->> 'is_deleted')::boolean, false) = false
          AND (lower(COALESCE(e.access_level, '')) IN ('owner', 'admin', 'manager', 'super-admin', 'super_admin')
               OR e.is_admin IS TRUE OR e.is_super_admin IS TRUE)
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Manager not authorized for this business');
    END IF;
    RETURN public.reject_pending_request_unchecked(p_approval_id, p_manager_id);
END;
$$;

-- ── Sync and settings ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_customers_for_sync(p_business_id uuid)
RETURNS SETOF public.customers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    PERFORM public.assert_business_access(p_business_id, 'get_customers_for_sync');
    RETURN QUERY SELECT * FROM public.get_customers_for_sync_unchecked(p_business_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_loyalty_cards_for_sync(p_business_id uuid)
RETURNS SETOF public.loyalty_cards
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    PERFORM public.assert_business_access(p_business_id, 'get_loyalty_cards_for_sync');
    RETURN QUERY SELECT * FROM public.get_loyalty_cards_for_sync_unchecked(p_business_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_business_secret(p_business_id uuid, p_field text, p_value text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    PERFORM public.assert_business_access(p_business_id, 'upsert_business_secret');
    PERFORM public.upsert_business_secret_unchecked(p_business_id, p_field, p_value);
END;
$$;

DO $$
DECLARE
    v_sig text;
BEGIN
    FOREACH v_sig IN ARRAY ARRAY[
        'public.update_order_status_v3(text,text,uuid,text,timestamp with time zone)',
        'public.get_orders_history(timestamp with time zone,timestamp with time zone,uuid)',
        'public.submit_order_v3(text,text,jsonb,boolean,uuid,text,boolean,numeric,text,boolean,uuid,numeric,jsonb,numeric,integer,boolean,uuid,numeric,uuid,text,text,numeric,text,jsonb)',
        'public.confirm_order_payment(uuid,text)',
        'public.toggle_early_delivered(uuid,boolean)',
        'public.close_business_day(uuid)',
        'public.approve_pending_request(uuid,uuid)',
        'public.reject_pending_request(uuid,uuid)',
        'public.get_customers_for_sync(uuid)',
        'public.get_loyalty_cards_for_sync(uuid)',
        'public.upsert_business_secret(uuid,text,text)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', v_sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated, service_role', v_sig);
    END LOOP;

    IF to_regprocedure('public.get_business_secrets(uuid)') IS NOT NULL THEN
        REVOKE ALL ON FUNCTION public.get_business_secrets(uuid) FROM PUBLIC, anon, authenticated;
        GRANT EXECUTE ON FUNCTION public.get_business_secrets(uuid) TO service_role;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
