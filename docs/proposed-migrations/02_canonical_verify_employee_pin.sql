-- 02_canonical_verify_employee_pin.sql
-- REVIEWED, NOT APPLIED. Risk: medium (PIN login on POS/Maya uses these RPCs).
-- Problems (PR #1 R-C5):
--   * verify_employee_pin (supabase/migrations/20260209_maya_gateway_complete.sql) returns every
--     employee's pin_hash without checking the PIN.
--   * verify_manager_pin in 20260120_ipad_menu_editor.sql uses non-existent columns.
-- Proposal: one function that compares server-side and returns only a safe profile.
-- Verify column names (employees.pin_hash / pin_code / access_level / business_id) against prod first.

create or replace function public.verify_employee_pin_safe(p_business_id uuid, p_pin text)
returns table (id uuid, name text, access_level text, is_admin boolean, is_super_admin boolean, business_id uuid)
language sql
security definer
set search_path = public, extensions
as $$
  select e.id, e.name, e.access_level, coalesce(e.is_admin, false), coalesce(e.is_super_admin, false), e.business_id
  from public.employees e
  where p_business_id is not null
    and e.business_id = p_business_id
    and p_pin is not null and length(p_pin) between 4 and 8
    and (
      (e.pin_hash is not null and e.pin_hash = extensions.crypt(p_pin, e.pin_hash))
      or (e.pin_hash is null and e.pin_code = p_pin) -- legacy plaintext rows; remove after backfill
    )
  limit 1;
$$;

revoke all on function public.verify_employee_pin_safe(uuid, text) from public;
grant execute on function public.verify_employee_pin_safe(uuid, text) to anon, authenticated;

-- After the client is switched to verify_employee_pin_safe (and deployed), stop the leak:
-- revoke execute on function public.verify_employee_pin(uuid, text) from anon, authenticated;
-- (check the exact signature with \df verify_employee_pin first)
