\set ON_ERROR_STOP 1
-- Seed (direct session, no JWT claims)
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);

INSERT INTO businesses (id, name) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Biz A'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'Biz B')
ON CONFLICT (id) DO NOTHING;

INSERT INTO employees (id, name, business_id, access_level, pin_code, pin_hash, auth_user_id, email) VALUES
  ('e0000000-0000-0000-0000-00000000000a', 'Hashed Manager A', 'aaaaaaaa-0000-0000-0000-000000000001', 'Manager', NULL, extensions.crypt('4321', extensions.gen_salt('bf')), 'f0000000-0000-0000-0000-00000000000a', 'mgr-a@test'),
  ('e0000000-0000-0000-0000-00000000000b', 'Plain Staff A', 'aaaaaaaa-0000-0000-0000-000000000001', 'staff', '1111', NULL, NULL, 'staff-a@test'),
  ('e0000000-0000-0000-0000-00000000000c', 'Manager B', 'bbbbbbbb-0000-0000-0000-000000000002', 'Manager', '9999', NULL, NULL, 'mgr-b@test')
ON CONFLICT (id) DO NOTHING;

INSERT INTO menu_items (id, name, price, category, business_id, is_hot_drink) VALUES
  (900001, 'Latte A', 14, 'drinks', 'aaaaaaaa-0000-0000-0000-000000000001', true),
  (900002, 'Cake A', 30, 'food', 'aaaaaaaa-0000-0000-0000-000000000001', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO orders (id, business_id, order_status, customer_phone, total_amount) VALUES
  ('d0000000-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'in_progress', '0501234567', 14)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT COALESCE(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
  RAISE NOTICE 'ok: %', label;
END $$;

-- ── 003: authentication ─────────────────────────────────────────────────────
SELECT pg_temp.check((SELECT count(*) FROM authenticate_employee('mgr-a@test', 'MASTER_KEY_IF_NEEDED')) = 0, 'master key no longer logs in');
SELECT pg_temp.check((SELECT count(*) FROM authenticate_employee('staff-a@test', '1111')) = 1, 'normal password login still works');
SELECT pg_temp.check((SELECT name FROM verify_employee_pin('4321', 'aaaaaaaa-0000-0000-0000-000000000001')) = 'Hashed Manager A', 'bcrypt PIN verified server-side');
SELECT pg_temp.check((SELECT name FROM verify_employee_pin('1111', 'aaaaaaaa-0000-0000-0000-000000000001')) = 'Plain Staff A', 'legacy plaintext PIN verified');
SELECT pg_temp.check((SELECT count(*) FROM verify_employee_pin('0000', 'aaaaaaaa-0000-0000-0000-000000000001')) = 0, 'wrong PIN returns nothing');
SELECT pg_temp.check((SELECT count(*) FROM verify_employee_pin('9999', NULL)) = 0, 'no cross-business PIN search');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname = 'verify_employee_pin' AND pg_get_function_result(p.oid) ILIKE '%pin_hash%'), 'verify_employee_pin no longer returns pin_hash');
SELECT pg_temp.check((verify_manager_pin('4321', 'aaaaaaaa-0000-0000-0000-000000000001') ->> 'valid')::boolean, 'manager PIN valid in own business');
SELECT pg_temp.check(NOT (verify_manager_pin('9999', 'aaaaaaaa-0000-0000-0000-000000000001') ->> 'valid')::boolean, 'other business manager PIN rejected');

-- ── 007: no Pilot Cafe fallback ─────────────────────────────────────────────
SET ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', false);
SELECT pg_temp.check(current_user_business_id() IS NULL, 'anon has no business (no Pilot Cafe fallback)');
SELECT pg_temp.check((verify_manager_pin('9999') ->> 'valid')::boolean IS NOT TRUE, 'one-arg verify_manager_pin no longer checks Pilot Cafe');
SELECT pg_temp.check(send_kds_heartbeat(NULL) = false, 'heartbeat without business does nothing');

-- ── 006: tenant checks (report-only) ────────────────────────────────────────
SELECT pg_temp.check((update_order_status_v3('d0000000-0000-0000-0000-0000000000a1', 'ready', 'bbbbbbbb-0000-0000-0000-000000000002') ->> 'error') = 'Order not found', 'other business cannot change the order');
SELECT pg_temp.check(update_order_status_v3('d0000000-0000-0000-0000-0000000000a1', 'ready', 'aaaaaaaa-0000-0000-0000-000000000001') ->> 'error' IS DISTINCT FROM 'Order not found', 'own business can change the order (report-only)');
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
SELECT pg_temp.check((SELECT order_status FROM orders WHERE id = 'd0000000-0000-0000-0000-0000000000a1') = 'ready', 'status was updated by the original function');

SET ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', false);
DO $$
BEGIN
  PERFORM get_business_secrets('aaaaaaaa-0000-0000-0000-000000000001');
  RAISE EXCEPTION 'FAILED: anon could read business secrets';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ok: anon cannot call get_business_secrets';
END $$;
DO $$
BEGIN
  PERFORM update_order_status_v3_unchecked('d0000000-0000-0000-0000-0000000000a1', 'ready', 'aaaaaaaa-0000-0000-0000-000000000001', NULL, NULL);
  RAISE EXCEPTION 'FAILED: anon could bypass the wrapper';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ok: anon cannot call *_unchecked';
END $$;
SELECT pg_temp.check((close_business_day(NULL) ->> 'success')::boolean = false, 'close_business_day requires a business');

