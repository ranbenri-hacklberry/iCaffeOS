# Security key rotation runbook

> **Why:** this repository is public. Every credential that was ever committed is exposed
> in git history even after PR #1 removed it from HEAD. Removing a value from the code does
> not revoke it. **Each key below must be rotated at the provider, then set as an env var.**
>
> This document lists **names only**. Never paste a secret value into this repo, a PR, an
> issue, or a chat. Store values only in the machine's `.env` (gitignored), the Supabase
> dashboard (Edge Function secrets), or the Vercel/hosting env settings.

## Order of operations

1. Rotate at the provider (steps below) — the old value stops working immediately.
2. Set the new value on every runtime that uses it (backend `.env`, frontend build env, Edge Function secrets).
3. Restart the backend (pm2/launchd) and rebuild/redeploy the frontend if a `VITE_*` var changed.
4. Smoke-test: POS login, order submit, KDS status change, SMS/OTP, backup.
5. Tick the item in the checklist at the bottom.

Do one category at a time, during a quiet hour, so the live coffee cart is never left without a working key.

## 1. Supabase JWT secret — project gxzsxvbercpkgxraiaex

Committed: service_role and anon JWTs (signed with the project JWT secret), and a `SUPABASE_JWT_SECRET` fallback used to sign customer JWTs.

1. Supabase dashboard → Project Settings → API (JWT Keys) → generate a new JWT secret / rotate signing keys. This invalidates **both** the old anon key and the old service_role key.
2. Copy the new anon and service_role keys.
3. Set:
   - Backend: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SERVICE_KEY` where the code reads it), `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`.
   - Frontend build: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
   - One-off scripts: `SUPABASE_SERVICE_ROLE_KEY`.
   - Edge Functions use the built-in `SUPABASE_SERVICE_ROLE_KEY` automatically.
4. Rebuild and redeploy the frontend (the anon key is baked into the bundle), restart the backend.
5. Note: the local Docker Supabase on the cart has its own keys — not affected unless they were also committed.

## 2. xAI API key + management token

1. console.x.ai → API Keys → revoke the committed key, create a new one. Revoke/recreate the management key.
2. Set `XAI_API_KEY`, `XAI_MANAGEMENT_KEY` (scripts/backend only — never `VITE_*`).

## 3. Google / Gemini API keys (4 keys)

One was shipped in the browser bundle.

1. Google Cloud Console → APIs & Services → Credentials → for each of the 4 keys: delete (or regenerate) it.
2. Create new keys **with restrictions** (API restriction: Generative Language API only; application restriction: HTTP referrers for the browser key, IP for the server key).
3. Set `GEMINI_API_KEY` (backend/scripts). Avoid `VITE_GEMINI_API_KEY` if possible — anything `VITE_*` is public. If the browser key is still needed, restrict it by referrer.

## 4. GlobalSMS API key

1. GlobalSMS account → API settings → regenerate the API key.
2. Set `GLOBAL_SMS_API_KEY` (backend) and the per-business SMS secret in `business_secrets` if used. Remove `VITE_GLOBAL_SMS_API_KEY` from the frontend build when the SMS path goes through the backend (anything `VITE_*` is public).
3. Edge Function `process-sms-queue`: set the same key as a Supabase Function secret.

## 5. Teltonika modem password + MODEM_BRIDGE_KEY

1. Modem web UI (RutOS) → System → Administration → change the admin password. Also change the SMS/API user password if one is used.
2. Generate a new random bridge key (e.g. `openssl rand -hex 32`, run locally, never pasted in chat).
3. Set `MODEM_USERNAME` (optional), `MODEM_PASSWORD`, `MODEM_BRIDGE_KEY` on the backend. Business-approval links return 503 until `MODEM_BRIDGE_KEY` is set.

## 6. Pushover

1. pushover.net → Your Applications → the app → regenerate the API token (or create a new app and delete the old one).
2. Set `PUSHOVER_APP_TOKEN` (and the user key var if used).

## 7. remove.bg

1. remove.bg → Dashboard → API Keys → delete the committed key, create a new one.
2. Set `REMOVEBG_API_KEY` (scripts only).

## 8. MCP keys (ai.hacklberryfinn.com)

1. On the MCP server, revoke the committed key and issue a new one.
2. Set `MCP_API_KEY` (server-side only). Remove any `VITE_MCP_*` key from the frontend build.

## 9. Lab / Cortex token

1. The frontend used to fall back to a hardcoded lab token when `VITE_LAB_JWT` was unset (removed in PR #2). The lab server must stop accepting that default value.
2. Issue a real token on the lab server; if the browser must send it, set `VITE_LAB_JWT` (and treat it as public).

## 10. Seeded PINs and passwords from migrations

Seeds in migrations created accounts with well-known credentials: super-admin PIN `2102`, PIN `1234` for `ran@mail.com`, owner PIN `5555`, and the `MASTER_KEY_IF_NEEDED` master password accepted by `authenticate_employee()`.

1. In the app (Admin → Employees), change the PIN of every seeded/admin account, or via the SQL editor update the hash using `crypt(new_pin, gen_salt('bf'))` — run it by hand, do not commit it.
2. Remove the master key from `authenticate_employee` (see `docs/proposed-migrations/`).
3. Delete or disable the `ran@mail.com` demo account if it is not used.

## 11. New in PR #2 (optional, not secrets that leaked)

- `BACKEND_API_TOKEN`: shared token for the backend's sensitive/dangerous routes. Generate locally with `openssl rand -hex 32`.
- `BACKEND_AUTH_MODE`: `report` (default) / `enforce` / `off`.
- `BIND_HOST`: `0.0.0.0` (default), `127.0.0.1`, or the Tailscale IP.
- `CORS_ORIGINS`: comma-separated allowlist; default `*`.

## 12. After rotation — purge history (optional)

Rotation is what protects you. Rewriting history (git filter-repo / BFG) only reduces noise and requires a force-push coordinated with every clone; do it later, if at all.

## Checklist

- [ ] Supabase JWT secret rotated, anon + service_role updated everywhere
- [ ] xAI key + management key
- [ ] Gemini keys ×4 (restricted)
- [ ] GlobalSMS
- [ ] Teltonika modem password + MODEM_BRIDGE_KEY
- [ ] Pushover
- [ ] remove.bg
- [ ] MCP key
- [ ] Lab token
- [ ] Seeded PINs 2102 / 1234 / 5555 + master key
