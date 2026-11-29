-- PIN security, QR manager approval, and station elevation sessions.
-- FILE ONLY — do not apply to any database (local or remote) without Ran's
-- explicit approval and a restore point taken first.
-- This migration does not rotate PINs, does not UPDATE employee pin values,
-- and does not enable or change RLS on the employees table.
--
-- After apply (future, approved):
--   * verify_manager_pin_secure / verify_employee_pin_secure compare pin_hash
--     with pgcrypto crypt() and allow a temporary plaintext pin_code fallback
--     only when pin_hash IS NULL (so nobody is locked out before a hash
--     backfill). They never return pin_code or pin_hash.
--   * Failed attempts are rate-limited and locked server-side (5 failures in
--     15 minutes -> 15 minute lockout), keyed by scope + device + business.
--   * manager_approval_challenges + RPCs implement a one-time, 60s, device-
--     bound QR approval. Approver role is checked on the server.
--   * Successful manager PIN or QR consume issues a manager elevation session
--     (random token, 8 hour max lifetime, device-bound). validate / end RPCs
--     are the source of truth — the client must not treat a local boolean
--     as elevation.
-- Rollback: supabase/migrations_down/20261129060000_pin_security_qr_and_elevation.down.sql

SET lock_timeout = '5s';

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Attempt ledger + lockouts (never stores a PIN)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pin_auth_attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    scope text NOT NULL,
    business_id uuid,
    device_id text,
    success boolean NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pin_auth_attempts_lookup_idx
    ON public.pin_auth_attempts (scope, device_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.pin_auth_lockouts (
    scope text NOT NULL,
    device_id text NOT NULL DEFAULT '',
    business_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
    locked_until timestamptz NOT NULL,
    fail_count integer NOT NULL DEFAULT 0,
    PRIMARY KEY (scope, device_id, business_id)
);

REVOKE ALL ON TABLE public.pin_auth_attempts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.pin_auth_lockouts FROM PUBLIC, anon, authenticated;
ALTER TABLE public.pin_auth_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pin_auth_lockouts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public._pin_auth_lock_key(
    p_scope text,
    p_device_id text,
    p_business_id uuid
) RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT concat_ws('|',
        coalesce(p_scope, ''),
        coalesce(p_device_id, ''),
        coalesce(p_business_id::text, '00000000-0000-0000-0000-000000000000')
    );
$$;

CREATE OR REPLACE FUNCTION public._pin_auth_is_locked(
    p_scope text,
    p_device_id text,
    p_business_id uuid
) RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_until timestamptz;
    v_biz uuid := coalesce(p_business_id, '00000000-0000-0000-0000-000000000000');
    v_dev text := coalesce(p_device_id, '');
BEGIN
    SELECT locked_until INTO v_until
    FROM public.pin_auth_lockouts
    WHERE scope = p_scope
      AND device_id = v_dev
      AND business_id = v_biz;

    IF v_until IS NOT NULL AND v_until > now() THEN
        RETURN v_until;
    END IF;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public._pin_auth_register(
    p_scope text,
    p_device_id text,
    p_business_id uuid,
    p_success boolean
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_biz uuid := coalesce(p_business_id, '00000000-0000-0000-0000-000000000000');
    v_dev text := coalesce(p_device_id, '');
    v_fails int;
    v_until timestamptz;
BEGIN
    INSERT INTO public.pin_auth_attempts (scope, business_id, device_id, success)
    VALUES (p_scope, p_business_id, p_device_id, p_success);

    IF p_success THEN
        DELETE FROM public.pin_auth_lockouts
        WHERE scope = p_scope AND device_id = v_dev AND business_id = v_biz;
        RETURN jsonb_build_object('locked', false, 'attempts_remaining', 5);
    END IF;

    SELECT count(*) INTO v_fails
    FROM public.pin_auth_attempts
    WHERE scope = p_scope
      AND coalesce(device_id, '') = v_dev
      AND coalesce(business_id, '00000000-0000-0000-0000-000000000000') = v_biz
      AND success = false
      AND occurred_at > now() - interval '15 minutes';

    IF v_fails >= 5 THEN
        v_until := now() + interval '15 minutes';
        INSERT INTO public.pin_auth_lockouts (scope, device_id, business_id, locked_until, fail_count)
        VALUES (p_scope, v_dev, v_biz, v_until, v_fails)
        ON CONFLICT (scope, device_id, business_id)
        DO UPDATE SET locked_until = EXCLUDED.locked_until, fail_count = EXCLUDED.fail_count;
        RETURN jsonb_build_object('locked', true, 'locked_until', v_until, 'attempts_remaining', 0);
    END IF;

    RETURN jsonb_build_object('locked', false, 'attempts_remaining', greatest(0, 5 - v_fails));
END;
$$;

CREATE OR REPLACE FUNCTION public._is_manager_access_level(p_level text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT lower(coalesce(p_level, '')) IN ('admin', 'manager', 'owner');
$$;

-- Temporary hash compare: bcrypt/crypt when pin_hash is present; plaintext
-- pin_code only when pin_hash IS NULL. Never logs or returns the PIN.
CREATE OR REPLACE FUNCTION public._employee_pin_matches(p_hash text, p_code text, p_pin text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, extensions, pg_temp
AS $$
    SELECT CASE
        WHEN p_pin IS NULL OR length(p_pin) < 4 THEN false
        WHEN p_hash IS NOT NULL AND p_hash <> '' THEN (p_hash = extensions.crypt(p_pin, p_hash))
        WHEN p_code IS NOT NULL AND p_code <> '' THEN (p_code = p_pin)
        ELSE false
    END;
$$;

-- ---------------------------------------------------------------------------
-- Elevation sessions (server-validated token, 8h max)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manager_elevation_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token text NOT NULL UNIQUE,
    employee_id uuid NOT NULL REFERENCES public.employees(id),
    business_id uuid,
    device_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    ended_at timestamptz,
    ended_reason text
);

CREATE INDEX IF NOT EXISTS manager_elevation_sessions_token_idx
    ON public.manager_elevation_sessions (token);

CREATE INDEX IF NOT EXISTS manager_elevation_sessions_device_idx
    ON public.manager_elevation_sessions (device_id, ended_at);

REVOKE ALL ON TABLE public.manager_elevation_sessions FROM PUBLIC, anon, authenticated;
ALTER TABLE public.manager_elevation_sessions ENABLE ROW LEVEL SECURITY;
-- No policies: all access is through SECURITY DEFINER RPCs.

CREATE OR REPLACE FUNCTION public._new_auth_token()
RETURNS text
LANGUAGE sql
SET search_path = public, extensions, pg_temp
AS $$
    SELECT rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
$$;

CREATE OR REPLACE FUNCTION public._issue_manager_elevation(
    p_employee_id uuid,
    p_business_id uuid,
    p_device_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_token text;
    v_exp timestamptz;
    v_name text;
    v_level text;
    v_dev text := coalesce(nullif(p_device_id, ''), 'unknown');
BEGIN
    -- End any previous live elevation on this device (one station session).
    UPDATE public.manager_elevation_sessions
    SET ended_at = now(), ended_reason = 'replaced'
    WHERE device_id = v_dev
      AND ended_at IS NULL
      AND expires_at > now();

    v_token := public._new_auth_token();
    v_exp := now() + interval '8 hours';

    INSERT INTO public.manager_elevation_sessions (
        token, employee_id, business_id, device_id, expires_at
    ) VALUES (
        v_token, p_employee_id, p_business_id, v_dev, v_exp
    );

    SELECT e.name, e.access_level INTO v_name, v_level
    FROM public.employees e
    WHERE e.id = p_employee_id;

    RETURN jsonb_build_object(
        'elevation_token', v_token,
        'elevation_expires_at', v_exp,
        'employee_id', p_employee_id,
        'id', p_employee_id,
        'name', v_name,
        'access_level', v_level,
        'business_id', p_business_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_manager_elevation(
    p_token text,
    p_device_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_row public.manager_elevation_sessions%ROWTYPE;
    v_name text;
    v_level text;
BEGIN
    IF p_token IS NULL OR p_token = '' THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'missing_token');
    END IF;

    SELECT * INTO v_row
    FROM public.manager_elevation_sessions
    WHERE token = p_token;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'not_found');
    END IF;

    IF v_row.device_id <> coalesce(nullif(p_device_id, ''), 'unknown') THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'device_mismatch');
    END IF;

    IF v_row.ended_at IS NOT NULL THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'ended');
    END IF;

    IF v_row.expires_at <= now() THEN
        UPDATE public.manager_elevation_sessions
        SET ended_at = now(), ended_reason = 'expired'
        WHERE id = v_row.id AND ended_at IS NULL;
        RETURN jsonb_build_object('valid', false, 'reason', 'expired');
    END IF;

    SELECT e.name, e.access_level INTO v_name, v_level
    FROM public.employees e
    WHERE e.id = v_row.employee_id;

    RETURN jsonb_build_object(
        'valid', true,
        'employee_id', v_row.employee_id,
        'id', v_row.employee_id,
        'name', v_name,
        'access_level', v_level,
        'business_id', v_row.business_id,
        'elevation_token', v_row.token,
        'elevation_expires_at', v_row.expires_at
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.end_manager_elevation(
    p_token text,
    p_device_id text,
    p_reason text DEFAULT 'manual'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_id uuid;
BEGIN
    UPDATE public.manager_elevation_sessions
    SET ended_at = now(),
        ended_reason = coalesce(nullif(p_reason, ''), 'manual')
    WHERE token = p_token
      AND device_id = coalesce(nullif(p_device_id, ''), 'unknown')
      AND ended_at IS NULL
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'not_active');
    END IF;
    RETURN jsonb_build_object('ok', true);
END;
$$;

-- ---------------------------------------------------------------------------
-- Secure PIN verification (manager sudo + employee login)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_manager_pin_secure(
    p_pin text,
    p_device_id text DEFAULT NULL,
    p_business_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_locked timestamptz;
    v_emp record;
    v_reg jsonb;
    v_out jsonb;
BEGIN
    v_locked := public._pin_auth_is_locked('manager', p_device_id, p_business_id);
    IF v_locked IS NOT NULL THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'locked', 'locked_until', v_locked, 'attempts_remaining', 0);
    END IF;

    SELECT e.id, e.name, e.access_level, e.business_id, e.pin_hash, e.pin_code
    INTO v_emp
    FROM public.employees e
    WHERE public._is_manager_access_level(e.access_level)
      AND coalesce(e.is_active, true)
      AND (p_business_id IS NULL OR e.business_id = p_business_id)
      AND public._employee_pin_matches(e.pin_hash, e.pin_code, p_pin)
    ORDER BY e.is_super_admin DESC NULLS LAST
    LIMIT 1;

    IF v_emp.id IS NULL THEN
        v_reg := public._pin_auth_register('manager', p_device_id, p_business_id, false);
        RETURN jsonb_build_object(
            'valid', false,
            'reason', CASE WHEN (v_reg->>'locked')::boolean THEN 'locked' ELSE 'invalid' END,
            'locked_until', v_reg->'locked_until',
            'attempts_remaining', coalesce((v_reg->>'attempts_remaining')::int, 0)
        );
    END IF;

    PERFORM public._pin_auth_register('manager', p_device_id, v_emp.business_id, true);
    v_out := public._issue_manager_elevation(v_emp.id, v_emp.business_id, p_device_id);
    RETURN v_out || jsonb_build_object('valid', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_employee_pin_secure(
    p_pin text,
    p_device_id text DEFAULT NULL,
    p_business_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_locked timestamptz;
    v_emp record;
    v_reg jsonb;
BEGIN
    v_locked := public._pin_auth_is_locked('employee', p_device_id, p_business_id);
    IF v_locked IS NOT NULL THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'locked', 'locked_until', v_locked, 'attempts_remaining', 0);
    END IF;

    -- Prefer a match in the requested business, then any business.
    SELECT e.id, e.name, e.access_level, e.business_id, e.is_super_admin
    INTO v_emp
    FROM public.employees e
    WHERE coalesce(e.is_active, true)
      AND public._employee_pin_matches(e.pin_hash, e.pin_code, p_pin)
      AND (p_business_id IS NULL OR e.business_id = p_business_id)
    ORDER BY e.is_super_admin DESC NULLS LAST, e.name ASC
    LIMIT 1;

    IF v_emp.id IS NULL AND p_business_id IS NOT NULL THEN
        SELECT e.id, e.name, e.access_level, e.business_id, e.is_super_admin
        INTO v_emp
        FROM public.employees e
        WHERE coalesce(e.is_active, true)
          AND public._employee_pin_matches(e.pin_hash, e.pin_code, p_pin)
        ORDER BY e.is_super_admin DESC NULLS LAST, e.name ASC
        LIMIT 1;
    END IF;

    IF v_emp.id IS NULL THEN
        v_reg := public._pin_auth_register('employee', p_device_id, p_business_id, false);
        RETURN jsonb_build_object(
            'valid', false,
            'reason', CASE WHEN (v_reg->>'locked')::boolean THEN 'locked' ELSE 'invalid' END,
            'locked_until', v_reg->'locked_until',
            'attempts_remaining', coalesce((v_reg->>'attempts_remaining')::int, 0)
        );
    END IF;

    PERFORM public._pin_auth_register('employee', p_device_id, v_emp.business_id, true);
    -- Login does not elevate the station. Elevation is only issued by manager
    -- sudo (verify_manager_pin_secure) or consume of a sudo challenge.
    RETURN jsonb_build_object(
        'valid', true,
        'id', v_emp.id,
        'employee_id', v_emp.id,
        'name', v_emp.name,
        'access_level', v_emp.access_level,
        'is_super_admin', coalesce(v_emp.is_super_admin, false),
        'business_id', v_emp.business_id
    );
END;
$$;

-- ---------------------------------------------------------------------------
-- QR / one-time manager approval challenges
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manager_approval_challenges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token text NOT NULL UNIQUE,
    business_id uuid,
    device_id text NOT NULL,
    device_label text,
    purpose text NOT NULL CHECK (purpose IN ('sudo', 'login')),
    feature_name text,
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'consumed', 'expired', 'denied')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    approved_by uuid REFERENCES public.employees(id),
    approved_at timestamptz,
    consumed_at timestamptz
);

CREATE INDEX IF NOT EXISTS manager_approval_challenges_token_idx
    ON public.manager_approval_challenges (token);
CREATE INDEX IF NOT EXISTS manager_approval_challenges_device_idx
    ON public.manager_approval_challenges (device_id, status);

REVOKE ALL ON TABLE public.manager_approval_challenges FROM PUBLIC, anon, authenticated;
ALTER TABLE public.manager_approval_challenges ENABLE ROW LEVEL SECURITY;
-- No SELECT/INSERT/UPDATE policies for anon or authenticated: RPCs only.
-- Realtime is not opened on this table (the modal polls the status RPC).

CREATE OR REPLACE FUNCTION public._expire_challenge(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
    UPDATE public.manager_approval_challenges
    SET status = 'expired'
    WHERE id = p_id
      AND status = 'pending'
      AND expires_at <= now();
END;
$$;

CREATE OR REPLACE FUNCTION public.create_manager_approval_challenge(
    p_device_id text,
    p_device_label text DEFAULT NULL,
    p_purpose text DEFAULT 'sudo',
    p_feature_name text DEFAULT NULL,
    p_business_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_token text;
    v_exp timestamptz;
    v_recent int;
    v_purpose text := lower(coalesce(p_purpose, 'sudo'));
    v_dev text := coalesce(nullif(p_device_id, ''), 'unknown');
BEGIN
    IF v_purpose NOT IN ('sudo', 'login') THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'bad_purpose');
    END IF;

    SELECT count(*) INTO v_recent
    FROM public.manager_approval_challenges
    WHERE device_id = v_dev
      AND created_at > now() - interval '5 minutes';

    IF v_recent >= 8 THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'rate_limited');
    END IF;

    v_token := public._new_auth_token();
    v_exp := now() + interval '60 seconds';

    INSERT INTO public.manager_approval_challenges (
        token, business_id, device_id, device_label, purpose, feature_name, expires_at
    ) VALUES (
        v_token, p_business_id, v_dev, p_device_label, v_purpose, p_feature_name, v_exp
    );

    RETURN jsonb_build_object(
        'ok', true,
        'token', v_token,
        'expires_at', v_exp,
        'expires_in', 60
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_manager_approval_challenge(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_row public.manager_approval_challenges%ROWTYPE;
BEGIN
    SELECT * INTO v_row
    FROM public.manager_approval_challenges
    WHERE token = p_token;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
    END IF;

    PERFORM public._expire_challenge(v_row.id);
    SELECT * INTO v_row FROM public.manager_approval_challenges WHERE id = v_row.id;

    RETURN jsonb_build_object(
        'ok', true,
        'purpose', v_row.purpose,
        'feature_name', v_row.feature_name,
        'device_label', v_row.device_label,
        'status', v_row.status,
        'expires_at', v_row.expires_at,
        'business_id', v_row.business_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_manager_approval_challenge_status(
    p_token text,
    p_device_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_row public.manager_approval_challenges%ROWTYPE;
    v_dev text := coalesce(nullif(p_device_id, ''), 'unknown');
BEGIN
    SELECT * INTO v_row
    FROM public.manager_approval_challenges
    WHERE token = p_token;

    IF NOT FOUND OR v_row.device_id <> v_dev THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
    END IF;

    PERFORM public._expire_challenge(v_row.id);
    SELECT * INTO v_row FROM public.manager_approval_challenges WHERE id = v_row.id;

    RETURN jsonb_build_object(
        'ok', true,
        'status', v_row.status,
        'expires_at', v_row.expires_at
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_manager_approval_challenge(
    p_token text,
    p_approver_pin text DEFAULT NULL,
    p_device_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_row public.manager_approval_challenges%ROWTYPE;
    v_emp record;
    v_locked timestamptz;
    v_reg jsonb;
    v_uid uuid;
BEGIN
    SELECT * INTO v_row
    FROM public.manager_approval_challenges
    WHERE token = p_token;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
    END IF;

    PERFORM public._expire_challenge(v_row.id);
    SELECT * INTO v_row FROM public.manager_approval_challenges WHERE id = v_row.id;

    IF v_row.status <> 'pending' THEN
        RETURN jsonb_build_object('ok', false, 'reason', v_row.status);
    END IF;

    -- Prefer a signed-in Supabase user linked to a manager employee.
    BEGIN
        v_uid := auth.uid();
    EXCEPTION WHEN others THEN
        v_uid := NULL;
    END;

    IF v_uid IS NOT NULL THEN
        SELECT e.id, e.name, e.access_level, e.business_id
        INTO v_emp
        FROM public.employees e
        WHERE e.auth_user_id = v_uid
          AND coalesce(e.is_active, true)
        LIMIT 1;
    END IF;

    -- Otherwise the approver proves themselves with a manager PIN (rate limited).
    IF v_emp.id IS NULL THEN
        IF p_approver_pin IS NULL OR length(p_approver_pin) < 4 THEN
            RETURN jsonb_build_object('ok', false, 'reason', 'auth_required');
        END IF;

        v_locked := public._pin_auth_is_locked('manager', p_device_id, v_row.business_id);
        IF v_locked IS NOT NULL THEN
            RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', v_locked);
        END IF;

        SELECT e.id, e.name, e.access_level, e.business_id
        INTO v_emp
        FROM public.employees e
        WHERE public._is_manager_access_level(e.access_level)
          AND coalesce(e.is_active, true)
          AND (v_row.business_id IS NULL OR e.business_id = v_row.business_id)
          AND public._employee_pin_matches(e.pin_hash, e.pin_code, p_approver_pin)
        LIMIT 1;

        IF v_emp.id IS NULL THEN
            v_reg := public._pin_auth_register('manager', p_device_id, v_row.business_id, false);
            RETURN jsonb_build_object(
                'ok', false,
                'reason', CASE WHEN (v_reg->>'locked')::boolean THEN 'locked' ELSE 'invalid_pin' END,
                'locked_until', v_reg->'locked_until',
                'attempts_remaining', coalesce((v_reg->>'attempts_remaining')::int, 0)
            );
        END IF;

        PERFORM public._pin_auth_register('manager', p_device_id, v_emp.business_id, true);
    END IF;

    IF NOT public._is_manager_access_level(v_emp.access_level) THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
    END IF;

    UPDATE public.manager_approval_challenges
    SET status = 'approved',
        approved_by = v_emp.id,
        approved_at = now()
    WHERE id = v_row.id
      AND status = 'pending';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'conflict');
    END IF;

    RETURN jsonb_build_object('ok', true, 'approver_name', v_emp.name);
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_manager_approval_challenge(
    p_token text,
    p_device_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_row public.manager_approval_challenges%ROWTYPE;
    v_out jsonb;
    v_emp record;
    v_dev text := coalesce(nullif(p_device_id, ''), 'unknown');
BEGIN
    SELECT * INTO v_row
    FROM public.manager_approval_challenges
    WHERE token = p_token;

    IF NOT FOUND OR v_row.device_id <> v_dev THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'not_found');
    END IF;

    PERFORM public._expire_challenge(v_row.id);
    SELECT * INTO v_row FROM public.manager_approval_challenges WHERE id = v_row.id;

    IF v_row.status = 'consumed' THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'consumed');
    END IF;

    IF v_row.status <> 'approved' OR v_row.approved_by IS NULL THEN
        RETURN jsonb_build_object('valid', false, 'reason', v_row.status);
    END IF;

    UPDATE public.manager_approval_challenges
    SET status = 'consumed', consumed_at = now()
    WHERE id = v_row.id
      AND status = 'approved';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'conflict');
    END IF;

    SELECT e.id, e.name, e.access_level, e.business_id, e.is_super_admin
    INTO v_emp
    FROM public.employees e
    WHERE e.id = v_row.approved_by;

    v_out := jsonb_build_object(
        'valid', true,
        'id', v_emp.id,
        'employee_id', v_emp.id,
        'name', v_emp.name,
        'access_level', v_emp.access_level,
        'is_super_admin', coalesce(v_emp.is_super_admin, false),
        'business_id', coalesce(v_emp.business_id, v_row.business_id)
    );

    -- Sudo approval elevates the requesting station; login approval only signs in.
    IF v_row.purpose = 'sudo' THEN
        v_out := v_out || public._issue_manager_elevation(v_emp.id, v_emp.business_id, v_dev);
    END IF;
    RETURN v_out;
END;
$$;

-- Grants: RPC only. Helpers are not granted to anon/authenticated.
REVOKE ALL ON FUNCTION public._pin_auth_lock_key(text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._pin_auth_is_locked(text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._pin_auth_register(text, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._is_manager_access_level(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._employee_pin_matches(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._new_auth_token() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._issue_manager_elevation(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._expire_challenge(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.verify_manager_pin_secure(text, text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_employee_pin_secure(text, text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_manager_elevation(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.end_manager_elevation(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_manager_approval_challenge(text, text, text, text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_manager_approval_challenge(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_manager_approval_challenge_status(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_manager_approval_challenge(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_manager_approval_challenge(text, text) TO anon, authenticated;
