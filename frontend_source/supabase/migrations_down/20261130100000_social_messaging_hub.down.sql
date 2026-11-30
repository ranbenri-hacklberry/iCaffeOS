
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS social_media_select ON storage.objects;
    DROP POLICY IF EXISTS social_media_insert ON storage.objects;
    DROP POLICY IF EXISTS social_media_update ON storage.objects;
    DROP POLICY IF EXISTS social_media_delete ON storage.objects;
    DELETE FROM storage.objects WHERE bucket_id = 'social-media';
  END IF;
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    DELETE FROM storage.buckets WHERE id = 'social-media';
  END IF;
END $$;

-- ============================================================================
-- Down migration for 20261130100000_social_messaging_hub.sql
-- Status: UNAPPLIED — idempotent rollback script
-- ============================================================================

DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['conversations','messages','post_targets','media_generation_jobs']
    LOOP
      IF EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.social_ingest_events(uuid, jsonb, text);

ALTER TABLE IF EXISTS public.media_assets DROP CONSTRAINT IF EXISTS media_assets_job_id_fkey;

DROP TABLE IF EXISTS public.social_ingest_keys CASCADE;
DROP TABLE IF EXISTS public.media_limits CASCADE;
DROP TABLE IF EXISTS public.ai_usage_ledger CASCADE;
DROP TABLE IF EXISTS public.media_generation_jobs CASCADE;
DROP TABLE IF EXISTS public.media_assets CASCADE;
DROP TABLE IF EXISTS public.post_targets CASCADE;
DROP TABLE IF EXISTS public.posts CASCADE;
DROP TABLE IF EXISTS public.messages CASCADE;
DROP TABLE IF EXISTS public.conversations CASCADE;
DROP TABLE IF EXISTS public.contact_identities CASCADE;
DROP TABLE IF EXISTS public.contacts CASCADE;
DROP TABLE IF EXISTS public.integration_connections CASCADE;

DROP FUNCTION IF EXISTS public.social_is_manager(uuid);
DROP FUNCTION IF EXISTS public.social_is_member(uuid);
DROP FUNCTION IF EXISTS public._social_touch_updated_at();
