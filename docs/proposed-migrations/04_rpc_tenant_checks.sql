-- 04_rpc_tenant_checks.sql
-- REVIEWED, NOT APPLIED. Risk: medium. SECURITY DEFINER RPCs trusting caller input (PR #1 R-C4).
-- Pattern for each function: dump the current body, then add the guards below at the top.

-- update_order_status_v3: a NULL business let it update ANY order.
--   if p_business_id is null then
--     return jsonb_build_object('success', false, 'error', 'business_id required');
--   end if;
--   ... and add "and business_id = p_business_id" to every UPDATE ... WHERE id = p_order_id.

-- get_orders_history: a NULL business returns all tenants.
--   if p_business_id is null then return; end if;

-- submit_order_v3 (edit mode): updates/cancels items by id with no tenant check.
--   add "and o.business_id = p_business_id" (join orders) to the edit-mode UPDATE/DELETE statements.
--   Recompute totals server-side from menu_items.price + modifiers instead of trusting p_total
--   (store the client total in a separate column for audit and log mismatches first, enforce later).

-- close_business_day: empty permission check -> require a manager of p_business_id.

-- All of the above + get_customers_for_sync, get_loyalty_*_for_sync, secrets RPCs,
-- update_employee_face/pin, clock_in_employee, approve_pending_request:
--   alter function public.<fn>(<args>) set search_path = public;
--   revoke execute on function public.<fn>(<args>) from anon;   -- where the POS does not call it as anon

-- Discovery query (list SECURITY DEFINER functions executable by anon):
select p.oid::regprocedure as fn
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and has_function_privilege('anon', p.oid, 'execute')
order by 1;
