-- 004_loyalty.sql
-- PROPOSED, NOT APPLIED. Requires 001. Apply before 006. See README.md.
--
-- handle_loyalty_purchase(p_phone, p_order_id, p_items_count, p_redeemed_count, p_business_id)
-- is the overload the POS calls. Problems fixed:
--   * the card was looked up by phone only, so a customer with cards at two businesses got
--     points on whichever card came first;
--   * no row lock and a check-then-insert idempotency test, so two concurrent calls for one
--     order could both credit it;
--   * points_balance only ever grew. The 9+1 card gives the 10th drink free at the purchase
--     that completes the card, so the stored balance is now kept on the current card (0-9).
--     Existing balances of 10+ are normalised on the next purchase (balance % 10 carries over).
--     The POS reads balance % 10 already (lib/loyaltyCard.js), before and after this file.
--   * the transaction now records the drinks given free (from the 9+1 rule if the caller
--     passed fewer).
-- handle_loyalty_adjustment(phone_number, order_id, points_delta, current_user_id, redeemed_delta)
-- inserted transaction_type 'adjustment', which loyalty_transactions_transaction_type_check
-- rejects, so every edit-mode loyalty correction failed. It now uses 'manual_adjustment' and
-- records business_id.
-- Idempotent. Previous definitions are saved for 004_loyalty.rollback.sql.

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.security_migration_log') IS NULL THEN
        RAISE EXCEPTION 'Apply 001_tenant_guard_foundation.sql first';
    END IF;
    IF to_regprocedure('public.handle_loyalty_purchase(text,uuid,integer,integer,uuid)') IS NULL THEN
        RAISE EXCEPTION 'handle_loyalty_purchase(text,uuid,integer,integer,uuid) not found; check the deployed signature';
    END IF;

    INSERT INTO public.security_migration_log (migration, object, previous_definition)
    SELECT '004_loyalty', sig, pg_get_functiondef(to_regprocedure(sig))
    FROM unnest(ARRAY[
        'public.handle_loyalty_purchase(text,uuid,integer,integer,uuid)',
        'public.handle_loyalty_adjustment(text,uuid,integer,uuid,integer)'
    ]) AS sig
    WHERE to_regprocedure(sig) IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.security_migration_log l
          WHERE l.migration = '004_loyalty' AND l.object = sig
      );
END $$;

CREATE OR REPLACE FUNCTION public.handle_loyalty_purchase(
    p_phone text,
    p_order_id uuid,
    p_items_count integer,
    p_redeemed_count integer DEFAULT 0,
    p_business_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_business_id uuid := p_business_id;
    v_items integer := GREATEST(COALESCE(p_items_count, 0), 0);
    v_card public.loyalty_cards%ROWTYPE;
    v_stamps integer;
    v_free integer;
    v_redeemed integer;
    v_new_balance integer;
BEGIN
    IF p_phone IS NULL OR length(regexp_replace(p_phone, '\D', '', 'g')) < 9 THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid phone');
    END IF;

    IF v_business_id IS NULL AND p_order_id IS NOT NULL THEN
        SELECT o.business_id INTO v_business_id FROM public.orders o WHERE o.id = p_order_id;
    END IF;
    IF v_business_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'business_id is required');
    END IF;
    PERFORM public.assert_business_access(v_business_id, 'handle_loyalty_purchase');

    -- One credit per order, also when two devices (or the server and a client) race.
    IF p_order_id IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('loyalty_purchase:' || p_order_id::text, 0));
        IF EXISTS (
            SELECT 1 FROM public.loyalty_transactions t
            WHERE t.order_id = p_order_id AND t.transaction_type = 'purchase'
        ) THEN
            RETURN jsonb_build_object(
                'success', true,
                'message', 'Transaction already recorded (Idempotent)',
                'added_points', 0,
                'existing', true
            );
        END IF;
    END IF;

    INSERT INTO public.loyalty_cards (customer_phone, business_id, points_balance, total_coffees_purchased, total_free_coffees_redeemed)
    VALUES (p_phone, v_business_id, 0, 0, 0)
    ON CONFLICT (customer_phone, business_id) DO NOTHING;

    SELECT * INTO v_card
    FROM public.loyalty_cards c
    WHERE c.customer_phone = p_phone AND c.business_id = v_business_id
    FOR UPDATE;

    v_stamps := GREATEST(COALESCE(v_card.points_balance, 0), 0) % 10;
    v_free := (v_stamps + v_items) / 10;
    v_new_balance := (v_stamps + v_items) % 10;
    v_redeemed := GREATEST(COALESCE(p_redeemed_count, 0), v_free);

    UPDATE public.loyalty_cards
    SET points_balance = v_new_balance,
        total_coffees_purchased = COALESCE(total_coffees_purchased, 0) + v_items,
        total_free_coffees_redeemed = COALESCE(total_free_coffees_redeemed, 0) + v_redeemed,
        free_coffees = 0,
        last_updated = now()
    WHERE id = v_card.id;

    INSERT INTO public.loyalty_transactions (
        card_id, order_id, business_id, change_amount, points_earned, points_redeemed, transaction_type
    ) VALUES (
        v_card.id, p_order_id, v_business_id, v_items, v_items, v_redeemed, 'purchase'
    );

    RETURN jsonb_build_object(
        'success', true,
        'new_balance', v_new_balance,
        'added_points', v_items,
        'free_drinks', v_free,
        'card_id', v_card.id,
        'total_purchased', COALESCE(v_card.total_coffees_purchased, 0) + v_items
    );
