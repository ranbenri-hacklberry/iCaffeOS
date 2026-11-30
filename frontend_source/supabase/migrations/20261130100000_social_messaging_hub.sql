-- ============================================================================
-- Migration: 20261130100000_social_messaging_hub.sql
-- Status: UNAPPLIED — requires Ran's explicit approval + verified backup
-- Purpose: Unified Social Messaging, Multi-Network Publishing & Cloud Media Hub
-- Zero secrets stored in Postgres (tokens/API keys live encrypted in gateway).
-- ============================================================================

CREATE OR REPLACE FUNCTION public._social_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Integration connections (status + metadata only, ZERO secret columns)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.integration_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN (
    'sms_itnewsletter',
    'whatsapp_waha',
    'whatsapp_cloud',
    'meta_messenger',
    'meta_instagram',
    'meta_facebook_page',
    'tiktok',
    'x',
    'youtube',
    'google_business_profile',
    'telegram',
    'email_imap_smtp',
    'email_gmail',
    'email_outlook',
    'media_xai',
    'media_openai',
    'media_google',
    'media_local_flux'
  )),
  status text NOT NULL DEFAULT 'not_connected' CHECK (status IN (
    'not_connected',
    'connecting',
    'connected',
    'limited',
    'reauth_required',
    'error',
    'disabled'
  )),
  account_id text,
  account_name text,
  scopes text[] NOT NULL DEFAULT '{}',
  expires_at timestamptz,
  last_checked_at timestamptz,
  error_code text,
  capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_default boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_integration_connections_biz_provider_acct
  ON public.integration_connections (business_id, provider, coalesce(account_id, ''));

CREATE INDEX IF NOT EXISTS idx_integration_connections_biz_provider
  ON public.integration_connections (business_id, provider);

DROP TRIGGER IF EXISTS trg_integration_connections_updated_at ON public.integration_connections;
CREATE TRIGGER trg_integration_connections_updated_at
  BEFORE UPDATE ON public.integration_connections
  FOR EACH ROW EXECUTE FUNCTION public._social_touch_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Contacts & channel identities
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  display_name text NOT NULL,
  avatar_url text,
  phone_e164 text,
  phone_masked text,
  email text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_social_contacts_biz_phone
  ON public.contacts (business_id, phone_e164) WHERE phone_e164 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_social_contacts_biz_customer
  ON public.contacts (business_id, customer_id) WHERE customer_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_social_contacts_updated_at ON public.contacts;
CREATE TRIGGER trg_social_contacts_updated_at
  BEFORE UPDATE ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public._social_touch_updated_at();

CREATE TABLE IF NOT EXISTS public.contact_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  channel text NOT NULL,
  external_user_id text NOT NULL,
  handle text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, channel, external_user_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_identities_contact
  ON public.contact_identities (contact_id);

-- ----------------------------------------------------------------------------
-- 3. Conversations & messages
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  connection_id uuid REFERENCES public.integration_connections(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN (
    'sms',
    'whatsapp',
    'messenger',
    'instagram_dm',
    'facebook_comment',
    'instagram_comment',
    'tiktok_comment',
    'youtube_comment',
    'google_review',
    'telegram',
    'email'
  )),
  external_thread_id text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','snoozed','closed')),
  assigned_to uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  unread_count integer NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_preview text,
  reply_window_expires_at timestamptz,
  post_ref jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, channel, external_thread_id)
);

CREATE INDEX IF NOT EXISTS idx_conversations_biz_last_msg
  ON public.conversations (business_id, status, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_biz_assigned
  ON public.conversations (business_id, assigned_to) WHERE assigned_to IS NOT NULL;

DROP TRIGGER IF EXISTS trg_conversations_updated_at ON public.conversations;
CREATE TRIGGER trg_conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public._social_touch_updated_at();

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('in','out','system')),
  kind text NOT NULL DEFAULT 'message' CHECK (kind IN (
    'message','comment','comment_reply','review','review_reply','template','system'
  )),
  body text NOT NULL DEFAULT '',
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'draft','queued','dry_run','accepted','sent','delivered','read','failed','received'
  )),
  provider_code text,
  provider_message text,
  external_message_id text,
  dedup_id text,
  sender_employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  sender_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_biz_external_id
  ON public.messages (business_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_biz_dedup_id
  ON public.messages (business_id, dedup_id)
  WHERE dedup_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON public.messages (conversation_id, created_at ASC);

DROP TRIGGER IF EXISTS trg_messages_updated_at ON public.messages;
CREATE TRIGGER trg_messages_updated_at
  BEFORE UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public._social_touch_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Multi-network publishing: posts & post_targets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '',
  link text,
  media_asset_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft','pending_approval','approved','scheduled','publishing','published','partially_published','failed','cancelled'
  )),
  scheduled_at timestamptz,
  approved_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_posts_biz_status_sched
  ON public.posts (business_id, status, scheduled_at);

