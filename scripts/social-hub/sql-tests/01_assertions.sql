-- Throwaway Postgres assertions for 20261130100000_social_messaging_hub.sql
\set ON_ERROR_STOP on

-- 1. Zero plaintext secret columns in any new table
DO $$
DECLARE
  v_bad text;
BEGIN
  SELECT string_agg(table_name || '.' || column_name, ', ')
  INTO v_bad
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name IN (
      'integration_connections','contacts','contact_identities','conversations','messages',
      'posts','post_targets','media_assets','media_generation_jobs','ai_usage_ledger',
      'media_limits','social_ingest_keys'
    )
    AND column_name ~* '(api_key|access_token|refresh_token|bot_token|oauth_token|client_secret|app_secret|secret_key|password|private_key)';

  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Forbidden secret columns detected: %', v_bad;
  END IF;
END $$;

-- 2. Verify RLS enabled on all 12 tables
DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(t.name, ', ')
  INTO v_missing
  FROM unnest(ARRAY[
    'integration_connections','contacts','contact_identities','conversations','messages',
    'posts','post_targets','media_assets','media_generation_jobs','ai_usage_ledger',
    'media_limits','social_ingest_keys'
  ]) AS t(name)
  LEFT JOIN pg_class c ON c.relname = t.name AND c.relnamespace = 'public'::regnamespace
  WHERE coalesce(c.relrowsecurity, false) = false;

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'RLS not enabled on: %', v_missing;
  END IF;
END $$;

-- 3. Verify supabase_realtime publication contains the 4 tables
DO $$
DECLARE
  v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM pg_publication_tables
  WHERE pubname = 'supabase_realtime'
    AND schemaname = 'public'
    AND tablename IN ('conversations','messages','post_targets','media_generation_jobs');

  IF v_cnt <> 4 THEN
    RAISE EXCEPTION 'Expected 4 tables in supabase_realtime, got %', v_cnt;
  END IF;
END $$;

