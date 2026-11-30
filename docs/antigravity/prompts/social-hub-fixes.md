# 17b — תיקוני סקירה ל־Social Hub (ag/social-hub)

**יעד:** Antigravity (Gemini) · **עדיפות:** P1 · **סיכון:** גבוה (וואטסאפ קיים נשבר, טוקנים, מיגרציה, שליחה). המיגרציה נשארת לא מורצת. אין שליחה אמיתית בפיתוח.

**מה זה:** תיקון ממוקד לפי סקירת הקוד של ענף `ag/social-hub` (commits `865c9f49`…`565a8f9c`, על בסיס `fa3eaee3`). לטפל בכל הממצאים: High 1, Medium 2–7, Low 8–10. לא להרחיב פיצ'רים, לא למזג, לא להחיל מיגרציה, לא לפרסם ולא לשלוח באמת.

**לפני הדבקה:** הסקירה נעשתה ב־29/11/2026 על העבודה הקיימת ב־`/Users/rani/Projects/icaffeos-ag-social-hub` (HEAD `565a8f9c`). רן אישר את פרומפט התיקון הזה. עבדי **באותו worktree ואותו ענף** — אל תיצרי worktree חדש ואל תעשי checkout/reset.

---

## Prompt (English, paste into Antigravity)

````
You are working on iCaffeOS (React 18 + Vite + Tailwind + Dexie 4 + Supabase), a Hebrew-first, RTL,
iPad-first café operating system. This is a FOLLOW-UP FIX PASS on the already-implemented social
messaging / publishing / cloud-media hub.

Work exclusively in the EXISTING worktree and branch (do NOT create a new worktree, do NOT
checkout, reset, rebase, or amend earlier commits):

    /Users/rani/Projects/icaffeos-ag-social-hub
    branch: ag/social-hub
    start HEAD: 565a8f9c

The original feature prompt is docs/antigravity/prompts/social-messaging-publishing.md (commit
fa3eaee3). Modules A–F were implemented in 865c9f49..565a8f9c and reviewed on 2026-11-29. The
review verdict was "request changes — not merge-ready". Ran approved this fix prompt.

Fix ALL of the findings below (High 1, Medium 2–7, Low 8–10). Do not add unrelated features, do
not restyle unrelated UI, do not "improve" areas the review did not name. Hebrew is the source
UI language; wrap any new strings in tr() from `@/lib/i18n/tr`.

=====================================================================================================
HARD RULES (non-negotiable)
=====================================================================================================
1. Stay inside /Users/rani/Projects/icaffeos-ag-social-hub on branch ag/social-hub. Do NOT work in
   /Users/rani/Projects/icaffeos (the live preview checkout). Do not create another worktree.
2. No git push. No force-push. No merge. No deploy to production, Vercel, Cloudflare, or
   icaffeos.com. No PR against production. Local commits in this worktree are allowed (small,
   one logical change per commit, messages without secrets).
3. The migration 20261130100000_social_messaging_hub stays UNAPPLIED. You MAY edit the unapplied
   SQL and its down file, and you MAY extend scripts/social-hub/sql-tests/01_assertions.sql and
   run scripts/social-hub/run_sql_dryrun.sh against a THROWAWAY Postgres. You may NOT apply the
   migration to scarlet-zodiac (local Supabase on :54322), to any real local DB, or to any cloud
   project. Do not use cloud project gxzsxvbercpkgxraiaex. Do not touch Supabase projects Crypto,
   Delivery, or ResortOS. Do not write to port 54322.
4. Mock / dry-run only. No real SMS, WhatsApp, Messenger, Instagram, TikTok, X, YouTube, Google
   Business Profile, Telegram, or email sends. No real cloud generation (xAI / OpenAI / Google)
   — those cost money. Never message real customer (or "test to myself") numbers/handles.
   META_GRAPH_MOCK=1 must remain required to start the social-meta server. SMS /social hook
   stays dry-run unless SMS_DRY_RUN=0 AND body.dryRun === false (do not weaken this).
5. Never start the Vite *dev* server in the main checkout. Never bind 0.0.0.0. Never use ports
   4028, 3001, or 4177. Never touch processes with PIDs 15637, 21157, 749, 52385, or 683
   (ComfyUI, resortos-ops vite on 3001, http.server on 4177, demo-server, live 4028 preview).
   If you need a preview, use `npx vite preview --host 127.0.0.1 --port <free-port>` (or an
   equivalent bound ONLY to 127.0.0.1 on a free port) inside THIS worktree, never 0.0.0.0,
   never 4028/3001/4177/54321/54322/8188/8799. Build only inside this worktree.
6. Never put secrets, passwords, API keys, tokens, PINs, OTPs, or credentials in git, logs,
   screenshots, commit messages, or reports. Do not print them. `.env*` stays gitignored.
