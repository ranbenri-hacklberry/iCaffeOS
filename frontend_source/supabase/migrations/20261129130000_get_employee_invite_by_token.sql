-- Unapplied until Ran approves a new restore point.
-- Public lookup for /invite?t= : returns only name, masked phone, and business name
-- for a valid unexpired pending invite. No other invite fields are exposed.

CREATE OR REPLACE FUNCTION public.get_employee_invite_by_token(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    r public.employee_invites%ROWTYPE;
    biz_name text;
    digits text;
    masked text;
BEGIN
    IF p_token IS NULL OR length(trim(p_token)) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'missing_token');
    END IF;

    SELECT * INTO r
    FROM public.employee_invites
    WHERE token = trim(p_token);

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
    END IF;

    IF r.status IS DISTINCT FROM 'pending' THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'not_pending');
    END IF;

    IF r.expires_at IS NOT NULL AND r.expires_at < now() THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'expired');
    END IF;

    digits := regexp_replace(coalesce(r.phone_e164, ''), '\D', '', 'g');
    IF length(digits) >= 4 THEN
        masked := '***' || right(digits, 4);
    ELSE
        masked := '***';
    END IF;

    IF r.business_id IS NOT NULL THEN
        SELECT name INTO biz_name
        FROM public.businesses
        WHERE id = r.business_id;
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'employee_name', r.employee_name,
        'masked_phone', masked,
        'business_name', biz_name
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_employee_invite_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_employee_invite_by_token(text) TO anon, authenticated, service_role;
