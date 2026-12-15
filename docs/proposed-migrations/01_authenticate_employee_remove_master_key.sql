-- 01_authenticate_employee_remove_master_key.sql
-- REVIEWED, NOT APPLIED. Risk: low. Removes the 'MASTER_KEY_IF_NEEDED' master password that
-- authenticate_employee() accepts for ANY account (base schema ~L246, seed migration ~L140).
--
-- Do NOT blindly run. Steps:
--   1. select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'authenticate_employee';
--   2. In that body, delete the branch that compares the password to 'MASTER_KEY_IF_NEEDED'
--      (keep everything else byte-for-byte), add SET search_path, and re-create it below.
--   3. Paste the edited CREATE OR REPLACE here before moving this file into supabase/migrations/.
--
-- Guard that the master key is gone (run after applying; must return 0 rows):
select p.proname
from pg_proc p
where p.proname = 'authenticate_employee'
  and pg_get_functiondef(p.oid) ilike '%MASTER_KEY_IF_NEEDED%';