END;
$$;

DO $$
BEGIN
    IF to_regprocedure('public.handle_loyalty_adjustment(text,uuid,integer,uuid,integer)') IS NULL THEN
        RAISE NOTICE 'handle_loyalty_adjustment(text,uuid,integer,uuid,integer) not found; skipped';
        RETURN;
    END IF;

    EXECUTE $fn$
    CREATE OR REPLACE FUNCTION public.handle_loyalty_adjustment(
        phone_number text,
        order_id uuid,
        points_delta integer,
        current_user_id uuid DEFAULT NULL::uuid,
        redeemed_delta integer DEFAULT 0
    )
    RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, extensions, pg_temp
    AS $body$
    DECLARE
        v_business_id uuid;
        v_card_id uuid;
        v_current_points integer;
        v_new_points integer;
    BEGIN
        SELECT o.business_id INTO v_business_id FROM public.orders o WHERE o.id = handle_loyalty_adjustment.order_id;
        IF v_business_id IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'Order not found');
        END IF;
        PERFORM public.assert_business_access(v_business_id, 'handle_loyalty_adjustment');

        SELECT c.id, c.points_balance INTO v_card_id, v_current_points
        FROM public.loyalty_cards c
        WHERE c.customer_phone = handle_loyalty_adjustment.phone_number AND c.business_id = v_business_id
        FOR UPDATE;
        IF v_card_id IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'Card not found');
        END IF;

        v_new_points := (((GREATEST(COALESCE(v_current_points, 0), 0) % 10) + COALESCE(points_delta, 0)) % 10 + 10) % 10;

        UPDATE public.loyalty_cards
        SET points_balance = v_new_points,
            free_coffees = 0,
            total_free_coffees_redeemed = GREATEST(COALESCE(total_free_coffees_redeemed, 0) + COALESCE(redeemed_delta, 0), 0),
            last_updated = now()
        WHERE id = v_card_id;

        UPDATE public.customers
        SET loyalty_coffee_count = v_new_points
        WHERE customers.phone_number = handle_loyalty_adjustment.phone_number AND customers.business_id = v_business_id;

        INSERT INTO public.loyalty_transactions (
            card_id, order_id, business_id, change_amount, points_earned, points_redeemed, transaction_type, created_by
        ) VALUES (
            v_card_id, handle_loyalty_adjustment.order_id, v_business_id, COALESCE(points_delta, 0),
            GREATEST(COALESCE(points_delta, 0), 0), COALESCE(redeemed_delta, 0), 'manual_adjustment', current_user_id
        );

        RETURN jsonb_build_object('success', true, 'newPoints', v_new_points, 'newFreeCoffees', 0);
    END;
    $body$;
    $fn$;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
