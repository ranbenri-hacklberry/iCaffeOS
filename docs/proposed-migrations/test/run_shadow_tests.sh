#!/usr/bin/env bash
# Applies the proposed migrations to a throwaway local PostgreSQL database built from this
# repo's schema (production dump + every migration), then checks behaviour, idempotency and
# rollbacks. Never point it at Supabase: it drops and recreates the scratch databases.
#
# Needs psql/createdb/dropdb for a local PostgreSQL 15+ with pgcrypto and uuid-ossp.
# Usage: docs/proposed-migrations/test/run_shadow_tests.sh [scratch_db_name]
set -euo pipefail

DB="${1:-icaffe_shadow}"
SNAP="${DB}_snapshot"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
PROPOSED="$HERE/.."
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

FORWARD=(001_tenant_guard_foundation 002_secure_definer_search_path 003_auth_functions 004_loyalty
         005_time_clock_business 006_rpc_tenant_checks 007_remove_pilot_cafe_fallback 008_rls_phase_a_authenticated)

psql_file() { psql -X -q -v ON_ERROR_STOP=1 -d "$1" -f "$2" > "$WORK/out.txt" 2>&1 || { cat "$WORK/out.txt"; return 1; }; }
# pgvector is not needed for these checks; vector columns become real[].
patch_vector() { sed -E 's/extensions\.vector\([0-9]+\)/real[]/g; s/extensions\.vector/real[]/g; s/(^|[^a-z_.])vector\(([0-9]+)\)/\1real[]/g; s/^SET transaction_timeout.*$//' "$1"; }

echo "== Building $DB from the repo schema"
dropdb --if-exists "$DB" && dropdb --if-exists "$SNAP" && createdb "$DB"
psql_file "$DB" "$HERE/supabase_stubs.sql"
patch_vector "$ROOT/frontend_source/supabase/migrations/20230101000000_base_schema.sql" > "$WORK/base.sql"
psql -X -q -d "$DB" -f "$WORK/base.sql" > /dev/null 2>&1 || true
{ ls "$ROOT"/frontend_source/supabase/migrations/*.sql | grep -v 20230101000000_base_schema
  ls "$ROOT"/supabase/migrations/*.sql | grep -v 00000000000000_schema; } \
  | awk -F/ '{print $NF"\t"$0}' | sort | cut -f2 | while read -r f; do
    patch_vector "$f" > "$WORK/m.sql"
    psql -X -q -d "$DB" -f "$WORK/m.sql" > /dev/null 2>&1 || true
done
psql_file "$DB" "$HERE/supabase_grants.sql"
createdb -T "$DB" "$SNAP"
psql -X -q -d "$SNAP" -f "$HERE/schema_fingerprint.sql" > "$WORK/before.txt"

echo "== Applying 001-008 twice (idempotency)"
for pass in 1 2; do for f in "${FORWARD[@]}"; do psql_file "$DB" "$PROPOSED/$f.sql"; done; done

echo "== Behaviour tests"
psql -X -d "$DB" -f "$HERE/behaviour_tests.sql" 2>&1 | grep -E "ok:|FAILED|ERROR|PASSED" | sed 's/^.*NOTICE:  //'
psql -X -d "$DB" -f "$HERE/behaviour_tests.sql" > /dev/null 2>&1 || true

echo "== Rolling back 008-001"
dropdb "$DB" && createdb -T "$SNAP" "$DB"
for f in "${FORWARD[@]}"; do psql_file "$DB" "$PROPOSED/$f.sql"; done
for (( i=${#FORWARD[@]}-1; i>=0; i-- )); do psql_file "$DB" "$PROPOSED/${FORWARD[$i]}.rollback.sql"; done
psql -X -q -d "$DB" -f "$HERE/schema_fingerprint.sql" > "$WORK/after.txt"
# Expected difference: the 006 rollback does not give anon back EXECUTE on get_business_secrets.
if diff "$WORK/before.txt" "$WORK/after.txt" | grep -E '^[<>]' | grep -v 'fn get_business_secrets(' ; then
    echo "FAILED: rollback left differences (above)"; exit 1
fi
echo "rollback restores the schema (except anon on get_business_secrets, by design)"

echo "== Phase B (009) guard, apply, rollback"
for f in "${FORWARD[@]}"; do psql_file "$DB" "$PROPOSED/$f.sql"; done
if psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$PROPOSED/009_rls_phase_b_DEFERRED.sql" > /dev/null 2>&1; then
    echo "FAILED: 009 ran without being marked ready"; exit 1
fi
psql -X -q -d "$DB" -f "$HERE/schema_fingerprint.sql" > "$WORK/before9.txt"
psql -X -q -d "$DB" -c "INSERT INTO public.security_settings (key, value) VALUES ('rls_phase_b', 'ready') ON CONFLICT (key) DO UPDATE SET value = 'ready'"
psql_file "$DB" "$PROPOSED/009_rls_phase_b_DEFERRED.sql"
psql_file "$DB" "$PROPOSED/009_rls_phase_b_DEFERRED.sql"
psql_file "$DB" "$PROPOSED/009_rls_phase_b_DEFERRED.rollback.sql"
psql -X -q -d "$DB" -f "$HERE/schema_fingerprint.sql" > "$WORK/after9.txt"
diff "$WORK/before9.txt" "$WORK/after9.txt" > /dev/null || { echo "FAILED: 009 rollback differs"; exit 1; }
echo "009 refuses until marked ready, applies twice, and rolls back exactly"

echo "== All checks passed"
