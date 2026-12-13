-- 03_rls_tighten_core_tables.sql
-- REVIEWED, NOT APPLIED. Risk: HIGH. Only apply after R-C2 (backend-minted JWT with a
-- business_id claim) is live, otherwise anon clients (POS/KDS) lose access.
-- Problems (PR #1 R-C3): USING (true) policies on employees / customers / orders / order_items,
-- anon 'manager_login_lookup', and current_user_business_id() falling back to a hardcoded UUID.

-- 3a. Never expose PIN columns to anon/authenticated, regardless of RLS (safe to apply early
--     ONLY if no client selects pin_code/pin_hash directly — grep the frontend first).
revoke select (pin_code, pin_hash) on public.employees from anon, authenticated;

-- 3b. Drop the open policies (names from base schema; confirm with:
--     select schemaname, tablename, policyname, qual from pg_policies where qual = 'true';)
-- drop policy if exists "<policy name at base_schema L8943>" on public.employees;
-- drop policy if exists "<policy name at base_schema L9562>" on public.employees;
-- drop policy if exists "manager_login_lookup" on public.employees;
-- drop policy if exists "<customers policy L9299>" on public.customers;
-- drop policy if exists "<orders policy L9285>" on public.orders;
-- drop policy if exists "<order_items policy L9829>" on public.order_items;

-- 3c. Tenant-scoped replacements (requires a business_id JWT claim):
-- alter table public.orders enable row level security;
-- alter table public.orders force row level security;
-- create policy orders_tenant on public.orders
--   using (business_id = (auth.jwt() ->> 'business_id')::uuid)
--   with check (business_id = (auth.jwt() ->> 'business_id')::uuid);
-- (repeat for order_items, customers, employees, loyalty_cards, loyalty_transactions)

-- 3d. Remove the hardcoded fallback in current_user_business_id(): edit the function so it returns
--     NULL (not the Pilot Cafe UUID) when no claim/membership is found.
