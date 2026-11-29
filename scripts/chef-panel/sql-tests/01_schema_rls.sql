\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_biz_a uuid := '11111111-1111-1111-1111-111111111111';
  v_biz_b uuid := '22222222-2222-2222-2222-222222222222';
  v_auth_a_mgr uuid := 'aaaaaaaa-0000-0000-0000-000000000001';
  v_auth_a_wrk uuid := 'aaaaaaaa-0000-0000-0000-000000000002';
  v_auth_b_mgr uuid := 'bbbbbbbb-0000-0000-0000-000000000001';
  v_menu_a integer;
  v_menu_a_legacy integer;
  v_menu_b integer;
  v_inv_kg integer;
  v_inv_g integer;
  v_inv_l integer;
  v_inv_ml integer;
  v_inv_unit integer;
  v_inv_pkg integer;
  v_inv_pkg_ok integer;
  v_inv_wpu integer;
  v_inv_upk integer;
  v_inv_b integer;
  v_res jsonb;
  v_cnt integer;
  v_vis_id uuid;
  v_vis_b_id uuid;
  v_ri_id integer;
  v_ri_b_id integer;
  v_rec_b_id integer;
  v_err boolean;
  v_card jsonb;
BEGIN
  -- 0. Verify legacy permissive policies were completely dropped (B1)
  SELECT count(*) INTO v_cnt
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename IN ('recipes', 'recipe_ingredients')
    AND policyname IN ('Allow All Authenticated Recipes', 'Allow All Authenticated Ingredients', 'recipe_ingredients_access');
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'Legacy permissive policies still exist (count=%)', v_cnt;
  END IF;

  INSERT INTO public.businesses (id, name) VALUES (v_biz_a, 'Biz A'), (v_biz_b, 'Biz B')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.employees (id, name, access_level, is_admin, business_id, auth_user_id) VALUES
    ('11111111-0000-0000-0000-000000000001', 'Mgr A', 'Manager', false, v_biz_a, v_auth_a_mgr),
    ('11111111-0000-0000-0000-000000000002', 'Wrk A', 'Worker', false, v_biz_a, v_auth_a_wrk),
    ('22222222-0000-0000-0000-000000000001', 'Mgr B', 'Manager', false, v_biz_b, v_auth_b_mgr)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.menu_items (name, price, category, business_id)
  VALUES ('Sabich A', 42, 'Bowls', v_biz_a) RETURNING id INTO v_menu_a;
  INSERT INTO public.menu_items (name, price, category, business_id)
  VALUES ('Legacy Shake A', 24, 'Drinks', v_biz_a) RETURNING id INTO v_menu_a_legacy;
  INSERT INTO public.menu_items (name, price, category, business_id)
  VALUES ('Toast B', 30, 'Toasts', v_biz_b) RETURNING id INTO v_menu_b;

  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock)
  VALUES (v_biz_a, 'Tahini KG', 'Pantry', 'ק"ג', 10) RETURNING id INTO v_inv_kg;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock)
  VALUES (v_biz_a, 'Rocket G', 'Produce', 'גרם', 1000) RETURNING id INTO v_inv_g;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock)
  VALUES (v_biz_a, 'Milk L', 'Dairy', 'liter', 10) RETURNING id INTO v_inv_l;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock)
  VALUES (v_biz_a, 'Syrup ML', 'Bar', 'מ"ל', 1000) RETURNING id INTO v_inv_ml;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock)
  VALUES (v_biz_a, 'Egg Unit', 'Dairy', 'יח׳', 100) RETURNING id INTO v_inv_unit;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock)
  VALUES (v_biz_a, 'Box Unresolved', 'Dry', 'קרטון 300', 5) RETURNING id INTO v_inv_pkg;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock, bom_base_unit, base_per_stock_unit)
  VALUES (v_biz_a, 'Box Resolved', 'Dry', 'קרטון 300', 5, 'unit', 300) RETURNING id INTO v_inv_pkg_ok;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock, weight_per_unit)
  VALUES (v_biz_a, 'Avocado WPU', 'Produce', 'יח׳', 20, 150) RETURNING id INTO v_inv_wpu;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock, units_per_kg)
  VALUES (v_biz_a, 'Tomato UPK', 'Produce', 'יח׳', 20, 4) RETURNING id INTO v_inv_upk;
  INSERT INTO public.inventory_items (business_id, name, category, unit, current_stock)
  VALUES (v_biz_b, 'Cheese B', 'Dairy', 'ק"ג', 10) RETURNING id INTO v_inv_b;

  -- Legacy orphan link matching menu_item_id directly (L2): one Biz A item + one Biz B item on same recipe_id
  INSERT INTO public.recipes (id, menu_item_id, preparation_quantity, business_id)
  VALUES (v_menu_a_legacy, v_menu_b, 1, NULL) ON CONFLICT DO NOTHING;
  INSERT INTO public.recipe_ingredients (recipe_id, inventory_item_id, quantity_used, unit_of_measure, business_id)
  VALUES
    (v_menu_a_legacy, v_inv_l, 0.2, 'liter', NULL),
    (v_menu_a_legacy, v_inv_b, 0.5, 'ק"ג', NULL);
  UPDATE public.recipe_ingredients SET business_id = NULL WHERE recipe_id = v_menu_a_legacy;
  PERFORM setval('public.recipes_id_seq'::regclass, GREATEST(1000, v_menu_a_legacy + 10));

  -- Seed a Biz B recipe + ingredient + visual to verify cross-business attacks (B1, H1, H2)
  INSERT INTO public.recipes (menu_item_id, business_id, preparation_quantity)
  VALUES (v_menu_b, v_biz_b, 1) RETURNING id INTO v_rec_b_id;
  INSERT INTO public.recipe_ingredients (recipe_id, business_id, inventory_item_id, quantity_used, unit_of_measure, qty_base, base_unit)
  VALUES (v_rec_b_id, v_biz_b, v_inv_b, 0, 'ק"ג', 100, 'g') RETURNING id INTO v_ri_b_id;
  INSERT INTO public.dish_visuals (business_id, menu_item_id, kind, image_url, is_current)
  VALUES (v_biz_b, v_menu_b, 'knolling', 'data:image/webp;base64,BBBB', true) RETURNING id INTO v_vis_b_id;

  -- 1. to_stock_units checks
  IF public.to_stock_units(60, 'g', v_inv_kg) <> 0.06 THEN RAISE EXCEPTION 'kg conversion failed'; END IF;
  IF public.to_stock_units(25, 'g', v_inv_g) <> 25 THEN RAISE EXCEPTION 'gram conversion failed'; END IF;
  IF public.to_stock_units(250, 'ml', v_inv_l) <> 0.25 THEN RAISE EXCEPTION 'liter conversion failed'; END IF;
  IF public.to_stock_units(50, 'ml', v_inv_ml) <> 50 THEN RAISE EXCEPTION 'ml conversion failed'; END IF;
  IF public.to_stock_units(2, 'unit', v_inv_unit) <> 2 THEN RAISE EXCEPTION 'unit conversion failed'; END IF;
  IF public.to_stock_units(15, 'g', v_inv_pkg) IS NOT NULL THEN RAISE EXCEPTION 'package without factor must be NULL'; END IF;
  IF public.to_stock_units(150, 'unit', v_inv_pkg_ok) <> 0.5 THEN RAISE EXCEPTION 'package with factor failed'; END IF;
  IF public.to_stock_units(75, 'g', v_inv_wpu) <> 0.5 THEN RAISE EXCEPTION 'weight_per_unit failed'; END IF;
  IF public.to_stock_units(250, 'g', v_inv_upk) <> 1 THEN RAISE EXCEPTION 'units_per_kg failed'; END IF;
  IF scale(public.to_stock_units(100, 'g', v_inv_wpu)) > 4 THEN RAISE EXCEPTION 'N4: to_stock_units scale exceeded 4 decimals: %', public.to_stock_units(100, 'g', v_inv_wpu); END IF;
  IF public.to_stock_units(100, 'g', v_inv_wpu) <> 0.6667 THEN RAISE EXCEPTION 'N4: expected round(..., 4) = 0.6667, got %', public.to_stock_units(100, 'g', v_inv_wpu); END IF;
  IF public.to_stock_units(100, 'ml', v_inv_kg) IS NOT NULL THEN RAISE EXCEPTION 'cross-dimension g vs ml must be NULL'; END IF;

  -- 2. Manager A creates BOM + visual + anchors
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth_a_mgr, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_auth_a_mgr::text, true);
  SET LOCAL ROLE authenticated;

  v_res := public.save_dish_bom(
    v_biz_a,
    v_menu_a,
    jsonb_build_object(
      'instructions', 'Prep then assemble',
      'yield_percent', 100,
      'source', 'manual',
      'ingredients', jsonb_build_array(
        jsonb_build_object('inventory_item_id', v_inv_kg, 'qty_base', 60, 'base_unit', 'g', 'sort_order', 0, 'display_name_he', 'טחינה גולמית'),
        jsonb_build_object('inventory_item_id', v_inv_g, 'qty_base', 25, 'base_unit', 'g', 'sort_order', 1, 'display_name_he', 'עלי רוקט')
      ),
      'steps', jsonb_build_array(
        jsonb_build_object('phase', 'assembly', 'step_order', 1, 'title', 'זילוף', 'instruction', 'לזלף טחינה', 'quantity_grams', 60, 'duration_seconds', 20)
      )
    ),
    0, NULL, NULL
  );
  IF (v_res->>'bom_version')::int <> 1 THEN RAISE EXCEPTION 'Expected bom_version 1'; END IF;

  RESET ROLE;
  SELECT id INTO v_ri_id
  FROM public.recipe_ingredients
  WHERE recipe_id = (SELECT id FROM public.recipes WHERE menu_item_id = v_menu_a LIMIT 1)
    AND inventory_item_id = v_inv_kg;
  SELECT count(*) INTO v_cnt FROM public.recipe_ingredients WHERE id = v_ri_id AND quantity_used = 0.06;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'Trigger did not derive quantity_used = 0.06'; END IF;

  -- Save visual as Mgr A
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth_a_mgr, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_auth_a_mgr::text, true);
  SET LOCAL ROLE authenticated;
  v_res := public.save_dish_visual(
    v_biz_a, v_menu_a, 'knolling', 'data:image/webp;base64,AAAA',
    '{"width":512,"height":384,"layout":"grid","grid_cols":2,"grid_rows":1,"surface":"stainless"}'::jsonb,
    jsonb_build_array(jsonb_build_object('recipe_ingredient_id', v_ri_id, 'x', 0.25, 'y', 0.5, 'label_side', 'end', 'placement', 'grid')),
    NULL, NULL
  );
  v_vis_id := (v_res->>'visual_id')::uuid;
  IF v_vis_id IS NULL THEN RAISE EXCEPTION 'Visual save failed'; END IF;

  -- 3. Cross-business attack tests by Mgr A against Biz B (H1, H2, set_inventory_unit_conversion, get_*)
  -- H2: save_dish_bom with Biz B's inventory_item_id rejected
  v_err := false;
  BEGIN
    PERFORM public.save_dish_bom(
      v_biz_a, v_menu_a,
      jsonb_build_object('ingredients', jsonb_build_array(jsonb_build_object('inventory_item_id', v_inv_b, 'qty_base', 10, 'base_unit', 'g'))),
      1, NULL, NULL
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%inventory_item_not_in_business%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'H2: cross-business inventory item must be rejected in save_dish_bom'; END IF;

  -- H2: invalid step phase rejected
  v_err := false;
  BEGIN
    PERFORM public.save_dish_bom(
      v_biz_a, v_menu_a,
      jsonb_build_object('ingredients', '[]'::jsonb, 'steps', jsonb_build_array(jsonb_build_object('phase', 'bogus', 'instruction', 'x'))),
      1, NULL, NULL
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%invalid_step_phase%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'H2: invalid step phase must be rejected'; END IF;

  -- H1: save_dish_visual on Biz B menu item rejected
  v_err := false;
  BEGIN
    PERFORM public.save_dish_visual(v_biz_a, v_menu_b, 'knolling', 'data:image/webp;base64,AAAA', '{}'::jsonb, '[]'::jsonb, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%menu_item_not_found%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'H1: save_dish_visual on Biz B menu item must be rejected'; END IF;

  -- H1: save_dish_visual bad image_url rejected
  v_err := false;
  BEGIN
    PERFORM public.save_dish_visual(v_biz_a, v_menu_a, 'knolling', 'https://evil.example/payload.png', '{}'::jsonb, '[]'::jsonb, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%invalid_image_url%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'H1: invalid external image_url must be rejected'; END IF;

  -- H1: save_dish_visual with Biz B recipe_ingredient_id anchor rejected
  v_err := false;
  BEGIN
    PERFORM public.save_dish_visual(
      v_biz_a, v_menu_a, 'knolling', 'data:image/webp;base64,AAAA', '{}'::jsonb,
      jsonb_build_array(jsonb_build_object('recipe_ingredient_id', v_ri_b_id, 'x', 0.5, 'y', 0.5)), NULL, NULL
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%anchor_ingredient_not_in_recipe%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'H1: cross-business anchor in save_dish_visual must be rejected'; END IF;

  -- H1: save_dish_anchors on Biz B visual rejected
  v_err := false;
  BEGIN
    PERFORM public.save_dish_anchors(v_vis_b_id, '[]'::jsonb, NULL, NULL);
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'H1: save_dish_anchors on Biz B visual must be rejected'; END IF;

  -- H1: save_dish_anchors on Biz A visual with Biz B recipe_ingredient_id rejected
  v_err := false;
  BEGIN
    PERFORM public.save_dish_anchors(
      v_vis_id,
      jsonb_build_array(jsonb_build_object('recipe_ingredient_id', v_ri_b_id, 'x', 0.2, 'y', 0.2)), NULL, NULL
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%anchor_ingredient_not_in_recipe%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'H1: save_dish_anchors with Biz B ingredient must be rejected'; END IF;

  -- G1: save_inventory_pan_image works for Biz A item, rejects bad URL & foreign Biz B item
  PERFORM public.save_inventory_pan_image(v_biz_a, v_inv_kg, 'data:image/png;base64,PANAAA', NULL, NULL);
  v_err := false;
  BEGIN
    PERFORM public.save_inventory_pan_image(v_biz_a, v_inv_kg, 'https://evil.example/pan.png', NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%invalid_image_url%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'G1: save_inventory_pan_image must reject external URL'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.save_inventory_pan_image(v_biz_a, v_inv_b, 'data:image/png;base64,PANBBB', NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%inventory_item_not_found%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'G1: save_inventory_pan_image on Biz B item must be rejected'; END IF;

  -- Cross-business set_inventory_unit_conversion rejected
  v_err := false;
  BEGIN
    PERFORM public.set_inventory_unit_conversion(v_biz_a, v_inv_b, 'g', 1000, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%inventory_item_not_found%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'set_inventory_unit_conversion on Biz B item must be rejected'; END IF;

  -- M11: Multi-instance anchors (same recipe_ingredient_id with instance_no 1 & 2, show_label false on secondary)
  v_res := public.save_dish_anchors(
    v_vis_id,
    jsonb_build_array(
      jsonb_build_object('recipe_ingredient_id', v_ri_id, 'instance_no', 1, 'show_label', true, 'x', 0.25, 'y', 0.5, 'label_side', 'end', 'placement', 'manual'),
      jsonb_build_object('recipe_ingredient_id', v_ri_id, 'instance_no', 2, 'show_label', false, 'x', 0.65, 'y', 0.7, 'label_side', 'end', 'placement', 'manual')
    ),
    NULL, NULL
  );
  IF jsonb_array_length(v_res->'card'->'visuals'->'knolling'->'anchors') <> 2 THEN
    RAISE EXCEPTION 'M11: expected 2 multi-instance anchors in rebuilt card, got %', v_res->'card'->'visuals'->'knolling'->'anchors';
  END IF;
  IF (v_res->'card'->'visuals'->'knolling'->'anchors'->1->>'instance_no')::int <> 2
     OR (v_res->'card'->'visuals'->'knolling'->'anchors'->1->>'show_label')::boolean IS NOT FALSE THEN
    RAISE EXCEPTION 'M11: secondary instance properties mismatch: %', v_res->'card'->'visuals'->'knolling'->'anchors'->1;
  END IF;

  -- M11: Cross-business anchor with instance_no=2 still rejected
  v_err := false;
  BEGIN
    PERFORM public.save_dish_anchors(
      v_vis_id,
      jsonb_build_array(jsonb_build_object('recipe_ingredient_id', v_ri_b_id, 'instance_no', 2, 'show_label', false, 'x', 0.2, 'y', 0.2)),
      NULL, NULL
    );
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%anchor_ingredient_not_in_recipe%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'M11: save_dish_anchors with Biz B ingredient (instance_no=2) must be rejected'; END IF;

  -- Optimistic concurrency: stale_bom check
  v_err := false;
  BEGIN
    PERFORM public.save_dish_bom(v_biz_a, v_menu_a, '{"ingredients":[]}'::jsonb, 99, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%stale_bom%' THEN v_err := true; END IF;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'Expected stale_bom error'; END IF;

  -- 4. RLS: Worker A can read Biz A, cannot write
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth_a_wrk, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_auth_a_wrk::text, true);
  SELECT count(*) INTO v_cnt FROM public.recipes WHERE business_id = v_biz_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'Worker A must read Biz A recipes'; END IF;
  SELECT count(*) INTO v_cnt FROM public.recipe_ingredients WHERE business_id IS NULL;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Orphan rows must be invisible under RLS'; END IF;

  v_err := false;
  BEGIN
    INSERT INTO public.recipes (menu_item_id, business_id, preparation_quantity) VALUES (v_menu_a, v_biz_a, 1);
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'Worker A must NOT insert recipes'; END IF;

  -- 5. RLS: Manager B cannot read/write Biz A (recipes, recipe_ingredients, visuals, anchors) & get_* RPCs reject
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth_b_mgr, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_auth_b_mgr::text, true);
  SELECT count(*) INTO v_cnt FROM public.recipes WHERE business_id = v_biz_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Mgr B must not see Biz A recipes'; END IF;
  SELECT count(*) INTO v_cnt FROM public.recipe_ingredients WHERE business_id = v_biz_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Mgr B must not see Biz A recipe_ingredients'; END IF;
  SELECT count(*) INTO v_cnt FROM public.dish_visuals WHERE business_id = v_biz_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Mgr B must not see Biz A visuals'; END IF;
  SELECT count(*) INTO v_cnt FROM public.dish_visual_anchors WHERE visual_id = v_vis_id;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Mgr B must not see Biz A anchors'; END IF;

  v_err := false;
  BEGIN
    INSERT INTO public.recipes (menu_item_id, business_id, preparation_quantity) VALUES (v_menu_a, v_biz_a, 1);
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'Mgr B must not insert Biz A recipes'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.get_recipe_lines_for_menu_item(v_biz_a, v_menu_a);
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'Mgr B must be rejected by get_recipe_lines_for_menu_item for Biz A'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.get_assembly_cards_for_sync(v_biz_a);
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'Mgr B must be rejected by get_assembly_cards_for_sync for Biz A'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.get_legacy_recipe_links(v_biz_a, v_menu_a_legacy);
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'Mgr B must be rejected by get_legacy_recipe_links for Biz A'; END IF;

  -- 6. Anon kiosk: cannot directly read/write recipes or recipe_ingredients (B1);
  --    CAN call anon RPCs (M4) + L2 get_legacy_recipe_links returns ONLY Biz A item and no cost fields
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SET LOCAL ROLE anon;

  SELECT count(*) INTO v_cnt FROM public.recipes;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Anon must see 0 rows in public.recipes directly'; END IF;
  SELECT count(*) INTO v_cnt FROM public.recipe_ingredients;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Anon must see 0 rows in public.recipe_ingredients directly'; END IF;

  v_err := false;
  BEGIN
    INSERT INTO public.recipes (menu_item_id, business_id, preparation_quantity) VALUES (v_menu_a, v_biz_a, 1);
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'Anon must NOT insert into public.recipes'; END IF;

  SELECT count(*) INTO v_cnt FROM public.get_recipe_lines_for_menu_item(v_biz_a, v_menu_a);
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'Anon kiosk should receive 2 recipe lines, got %', v_cnt; END IF;

  SELECT card INTO v_card FROM public.get_assembly_cards_for_sync(v_biz_a) LIMIT 1;
  IF v_card IS NULL THEN RAISE EXCEPTION 'Anon kiosk should receive 1 assembly card'; END IF;
  IF v_card ? 'cost' OR v_card ? 'unit_cost' OR v_card ? 'cost_per_unit' OR v_card ? 'supplier' THEN
    RAISE EXCEPTION 'M4: assembly_cards.card leaked cost/supplier key';
  END IF;

  -- L2: legacy link reader returns only Biz A inventory item (excludes Biz B item even under same recipe_id)
  SELECT count(*) INTO v_cnt FROM public.get_legacy_recipe_links(v_biz_a, v_menu_a_legacy);
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'L2: expected 1 legacy link for Biz A, got %', v_cnt; END IF;

  RESET ROLE;
  RAISE NOTICE '01_schema_rls.sql PASSED ALL ASSERTIONS';
END $$;

ROLLBACK;
