#!/usr/bin/env bash
# Empty and delete the 'social-media' storage bucket through the Supabase Storage API.
# Run BEFORE supabase/migrations_down/20261130100000_social_messaging_hub.down.sql.
# Requires env: SUPABASE_URL (e.g. http://127.0.0.1:54321) and SUPABASE_SERVICE_ROLE_KEY.
# Never prints the key.
set -euo pipefail
: "${SUPABASE_URL:?set SUPABASE_URL}"
: "${SUPABASE_SERVICE_ROLE_KEY:?set SUPABASE_SERVICE_ROLE_KEY}"
BUCKET="${1:-social-media}"
H=(-H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" -H "apikey: ${SUPABASE_SERVICE_ROLE_KEY}")
code=$(curl -s -o /dev/null -w '%{http_code}' "${H[@]}" "${SUPABASE_URL}/storage/v1/bucket/${BUCKET}")
if [ "$code" = "404" ] || [ "$code" = "400" ]; then echo "bucket ${BUCKET} not found (nothing to do)"; exit 0; fi
echo "emptying ${BUCKET}..."
curl -sf -X POST "${H[@]}" "${SUPABASE_URL}/storage/v1/bucket/${BUCKET}/empty" >/dev/null
echo "deleting ${BUCKET}..."
curl -sf -X DELETE "${H[@]}" "${SUPABASE_URL}/storage/v1/bucket/${BUCKET}" >/dev/null
echo "done"
