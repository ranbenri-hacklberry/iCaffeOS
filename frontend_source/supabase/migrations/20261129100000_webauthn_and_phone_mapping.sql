-- Phone-auth mapping, employee invites, and WebAuthn (passkey) credentials.
-- FILE ONLY. Do not apply until Ran approves, with a new restore point.
-- Does not modify employees, pin_code, pin_hash, or employees RLS.

CREATE TABLE IF NOT EXISTS public.employee_auth_identities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id uuid NOT NULL REFERENCES public.employees(id),
    auth_user_id uuid,
    phone_e164 text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (phone_e164),
    UNIQUE (employee_id)
);

CREATE TABLE IF NOT EXISTS public.webauthn_credentials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id uuid NOT NULL,
    employee_id uuid REFERENCES public.employees(id),
    credential_id text NOT NULL UNIQUE,
    public_key text NOT NULL,
    sign_count bigint NOT NULL DEFAULT 0,
    transports text[] ,
    device_type text,
    backed_up boolean,
    friendly_name text,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.webauthn_challenges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id uuid,
    kind text NOT NULL CHECK (kind IN ('register', 'assert')),
    challenge text NOT NULL,
    rp_id text NOT NULL,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS webauthn_credentials_user_idx
    ON public.webauthn_credentials (auth_user_id);
CREATE INDEX IF NOT EXISTS webauthn_challenges_user_idx
    ON public.webauthn_challenges (auth_user_id, kind);

ALTER TABLE public.employee_auth_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webauthn_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webauthn_challenges ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.employee_auth_identities FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.webauthn_credentials FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.webauthn_challenges FROM PUBLIC, anon, authenticated;
-- Access is through a local Edge Function / SECURITY DEFINER RPCs only.
-- No policies: clients cannot read public keys or challenges directly.

COMMENT ON TABLE public.webauthn_credentials IS
    'Passkey public keys for subsequent Face ID / fingerprint approval. Local stack only until approved.';

CREATE TABLE IF NOT EXISTS public.employee_invites (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token text NOT NULL UNIQUE,
    employee_name text NOT NULL,
    phone_e164 text NOT NULL,
    business_id uuid,
    invited_by uuid REFERENCES public.employees(id),
    employee_id uuid REFERENCES public.employees(id),
    access_level text,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'expired', 'cancelled')),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
    accepted_at timestamptz,
    accepted_auth_user_id uuid,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employee_invites_token_idx ON public.employee_invites (token);
CREATE INDEX IF NOT EXISTS employee_invites_phone_idx ON public.employee_invites (phone_e164);

ALTER TABLE public.employee_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_invites FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.employee_invites IS
    'Manager-issued invite links (name+phone). SMS is sent out of band. File-only until approved.';
