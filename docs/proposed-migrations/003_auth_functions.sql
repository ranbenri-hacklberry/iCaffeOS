-- 003_auth_functions.sql
-- PROPOSED, NOT APPLIED. Requires 001. See README.md.
--
-- 1. authenticate_employee(p_email, p_password): any account accepted the literal password
--    'MASTER_KEY_IF_NEEDED'. The clause is removed from the definition currently in the
--    database (not from a repo copy), so the rest of the function stays exactly as deployed.
-- 2. verify_employee_pin(p_pin, p_business_id): returned every employee of the business with
--    their pin_hash, without comparing the PIN, so anyone with the anon key could download all
--    PIN hashes of any business and brute-force 4-digit PINs offline. It now compares the PIN
--    in the database (bcrypt pin_hash via pgcrypto crypt(), or the legacy plaintext pin_code
--    when no hash is set) and returns only the matching employee, without pin_hash.
--    A NULL business returns nothing (no cross-business PIN search). The POS PIN pad already
--    expects this shape and refuses rows that contain pin_hash.
-- 3. verify_manager_pin(p_pin, p_business_id): new business-scoped overload. The one-argument
--    version relies on current_user_business_id() (see 007); the app no longer calls it.
-- Idempotent. Previous definitions are saved for 003_auth_functions.rollback.sql.

BEGIN;

DO $$
DECLARE
    v_def text;
BEGIN
    IF to_regclass('public.security_migration_log') IS NULL THEN
        RAISE EXCEPTION 'Apply 001_tenant_guard_foundation.sql first';
    END IF;

    -- 1. authenticate_employee
    IF to_regprocedure('public.authenticate_employee(text,text)') IS NOT NULL THEN
        v_def := pg_get_functiondef('public.authenticate_employee(text,text)'::regprocedure);
        IF v_def ~ 'MASTER_KEY_IF_NEEDED' THEN
            INSERT INTO public.security_migration_log (migration, object, previous_definition)
            VALUES ('003_auth_functions', 'public.authenticate_employee(text,text)', v_def);
            v_def := regexp_replace(v_def, '\s*OR\s+p_password\s*=\s*''MASTER_KEY_IF_NEEDED''', '', 'gi');
            IF v_def ~ 'MASTER_KEY_IF_NEEDED' THEN
                RAISE EXCEPTION 'authenticate_employee: could not remove the master key clause automatically; edit it by hand';
            END IF;
            EXECUTE v_def;
        END IF;
    END IF;

    -- 2. verify_employee_pin: save the current definition once, then replace it below.
    IF to_regprocedure('public.verify_employee_pin(text,uuid)') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1 FROM public.security_migration_log
           WHERE migration = '003_auth_functions' AND object = 'public.verify_employee_pin(text,uuid)'
       ) THEN
        INSERT INTO public.security_migration_log (migration, object, previous_definition)
        VALUES ('003_auth_functions', 'public.verify_employee_pin(text,uuid)',
                pg_get_functiondef('public.verify_employee_pin(text,uuid)'::regprocedure));
    END IF;
END $$;

-- The result columns change (pin_hash removed), which CREATE OR REPLACE cannot do.
DROP FUNCTION IF EXISTS public.verify_employee_pin(text, uuid);

CREATE FUNCTION public.verify_employee_pin(p_pin text, p_business_id uuid)
RETURNS TABLE(id uuid, name text, email text, access_level text, is_super_admin boolean, business_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    IF p_business_id IS NULL OR p_pin IS NULL OR length(p_pin) < 4 THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT e.id, e.name, e.email, e.access_level, e.is_super_admin, e.business_id
    FROM public.employees e
    WHERE e.business_id = p_business_id
      AND COALESCE((to_jsonb(e) ->> 'is_deleted')::boolean, false) = false
      AND (
          (e.pin_hash IS NOT NULL AND e.pin_hash = crypt(p_pin, e.pin_hash))
          OR (e.pin_hash IS NULL AND e.pin_code IS NOT NULL AND e.pin_code = p_pin)
      );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_employee_pin(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_employee_pin(text, uuid) TO anon, authenticated, service_role;

-- 3. Business-scoped manager PIN check.
CREATE OR REPLACE FUNCTION public.verify_manager_pin(p_pin text, p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_employee record;
BEGIN
    IF p_business_id IS NULL OR p_pin IS NULL OR length(p_pin) < 4 THEN
        RETURN jsonb_build_object('valid', false);
    END IF;
    PERFORM public.assert_business_access(p_business_id, 'verify_manager_pin');

    SELECT e.id, e.name INTO v_employee
    FROM public.employees e
    WHERE e.business_id = p_business_id
      AND COALESCE((to_jsonb(e) ->> 'is_deleted')::boolean, false) = false
      AND (
          lower(COALESCE(e.access_level, '')) IN ('owner', 'admin', 'manager', 'super-admin', 'super_admin')
          OR e.is_admin IS TRUE
          OR e.is_super_admin IS TRUE
      )
      AND (
          (e.pin_hash IS NOT NULL AND e.pin_hash = crypt(p_pin, e.pin_hash))
          OR (e.pin_hash IS NULL AND e.pin_code IS NOT NULL AND e.pin_code = p_pin)
      )
    LIMIT 1;

    IF v_employee.id IS NULL THEN
        RETURN jsonb_build_object('valid', false);
    END IF;
    RETURN jsonb_build_object('valid', true, 'employee_id', v_employee.id, 'name', v_employee.name);
END;
$$;

REVOKE ALL ON FUNCTION public.verify_manager_pin(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_manager_pin(text, uuid) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
