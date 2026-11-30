# Social Messaging, Publishing & Cloud Media Hub — Database Schema

> **STATUS: UNAPPLIED — needs Ran's explicit approval + verified backup/restore point before applying to any live or local Supabase instance.**

- Migration file: `frontend_source/supabase/migrations/20261130100000_social_messaging_hub.sql`
- Rollback file: `frontend_source/supabase/migrations_down/20261130100000_social_messaging_hub.down.sql`
- TypeScript types: `frontend_source/src/types/socialHub.ts`

## Security Design Rules
1. **Zero secrets in Postgres:** No table stores OAuth access tokens, refresh tokens, bot tokens, IMAP passwords, or cloud provider API keys. All credentials remain AES-256-GCM encrypted on the local gateway (`services/social-meta`).
2. **RLS everywhere:** All 12 tables have `ENABLE ROW LEVEL SECURITY`. Policies use `public.social_is_member(business_id)` and `public.social_is_manager(business_id)` (`SECURITY DEFINER`, never calling `current_user_business_id()`).
3. **Authenticated ingest via hash:** `public.social_ingest_events(p_business_id, p_events, p_ingest_key)` checks `sha256(p_ingest_key)` against `social_ingest_keys.key_sha256` and deduplicates by `(business_id, external_message_id)`.
4. **Realtime:** `conversations`, `messages`, `post_targets`, `media_generation_jobs` are added to `supabase_realtime` via an idempotent `DO` block.

## Entity Relationship Diagram

```mermaid
erDiagram
  businesses ||--o{ integration_connections : has
  businesses ||--o{ contacts : owns
  customers ||--o{ contacts : links_to
  contacts ||--o{ contact_identities : has
  businesses ||--o{ conversations : owns
  contacts ||--o{ conversations : participates
  integration_connections ||--o{ conversations : via
  conversations ||--o{ messages : contains
  businesses ||--o{ posts : authors
  posts ||--o{ post_targets : publishes_to
  integration_connections ||--o{ post_targets : via
  businesses ||--o{ media_assets : stores
  businesses ||--o{ media_generation_jobs : runs
  media_generation_jobs ||--o| media_assets : produces
  media_generation_jobs ||--o{ ai_usage_ledger : records
  businesses ||--o{ media_limits : configures
  businesses ||--o| social_ingest_keys : authenticates
```

## Tables Summary
| Table | Purpose | Read RLS | Write RLS |
|---|---|---|---|
| `integration_connections` | Channel/provider connection status, scopes, expiry, capabilities, default flag | `social_is_member` | `social_is_manager` |
| `contacts` | Customer/lead display info (masked phone, optional link to `public.customers`) | `social_is_member` | `social_is_manager` |
| `contact_identities` | Per-channel handle / external user ID mapping | `social_is_member` | `social_is_manager` |
| `conversations` | Unified threads across SMS, WA, Messenger, IG, TikTok, YouTube, GBP, Telegram, Email | `social_is_member` | `social_is_manager` |
| `messages` | Inbound/outbound/system messages with status pills & provider codes | `social_is_member` | `social_is_manager` |
| `posts` | Multi-network posts with mandatory manager approval (`approved_by`, `approved_at`) | `social_is_member` | `social_is_manager` |
| `post_targets` | Per-network target state, variant JSON, permalink, `idempotency_key` | `social_is_member` | `social_is_manager` |
| `media_assets` | Uploaded / generated / menu images & videos with prompt/model metadata | `social_is_member` | `social_is_manager` |
| `media_generation_jobs` | Async cloud/local media job state, cost estimate/actual, error code | `social_is_member` | `social_is_manager` |
| `ai_usage_ledger` | Per-job units and USD cost ledger for daily/monthly caps | `social_is_member` | `social_is_manager` |
| `media_limits` | Per-business/provider caps (`$3/day`, `$30/mo`, `10s video`, `20 img/day`) | `social_is_member` | `social_is_manager` |
| `social_ingest_keys` | SHA-256 digest of gateway ingest credential | `social_is_manager` | `social_is_manager` |

## Legacy Secrets Proposal (DO NOT EXECUTE YET — STOP-SECRETS)
Currently `public.business_secrets` stores plaintext API keys (`gemini_api_key`, `grok_api_key`, `claude_api_key`, `kling_access_key`, `kling_secret_key`, `global_sms_api_key`, `whatsapp_api_key`, `youtube_api_key`) with RLS allowing managers to SELECT them directly from the browser (`src/components/settings/ApiValidationSettings.jsx`), and `src/services/grokService.js` / `geminiService.js` read `VITE_*` keys bundled into client JS.

**Proposed future cleanup migration (separate task after Ran's approval):**
1. Migrate active keys from `public.business_secrets` into the gateway's AES-256-GCM encrypted credential store (or a server-only Vault / Edge Function secret store inaccessible to `authenticated` clients).
2. Replace direct browser `SELECT` on `business_secrets` with a read-only `has_<provider>_key` boolean status RPC / view so managers only see `{ configured: true, last4 }` and submit new keys write-only.
3. Revoke `SELECT` on raw secret columns for `anon` and `authenticated`, and eventually drop unused plaintext columns from `business_secrets` once `backend/services/secretsService.js` is switched over.
4. Remove `VITE_GROK_API_KEY` and `VITE_GEMINI_API_KEY` from frontend usage once all callers route through the local gateway or backend endpoints.

## Storage Bucket (`social-media`) & Mock Local Files (M2)
- The unapplied migration `20261130100000_social_messaging_hub.sql` creates a **private** Supabase Storage bucket `social-media` (`public = false`, 50 MiB limit) with per-business path conventions `<business_id>/<asset_id>.<ext>` and RLS policies on `storage.objects` (`social_is_member` for `SELECT`, `social_is_manager` for `INSERT`/`UPDATE`/`DELETE`).
- **Until the migration is applied**, the local mock hub (`services/social-meta`) continues storing uploaded/generated media assets as local files under its data directory and serving them via `/api/social/hub/media/files/...`.

## Auth / RLS Gap: PIN-Elevated Staff vs PostgREST Manager RLS (L9)
- In the local mock hub (`services/social-meta`), a staff member can elevate for a session by entering a manager PIN (`POST /api/social/hub/session`), which issues an `HttpOnly` hub session cookie.
- In Postgres/PostgREST, `public.social_is_manager(business_id)` checks `auth.uid()` against `public.employees` (`_is_manager_access_level(access_level) OR is_admin`), so PIN-elevated staff who are not managers in `employees` **cannot** write directly to Social Hub tables or `storage.objects` via PostgREST — those writes must go through the authenticated gateway / `service_role` path.