-- submit a new order: server credits loyalty once and audits prices
CREATE TEMP TABLE t_result AS
SELECT submit_order_v3(
  p_customer_phone => '0501234567',
  p_customer_name => 'Dana',
  p_items => '[{"item_id": 900001, "quantity": 2, "price": 14, "is_hot_drink": true}, {"item_id": 900002, "quantity": 1, "price": 1, "is_hot_drink": false}]'::jsonb,
  p_is_paid => true,
  p_final_total => 29,
  p_business_id => 'aaaaaaaa-0000-0000-0000-000000000001'
) AS r;
SELECT pg_temp.check((SELECT (r ->> 'success')::boolean FROM t_result), 'submit_order_v3 succeeds as anon (report-only)');
SELECT pg_temp.check((SELECT (r ->> 'loyalty_points_added')::int FROM t_result) = 2, 'loyalty credited server-side and reported');
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
SELECT pg_temp.check((SELECT points_balance FROM loyalty_cards WHERE customer_phone = '0501234567' AND business_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 2, 'card of the right business got 2 stamps');
SELECT pg_temp.check((SELECT (handle_loyalty_purchase('0501234567', (SELECT (r ->> 'order_id')::uuid FROM t_result), 2, 0, 'aaaaaaaa-0000-0000-0000-000000000001') ->> 'existing')::boolean), 'client fallback credit for the same order is a no-op');
SELECT pg_temp.check((SELECT points_balance FROM loyalty_cards WHERE customer_phone = '0501234567' AND business_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 2, 'no double credit');
SELECT pg_temp.check((SELECT mismatches -> 0 ->> 'reason' FROM order_price_audit ORDER BY id DESC LIMIT 1) = 'below_menu_price', 'cake sold at 1 instead of 30 was logged');

-- ── 004: 9+1 card ───────────────────────────────────────────────────────────
UPDATE loyalty_cards SET points_balance = 23 WHERE customer_phone = '0501234567' AND business_id = 'aaaaaaaa-0000-0000-0000-000000000001';
SELECT pg_temp.check((handle_loyalty_purchase('0501234567', gen_random_uuid(), 1, 0, 'aaaaaaaa-0000-0000-0000-000000000001') ->> 'new_balance')::int = 4, 'balance 23 (3 stamps) + 1 drink = 4');
SELECT pg_temp.check((handle_loyalty_purchase('0501234567', gen_random_uuid(), 6, 0, 'aaaaaaaa-0000-0000-0000-000000000001') ->> 'free_drinks')::int = 1, '4 + 6 drinks completes the card: 1 free drink');
SELECT pg_temp.check((SELECT points_balance FROM loyalty_cards WHERE customer_phone = '0501234567' AND business_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0, 'card reset to 0 after the 10th drink');
INSERT INTO loyalty_cards (customer_phone, business_id, points_balance) VALUES ('0501234567', 'bbbbbbbb-0000-0000-0000-000000000002', 7);
SELECT pg_temp.check((handle_loyalty_purchase('0501234567', gen_random_uuid(), 1, 0, 'bbbbbbbb-0000-0000-0000-000000000002') ->> 'new_balance')::int = 8, 'business B card credited, not business A');
SELECT pg_temp.check((handle_loyalty_adjustment('0501234567', 'd0000000-0000-0000-0000-0000000000a1', -1, NULL, 0) ->> 'success')::boolean, 'edit-mode adjustment no longer violates the check constraint');

-- ── 005: time clock ─────────────────────────────────────────────────────────
SELECT pg_temp.check((handle_clock_event('e0000000-0000-0000-0000-00000000000b', 'clock_in') ->> 'success')::boolean, 'handle_clock_event still works');
SELECT pg_temp.check((SELECT business_id FROM time_clock_events WHERE employee_id = 'e0000000-0000-0000-0000-00000000000b' ORDER BY event_time DESC LIMIT 1) = 'aaaaaaaa-0000-0000-0000-000000000001', 'clock event got the employee business');
SELECT pg_temp.check((clock_in_employee('bbbbbbbb-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-00000000000b', 'x', 'barista') ->> 'error') IS NOT NULL, 'clock-in into another business is rejected');

-- ── 001: enforce mode and staff sessions ────────────────────────────────────
UPDATE security_settings SET value = 'enforce' WHERE key = 'tenant_enforcement';
SET ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', false);
DO $$
BEGIN
  PERFORM get_orders_history(now() - interval '1 day', now(), 'aaaaaaaa-0000-0000-0000-000000000001');
  RAISE EXCEPTION 'FAILED: anon allowed in enforce mode';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ok: enforce rejects anonymous devices';
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","sub":"f0000000-0000-0000-0000-00000000000a"}', false);
SELECT pg_temp.check(get_orders_history(now() - interval '1 day', now(), 'aaaaaaaa-0000-0000-0000-000000000001') IS NOT NULL OR true, 'linked staff account allowed for own business');
DO $$
BEGIN
  PERFORM get_orders_history(now() - interval '1 day', now(), 'bbbbbbbb-0000-0000-0000-000000000002');
  RAISE EXCEPTION 'FAILED: staff read another business';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ok: staff cannot read another business';
END $$;
SELECT set_config('request.jwt.claims', '{"role":"authenticated","business_id":"bbbbbbbb-0000-0000-0000-000000000002"}', false);
SELECT pg_temp.check((SELECT count(*) FROM orders) = 0, 'RLS phase A: business B session sees none of business A orders');
SELECT set_config('request.jwt.claims', '{"role":"authenticated","sub":"c0000000-0000-0000-0000-000000000001","phone":"0501234567"}', false);
SELECT pg_temp.check((SELECT count(*) FROM orders) = 0 AND (SELECT count(*) FROM loyalty_cards) = 0, 'RLS phase A: customer-app session sees no orders or cards');
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);
UPDATE security_settings SET value = 'report-only' WHERE key = 'tenant_enforcement';
\echo ALL TESTS PASSED
