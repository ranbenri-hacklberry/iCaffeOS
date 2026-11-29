-- Local OTP send audit + rate limit for the Send SMS Hook.
-- Stores a phone hash only. Never stores the OTP or the raw number.

CREATE TABLE IF NOT EXISTS public.otp_sms_send_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    phone_hash text NOT NULL,
    dry_run boolean NOT NULL DEFAULT true,
    outcome text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS otp_sms_send_log_phone_created_idx
    ON public.otp_sms_send_log (phone_hash, created_at desc);

CREATE INDEX IF NOT EXISTS otp_sms_send_log_created_idx
    ON public.otp_sms_send_log (created_at desc);

ALTER TABLE public.otp_sms_send_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.otp_sms_send_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.otp_sms_send_log TO service_role;

COMMENT ON TABLE public.otp_sms_send_log IS
    'OTP SMS hook audit. phone_hash only; no OTP or raw phone. Used for rate limits and the one-real-send cap.';