DROP TRIGGER IF EXISTS trg_posts_updated_at ON public.posts;
CREATE TRIGGER trg_posts_updated_at
  BEFORE UPDATE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public._social_touch_updated_at();

CREATE TABLE IF NOT EXISTS public.post_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  network text NOT NULL CHECK (network IN (
    'facebook','instagram','tiktok','x','youtube_shorts','google_business_profile'
  )),
  connection_id uuid REFERENCES public.integration_connections(id) ON DELETE SET NULL,
  variant jsonb NOT NULL DEFAULT '{}'::jsonb,
  media_asset_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft','pending_approval','approved','scheduled','publishing','published','failed','cancelled'
  )),
  external_post_id text,
  permalink text,
  error_code text,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  published_at timestamptz,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_post_targets_post_id
  ON public.post_targets (post_id);

CREATE INDEX IF NOT EXISTS idx_post_targets_biz_status
  ON public.post_targets (business_id, status);

DROP TRIGGER IF EXISTS trg_post_targets_updated_at ON public.post_targets;
CREATE TRIGGER trg_post_targets_updated_at
  BEFORE UPDATE ON public.post_targets
  FOR EACH ROW EXECUTE FUNCTION public._social_touch_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Cloud media assets, generation jobs, usage ledger & limits
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('image','video')),
  source text NOT NULL CHECK (source IN ('upload','generated','menu')),
  provider text CHECK (provider IN ('xai','openai','google','local_flux') OR provider IS NULL),
  model text,
  prompt text,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  url text NOT NULL,
  mime text,
  width integer,
  height integer,
  duration_ms integer,
  bytes bigint,
  job_id uuid,
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_assets_biz_created
  ON public.media_assets (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.media_generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('xai','openai','google','local_flux')),
  model text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('image','video')),
  prompt text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued','running','done','failed','cancelled','expired'
  )),
  provider_request_id text,
  asset_id uuid REFERENCES public.media_assets(id) ON DELETE SET NULL,
  cost_estimate_usd numeric(10,4) NOT NULL DEFAULT 0,
  cost_actual_usd numeric(10,4),
  error_code text,
  created_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'media_assets_job_id_fkey'
  ) THEN
    ALTER TABLE public.media_assets
      ADD CONSTRAINT media_assets_job_id_fkey
      FOREIGN KEY (job_id) REFERENCES public.media_generation_jobs(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_media_jobs_biz_status
  ON public.media_generation_jobs (business_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_usage_ledger (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('xai','openai','google','local_flux')),
  kind text NOT NULL CHECK (kind IN ('image','video')),
  units numeric(10,2) NOT NULL DEFAULT 0,
  cost_usd numeric(10,4) NOT NULL DEFAULT 0,
  job_id uuid REFERENCES public.media_generation_jobs(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_ledger_biz_created
  ON public.ai_usage_ledger (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.media_limits (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('xai','openai','google','local_flux')),
  daily_usd_cap numeric(10,2) NOT NULL DEFAULT 3.00,
  monthly_usd_cap numeric(10,2) NOT NULL DEFAULT 30.00,
  max_video_seconds integer NOT NULL DEFAULT 10,
  max_images_per_day integer NOT NULL DEFAULT 20,
  require_manager_for_video boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, provider)
);

DROP TRIGGER IF EXISTS trg_media_limits_updated_at ON public.media_limits;
CREATE TRIGGER trg_media_limits_updated_at
  BEFORE UPDATE ON public.media_limits
  FOR EACH ROW EXECUTE FUNCTION public._social_touch_updated_at();

-- ----------------------------------------------------------------------------
-- 6. Ingest authentication hashes (SHA-256 only, zero plaintext)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.social_ingest_keys (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  key_sha256 text NOT NULL,
  rotated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 7. SECURITY DEFINER membership & manager helpers (never use current_user_business_id)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.social_is_member(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND p_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.employees e
      WHERE e.auth_user_id = auth.uid()
        AND coalesce(e.is_active, true)
        AND (e.business_id = p_business_id OR coalesce(e.is_super_admin, false))
    );
$$;

-- Note (L9): PostgREST RLS enforces manager-only writes via auth.uid() -> employees;
-- staff who elevate via manager PIN in the local mock hub cannot write directly via PostgREST without manager auth_user_id.
CREATE OR REPLACE FUNCTION public.social_is_manager(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND p_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.employees e
      WHERE e.auth_user_id = auth.uid()
        AND coalesce(e.is_active, true)
        AND (
          coalesce(e.is_super_admin, false)
          OR (
            e.business_id = p_business_id
            AND (public._is_manager_access_level(e.access_level) OR coalesce(e.is_admin, false))
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.social_is_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.social_is_manager(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.social_is_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.social_is_manager(uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (enabled on EVERY table)
-- ----------------------------------------------------------------------------
ALTER TABLE public.integration_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_generation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_ingest_keys ENABLE ROW LEVEL SECURITY;

-- integration_connections (member read, manager write)
DROP POLICY IF EXISTS ic_select ON public.integration_connections;
CREATE POLICY ic_select ON public.integration_connections FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS ic_write ON public.integration_connections;
CREATE POLICY ic_write ON public.integration_connections FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- contacts
DROP POLICY IF EXISTS contacts_select ON public.contacts;
CREATE POLICY contacts_select ON public.contacts FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS contacts_write ON public.contacts;
CREATE POLICY contacts_write ON public.contacts FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- contact_identities
DROP POLICY IF EXISTS ci_select ON public.contact_identities;
CREATE POLICY ci_select ON public.contact_identities FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS ci_write ON public.contact_identities;
CREATE POLICY ci_write ON public.contact_identities FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- conversations
DROP POLICY IF EXISTS conv_select ON public.conversations;
CREATE POLICY conv_select ON public.conversations FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS conv_write ON public.conversations;
CREATE POLICY conv_write ON public.conversations FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- messages (D3 default: member read, manager write)
DROP POLICY IF EXISTS msg_select ON public.messages;
CREATE POLICY msg_select ON public.messages FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS msg_write ON public.messages;
CREATE POLICY msg_write ON public.messages FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- posts
DROP POLICY IF EXISTS posts_select ON public.posts;
CREATE POLICY posts_select ON public.posts FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS posts_write ON public.posts;
CREATE POLICY posts_write ON public.posts FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- post_targets
DROP POLICY IF EXISTS pt_select ON public.post_targets;
CREATE POLICY pt_select ON public.post_targets FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS pt_write ON public.post_targets;
CREATE POLICY pt_write ON public.post_targets FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- media_assets
DROP POLICY IF EXISTS ma_select ON public.media_assets;
CREATE POLICY ma_select ON public.media_assets FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS ma_write ON public.media_assets;
CREATE POLICY ma_write ON public.media_assets FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- media_generation_jobs
DROP POLICY IF EXISTS mgj_select ON public.media_generation_jobs;
CREATE POLICY mgj_select ON public.media_generation_jobs FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS mgj_write ON public.media_generation_jobs;
CREATE POLICY mgj_write ON public.media_generation_jobs FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- ai_usage_ledger
DROP POLICY IF EXISTS aul_select ON public.ai_usage_ledger;
CREATE POLICY aul_select ON public.ai_usage_ledger FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS aul_write ON public.ai_usage_ledger;
CREATE POLICY aul_write ON public.ai_usage_ledger FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- media_limits (manager write)
DROP POLICY IF EXISTS ml_select ON public.media_limits;
CREATE POLICY ml_select ON public.media_limits FOR SELECT TO authenticated
  USING (public.social_is_member(business_id));
DROP POLICY IF EXISTS ml_write ON public.media_limits;
CREATE POLICY ml_write ON public.media_limits FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- social_ingest_keys (manager only)
DROP POLICY IF EXISTS sik_select ON public.social_ingest_keys;
CREATE POLICY sik_select ON public.social_ingest_keys FOR SELECT TO authenticated
  USING (public.social_is_manager(business_id));
DROP POLICY IF EXISTS sik_write ON public.social_ingest_keys;
CREATE POLICY sik_write ON public.social_ingest_keys FOR ALL TO authenticated
  USING (public.social_is_manager(business_id))
  WITH CHECK (public.social_is_manager(business_id));

-- ----------------------------------------------------------------------------
-- 9. SECURITY DEFINER Ingest RPC (validates sha256 ingest credential)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.social_ingest_events(
  p_business_id uuid,
  p_events jsonb,
  p_ingest_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_expected text;
  v_got text;
  v_ev jsonb;
  v_contact_id uuid;
  v_conv_id uuid;
  v_msg_id uuid;
  v_channel text;
  v_ext_thread text;
  v_ext_msg text;
  v_ext_user text;
  v_dir text;
  v_kind text;
  v_body text;
  v_status text;
  v_display_name text;
  v_inserted int := 0;
  v_skipped int := 0;
  v_at timestamptz;
BEGIN
  IF p_business_id IS NULL OR coalesce(p_ingest_key, '') = '' THEN
    RAISE EXCEPTION 'INVALID_INGEST_KEY' USING ERRCODE = '28000';
  END IF;

  SELECT key_sha256 INTO v_expected
  FROM public.social_ingest_keys
  WHERE business_id = p_business_id;

  v_got := encode(sha256(convert_to(p_ingest_key, 'UTF8')), 'hex');
  IF v_expected IS NULL OR v_expected <> v_got THEN
    RAISE EXCEPTION 'INVALID_INGEST_KEY' USING ERRCODE = '28000';
  END IF;

  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RETURN jsonb_build_object('ok', true, 'inserted', 0, 'skipped', 0);
  END IF;

  FOR v_ev IN SELECT value FROM jsonb_array_elements(p_events)
  LOOP
    v_channel := v_ev->>'channel';
    v_ext_thread := v_ev->>'external_thread_id';
    v_ext_msg := nullif(v_ev->>'external_message_id', '');
    v_ext_user := nullif(v_ev->>'external_user_id', '');
    v_dir := coalesce(nullif(v_ev->>'direction', ''), 'in');
    v_kind := coalesce(nullif(v_ev->>'kind', ''), 'message');
    v_body := coalesce(v_ev->>'body', '');
    v_status := coalesce(nullif(v_ev->>'status', ''), CASE WHEN v_dir = 'in' THEN 'received' ELSE 'sent' END);
    v_display_name := coalesce(nullif(v_ev->>'display_name', ''), 'לקוח');
    v_at := coalesce((v_ev->>'created_at')::timestamptz, now());

    v_contact_id := NULL;
    IF v_ext_user IS NOT NULL THEN
      SELECT ci.contact_id INTO v_contact_id
      FROM public.contact_identities ci
      WHERE ci.business_id = p_business_id
        AND ci.channel = v_channel
        AND ci.external_user_id = v_ext_user;

      IF v_contact_id IS NULL THEN
        INSERT INTO public.contacts (business_id, display_name, phone_masked)
        VALUES (p_business_id, v_display_name, nullif(v_ev->>'phone_masked', ''))
        RETURNING id INTO v_contact_id;

        INSERT INTO public.contact_identities (business_id, contact_id, channel, external_user_id, handle)
        VALUES (p_business_id, v_contact_id, v_channel, v_ext_user, nullif(v_ev->>'handle', ''))
        ON CONFLICT (business_id, channel, external_user_id) DO NOTHING;
      END IF;
    END IF;

    INSERT INTO public.conversations (
      business_id, contact_id, channel, external_thread_id, last_message_at, last_message_preview, reply_window_expires_at, post_ref
    )
    VALUES (
      p_business_id, v_contact_id, v_channel, v_ext_thread, v_at, left(v_body, 200),
      (v_ev->>'reply_window_expires_at')::timestamptz,
      v_ev->'post_ref'
    )
    ON CONFLICT (business_id, channel, external_thread_id)
    DO UPDATE SET
      contact_id = coalesce(public.conversations.contact_id, EXCLUDED.contact_id),
      reply_window_expires_at = coalesce(EXCLUDED.reply_window_expires_at, public.conversations.reply_window_expires_at),
      post_ref = coalesce(EXCLUDED.post_ref, public.conversations.post_ref)
    RETURNING id INTO v_conv_id;

    v_msg_id := NULL;
    IF v_ext_msg IS NOT NULL THEN
      INSERT INTO public.messages (
        business_id, conversation_id, direction, kind, body, attachments, status,
        provider_code, provider_message, external_message_id, sender_name, created_at
      )
      VALUES (
        p_business_id, v_conv_id, v_dir, v_kind, v_body,
        coalesce(v_ev->'attachments', '[]'::jsonb),
        v_status,
        nullif(v_ev->>'provider_code', ''),
        nullif(v_ev->>'provider_message', ''),
        v_ext_msg,
        coalesce(nullif(v_ev->>'sender_name', ''), v_display_name),
        v_at
      )
      ON CONFLICT (business_id, external_message_id) WHERE external_message_id IS NOT NULL
      DO NOTHING
      RETURNING id INTO v_msg_id;
    ELSE
      INSERT INTO public.messages (
        business_id, conversation_id, direction, kind, body, attachments, status,
        provider_code, provider_message, sender_name, created_at
      )
      VALUES (
        p_business_id, v_conv_id, v_dir, v_kind, v_body,
        coalesce(v_ev->'attachments', '[]'::jsonb),
        v_status,
        nullif(v_ev->>'provider_code', ''),
        nullif(v_ev->>'provider_message', ''),
        coalesce(nullif(v_ev->>'sender_name', ''), v_display_name),
        v_at
      )
      RETURNING id INTO v_msg_id;
    END IF;

    IF v_msg_id IS NOT NULL THEN
      v_inserted := v_inserted + 1;
      UPDATE public.conversations
      SET
        last_message_at = greatest(last_message_at, v_at),
        last_message_preview = CASE WHEN v_at >= last_message_at THEN left(v_body, 200) ELSE last_message_preview END,
        unread_count = unread_count + CASE WHEN v_dir = 'in' THEN 1 ELSE 0 END
      WHERE id = v_conv_id;
    ELSE
      v_skipped := v_skipped + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'inserted', v_inserted, 'skipped', v_skipped);
END;
$$;

REVOKE ALL ON FUNCTION public.social_ingest_events(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.social_ingest_events(uuid, jsonb, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 10. Realtime publication (idempotent)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['conversations','messages','post_targets','media_generation_jobs']
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;


-- ----------------------------------------------------------------------------
-- 11. Private Supabase Storage bucket `social-media` & per-business RLS (M2)
-- Path convention: <business_id>/<asset_id>.<ext>
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'social-media',
      'social-media',
      false,
      52428800,
      ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime','application/pdf']
    )
    ON CONFLICT (id) DO UPDATE SET public = false;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS social_media_select ON storage.objects;
    CREATE POLICY social_media_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'social-media'
        AND name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        AND public.social_is_member(split_part(name, '/', 1)::uuid)
      );

    DROP POLICY IF EXISTS social_media_insert ON storage.objects;
    CREATE POLICY social_media_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'social-media'
        AND name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        AND public.social_is_manager(split_part(name, '/', 1)::uuid)
      );

    DROP POLICY IF EXISTS social_media_update ON storage.objects;
    CREATE POLICY social_media_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'social-media'
        AND name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        AND public.social_is_manager(split_part(name, '/', 1)::uuid)
      )
      WITH CHECK (
        bucket_id = 'social-media'
        AND name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        AND public.social_is_manager(split_part(name, '/', 1)::uuid)
      );

    DROP POLICY IF EXISTS social_media_delete ON storage.objects;
    CREATE POLICY social_media_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'social-media'
        AND name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        AND public.social_is_manager(split_part(name, '/', 1)::uuid)
      );
  END IF;
END $$;
