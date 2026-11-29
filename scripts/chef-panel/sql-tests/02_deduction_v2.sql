\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_biz uuid := '33333333-3333-3333-3333-333333333333';
  v_biz_b uuid := '66666666-6666-6666-6666-666666666666';
  v_mgr uuid := '33333333-0000-0000-0000-000000000001';
  v_menu_1 integer;
  v_menu_2 integer;
  v_inv_kg integer;
  v_inv_l integer;
  v_inv_unit integer;
  v_inv_soy integer;
  v_inv_pkg integer;
  v_inv_b integer;
  v_rec_1 integer;
  v_rec_2 integer;
  v_res jsonb;
  v_ord_id uuid;
  v_ord_b2_id uuid;
  v_oi_1 uuid;
  v_oi_2 uuid;
  v_stock numeric;
  v_cnt integer;
  v_req numeric;
  v_net numeric;
  v_explain_line text;
  v_explain_all text := '';
BEGIN
  INSERT INTO public.businesses (id, name) VALUES (v_biz, 'Test Cafe'), (v_biz_b, 'Foreign Cafe');
  INSERT INTO public.employees (id, name, access_level, is_admin, business_id, auth_user_id)
  VALUES ('33333333-0000-0000-0000-000000000002', 'Mgr', 'Admin', true, v_biz, v_mgr);

  INSERT INTO public.menu_items (name, price, category, business_id) VALUES ('Latte', 16, 'Coffee', v_biz) RETURNING id INTO v_menu_1;
  INSERT INTO public.menu_items (name, price, category, business_id) VALUES ('Salad', 44, 'Food', v_biz) RETURNING id INTO v_menu_2;

  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock) VALUES (v_biz, 'Coffee Beans', 'Dry', 'ק"ג', 100) RETURNING id INTO v_inv_kg;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock) VALUES (v_biz, 'Milk', 'Dairy', 'liter', 100) RETURNING id INTO v_inv_l;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock) VALUES (v_biz, 'Egg', 'Dairy', 'יח׳', 100) RETURNING id INTO v_inv_unit;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock) VALUES (v_biz, 'Soy Milk', 'Dairy', 'liter', 50) RETURNING id INTO v_inv_soy;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock) VALUES (v_biz, 'Cup Pack', 'Pack', 'קרטון 300', 10) RETURNING id INTO v_inv_pkg;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock) VALUES (v_biz_b, 'Foreign Syrup', 'Bar', 'liter', 25) RETURNING id INTO v_inv_b;

  -- Recipe 1: Latte = 80g beans (yield 80%, waste 10% => 80/0.8*1.1 = 110g = 0.11 kg), 250ml milk (0.25 L)
  INSERT INTO public.recipes (menu_item_id, business_id, preparation_quantity, bom_version)
  VALUES (v_menu_1, v_biz, 1, 1) RETURNING id INTO v_rec_1;
  INSERT INTO public.recipe_ingredients (recipe_id, business_id, inventory_item_id, quantity_used, unit_of_measure, qty_base, base_unit, yield_percent, waste_percent)
  VALUES
    (v_rec_1, v_biz, v_inv_kg, 0, 'ק"ג', 80, 'g', 80, 10),
    (v_rec_1, v_biz, v_inv_l, 0, 'liter', 250, 'ml', 100, 0);

  -- Recipe 2: Salad = 2 eggs (2 unit)
  INSERT INTO public.recipes (menu_item_id, business_id, preparation_quantity, bom_version)
  VALUES (v_menu_2, v_biz, 1, 1) RETURNING id INTO v_rec_2;
  INSERT INTO public.recipe_ingredients (recipe_id, business_id, inventory_item_id, quantity_used, unit_of_measure, qty_base, base_unit)
  VALUES (v_rec_2, v_biz, v_inv_unit, 0, 'יח׳', 2, 'unit');

  -- 1. submit_order_v3 new order (1 Latte + 1 Salad) including invalid & foreign modifier refs (B2)
  v_res := public.submit_order_v3(
    p_customer_name => 'Rani',
    p_items => jsonb_build_array(
      jsonb_build_object(
        'item_id', v_menu_1, 'quantity', 1, 'price', 16,
        'mods', jsonb_build_array(
          jsonb_build_object('inventory_item_id', 9999999, 'quantity', 1),
          jsonb_build_object('inventory_item_id', v_inv_b, 'quantity', 5)
        )
      ),
      jsonb_build_object('item_id', v_menu_2, 'quantity', 1, 'price', 44, 'mods', '[]'::jsonb)
    ),
    p_final_total => 60,
    p_business_id => v_biz,
    p_metadata => jsonb_build_object('source', 'edge_ocr', 'external_ref', 'ocr-ref-1')
  );
  IF (v_res->>'success')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'B2: submit_order_v3 must succeed despite bad modifier refs: %', v_res; END IF;
  v_ord_id := (v_res->>'order_id')::uuid;

  -- Bad modifier refs logged as inventory_ref_invalid & foreign stock untouched
  SELECT count(*) INTO v_cnt FROM public.inventory_deduction_events WHERE order_id = v_ord_id AND reason = 'inventory_ref_invalid';
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'B2: expected 2 inventory_ref_invalid events, got %', v_cnt; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_b;
  IF v_stock <> 25 THEN RAISE EXCEPTION 'B2: foreign business stock must remain 25, got %', v_stock; END IF;

  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_kg;
  IF v_stock <> 99.89 THEN RAISE EXCEPTION 'Expected 99.89 kg beans after yield/waste, got %', v_stock; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_l;
  IF v_stock <> 99.75 THEN RAISE EXCEPTION 'Expected 99.75 L milk, got %', v_stock; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 98 THEN RAISE EXCEPTION 'Expected 98 eggs, got %', v_stock; END IF;

  -- 2. M3 per-business external_ref uniqueness:
  --    Same external_ref in Biz B ALLOWED; duplicate external_ref in Biz A REJECTED
  v_res := public.submit_order_v3(
    p_customer_name => 'Other Biz Same Ref',
    p_items => '[]'::jsonb,
    p_final_total => 0,
    p_business_id => v_biz_b,
    p_metadata => jsonb_build_object('source', 'edge_ocr', 'external_ref', 'ocr-ref-1')
  );
  IF (v_res->>'success')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'M3: same external_ref in another business must succeed: %', v_res; END IF;

  v_res := public.submit_order_v3(
    p_customer_name => 'Dup Same Biz',
    p_items => '[]'::jsonb,
    p_final_total => 0,
    p_business_id => v_biz,
    p_metadata => jsonb_build_object('source', 'edge_ocr', 'external_ref', 'ocr-ref-1')
  );
  IF (v_res->>'success')::boolean IS TRUE THEN RAISE EXCEPTION 'M3: duplicate external_ref in same business must fail'; END IF;

  -- 3. Idempotent second call to deduct_inventory_for_order_v2 -> zero delta
  v_res := public.deduct_inventory_for_order_v2(v_ord_id, v_biz);
  IF jsonb_array_length(v_res->'applied') <> 0 THEN RAISE EXCEPTION 'Second deduct call must be no-op, got %', v_res; END IF;

  SELECT id INTO v_oi_1 FROM public.order_items WHERE order_id = v_ord_id AND menu_item_id = v_menu_1 LIMIT 1;
  SELECT id INTO v_oi_2 FROM public.order_items WHERE order_id = v_ord_id AND menu_item_id = v_menu_2 LIMIT 1;

  -- 4. Edit order: Latte qty 1 -> 2 (only delta deducted)
  v_res := public.submit_order_v3(
    p_edit_mode => true,
    p_order_id => v_ord_id,
    p_items => jsonb_build_array(
      jsonb_build_object('order_item_id', v_oi_1, 'item_id', v_menu_1, 'quantity', 2, 'price', 16, 'mods', '[]'::jsonb)
    ),
    p_final_total => 76,
    p_business_id => v_biz
  );
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_kg;
  IF v_stock <> 99.78 THEN RAISE EXCEPTION 'Edit qty->2 should deduct 0.11 more (99.78), got %', v_stock; END IF;

  -- 5. Edit down + swap modifier (inhibits regular milk, adds soy milk)
  v_res := public.submit_order_v3(
    p_edit_mode => true,
    p_order_id => v_ord_id,
    p_items => jsonb_build_array(
      jsonb_build_object(
        'order_item_id', v_oi_1,
        'item_id', v_menu_1,
        'quantity', 1,
        'price', 16,
        'mods', jsonb_build_array(jsonb_build_object('inventory_item_id', v_inv_soy, 'quantity', 0.25, 'inhibits_ingredient_id', v_inv_l))
      )
    ),
    p_final_total => 60,
    p_business_id => v_biz
  );
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_l;
  IF v_stock <> 100 THEN RAISE EXCEPTION 'Inhibited regular milk must return to 100, got %', v_stock; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_soy;
  IF v_stock <> 49.75 THEN RAISE EXCEPTION 'Soy milk should be 49.75, got %', v_stock; END IF;

  -- 6. B3: Whole-order cancel via direct UPDATE orders -> restores ALL remaining stock (beans + soy + eggs)
  UPDATE public.orders SET order_status = 'cancelled' WHERE id = v_ord_id;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_kg;
  IF v_stock <> 100 THEN RAISE EXCEPTION 'B3 direct cancel must restore beans to 100, got %', v_stock; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_soy;
  IF v_stock <> 50 THEN RAISE EXCEPTION 'B3 direct cancel must restore soy to 50, got %', v_stock; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 100 THEN RAISE EXCEPTION 'B3 direct cancel must restore eggs to 100, got %', v_stock; END IF;

  -- Repeating cancel is idempotent (stock stays exact)
  v_res := public.deduct_inventory_for_order_v2(v_ord_id, v_biz);
  IF jsonb_array_length(v_res->'applied') <> 0 THEN RAISE EXCEPTION 'B3 repeat cancel must be no-op'; END IF;

  -- B3: Un-cancel -> re-deducts exact stock
  UPDATE public.orders SET order_status = 'in_progress' WHERE id = v_ord_id;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_kg;
  IF v_stock <> 99.89 THEN RAISE EXCEPTION 'B3 un-cancel must re-deduct beans to 99.89, got %', v_stock; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 98 THEN RAISE EXCEPTION 'B3 un-cancel must re-deduct eggs to 98, got %', v_stock; END IF;

  -- B3: Whole-order cancel via update_order_status_v3 -> restores all stock once (also triggers order_items update idempotently)
  PERFORM public.update_order_status_v3(v_ord_id::text, 'cancelled', v_biz, 'cancelled', now());
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_kg;
  IF v_stock <> 100 THEN RAISE EXCEPTION 'B3 update_order_status_v3 cancel must restore beans to 100, got %', v_stock; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_soy;
  IF v_stock <> 50 THEN RAISE EXCEPTION 'B3 update_order_status_v3 cancel must restore soy to 50, got %', v_stock; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 100 THEN RAISE EXCEPTION 'B3 update_order_status_v3 cancel must restore eggs to 100, got %', v_stock; END IF;

  -- Un-cancel back to active, then test order_items direct UPDATE trigger + p_cancelled_items
  UPDATE public.orders SET order_status = 'in_progress' WHERE id = v_ord_id;
  UPDATE public.order_items SET item_status = 'in_progress' WHERE order_id = v_ord_id;
  -- Direct order_items quantity bump on Salad 1 -> 2 should deduct 2 more eggs (98 -> 96)
  UPDATE public.order_items SET quantity = 2 WHERE id = v_oi_2;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 96 THEN RAISE EXCEPTION 'B3 order_items trigger qty=2 expected 96 eggs, got %', v_stock; END IF;

  -- Item cancel via submit_order_v3 p_cancelled_items
  v_res := public.submit_order_v3(
    p_edit_mode => true,
    p_order_id => v_ord_id,
    p_items => '[]'::jsonb,
    p_cancelled_items => jsonb_build_array(jsonb_build_object('id', v_oi_1), jsonb_build_object('id', v_oi_2)),
    p_final_total => 0,
    p_business_id => v_biz
  );
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 100 THEN RAISE EXCEPTION 'p_cancelled_items must restore eggs to 100, got %', v_stock; END IF;

  -- 7. M1: Floored stock ledger & exact return
  -- Set eggs to 1; order Salad (wants 2 eggs). Should deduct 1 (floored from 2), record qty_stock_net=1, qty_stock_requested=2, then cancel restores ONLY 1!
  UPDATE public.inventory_items SET current_stock = 1 WHERE id = v_inv_unit;
  v_res := public.submit_order_v3(
    p_customer_name => 'Floor Test',
    p_items => jsonb_build_array(jsonb_build_object('item_id', v_menu_2, 'quantity', 1, 'price', 44, 'mods', '[]'::jsonb)),
    p_final_total => 44,
    p_business_id => v_biz
  );
  v_ord_b2_id := (v_res->>'order_id')::uuid;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 0 THEN RAISE EXCEPTION 'M1 floored stock expected 0 eggs, got %', v_stock; END IF;
  SELECT qty_stock_net, qty_stock_requested INTO v_net, v_req FROM public.inventory_deductions WHERE order_id = v_ord_b2_id AND inventory_item_id = v_inv_unit;
  IF v_net <> 1 OR v_req <> 2 THEN RAISE EXCEPTION 'M1 expected net=1, requested=2, got net=%, req=%', v_net, v_req; END IF;
  SELECT count(*) INTO v_cnt FROM public.inventory_deduction_events WHERE order_id = v_ord_b2_id AND floored = true AND reason = 'floored';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'M1 expected 1 floored event, got %', v_cnt; END IF;

  -- Idempotent second call stays no-op
  v_res := public.deduct_inventory_for_order_v2(v_ord_b2_id, v_biz);
  IF jsonb_array_length(v_res->'applied') <> 0 THEN RAISE EXCEPTION 'M1 repeat deduct must be no-op'; END IF;

  -- Cancel returns ONLY the actual taken 1 (not requested 2!)
  UPDATE public.orders SET order_status = 'cancelled' WHERE id = v_ord_b2_id;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 1 THEN RAISE EXCEPTION 'M1 cancel must restore ONLY actual taken amount (1), got %', v_stock; END IF;
  UPDATE public.inventory_items SET current_stock = 100 WHERE id = v_inv_unit;

  -- 7A. N1 & N2: No retroactive shortfall retry on restock + ready/completed bumps fire ZERO deduction events
  -- Case 1: stock 0 -> order wants 2 eggs -> net=0, req=2, stock stays 0
  UPDATE public.inventory_items SET current_stock = 0 WHERE id = v_inv_unit;
  v_res := public.submit_order_v3(
    p_customer_name => 'N1 Zero Stock',
    p_items => jsonb_build_array(jsonb_build_object('item_id', v_menu_2, 'quantity', 1, 'price', 44, 'mods', '[]'::jsonb)),
    p_final_total => 44,
    p_business_id => v_biz
  );
  v_ord_b2_id := (v_res->>'order_id')::uuid;
  SELECT qty_stock_net, qty_stock_requested INTO v_net, v_req FROM public.inventory_deductions WHERE order_id = v_ord_b2_id AND inventory_item_id = v_inv_unit;
  IF v_net <> 0 OR v_req <> 2 THEN RAISE EXCEPTION 'N1 Case 1 expected net=0 req=2, got net=% req=%', v_net, v_req; END IF;

  -- Restock to 10, then bump KDS item to ready and order to completed via update_order_status_v3
  UPDATE public.inventory_items SET current_stock = 10 WHERE id = v_inv_unit;
  SELECT count(*) INTO v_cnt FROM public.inventory_deduction_events WHERE order_id = v_ord_b2_id;
  UPDATE public.order_items SET item_status = 'ready' WHERE order_id = v_ord_b2_id;
  PERFORM public.update_order_status_v3(v_ord_b2_id::text, 'completed', v_biz, 'completed', now());

  -- N2: No new events from ready/completed transitions
  IF (SELECT count(*) FROM public.inventory_deduction_events WHERE order_id = v_ord_b2_id) <> v_cnt THEN
    RAISE EXCEPTION 'N2: plain ready/completed bumps must not add inventory_deduction_events';
  END IF;
  -- N1: Stock MUST stay 10 (shortfall not retried retroactively)
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 10 THEN RAISE EXCEPTION 'N1 Case 1: stock must stay 10 after restock + KDS bumps, got %', v_stock; END IF;
  -- Cancel -> stock still 10 (0 was taken)
  UPDATE public.orders SET order_status = 'cancelled' WHERE id = v_ord_b2_id;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 10 THEN RAISE EXCEPTION 'N1 Case 1 cancel: nothing taken so stock must stay 10, got %', v_stock; END IF;

  -- Case 2: stock 1 -> order wants 2 (net=1, req=2, stock=0) -> restock to 10 -> KDS bump -> stock stays 10 -> cancel returns exact 1 -> stock becomes 11
  UPDATE public.inventory_items SET current_stock = 1 WHERE id = v_inv_unit;
  v_res := public.submit_order_v3(
    p_customer_name => 'N1 Partial Stock',
    p_items => jsonb_build_array(jsonb_build_object('item_id', v_menu_2, 'quantity', 1, 'price', 44, 'mods', '[]'::jsonb)),
    p_final_total => 44,
    p_business_id => v_biz
  );
  v_ord_b2_id := (v_res->>'order_id')::uuid;
  UPDATE public.inventory_items SET current_stock = 10 WHERE id = v_inv_unit;
  UPDATE public.order_items SET item_status = 'ready' WHERE order_id = v_ord_b2_id;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 10 THEN RAISE EXCEPTION 'N1 Case 2: stock must stay 10 on bump, got %', v_stock; END IF;
  UPDATE public.orders SET order_status = 'cancelled' WHERE id = v_ord_b2_id;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 11 THEN RAISE EXCEPTION 'N1 Case 2 cancel: expected 11 (exact net=1 returned), got %', v_stock; END IF;
  UPDATE public.inventory_items SET current_stock = 100 WHERE id = v_inv_unit;

  -- 8. B2: Forced exception inside deduction must NOT fail submit_order_v3 and must log to inventory_deduction_errors
  CREATE OR REPLACE FUNCTION public._tmp_boom_deduct() RETURNS trigger LANGUAGE plpgsql AS $boom$
  BEGIN
    IF coalesce(current_setting('chef_panel.test_force_boom', true), '') = 'on' THEN
      RAISE EXCEPTION 'forced_deduction_boom';
    END IF;
    RETURN NEW;
  END;
  $boom$;
  DROP TRIGGER IF EXISTS _tmp_trg_boom ON public.inventory_deductions;
  CREATE TRIGGER _tmp_trg_boom BEFORE INSERT ON public.inventory_deductions
  FOR EACH ROW EXECUTE FUNCTION public._tmp_boom_deduct();

  PERFORM set_config('chef_panel.test_force_boom', 'on', true);
  v_res := public.submit_order_v3(
    p_customer_name => 'Resilient POS Order',
    p_items => jsonb_build_array(jsonb_build_object('item_id', v_menu_2, 'quantity', 1, 'price', 44, 'mods', '[]'::jsonb)),
    p_final_total => 44,
    p_business_id => v_biz
  );
  PERFORM set_config('chef_panel.test_force_boom', 'off', true);
  DROP TRIGGER IF EXISTS _tmp_trg_boom ON public.inventory_deductions;
  DROP FUNCTION IF EXISTS public._tmp_boom_deduct();

  IF (v_res->>'success')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'B2: submit_order_v3 MUST commit and return success=true even on forced deduction exception: %', v_res;
  END IF;
  SELECT count(*) INTO v_cnt FROM public.orders WHERE id = (v_res->>'order_id')::uuid;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'B2: order must be persisted'; END IF;
  SELECT count(*) INTO v_cnt FROM public.inventory_deduction_errors WHERE order_id = (v_res->>'order_id')::uuid AND message LIKE '%forced_deduction_boom%';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'B2: expected logged row in inventory_deduction_errors'; END IF;

  -- 9. Anon kiosk order (auth.uid() NULL, p_business_id set)
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SET LOCAL ROLE anon;
  v_res := public.submit_order_v3(
    p_customer_name => 'Kiosk Guest',
    p_items => jsonb_build_array(jsonb_build_object('item_id', v_menu_2, 'quantity', 1, 'price', 44, 'mods', '[]'::jsonb)),
    p_final_total => 44,
    p_business_id => v_biz
  );
  RESET ROLE;
  IF (v_res->>'success')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'Anon kiosk submit_order_v3 failed: %', v_res; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv_unit;
  IF v_stock <> 98 THEN RAISE EXCEPTION 'Anon kiosk order expected 98 eggs, got %', v_stock; END IF;

  -- 10. M2: 100k-row ledger index-scan verification + EXPLAIN printout
  WITH gen_orders AS (
    INSERT INTO public.orders (business_id, order_status, total_amount)
    SELECT v_biz, 'completed', 10 FROM generate_series(1, 100000)
    RETURNING id
  ),
  numbered_orders AS (
    SELECT id AS oid, row_number() OVER () AS rn FROM gen_orders
  ),
  gen_items AS (
    INSERT INTO public.order_items (order_id, menu_item_id, quantity, price, business_id, item_status)
    SELECT oid, v_menu_2, 1, 10, v_biz, 'completed' FROM numbered_orders
    RETURNING id, order_id
  )
  INSERT INTO public.inventory_deductions (business_id, order_id, order_item_id, inventory_item_id, source, qty_stock_net, qty_stock_requested)
  SELECT v_biz, gi.order_id, gi.id, v_inv_unit, 'recipe', 2, 2 FROM gen_items gi;

  ANALYZE public.inventory_deductions;

  FOR v_explain_line IN
    EXECUTE format($exp$
      EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
      WITH order_ledger AS MATERIALIZED (
        SELECT id, order_item_id, inventory_item_id, source, qty_stock_net, qty_stock_requested
        FROM public.inventory_deductions
        WHERE order_id = %L::uuid
      )
      SELECT l.order_item_id, l.qty_stock_net FROM order_ledger l
    $exp$, v_ord_id)
  LOOP
    v_explain_all := v_explain_all || E'