-- 4. Seed businesses A & B, manager A, staff A (cashier), manager B
INSERT INTO public.businesses (id, name) VALUES
  ('11111111-1111-1111-1111-111111111111', 'Cafe A'),
  ('22222222-2222-2222-2222-222222222222', 'Cafe B')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.employees (id, business_id, auth_user_id, name, access_level, is_admin, is_active) VALUES
  ('aaaa1111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'aaaa0000-0000-0000-0000-000000000001', 'Mgr A', 'Manager', true, true),
  ('aaaa2222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'aaaa0000-0000-0000-0000-000000000002', 'Staff A', 'Cashier', false, true),
  ('bbbb1111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'bbbb0000-0000-0000-0000-000000000001', 'Mgr B', 'Manager', true, true)
ON CONFLICT (id) DO NOTHING;

-- Seed ingest key for Business A ("test-ingest-secret-A")
INSERT INTO public.social_ingest_keys (business_id, key_sha256)
VALUES ('11111111-1111-1111-1111-111111111111', encode(sha256(convert_to('test-ingest-secret-A', 'UTF8')), 'hex'))
ON CONFLICT (business_id) DO UPDATE SET key_sha256 = EXCLUDED.key_sha256;

-- 5. Test social_ingest_events rejects wrong key & accepts valid key idempotently
DO $$
DECLARE
  v_res jsonb;
  v_unread int;
  v_rejected boolean := false;
BEGIN
  BEGIN
    PERFORM public.social_ingest_events(
      '11111111-1111-1111-1111-111111111111',
      '[{"channel":"whatsapp","external_thread_id":"t1","external_message_id":"m1","body":"שלום"}]'::jsonb,
      'wrong-key'
    );
  EXCEPTION WHEN SQLSTATE '28000' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Expected wrong ingest key to be rejected';
  END IF;

  v_res := public.social_ingest_events(
    '11111111-1111-1111-1111-111111111111',
    '[{"channel":"whatsapp","external_thread_id":"t1","external_message_id":"m1","external_user_id":"u1","display_name":"נועה","body":"היי, יש קרואסון?"}]'::jsonb,
    'test-ingest-secret-A'
  );
  IF (v_res->>'inserted')::int <> 1 OR (v_res->>'skipped')::int <> 0 THEN
    RAISE EXCEPTION 'First ingest failed: %', v_res;
  END IF;

  -- Replay same external_message_id -> skipped = 1, unread stays 1
  v_res := public.social_ingest_events(
    '11111111-1111-1111-1111-111111111111',
    '[{"channel":"whatsapp","external_thread_id":"t1","external_message_id":"m1","external_user_id":"u1","display_name":"נועה","body":"היי, יש קרואסון?"}]'::jsonb,
    'test-ingest-secret-A'
  );
  IF (v_res->>'inserted')::int <> 0 OR (v_res->>'skipped')::int <> 1 THEN
    RAISE EXCEPTION 'Idempotent replay failed: %', v_res;
  END IF;

  SELECT unread_count INTO v_unread FROM public.conversations
  WHERE business_id = '11111111-1111-1111-1111-111111111111' AND external_thread_id = 't1';
  IF v_unread <> 1 THEN
    RAISE EXCEPTION 'Expected unread_count=1 after replay, got %', v_unread;
  END IF;
END $$;

-- 6. Seed records for Business A and Business B as superuser, then test RLS isolation as authenticated role
INSERT INTO public.integration_connections (id, business_id, provider, status, account_name) VALUES
  ('c1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'media_xai', 'connected', 'xAI A'),
  ('c2222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'media_xai', 'connected', 'xAI B');

INSERT INTO public.posts (id, business_id, body, status) VALUES
  ('d1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Post A', 'draft'),
  ('d2222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'Post B', 'draft');

INSERT INTO public.post_targets (business_id, post_id, network, idempotency_key) VALUES
  ('11111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111', 'facebook', 'idem-a-1'),
  ('22222222-2222-2222-2222-222222222222', 'd2222222-2222-2222-2222-222222222222', 'facebook', 'idem-b-1');

INSERT INTO public.media_assets (id, business_id, kind, source, provider, url) VALUES
  ('e1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'image', 'generated', 'xai', 'https://local/a.jpg'),
  ('e2222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'image', 'generated', 'xai', 'https://local/b.jpg');

INSERT INTO public.media_generation_jobs (id, business_id, provider, model, kind, prompt, status) VALUES
  ('f1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'xai', 'grok-imagine-image', 'image', 'latte A', 'done'),
  ('f2222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'xai', 'grok-imagine-image', 'image', 'latte B', 'done');

INSERT INTO public.ai_usage_ledger (business_id, provider, kind, units, cost_usd) VALUES
  ('11111111-1111-1111-1111-111111111111', 'xai', 'image', 1, 0.05),
  ('22222222-2222-2222-2222-222222222222', 'xai', 'image', 1, 0.05);

INSERT INTO public.media_limits (business_id, provider) VALUES
  ('11111111-1111-1111-1111-111111111111', 'xai'),
  ('22222222-2222-2222-2222-222222222222', 'xai');

-- Switch to authenticated role as Mgr A
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaa0000-0000-0000-0000-000000000001', true); SELECT set_config('request.jwt.claims', '{"sub":"aaaa0000-0000-0000-0000-000000000001"}', true);

DO $$
DECLARE
  v_cnt int;
  v_denied boolean := false;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.integration_connections WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak integration_connections'; END IF;

  SELECT count(*) INTO v_cnt FROM public.contacts WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak contacts'; END IF;

  SELECT count(*) INTO v_cnt FROM public.contact_identities WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak contact_identities'; END IF;

  SELECT count(*) INTO v_cnt FROM public.conversations WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak conversations'; END IF;

  SELECT count(*) INTO v_cnt FROM public.messages WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak messages'; END IF;

  SELECT count(*) INTO v_cnt FROM public.posts WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak posts'; END IF;

  SELECT count(*) INTO v_cnt FROM public.post_targets WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak post_targets'; END IF;

  SELECT count(*) INTO v_cnt FROM public.media_assets WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak media_assets'; END IF;

  SELECT count(*) INTO v_cnt FROM public.media_generation_jobs WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak media_generation_jobs'; END IF;

  SELECT count(*) INTO v_cnt FROM public.ai_usage_ledger WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak ai_usage_ledger'; END IF;

  SELECT count(*) INTO v_cnt FROM public.media_limits WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak media_limits'; END IF;

  SELECT count(*) INTO v_cnt FROM public.social_ingest_keys WHERE business_id <> '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Cross-biz leak social_ingest_keys'; END IF;

  BEGIN
    INSERT INTO public.posts (business_id, body) VALUES ('22222222-2222-2222-2222-222222222222', 'hack');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'Mgr A inserted into Business B!'; END IF;
END $$;
COMMIT;

-- Switch to Staff A (non-manager member of Business A)
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaa0000-0000-0000-0000-000000000002', true); SELECT set_config('request.jwt.claims', '{"sub":"aaaa0000-0000-0000-0000-000000000002"}', true);

DO $$
DECLARE
  v_cnt int;
  v_denied boolean := false;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.posts WHERE business_id = '11111111-1111-1111-1111-111111111111';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'Staff A should read own business posts'; END IF;

  SELECT count(*) INTO v_cnt FROM public.social_ingest_keys;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'Staff A should not see social_ingest_keys'; END IF;

  BEGIN
    INSERT INTO public.posts (business_id, body) VALUES ('11111111-1111-1111-1111-111111111111', 'staff post');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'Non-manager staff A wrote to posts!'; END IF;
END $$;
COMMIT;


-- M3: Verify social_ingest_events EXECUTE is revoked from PUBLIC/anon/authenticated and granted ONLY to service_role
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.social_ingest_events(uuid, jsonb, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not have EXECUTE on social_ingest_events';
  END IF;
  IF has_function_privilege('authenticated', 'public.social_ingest_events(uuid, jsonb, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not have EXECUTE on social_ingest_events';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.social_ingest_events(uuid, jsonb, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role must have EXECUTE on social_ingest_events';
  END IF;
END $$;

-- M2: Verify private social-media storage bucket & RLS policies (when storage schema exists)
DO $$
DECLARE
  v_public boolean;
  v_pol_cnt int;
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    SELECT public INTO v_public FROM storage.buckets WHERE id = 'social-media';
    IF v_public IS NULL THEN
      RAISE EXCEPTION 'social-media storage bucket missing';
    END IF;
    IF v_public THEN
      RAISE EXCEPTION 'social-media storage bucket must be private (public=false)';
    END IF;
  END IF;
  IF to_regclass('storage.objects') IS NOT NULL THEN
    SELECT count(*) INTO v_pol_cnt
    FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname IN ('social_media_select','social_media_insert','social_media_update','social_media_delete');
    IF v_pol_cnt <> 4 THEN
      RAISE EXCEPTION 'Expected 4 storage.objects RLS policies for social-media, got %', v_pol_cnt;
    END IF;
  END IF;
END $$;

SELECT 'ALL_SQL_ASSERTIONS_PASSED' AS status;