7. No exposing any service to the internet and no new public ports: no Tailscale Funnel, no
   Cloudflare Tunnel, no ngrok, no 0.0.0.0. Everything binds 127.0.0.1.
8. Do not start/stop WAHA, ComfyUI, the 8081 backend, or the 4028 preview. Do not mention
   ResortOS, Mialis, Resorty, or hospitality in user-facing iCaffeOS copy.
9. Follow GUIDELINES_FOR_AI.md. Stop and report if a change could take the player, the POS, or
   the live preview down, or if you need a secret, a deploy, or a design decision from Ran.
10. Run the tests listed under "Tests & acceptance" before you finish. Do not leave new failing
    tests. The pre-existing hang in src/test/auto/* and the pre-existing failure in
    src/components/ErrorBoundary.test.jsx are OUT OF SCOPE — do not "fix" them in this pass,
    and do not let a full `vitest run` hang; exclude src/test/auto/** if you run the broader
    suite.

STOP points (write a report and wait — do not proceed):
- STOP-MIGRATION: applying 20261130100000 (or any other migration) anywhere.
- STOP-LIVE: turning off mock/dry-run, entering real provider keys, or any real send/publish/
  generation.
- STOP-WEBHOOK / STOP-PORT: public URLs, Funnel/Tunnel/ngrok, binding other than 127.0.0.1,
  touching 4028/3001/4177 or the protected PIDs.
- STOP-SECRETS: printing or committing credentials, or changing .env files.

=====================================================================================================
FINDINGS TO FIX (do all of them)
=====================================================================================================

H1 — High: legacy WhatsApp API is hard-broken
Files:
  frontend_source/backend_server.js  (legacy /api/whatsapp/* now returns 503 for every method)
  frontend_source/src/hooks/useCommunication.js:55  (sendWhatsApp still POSTs /api/whatsapp/send)
  frontend_source/src/components/maya/TeamMessageModal.jsx  (uses useCommunication().sendWhatsApp)
  frontend_source/src/lib/social/socialInboxClient.js:29  (still probes /api/whatsapp/status)
Required fix:
  Restore a backward-compatible /api/whatsapp/* contract so existing callers do not get 503.
  Preferred approach: a server shim in backend_server.js that preserves status / connect / send /
  logout URLs, and talks to the social-meta hub (whatsapp_waha) when that hub is up. In THIS
  build every send must stay mock or dry-run — never a live WAHA/Cloud send, never a real
  customer number. Update socialInboxClient so status is honest (hub connected / mock / moved)
  instead of a raw 503 dead-end. Do not re-introduce a live unofficial WAHA send path. Do not
  delete TeamMessageModal's WhatsApp option; just stop it from failing closed against 503.
Tests:
  - Unit/integration: shim responds 200 with a mock/dry-run body for POST /api/whatsapp/send
    (no upstream provider call); GET /api/whatsapp/status does not return the bare 503
    WHATSAPP_GATEWAY_MOVED payload; socialInboxClient probe maps the new status.
  - Existing WhatsAppConnect / hub connector tests still pass.
Acceptance:
  TeamMessageModal / useCommunication sendWhatsApp no longer receives a hard 503.
  No real WhatsApp message can be sent from this build.
  /api/social/hub whatsapp_waha mock path still requires explicit confirm and stays mock.

M2 — Medium: D1 social-media storage bucket is missing
Files:
  frontend_source/supabase/migrations/20261130100000_social_messaging_hub.sql
  frontend_source/supabase/migrations_down/20261130100000_social_messaging_hub.down.sql
  docs/antigravity/social-hub-schema.md
  services/social-meta/media/service.mjs  (persistBytes currently writes local gateway files)
Required fix:
  Extend the UNAPPLIED migration (and the matching down file) to create a private Supabase
  Storage bucket named `social-media` with per-business path conventions and RLS so one
  business cannot read another's objects. Keep the "UNAPPLIED — needs Ran's approval +
  backup" banner. The running mock hub MAY keep using the local file store until the
  migration is approved and applied; document that clearly in social-hub-schema.md. Do NOT
  apply the migration.
Tests:
  Update scripts/social-hub/sql-tests/01_assertions.sql to assert the bucket exists after
  apply-in-throwaway, RLS/isolation, and that the down file removes only what this
  migration added (including the bucket). Re-run scripts/social-hub/run_sql_dryrun.sh
  (throwaway Docker Postgres on 127.0.0.1:<random> only). Must print DRYRUN_OK.
Acceptance:
  Dry-run is green. No migration has been applied to scarlet-zodiac or any other real DB.
  Docs state the bucket is part of the unapplied migration and the mock hub still uses
  local files until Ran approves apply.

M3 — Medium: social_ingest_events is GRANTed to anon (premature vs D2)
File: frontend_source/supabase/migrations/20261130100000_social_messaging_hub.sql:693
      (REVOKE/GRANT on public.social_ingest_events)
Required fix:
  GRANT EXECUTE only to service_role (and keep REVOKE FROM PUBLIC). Do not grant to anon
  or authenticated until public ingest/webhooks are explicitly approved (D2 is "none for
  now"). Update SQL assertions if they expected the anon grant.
Tests:
  sql-tests/01_assertions.sql: wrong key still rejected; valid key still idempotent when
  called as service_role; anon / authenticated cannot execute the RPC. Throwaway dry-run
  only. Must remain DRYRUN_OK.
Acceptance:
  Unapplied SQL no longer grants ingest to anon. Migration still not applied.

M4 — Medium: scheduler retry / backoff is not actually implemented
File: services/social-meta/hubPublishStore.mjs
  executeTargetPublish ~61–78 (always mock-publishes; attemptCount increments only on success)
  tickScheduler ~276–299 (no try/catch, no delay, no failure path)
  services/social-meta/test/publishHub.test.mjs
Required fix:
  When a target publish throws or returns a provider error: catch per target, increment
  attemptCount on failure, apply backoff (reuse existing sendGuard / queue patterns; at
  least 60s before the next attempt), and mark the target failed after 3 attempts with
  an errorCode (e.g. MAX_RETRIES). Successful publishes must stay idempotent via
  post_targets.idempotency_key (never double-publish). Do not call real networks — inject
  a failing mock in tests.
Tests:
  Extend publishHub.test.mjs: (a) first two attempts fail, third succeeds, only one
  external id stored; (b) three failures → status failed, MAX_RETRIES, no fourth call;
  (c) existing restart/idempotency test still passes; (d) backoff is observed (fake
  timers, no real 60s wait).
Acceptance:
  Retries with backoff, max 3, no double-publish, still mock-only.

M5 — Medium: predictable encryption fallback for stored connector secrets
File: services/social-meta/hubStore.mjs:32
  resolveTokenKeyMaterial(env) || { material: sha256("dev-mock:${dir}") }
Required fix:
  Do not persist API keys / tokens / passwords under a key derived from the directory
  path. If META_TOKEN_KEK (or the existing token-key resolver) is missing, refuse to
  store secrets (clear error, no write of encryptedSecrets) and still allow mock
  connections that do not need a real key. Never log the key material. Public DTOs
  stay redacted. File mode 0600 and AES-256-GCM + businessId AAD stay in place.
Tests:
  Existing token-crypto / connector tests still pass. New tests: upsert with secrets
  and no KEK → rejected, file has no secret payload; with a test KEK → round-trip
  decrypt works and a wrong KEK fails; directory-derived fallback is gone.
Acceptance:
  A Connect-card submit of an apiKey in mock mode cannot be decrypted from
  connections.json by anyone who only knows the data-dir path.

M6 — Medium: default publish targets include Instagram, which requires media
File: frontend_source/src/pages/social/publish/Composer.jsx:26
      (useState(['facebook', 'instagram']))
      frontend_source/src/lib/social/composerRules.js (Instagram requires media)
Required fix:
  Default targets to Facebook only (or otherwise do not include Instagram until an
  image/video is attached). The approval button "סקירה ואישור לפרסום" must be enabled
  for a text-only Facebook post without the user first deselecting Instagram.
  Keep Instagram available as an explicit opt-in, with the existing media validation.
Tests:
  Update Composer.test.jsx: a fresh composer with only a caption is valid for
  Facebook and the review button is enabled; adding Instagram without media shows
  the existing validation error and disables the button.
Acceptance:
  Fresh /social publish at 1280 and 390: review button enabled for text-only FB;
  no Instagram error banner until Instagram is selected.

M7 — Medium: mobile 390 layout overflow on /social inbox
Files:
  frontend_source/src/pages/social/index.jsx  (header: "קפה שקד" overlaps the title)
  frontend_source/src/pages/social/inbox/ChannelFilter.jsx
  frontend_source/src/pages/social/inbox/InboxPage.jsx
  (see reviewer-social-inbox-390.png and antigravity/social-inbox-390.png)
Required fix:
  At 390×844, the header must not overlap ("קפה שקד" vs "ניהול סושיאל והודעות"), and
  the channel chip row must scroll horizontally without clipping labels (today
  "Instagram DM" is cut to "gram DM"). Do not redesign the desktop 1280 layout.
  Keep 44px min tap targets. Hebrew/RTL stays correct.
Tests:
  Component/layout test or Playwright assertion: at 390×844, documentElement
  scrollWidth is not greater than innerWidth (no horizontal page overflow), the
  full "Instagram DM" (or Hebrew equivalent) chip text is present in the DOM and
  not clipped by overflow:hidden on the chip itself, and the café name does not
  overlap the title (e.g. no intersecting bounding boxes).
Acceptance:
  New screenshots social inbox 390×844 and 1280×800 show a clean header and fully
  readable channel chips. Desktop unchanged in spirit.

L8 — Low: SMSDashboard still records successful real sends as 'sent'
File: frontend_source/src/components/SMSDashboard/SMSDashboard.jsx:151
      (result.success ? (result.dryRun ? 'dry_run' : 'sent') : 'failed')
  Already fixed in this branch: vite-plugin-sms-local-send.js:155 and smsService.js
  map success to 'accepted' and errors to 'provider_error'.
Required fix:
  Map hook outcomes to dry_run | accepted | failed | provider_error. Never write
  status 'sent'. Keep dry-run default and rate limits unchanged.
Tests:
  Extend or add a dashboard/unit test: dryRun → dry_run; success+accepted →
  accepted; provider_error / failed stay failed/provider_error; 'sent' is not
  used. Existing vitePluginSmsLocalSend.test.js still passes.
Acceptance:
  No SMS UI path in this branch records a successful provider accept as 'sent'.

L9 — Low: RLS write is manager-only; D3 also allows PIN-elevated staff
Files:
  frontend_source/supabase/migrations/20261130100000_social_messaging_hub.sql  (~389–414,
    social_is_manager)
  frontend_source/src/components/RequireManagerElevation.jsx
  docs/antigravity/social-hub-schema.md
Required fix:
  Do not redesign RLS in a way that requires applying the migration. Document the
  gap clearly in social-hub-schema.md: the mock hub authorizes via the manager-PIN
  session (elevated staff can enter); when the migration is later applied, table
  writes through PostgREST as authenticated are manager-only, and elevated-staff
  writes must go through the gateway (service_role) or RLS must be extended — Ran
  must decide before apply. A short comment next to social_is_manager is enough
  in SQL. Do not apply the migration.
Tests:
  No schema behaviour change required. Dry-run still DRYRUN_OK if you only added
  comments/docs.
Acceptance:
  The gap is written down in social-hub-schema.md. Migration still unapplied.

L10 — Low: hardcoded demo PIN in the capture script
File: scripts/social-hub/capture_screenshots.mjs  (const PIN = '2468')
Required fix:
  Do not commit a PIN that looks like a real manager code. Read SOCIAL_DEMO_PIN
  from the environment (the mock server already uses that env var). If a fallback
  is required for unattended local capture, use an obviously fake placeholder
  such as '0000' and never log or screenshot the value. Keep SOCIAL_DEMO_PIN
  out of git.
Tests:
  Grep the script: no 4–8 digit literal that is not '0000'. Capture script still
  starts the mock server with the env PIN (you may run capture once to refresh
  screenshots).
Acceptance:
  No realistic PIN is stored in the repo. Screenshots contain no PIN digits.

=====================================================================================================
TESTS, BUILD, SCREENSHOTS (required before you finish)
=====================================================================================================
Run, all inside this worktree, no writes outside throwaway Postgres, no real provider calls:

  1) cd services/social-meta && npm test
  2) Targeted vitest for files you touched (social, integrations, SMS, WhatsApp shim, Composer,
     inbox, SMSDashboard, RequireManagerElevation if changed).
  3) Broader vitest: `npx vitest run --exclude src/test/auto/**` (do not hang on src/test/auto;
     ErrorBoundary.test.jsx is a known pre-existing failure — do not spend this pass fixing it
     unless you touch that file).
  4) scripts/social-hub/run_sql_dryrun.sh — throwaway Docker on 127.0.0.1:<random> only;
     must end DRYRUN_OK; container removed; do not use :54322 / scarlet-zodiac.
  5) Production build in this worktree only (`npx vite build`), if you changed frontend code.

Screenshots (1280×800 and 390×844), mock hub + preview bound to 127.0.0.1 on free ports other
than 4028/3001/4177. Save under docs/antigravity/screens/social-hub/ (new names are fine, do
not delete earlier review shots unless you replace them with better ones of the same view).
Required views:
  - /social publish, fresh load (M6: review button enabled for text-only Facebook)
  - /social publish approval dialog (manager confirm still mandatory)
  - /social inbox (M7: no header overlap, channel chips fully readable on 390)
  - Settings → integrations (WhatsApp / SMS cards still honest about WAHA limits)
Do not include PINs, tokens, or real phone numbers in screenshots (mock numbers only).

=====================================================================================================
DELIVERABLE
=====================================================================================================
Local commits on ag/social-hub only. Short report when done:
  - what changed, per finding (H1, M2–M7, L8–L10), with file:line
  - test counts (pass/fail) and SQL dry-run result
  - screenshot file list
  - confirmation: migration still UNAPPLIED, no push, no real send, no 4028/3001, no secrets
  - any leftover STOP item
Do not push, merge, deploy, or apply the migration.
````
