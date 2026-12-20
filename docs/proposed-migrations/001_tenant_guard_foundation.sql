-- 001_tenant_guard_foundation.sql
-- PROPOSED, NOT APPLIED. See docs/proposed-migrations/README.md before running.
--
-- Adds the building blocks the later files use. Nothing here changes how existing functions,
-- tables or policies behave.
--   * public.security_settings: one switch, tenant_enforcement = off | report-only | enforce
--     (default report-only).
--   * public.caller_business_id(): the business of the caller, from a business_id JWT claim
--     (future device sessions) or from the employee linked to auth.uid().
--   * public.assert_business_access(business_id, context): used by RPC wrappers.
--       - direct database sessions and service_role: allowed;
--       - caller with a known business: must match, otherwise 42501;
--       - anon or signed-in non-staff (e.g. customer-app phone login): logged in report-only,
--         rejected in enforce, allowed in off.
--   * public.security_migration_log: previous function definitions saved by later files, so
--     their rollbacks restore exactly what production had.
-- Idempotent: safe to run more than once. Rollback: 001_tenant_guard_foundation.rollback.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.security_migration_log (
    id bigserial PRIMARY KEY,
    migration text NOT NULL,
    object text NOT NULL,
    previous_definition text,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.security_migration_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_migration_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.security_migration_log TO service_role;

CREATE TABLE IF NOT EXISTS public.security_settings (
    key text PRIMARY KEY,
    value text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.security_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.security_settings TO service_role;

INSERT INTO public.security_settings (key, value)
VALUES ('tenant_enforcement', 'report-only')
ON CONFLICT (key) DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'security_settings_tenant_enforcement_check'
          AND conrelid = 'public.security_settings'::regclass
    ) THEN
        ALTER TABLE public.security_settings
            ADD CONSTRAINT security_settings_tenant_enforcement_check
            CHECK (key <> 'tenant_enforcement' OR value IN ('off', 'report-only', 'enforce'));
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.caller_business_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_claims jsonb := COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
    v_claim text := COALESCE(v_claims ->> 'business_id', v_claims -> 'app_metadata' ->> 'business_id');
    v_sub text := v_claims ->> 'sub';
    v_business uuid;
BEGIN
    IF v_claim ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN v_claim::uuid;
    END IF;
    IF v_sub ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT e.business_id INTO v_business
        FROM public.employees e
        WHERE e.auth_user_id = v_sub::uuid
        LIMIT 1;
    END IF;
    RETURN v_business;
END;
$$;

CREATE OR REPLACE FUNCTION public.assert_business_access(p_business_id uuid, p_context text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_claims jsonb := COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
    v_role text := v_claims ->> 'role';
    v_business uuid;
    v_mode text;
BEGIN
    -- No JWT claims means a direct database session (SQL editor, psql, service jobs).
    IF v_role IS NULL OR v_role = 'service_role' THEN
        RETURN;
    END IF;

    v_business := public.caller_business_id();
    IF v_business IS NOT NULL THEN
        IF p_business_id IS DISTINCT FROM v_business THEN
            RAISE EXCEPTION 'Not allowed for this business (%)', p_context USING ERRCODE = '42501';
        END IF;
        RETURN;
    END IF;

    SELECT value INTO v_mode FROM public.security_settings WHERE key = 'tenant_enforcement';
    v_mode := COALESCE(v_mode, 'report-only');

    IF v_mode = 'enforce' THEN
        RAISE EXCEPTION 'A staff session for this business is required (%)', p_context USING ERRCODE = '42501';
    ELSIF v_mode = 'report-only' THEN
        RAISE LOG 'tenant_enforcement=report-only: % called by % without a verified business (business %)',
            p_context, v_role, p_business_id;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.caller_business_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assert_business_access(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.caller_business_id() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assert_business_access(uuid, text) TO anon, authenticated, service_role;

COMMIT;
