# Rotating the leaked credentials

The repository is public, and PR #1 removed these credentials from the source tree. They are still in git history and must be treated as known to anyone. This is the checklist for rotating them. It contains **names and locations only, never values**.

Work through it in one session if you can. Rotating the Supabase keys briefly breaks every client still on the old keys, so plan that step for a quiet hour.

## 0. Before you start

- [ ] Note every place the app runs, because each one keeps its own copy of the env vars:
  - the café backend host (`frontend_source/.env` next to `backend_server.js`; started by PM2/systemd or `deploy_to_debian.sh`);
  - the café-served frontend build (`dist/` behind `production_server.js`);
  - the Vercel project;
  - the Electron app;
  - the Android POS APK (`/pos_new.apk`);
  - Supabase Edge Function secrets;
  - the Google Cloud Function `sendSms` (project `repos-477613`, `frontend_source/cloud-functions`);
  - the legacy Cloud Run service `aimanageragentrani` that `vercel.json` rewrites `/api/submit-order`, `/api/menu-items` and `/api/loyalty` to;
  - `services/cortex-gateway`;
  - `mcp-supabase-server` (behind `ai.hacklberryfinn.com`);
  - your own machine for the one-off scripts.
- [ ] Have a password manager entry ready for each new value.
- [ ] Rebuild every frontend after step 1 and any `VITE_*` change. `VITE_*` values are compiled into the bundle, so the café build, Vercel, Electron and the APK all need a new build.

## 1. Supabase project `gxzsxvbercpkgxraiaex` (highest priority)

The committed `service_role` JWT gives full database access and bypasses RLS. The anon key is public by design, but it was signed with the same secret.

- [ ] **Rotate.** Supabase Dashboard → Project Settings → API Keys / JWT Keys.
  - *Preferred:* create the new **publishable** and **secret** API keys, move every client to them (below), then **disable the legacy JWT-based `anon`/`service_role` keys**.
  - *Simpler, with a short outage:* "Generate a new JWT secret". This invalidates the old anon key, the old service_role key and every customer session at once.
- [ ] **Update the server side** (service/secret key, plus the JWT secret if it changed):
  - backend host: `SUPABASE_SERVICE_KEY`, `SUPABASE_JWT_SECRET` (signs customer OTP sessions; OTP login answers 503 while it is unset), `SUPABASE_URL`;
  - `services/cortex-gateway` and `mcp-supabase-server`: `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SERVICE_KEY`;
  - Cloud Run `aimanageragentrani`, if it is still running; better, shut it down if nothing uses it;
  - one-off scripts: `SUPABASE_SERVICE_ROLE_KEY` in your shell only, never in a file in the repo.
- [ ] **Update the client side** (anon/publishable key): `VITE_SUPABASE_ANON_KEY` for the café build, Vercel, Electron and the APK, then rebuild and redeploy each one.
- [ ] Edge Functions get `SUPABASE_SERVICE_ROLE_KEY` injected automatically; redeploy them so they pick it up (`supabase functions deploy google-auth process-sms-queue`). Read `docs/EDGE_FUNCTIONS.md` first: the new versions change caller checks.
- [ ] If the local Docker Supabase (`frontend_source/docker-compose.supabase.yml`, `LOCAL_SUPABASE_SERVICE_KEY`) uses the default demo JWT secret and is reachable beyond the machine, change it too.
- [ ] **Verify:**
  - The old service key now gets 401: `curl -H "apikey: <old key>" -H "Authorization: Bearer <old key>" https://gxzsxvbercpkgxraiaex.supabase.co/rest/v1/businesses?select=id` returns 401.
  - The POS logs in, places an order and the KDS shows it.
  - The customer app OTP login works.
  - The backend `/health` is up, and its logs show no Supabase 401s.

## 2. xAI (Grok)

- [ ] **Rotate:** console.x.ai → API Keys. Revoke the leaked key and the management token, then create new ones.
- [ ] **Update:**
  - `VITE_XAI_API_KEY` in every frontend build (Maya calls Grok from the browser);
  - `XAI_API_KEY` in the `grok_review_*.py` scripts' shell env;
  - `XAI_MANAGEMENT_KEY` (scripts only).
- [ ] **Verify:** Maya answers a question; a call with the old key returns 401.

## 3. Google / Gemini API keys (4 keys; one was in the browser bundle)

- [ ] **Rotate:** Google Cloud Console → APIs & Services → Credentials (or Google AI Studio → API keys). Delete the four leaked keys and create replacements.
  - Restrict each new key: API restriction to the Generative Language API (plus whatever else it really needs). Add an HTTP referrer restriction for the browser key.
- [ ] **Update:**
  - `GEMINI_API_KEY` on the backend host and `services/`;
  - `VITE_GEMINI_API_KEY` in every frontend build. It ships to browsers, so give it the tightest restrictions, or route Gemini calls through the backend;
  - script shells for the image-generation scripts.
