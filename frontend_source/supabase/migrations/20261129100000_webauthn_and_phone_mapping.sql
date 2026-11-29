-- Phone-auth mapping + WebAuthn (passkey) credentials for manager/POS approval.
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