' || v_explain_line;
  END LOOP;

  RAISE NOTICE 'M2 EXPLAIN 100k ledger:%', v_explain_all;
  IF v_explain_all NOT LIKE '%inventory_deductions_order_idx%' OR v_explain_all LIKE '%Seq Scan on inventory_deductions%' THEN
    RAISE EXCEPTION 'M2 failed: expected index scan on inventory_deductions_order_idx without Seq Scan, got:%', v_explain_all;
  END IF;

  RAISE NOTICE '02_deduction_v2.sql PASSED ALL ASSERTIONS';
END $$;

-- Unresolved unit test block
DO $$
DECLARE
  v_biz uuid := '44444444-4444-4444-4444-444444444444';
  v_menu integer;
  v_inv integer;
  v_rec integer;
  v_ord uuid;
  v_res jsonb;
  v_cnt integer;
  v_stock numeric;
BEGIN
  INSERT INTO public.businesses (id, name) VALUES (v_biz, 'Unresolved Cafe');
  INSERT INTO public.menu_items (name, price, category, business_id) VALUES ('Drink', 12, 'Cold', v_biz) RETURNING id INTO v_menu;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock) VALUES (v_biz, 'Syrup', 'Bar', 'מ"ל', 500) RETURNING id INTO v_inv;
  INSERT INTO public.recipes (menu_item_id, business_id, preparation_quantity) VALUES (v_menu, v_biz, 1) RETURNING id INTO v_rec;
  INSERT INTO public.recipe_ingredients (recipe_id, business_id, inventory_item_id, quantity_used, unit_of_measure, qty_base, base_unit)
  VALUES (v_rec, v_biz, v_inv, 0, 'מ"ל', 30, 'ml');

  UPDATE public.inventory_items SET unit = 'מארז', base_unit = NULL WHERE id = v_inv;

  INSERT INTO public.orders (business_id, order_status, total_amount) VALUES (v_biz, 'in_progress', 12) RETURNING id INTO v_ord;
  INSERT INTO public.order_items (order_id, menu_item_id, quantity, price, business_id, item_status) VALUES (v_ord, v_menu, 1, 12, v_biz, 'in_progress');

  v_res := public.deduct_inventory_for_order_v2(v_ord, v_biz);
  IF jsonb_array_length(v_res->'unresolved') <> 1 THEN RAISE EXCEPTION 'Expected 1 unresolved item, got %', v_res; END IF;
  SELECT current_stock INTO v_stock FROM public.inventory_items WHERE id = v_inv;
  IF v_stock <> 500 THEN RAISE EXCEPTION 'Unresolved unit must NOT deduct guessed stock, got %', v_stock; END IF;
  SELECT count(*) INTO v_cnt FROM public.inventory_deduction_events WHERE order_id = v_ord AND reason = 'bom_unresolved';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected bom_unresolved audit event'; END IF;

  RAISE NOTICE '02_deduction_v2.sql UNRESOLVED BLOCK PASSED';
END $$;

ROLLBACK;