- [ ] Per-business Gemini keys stored in `business_secrets` were readable through `get_business_secrets` (see `docs/proposed-migrations`, 006). Ask businesses that saved their own key to rotate it as well.
- [ ] **Verify:** AI menu image generation and Maya work, and the old keys show as deleted in the console.

## 4. GlobalSMS API key

- [ ] **Rotate:** GlobalSMS / itnewsletter (sapi.itnewsletter.co.il) account → API settings. Revoke the old key and issue a new one.
- [ ] **Update:**
  - `GLOBAL_SMS_API_KEY` on the backend host;
  - the `sendSms` Cloud Function environment (`frontend_source/cloud-functions`, project `repos-477613`);
  - `VITE_GLOBAL_SMS_API_KEY` if any build still sets it (better removed: the backend sends SMS);
  - per-business `global_sms_api_key` values in `business_secrets`, if they held the same key.
- [ ] **Verify:** a test SMS from the KDS ("order ready") arrives; the provider dashboard shows no unknown sends.
- [ ] Also check the provider's sending history for abuse since the key was first committed.

## 5. Teltonika modem password and `MODEM_BRIDGE_KEY`

- [ ] **Rotate:**
  - Teltonika router web UI → System → Administration: change the password, and the username if it is still the default;
  - choose a new long random `MODEM_BRIDGE_KEY`.
- [ ] **Update:**
  - backend host: `MODEM_PASSWORD` (and `MODEM_USERNAME` if changed), `MODEM_BRIDGE_KEY`;
  - the bridge server behind `MODEM_BRIDGE_URL`, which must share the same `MODEM_BRIDGE_KEY`;
  - the dev machine's `vite.config.mjs` env, if you use the dev SMS plugin.
- [ ] **Verify:** an OTP via the modem bridge arrives, and business-approval links (`/api/public/approve-business`) work. They answer 503 while `MODEM_BRIDGE_KEY` is unset.

## 6. Pushover app token

- [ ] **Rotate:** pushover.net → Your Applications → the app → "Regenerate token" (or create a new application).
- [ ] **Update:** `PUSHOVER_APP_TOKEN` on the backend host.
- [ ] **Verify:** an admin notification arrives.

## 7. remove.bg and the MCP key (`ai.hacklberryfinn.com`)

- [ ] **Rotate:**
  - remove.bg → Dashboard → API Keys: revoke and create;
  - MCP server: generate a new key in its configuration and revoke the old one.
- [ ] **Update:**
  - `REMOVEBG_API_KEY` (scripts only);
  - `MCP_API_KEY` on the MCP server and in the scripts' shell;
  - `VITE_MCP_API_KEY` in every frontend build (Maya's MCP client sends it from the browser).
- [ ] **Verify:** Maya's MCP connection shows connected; the old MCP key is rejected.

## 8. Seeded logins from migrations

These are in migration files, so anyone can read them:
- the super-admin password/PIN `2102`;
- PIN `1234` for `ran@mail.com`;
- the owner PIN `5555`;
- the temporary POS PIN `1234` in business-approval messages.

- [ ] Change each affected employee's PIN and password: manager screen → Employees, or `update_employee_pin` / `update_employee_password`.
- [ ] Confirm no account still uses one of them: ask each business owner, or check `employees` in the SQL editor for those values.
- [ ] Apply `003_auth_functions.sql` from `docs/proposed-migrations` to remove the `MASTER_KEY_IF_NEEDED` master password.

## 9. After rotating

- [ ] Search the repo for leftovers before the next push. Use `git grep -nE "eyJhbGciOi|AIza|xai-|sk-[A-Za-z0-9]{20}"`, then review the hits.
- [ ] Add a secret scanner, so new leaks are caught on the pull request: GitHub secret scanning with push protection (Settings → Code security) or `gitleaks` in CI.
- [ ] Keep all keys in env files that are git-ignored (`.env`, `.env.local`) or in the platform secret stores; never in `src/`, scripts or migrations.

## Should the git history be purged?

**Rotation is what protects you; purging is optional clean-up.** The old values are already public: the repository is public, and forks, clones, caches and GitHub's own "dangling commit" views keep them. Once every key above is rotated, the old values are worthless.

Purging (`git filter-repo --replace-text <file with the old values>`, or BFG) is still worth considering, because it:
- removes the values from casual view and from future clones;
- stops automated scanners from re-reporting them;
- shrinks the repository (the committed Python `venv/` would also go).

The costs:
- **Every commit hash changes.** Everyone must re-clone or hard-reset, and open PRs (including this one and #1) must be recreated or rebased.
- **Forks and existing clones keep the old history**; GitHub only drops cached views after you contact GitHub Support.
- CI references and links to old commits break.

If you purge:
1. Finish rotating first.
2. Merge or close open PRs.
3. Announce a freeze.
4. Run `git filter-repo` on a fresh mirror clone with a replacements file listing the old values. Keep that file out of the repo.
5. Force-push all branches and tags.
6. Ask GitHub Support to purge cached views.
7. Have everyone re-clone.
