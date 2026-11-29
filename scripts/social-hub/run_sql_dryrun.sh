#!/usr/bin/env bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.orbstack/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$ROOT/frontend_source/supabase/migrations/20261130100000_social_messaging_hub.sql"
DOWN="$ROOT/frontend_source/supabase/migrations_down/20261130100000_social_messaging_hub.down.sql"
TESTS="$ROOT/scripts/social-hub/sql-tests/01_assertions.sql"

CONTAINER="social-hub-dryrun-$$"
cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "==> Starting throwaway Postgres container ($CONTAINER) on 127.0.0.1::<random>:5432"
docker run -d --rm --name "$CONTAINER" \
  -e POSTGRES_PASSWORD=postgres \
  -p 127.0.0.1::5432 \
  supabase/postgres:17.6.1.075 >/dev/null

PORT="$(docker port "$CONTAINER" 5432/tcp | head -n1 | awk -F: '{print $NF}')"
URL="postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres"

for i in $(seq 1 40); do
  if psql "$URL" -c "SELECT 1" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

echo "==> Creating minimal stub base schema (businesses, employees, customers, _is_manager_access_level, supabase_realtime)"
psql "$URL" -v ON_ERROR_STOP=1 << 'SQL'
CREATE TABLE IF NOT EXISTS public.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL
);
CREATE TABLE IF NOT EXISTS public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid REFERENCES public.businesses(id),
  auth_user_id uuid,
  name text,
  access_level text,
  is_admin boolean DEFAULT false,
  is_super_admin boolean DEFAULT false,
  is_active boolean DEFAULT true
);
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid REFERENCES public.businesses(id),
  name text,
  phone_number text
);
CREATE OR REPLACE FUNCTION public._is_manager_access_level(p_level text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(coalesce(p_level, '')) IN ('admin', 'manager', 'owner');
$$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
SQL

echo "==> Apply migration (pass 1)"
psql "$URL" -v ON_ERROR_STOP=1 -f "$MIG" >/dev/null
psql "$URL" -v ON_ERROR_STOP=1 -c "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;" >/dev/null

echo "==> Apply migration (pass 2 — idempotency)"
psql "$URL" -v ON_ERROR_STOP=1 -f "$MIG" >/dev/null

echo "==> Run SQL assertions (RLS, cross-biz isolation, secret-col scan, ingest RPC, realtime)"
psql "$URL" -v ON_ERROR_STOP=1 -f "$TESTS"

echo "==> Apply down migration"
psql "$URL" -v ON_ERROR_STOP=1 -f "$DOWN" >/dev/null

echo "==> Verify clean teardown (0 remaining tables)"
REMAINING="$(psql "$URL" -t -A -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('integration_connections','contacts','contact_identities','conversations','messages','posts','post_targets','media_assets','media_generation_jobs','ai_usage_ledger','media_limits','social_ingest_keys')")"
if [ "$REMAINING" != "0" ]; then
  echo "ERROR: $REMAINING tables remained after down migration!"
  exit 1
fi

echo "==> Re-apply migration after rollback (clean round-trip)"
psql "$URL" -v ON_ERROR_STOP=1 -f "$MIG" >/dev/null

echo "DRYRUN_OK"
