# 17 — הודעות, רשתות ופרסום + יצירת תמונות וסרטונים בענן

**יעד:** Antigravity (Gemini) · **עדיפות:** P1 · **סיכון:** גבוה (חיבורים חיצוניים, טוקנים, שליחה ללקוחות, מיגרציה). המיגרציה מוכנה בלבד ולא מורצת. אין שליחה אמיתית בפיתוח.

**מה זה:** סידור כל אזור ההודעות, הרשתות והפרסום ב־iCaffeOS: תיבת הודעות מאוחדת (SMS, וואטסאפ, Messenger, אינסטגרם, טלגרם, מייל, תגובות וביקורות), רישום מחברים אחד לכל ערוץ (כולל TikTok, X, YouTube Shorts ו־Google Business Profile) עם אותו רכיב "חיבור" במסך /social ובהגדרות, פרסום מתוזמן עם אישור לכל פוסט, ויצירת תמונות וסרטונים בענן — xAI Grok כברירת מחדל, OpenAI ו־Google כחלופות, ו־FLUX המקומי כגיבוי.

**לפני הדבקה:** מבוסס על בדיקת הקוד במחשב הסטודיו ב־29/11/2026 (branch `preview/2026-11-29`, אחרי commit `416fdad5`). החלטת ספק התמונות כבר התקבלה (xAI Grok). שאר ההחלטות (D1–D7) מופיעות עם ברירת מחדל מומלצת; נקודות העצירה מסומנות STOP.

---

## Prompt (English, paste into Antigravity)

````
You are working on iCaffeOS (React 18 + Vite + Tailwind + Dexie 4 + Supabase), a Hebrew-first, RTL,
iPad-first café operating system. Organize the whole messaging + social networks + publishing area and add
cloud image/video generation. Ran's ask (verbatim, Hebrew): "תכיני פרומפט לאנטי לסדר את כל החלק של ההודעות
והרשתות והפרסום כולל חיבור למודל תמונות בענן לג׳ינרוט תמונות וסרטונים אפשר יהיה לחבר גם משם וגם מההגדרות".
Added scope from Ran: EVERYTHING that can be connected must be connectable from the /social screen AND from
Settings — including TikTok, X, YouTube Shorts, Google Business Profile, Telegram and email — with one shared
Connect/status component, OAuth handled server-side, and honest API limits per channel.

Read first, in this order:
1. docs/antigravity/HARD_RULES.md (pasted at the end; non-negotiable) and GUIDELINES_FOR_AI.md
2. services/social-meta/README.md (+ core/*.js) — the existing publish-only Meta gateway
3. this whole prompt, especially "Ground truth", "Resolved decisions", "Open decisions" and the STOP points
This prompt SUPERSEDES docs/antigravity/prompts/08-social-publishing-inbox.md (do not run 08 separately).

Deliver modules A–F in the phase order at the bottom. Each module has acceptance criteria and tests; finish it
green before the next. At every STOP point write a short report and wait — do not work around it.

=====================================================================================================
0. GROUND TRUTH (verified on the Studio, 2026-11-29). Re-verify; do not re-invent.
=====================================================================================================
/social screen
- Route /social → frontend_source/src/pages/social/index.jsx (default export SocialPublishing, ~450 lines):
  two tabs via ?tab=messages ("פרסום לרשתות" / "הודעות ויתרת SMS"), data-testid social-tab-publish /
  social-tab-messages; ConnectionCard + Meta PIN session (createSession(businessId, pin, accessToken));
  drafts in localStorage (loadDrafts); targets ['facebook','instagram']; preview SocialPreview.jsx.
  NOTE: the active tab button uses `bg-slate-900 text-white` and the header icon a pink→orange gradient — the
  only dark elements; replace them with the light iCaffeOS tokens (see Design).
- Home tile "ניהול סושיאל והודעות" in src/pages/login/HierarchicalDashboard.jsx calls
  handleNavigation('/social', 'social') — NOT handleAdminFeature, so /social is NOT PIN-locked today.
- src/pages/social/SocialInbox.jsx (281 lines, commit 416fdad5): light inbox, CHANNELS filter, but threads come
  only from the local SMS Dexie DB; non-SMS channels show connection state only.
- src/lib/social/socialInboxClient.js: CHANNELS (all/sms/whatsapp/messenger/instagram), getInboxConnections()
  probes /api/sms/local-send/status, /api/whatsapp/status and Meta getStatus(); explains what is missing.
- src/lib/social/metaSocialClient.js: SOCIAL_ENABLED = VITE_FEATURE_SOCIAL_PUBLISHING === '1' (feature flag;
  it carries no secret — keep it a flag only). src/lib/social/composerRules.js (26 lines).
- SMS: src/db/smsDatabase.js (separate Dexie DB 'icaffeOS_SMS': contacts, messages, settings);
  src/services/smsService.js (sendLocalSms, getSmsHookStatus, sendSms → _logSms);
  src/components/SMSDashboard/SMSDashboard.jsx (mounted at /super-admin/sms, Routes.jsx ~L256);
  Supabase tables sms_queue (id, phone, message, status, error, sent_at) and otp_sms_send_log.
- SMS hook: frontend_source/vite-plugin-sms-local-send.js, installed in vite.config.mjs for dev AND preview:
  GET /api/sms/local-send/status, POST /api/sms/local-send; dry-run by default (SMS_DRY_RUN != '0' or
  body.dryRun !== false); rate limits 60 s/phone, 3 per 15 min/phone, 10/hour global; masks phones.
  BUG: real path treats `data.success === true || upstream.ok` as sent → an HTTP 200 with a provider error is
  reported as "sent", and there is no delivery report (DLR) at all.
- Unmerged prior work: worktree /Users/rani/Projects/icaffeos-social-inbox, branch feature/social-inbox-2026-11
  (commits 9b02820e "unified mock inbox for WhatsApp, Messenger, IG DMs and FB/IG comments", d3ecc2ac "mock
  TikTok publishing and inbox comments"): services/social-meta/{inbox.mjs,inboxStore.mjs,tiktok.mjs,
  tiktokStore.mjs} + tests, src/lib/social/{inboxClient.js,tiktokClient.js}, src/pages/social/{inbox.jsx,
  shared.jsx}, scripts/social/demo-*.mjs. Harvest what fits (cherry-pick / port by hand); it also edits
  HierarchicalDashboard.jsx and ModeSelectionScreen.jsx — do NOT take those hunks blindly.

services/social-meta (publish-only gateway)
- node:http, binds 127.0.0.1:8796, refuses to start unless META_GRAPH_MOCK=1 and NODE_ENV != production.
  Vite proxy '/api/social/meta' → SOCIAL_META_URL (vite.config.mjs ~L228, before '/api').
- Session = business + manager PIN (session.mjs: verifier 'demo' or 'supabase' via verify_manager_pin);
  HttpOnly SameSite=Strict cookie; header X-iCaffeOS-Social: 1 on POST.
- core/: graphClient (appsecret_proof), oauth (FB Login for Business), tokenCrypto (AES-256-GCM, KEK from env),
  store (0600 file store: connections, posts, media, idempotency), policy, media/mediaHost (48 h URLs),
  publisher (FB /photos /feed + native scheduling, IG container→publish), sendGuard (frozen limits: 60 s between
  posts, 5/h, 15/day, duplicate 24 h, breaker, kill switch META_PUBLISH_KILL_SWITCH / KILL_SWITCH file), mockGraph.
- Tests: `cd services/social-meta && npm test`.
- No messaging (conversations) support; README "To go live" lists what a live Meta app needs.

WhatsApp
- frontend_source/backend_server.js (the 8081 backend, `app.listen(PORT, '0.0.0.0')` ~L6321) defines
  GET /api/whatsapp/status, POST /api/whatsapp/connect, POST /api/whatsapp/send,
  DELETE /api/whatsapp/instance/logout/:instanceName (~L602–L660) but imports
  './src/services/whatsappManager.mjs', which does NOT exist in the repo → this path is broken. The routes have
  no auth check (anyone reaching 8081 could send).
- frontend_source/api/whatsappRoutes.js (136 lines, WAHA client, NOT mounted anywhere): WAHA_URL default
  'http://waha_api:8081', X-Api-Key, /api/sessions, /api/sessions/start (webhooks: []), /api/{session}/auth/qr,
  /api/sendText, /api/sessions/stop. No list-chats/messages, no inbound webhook.
- frontend_source/worker/dispatcher.js + worker/.env.example: WAHA_BASE_URL http://localhost:3000, WAHA_SESSION,
  WAHA_RATE_MS 1200, circuit breaker — outbound only.
- No WAHA container in docker-compose.yml; nothing listens on 8081 right now.
- src/components/settings/WhatsAppConnect.jsx (517 lines, API_BASE_URL '/api/whatsapp', QR + pairing code).
  SECURITY BUG: it renders the QR through https://api.qrserver.com/v1/create-qr-code/?data=<qr> — the WhatsApp
  link secret leaves the device to a third party. Replace with a local QR renderer (e.g. the `qrcode` npm
  package rendering to canvas/data URL in the browser, or WAHA's own PNG endpoint via the gateway).
- businesses columns whatsapp_connected, whatsapp_number, whatsapp_instance (20260205080000_add_whatsapp_cols.sql).

Settings & how keys are stored today
- /owner-settings → src/pages/owner-settings/index.jsx (tabs settings/orders/customers/reports/team; renders
  ApiValidationSettings ~L205 and WhatsAppConnect ~L211, GoogleConnectButton, SecuritySettings, AccountantAccess).
  There is no "Integrations" section yet.
- src/components/settings/ApiValidationSettings.jsx SELECTs gemini_api_key, grok_api_key, claude_api_key,
  kling_access_key, kling_secret_key, global_sms_api_key, whatsapp_api_key, youtube_api_key FROM
  business_secrets in the BROWSER and saves via rpc('upsert_business_secret').
- public.business_secrets (PK business_id): plaintext key columns + google_access/refresh tokens; RLS ON; policies
  let Owner/Admin/Manager read/update their own row → any manager's browser can read raw keys.
- backend/services/secretsService.js reads business_secrets with a service-role key (5-min cache).
- Browser-side keys: src/services/grokService.js uses import.meta.env.VITE_GROK_API_KEY → https://api.x.ai/v1;
  src/services/geminiService.js uses VITE_GEMINI_API_KEY → these ship in the JS bundle.
- backend/api/marketingRoutes.js: GET /providers/:businessId (local ComfyUI / gemini / grok / claude availability
  from business_secrets), POST /generate-image → 501 "not implemented" for both local and cloud.
- src/pages/VideoCreator.jsx calls http://localhost:8081/api/kling/* (hard-coded host, Kling).
- src/components/marketing/AdGenerator.jsx, src/components/manager/MagicImageModal.jsx — older image UIs.
- No provider abstraction exists for media; backend/services/mayaService.js is chat-only.

Local FLUX (reuse as provider 'local_flux')
- services/menu-import (127.0.0.1:8799) → ComfyUI 127.0.0.1:8188; images.mjs: buildWorkflow (FLUX.2 klein 9B Q8
  GGUF, 512 px, 4 steps), IMAGE_SIZES, buildImagePrompt, createImageQueue (single job, own-prompt cancel, idle
  /free, kill switch). Routes POST /api/menu-import/image, GET /image/:id, /image/:id/file, POST /image/:id/cancel
  (header X-iCaffeOS-MenuImport: 1). Client src/lib/menuImport/aiClient.js (startImage, imageStatus, generateImage).
  Images only (no video). Do not add a second ComfyUI client.

Customers & design
- public.customers (id uuid, name, phone_number, business_id); Dexie customers 'id, phone_number, phone, name,
  business_id, updated_at'.
- Tokens: frontend_source/tailwind.config.js (primary/accent var(--color-primary) #F97316, accent-soft/strong/line,
  font Heebo, radius facelift 12/16/24, shadow facelift / facelift-lg, min-h/min-w touch 44px);
  card style from src/components/HomeStationTile.jsx (`rounded-2xl bg-white border border-slate-200/90
  shadow-[0_1px_2px_rgba(15,23,42,.05)]`, STATION_TONES chips, cream `bg-white border-[#E8DFD2]
  text-[#8A7E70]`, mint `bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]`); src/components/ui/*; lucide-react;
  framer-motion; tr()/uiDir() from '@/lib/i18n/tr'. Light only — no dark panels.
- Manager gate: PinCodeModal + useManagerElevation (src/context/ManagerElevationContext.jsx) as used by
  HierarchicalDashboard.handleAdminFeature. If prompt 16 (chef panel) already added
  src/components/RequireManagerElevation.jsx, reuse it; otherwise create it the same way.

=====================================================================================================
RESOLVED DECISIONS (Ran) — implement, do not ask again
=====================================================================================================
R-1 Cloud media provider: xAI Grok is the DEFAULT for images AND video, via the xAI API
    (https://api.x.ai/v1; image POST /v1/images/generations and /v1/images/edits; video POST
    /v1/videos/generations → poll GET /v1/videos/{request_id} until status done|failed|expired; result URLs are
    temporary — download promptly). Model ids come from config, not code (current docs: image
    "grok-imagine-image-2.0", video "grok-imagine-video-1.5" / "grok-imagine-video-1.5-lite"; verify against
    docs.x.ai at implementation time). OpenAI (images; video only if the account has video API access) and
    Google Gemini API (Imagen for images, Veo for video) are selectable alternatives — in Settings and on the
    /social screen. Local FLUX (services/menu-import) is the offline image fallback. Keys are server-side only.
R-2 Every connectable channel is connectable from BOTH the /social screen (inline) and Settings > Integrations,
    through ONE shared component and ONE source of truth (the gateway's connector registry).
R-3 No real sends (SMS / WhatsApp / Meta / TikTok / X / YouTube / Google / Telegram / email) during development —
    mocks and dry-run only. Every outbound message or post requires an explicit click (replies) or explicit
    approval (posts).

=====================================================================================================
ARCHITECTURE (one gateway, one registry)
=====================================================================================================
- Extend services/social-meta into the single social/messaging/media gateway (same process, same port
  127.0.0.1:8796, same session/PIN model, same sendGuard style). Do not create a new listening port without Ran's
  approval (STOP-PORT). Add a proxy prefix '/api/social/hub' → the same target in frontend_source/vite.config.mjs
  (inside your worktree). The live 4028 preview only picks it up after Ran restarts it (STOP-PREVIEW).
- New folders: services/social-meta/connectors/<id>.mjs (one per channel), services/social-meta/registry.mjs,
  services/social-meta/media/<provider>.mjs, services/social-meta/inboxCore.mjs, services/social-meta/publishCore.mjs.
- Secrets: tokens and API keys live ONLY in the gateway's encrypted store (core/tokenCrypto + core/store, file mode
  0600, KEK from server env) or server env. Never VITE_*, never Supabase plaintext, never git, never logs, never
  returned to the browser (the browser sees state, account name, scopes, expiry, last4 at most).
- Supabase holds non-secret state for the UI and history (Module A), written by the gateway.
- Gateway → Supabase writes: with the forwarded user session (same as session.mjs 'supabase' verifier) for
  user-initiated actions; for background ingest (polling/webhooks) via SECURITY DEFINER RPC
  social_ingest_events(p_business_id, p_events jsonb, p_ingest_key text) that checks a hashed per-business ingest
  key (table social_ingest_keys stores only sha256). No service-role key on the gateway.
- Background work (polling inbound, scheduled publishing, media jobs) runs inside the gateway with per-connector
  timers, all disabled unless SOCIAL_HUB_WORKERS=1, and all respecting the kill switch.

=====================================================================================================
MODULE A — Data model (migration prepared, NEVER run)
=====================================================================================================
Files
- frontend_source/supabase/migrations/20261130100000_social_messaging_hub.sql (NEW, UNAPPLIED)
- frontend_source/supabase/migrations_down/20261130100000_social_messaging_hub.down.sql
- docs/antigravity/social-hub-schema.md (ERD, "UNAPPLIED — needs Ran's approval + backup" banner, apply/rollback)
- frontend_source/src/types/socialHub.ts
Tables (all with business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, created_at/updated_at):
1. integration_connections — id uuid PK; provider text CHECK IN ('sms_itnewsletter','whatsapp_waha',
   'meta_messenger','meta_instagram','meta_facebook_page','tiktok','x','youtube','google_business_profile',
   'telegram','email_imap_smtp','email_gmail','email_outlook','media_xai','media_openai','media_google',
   'media_local_flux'); account_ref text; display_name text; state text CHECK IN ('not_connected','pending',
   'connected','limited','reauth','error','disabled'); capabilities jsonb (see registry); scopes text[];
   token_expires_at timestamptz; last_checked_at; last_error_code text; is_default boolean (one default per
   media kind); created_by uuid REFERENCES employees(id); UNIQUE (business_id, provider, account_ref).
   NO secret columns.
2. contacts — id uuid PK; customer_id uuid NULL REFERENCES customers(id) ON DELETE SET NULL; display_name;
   phone_e164; email; notes; merged_into uuid NULL. contact_identities — contact_id, channel text, external_id
   text, handle text, UNIQUE (business_id, channel, external_id). Link to customers by normalized phone
   (customers.phone_number, Israeli 05x → +9725x) only after a confirm click; never auto-merge two customers.
3. conversations — id uuid PK; channel text CHECK IN ('sms','whatsapp','messenger','instagram','telegram',
   'email','tiktok_comments','youtube_comments','facebook_comments','instagram_comments','google_reviews','x_dm',
   'x_mentions'); connection_id uuid REFERENCES integration_connections(id); contact_id uuid REFERENCES contacts;
   external_thread_id text; subject; last_message_at; last_message_preview (≤ 140 chars); unread_count int;
   status CHECK IN ('open','snoozed','closed'); assigned_to uuid REFERENCES employees(id);
   reply_window_expires_at timestamptz (Meta/WhatsApp-style 24 h windows); UNIQUE (business_id, channel,
   external_thread_id). Index (business_id, status, last_message_at DESC).
4. messages — id uuid PK; conversation_id uuid REFERENCES conversations ON DELETE CASCADE; direction CHECK IN
   ('in','out'); kind CHECK IN ('text','image','video','file','comment','review','system'); body text;
   media jsonb; external_message_id text; status CHECK IN ('draft','queued','dry_run','accepted','sent',
   'delivered','read','failed','blocked'); provider_status jsonb (raw provider code/description only, no
   secrets); error_code; sent_by uuid; idempotency_key text UNIQUE; delivered_at; read_at;
   UNIQUE (business_id, conversation_id, external_message_id).
5. posts — id uuid PK; body text; link text; status CHECK IN ('draft','pending_approval','approved','scheduled',
   'publishing','published','partially_published','failed','cancelled'); scheduled_at timestamptz;
   approved_by uuid; approved_at; created_by uuid. post_targets — id; post_id ON DELETE CASCADE; network CHECK IN
   ('facebook','instagram','tiktok','x','youtube_shorts','google_business_profile'); connection_id; variant jsonb
   (caption override, hashtags, aspect, privacy); media_asset_ids uuid[]; status (same set as posts minus
   partially_published); external_post_id; permalink; error_code; attempt_count; published_at;
   idempotency_key UNIQUE.
6. media_assets — id uuid PK; kind CHECK IN ('image','video'); source CHECK IN ('upload','generated','menu');
   provider CHECK IN ('xai','openai','google','local_flux', NULL); model; prompt; params jsonb; url text
   (see D6); mime; width; height; duration_ms; bytes; job_id; created_by.
   media_generation_jobs — id uuid PK; provider; model; kind; prompt; params jsonb; status CHECK IN ('queued',
   'running','done','failed','cancelled','expired'); provider_request_id; asset_id; cost_estimate_usd
   numeric(10,4); cost_actual_usd numeric(10,4); error_code; created_by; started_at; finished_at.
   ai_usage_ledger — id bigserial; provider; kind; units numeric (images or seconds); cost_usd numeric(10,4);
   job_id; created_at. media_limits — business_id PK part, provider, daily_usd_cap, monthly_usd_cap,
   max_video_seconds, max_images_per_day, require_manager_for_video boolean DEFAULT true.
7. social_ingest_keys — business_id PK, key_sha256 text, rotated_at.
RLS (ENABLE on every table above), by business_id:
- SELECT: member of the business (employees.auth_user_id = auth.uid() AND business_id match, or super admin).
  Define public.social_is_member(uuid) / public.social_is_manager(uuid) SECURITY DEFINER helpers
  (manager = _is_manager_access_level(access_level) OR is_admin). Do NOT use current_user_business_id().
- INSERT/UPDATE/DELETE: social_is_manager(business_id), WITH CHECK on business_id; messages INSERT also allowed
  for members (cashier can reply if D3 says so). integration_connections / media_limits / social_ingest_keys:
  manager write only. Ingest RPC is the only anon-path writer.
- Realtime: add conversations, messages, post_targets, media_generation_jobs to supabase_realtime (DO-block guard).
- Do not change business_secrets in this migration. Add a doc section "Legacy secrets" proposing (not executing)
  a later migration that moves keys out of business_secrets into the gateway store and drops browser read access.
Dexie
- Keep the SMS Dexie DB working; add an optional local mirror in the main KDSDatabase only if needed for
  offline inbox (version = current last + 1, copy every store line; coordinate with prompt 16 which takes v28).
  Default: no Dexie change — the inbox reads Supabase/gateway live and the SMS Dexie DB stays as the offline log.
Acceptance (A)
- Migration + down are idempotent and dry-run clean in a THROWAWAY Postgres on 127.0.0.1:<random> (never
  scarlet-zodiac, never cloud); log attached; docs say UNAPPLIED.
- No secret column exists in any new table (a test greps the migration for key|token|secret column names).
Tests (A)
- SQL asserts in scripts/social-hub/sql-tests/*.sql (throwaway DB): cross-business isolation on every table;
  member read / manager write; ingest RPC rejects a wrong key and inserts idempotently on the same
  external_message_id; realtime publication contains the 4 tables.
- socialHub.ts types compile (tsc --noEmit on the file).

=====================================================================================================
MODULE B — Unified inbox
=====================================================================================================
Files: src/pages/social/inbox/{InboxPage.jsx,ConversationList.jsx,Thread.jsx,Composer.jsx,ChannelFilter.jsx},
src/lib/social/hubClient.js, replacing the body of SocialInbox.jsx (keep its export so ?tab=messages still works).
- Layout (light only): ≥ 1024 three panes (filters | list | thread); 768–1023 two panes (list | thread); < 768
  list → thread drill-down. Cards `rounded-2xl bg-white border border-slate-200/90 shadow-facelift`; channel
  chips with lucide icons + text label (not color alone); unread = bold + count badge #C26A4E; assignment
  avatar chip; status filters open/snoozed/closed; search by name/phone/text.
- ChannelFilter: all + every channel from the registry that has capability inbox ≠ 'none'; disconnected channels
  show an inline ConnectCard (Module C) instead of an empty list.
- Thread: messages grouped by day, per-message status pill (טיוטה / בתור / הדמיה / התקבל אצל הספק / נשלח /
  נמסר / נקרא / נכשל) with the provider's raw code in a tooltip; 24 h reply-window banner where the channel has
  one ("חלון המענה נסגר — אפשר לשלוח רק תבנית מאושרת" for WhatsApp Cloud / Messenger / IG).
- Composer: text, emoji, attach media (from media library or Module E generator), quick replies (local list),
  character counter per channel. Send ONLY on explicit click or Enter-with-modifier (Cmd/Ctrl+Enter); no
  auto-replies, no AI auto-send. Maya may only SUGGEST a draft into the composer (button "הצע תשובה"), never send.
- Assignment: assign to employee (manager only), "שלי" filter, assignment change logged as a system message.
- Unread: opening a thread marks it read locally + via hub; realtime updates the list.
- SMS through the existing local hook, fixed:
  - vite-plugin-sms-local-send.js: parse the provider response properly — success only when the provider's
    documented success field is true; otherwise outcome 'provider_error' with provider code; HTTP 200 alone is
    never "sent". Map to status: dry_run | accepted (provider took it) | failed. Keep dry-run default and limits.
  - Delivery result: find the provider's delivery-report API in its docs (itnewsletter / Global SMS). If it
    exists, poll it from the gateway (not the browser) and move accepted → delivered/failed. If it does not exist
    or needs a public callback URL, keep 'accepted' (label "התקבל אצל הספק") and document it — never show
    "נמסר" without a provider DLR.
  - Mirror SMS threads into conversations/messages (Module A) once applied; until then read the SMS Dexie DB.
Acceptance (B)
- At 1280×800 and 390×844: list + thread + composer usable, light design, RTL, no dark panels, no horizontal
  scroll. Channel filter, unread, assignment, search work against the mock hub.
- No message is sent without a click; SMS in dev returns dry_run and is shown as "הדמיה".
- A mocked provider response {success:false} with HTTP 200 shows "נכשל" with the provider code.
Tests (B): vitest + RTL for ConversationList (filter/unread/search), Thread (status pills, window banner),
Composer (no send without click, Cmd+Enter sends once, disabled while sending, per-channel limits),
vite-plugin-sms-local-send (dry-run default; success parsing; 200+error → provider_error; rate limits; no phone or
text in logs — assert console output), hubClient (mock fetch).

=====================================================================================================
MODULE C — Connector registry + channel connectors (server-side OAuth only)
=====================================================================================================
Registry (services/social-meta/registry.mjs, mirrored read-only to the browser via GET /api/social/hub/connectors)
- Each connector exports: { id, labelHe, group ('messaging'|'publishing'|'reviews'|'media'), authType
  ('oauth2'|'qr_session'|'bot_token'|'api_key'|'imap_smtp'|'local'), capabilities: { inbox:'full'|'limited'|'none',
  reply, comments, reviews, publish:{image,video,text,schedule}, dm }, limitsHe: [honest strings], requiredScopes,
  needsPublicWebhook: boolean, fallbackIngest: 'polling'|'none', status(), startConnect(), handleCallback(),
  disconnect(), refresh(), listThreads?(), listMessages?(), send?(), publish?() }.
- Routes (all under /api/social/hub, PIN session cookie + X-iCaffeOS-Social: 1 on POST): GET connectors,
  GET connections, POST connect/:id/start (returns an OAuth URL opened in a popup, or a QR/pairing payload, or a
  form schema for api_key/bot_token/imap), GET connect/:id/callback (OAuth redirect target; state + PKCE verified;
  tokens stored encrypted; then postMessage to opener and close), POST connect/:id/submit (api_key/bot_token/
  imap — write-only), POST connections/:id/check, POST connections/:id/disconnect, POST connections/:id/default.
- OAuth: authorization code + PKCE where supported, `state` bound to session + business, redirect URI from server
  env, tokens encrypted with core/tokenCrypto, refresh tokens rotated before expiry by the worker, revoke on
  disconnect where the API supports it. The browser never receives a token.
- OAuth redirect URIs for real providers must be HTTPS on a domain registered with each provider → live OAuth is
  STOP-WEBHOOK/STOP-LIVE; in development every connector runs against its mock (mock<Provider>.mjs) with
  fake tokens.
Shared UI (ONE component, used in both places)
- src/components/integrations/ConnectCard.jsx (+ ConnectionStatusBadge.jsx, ConnectFlowDialog.jsx,
  IntegrationsPanel.jsx): shows logo/icon, labelHe, state badge (מחובר / לא מחובר / מוגבל / דורש חיבור מחדש /
  שגיאה / מושבת), account name, scopes, expiry, capability chips, the connector's limitsHe list ("מה אפשר ומה לא"),
  and actions Connect / Check / Reconnect / Disconnect / Set default. State comes ONLY from
  GET /api/social/hub/connections (single source of truth; src/lib/integrations/useConnections.js with a shared
  cache + realtime on integration_connections once applied).
- Placement: (1) /social — inline ConnectCard wherever a channel/network/provider is needed (inbox filter,
  publish target picker, media provider picker) plus a "חיבורים" drawer listing all; (2) Settings — new section
  "אינטגרציות" in src/pages/owner-settings/index.jsx rendering <IntegrationsPanel/> (groups: הודעות, פרסום,
  ביקורות, יצירת מדיה). WhatsAppConnect.jsx becomes a thin wrapper around the WhatsApp ConnectCard (keep the
  export so existing imports work). Both entry points are manager-gated (PIN/elevation; /social route gated too).
Connectors and HONEST limits (put these strings in limitsHe; verify against current docs while implementing and
update the text if a limit changed — never claim a capability the API does not grant)
- sms_itnewsletter (api_key, server env/encrypted store): outbound SMS only; inbound replies only if the provider
  offers an inbound/DLR API; delivery status only via provider DLR; Israeli anti-spam law (חוק הספאם) — marketing
  SMS needs prior consent and an opt-out; transactional OK.
- whatsapp_waha (qr_session, local WAHA): WAHA automates WhatsApp Web on a phone number — unofficial; risk of the
  number being banned for bulk/unsolicited messages; one session per number; inbound via WAHA webhook to
  127.0.0.1 (local, no public URL needed) or polling GET /api/{session}/chats + /api/{session}/chats/{id}/messages;
  send /api/sendText; rate ≥ 1.2 s between messages (worker/dispatcher.js). Official alternative (WhatsApp Business
  Cloud API: templates outside the 24 h window, public webhook) is D5. Fix: implement the missing whatsappManager
  as a gateway connector using whatsappRoutes.js logic; delete nothing, but stop importing the missing file
  (document; if backend_server.js must change, keep the change minimal and covered by a test).
- meta_messenger (oauth2, Facebook Login for Business, scopes pages_show_list, pages_manage_metadata,
  pages_messaging; page token): standard 24 h messaging window after the user's last message; outside it only
  allowed message tags (e.g. HUMAN_AGENT up to 7 days, needs approval); real-time inbound requires the page
  webhook (public HTTPS) — fallback polling of /{page-id}/conversations is rate-limited and delayed; App Review +
  Business Verification needed for other businesses.
- meta_instagram (oauth2; Instagram professional account linked to a Page; instagram_basic,
  instagram_manage_messages, instagram_manage_comments; for publishing instagram_content_publish): DMs 24 h window,
  webhook needed for real time; comments list/reply OK; publishing via container → publish with daily publishing
  limit (core publisher); no personal accounts.
- meta_facebook_page (existing core publisher): Page posts and photos, native scheduling; no groups (policy.js);
  comments list/reply with pages_read_engagement/pages_manage_engagement.
- tiktok (oauth2, TikTok Login Kit + Content Posting API scopes video.upload / video.publish, user.info.basic):
  publish video (and photo posts where the API allows) — UNAUDITED apps can only post with SELF_ONLY (private)
  visibility until TikTok's audit, with daily post caps; Direct Post requires the creator-info query and the user's
  explicit consent UI per TikTok's UX guidelines; comments: no general read/reply API for organic accounts in the
  Content Posting API (only via TikTok API for Business for approved business accounts) → mark 'limited';
  DMs: NOT available (TikTok has no general DM API; business messaging is restricted/limited access) → inbox
  capability 'none' for DMs, show "פתח בטיקטוק" deep link only. Port the mock from feature/social-inbox-2026-11.
- x (oauth2 PKCE; tweet.read, tweet.write, users.read, offline.access, media.write; dm.read/dm.write optional):
  posting and media upload require a paid API tier for any meaningful volume (free tier write cap is tiny);
  DMs and mention monitoring need a higher tier and are rate-limited; mark publish 'limited' until Ran picks a
  tier (D4). X is optional for publishing.
- youtube (oauth2 Google; youtube.upload, youtube.force-ssl for comments): Shorts = vertical ≤ 3 min uploaded via
  videos.insert; default quota 10,000 units/day and an upload costs ~1,600 → about 6 uploads/day; videos uploaded by
  an unverified (un-audited) API project are locked to private until the project passes Google's audit; comments
  list/reply via commentThreads; no DMs.
- google_business_profile (oauth2 Google; business.manage): reviews list + reply (Business Profile APIs access must
  be requested/approved); local posts where the API still allows; Google Business Messages was shut down in 2024 →
  NO messaging; Q&A is deprecated — do not build it. Inbox capability: reviews only.
- telegram (bot_token via BotFather, write-only form): inbound via getUpdates long polling from the gateway (no
  public URL needed) or webhook (public HTTPS, D2); a bot cannot message a user first — only users who started the
  bot / groups it was added to; no access to the business owner's personal chats.
- email (email_imap_smtp: host/port/user/app-password, write-only; or email_gmail / email_outlook OAuth):
  inbound via IMAP IDLE/polling (no public URL); outbound via SMTP/Gmail API/Graph; Gmail read scopes are
  "restricted" and need Google verification/security assessment for multi-tenant use → prefer IMAP app passwords
  for a single business; SPF/DKIM are the sender domain's responsibility.
- media_xai / media_openai / media_google / media_local_flux: see Module E (authType api_key or local).
Webhooks (inbound)
- Implement webhook handlers (signature verification: Meta X-Hub-Signature-256 with app secret; WAHA HMAC if
  configured; Telegram secret_token header; TikTok signature) and the GET verify challenge for Meta, all under
  /api/social/hub/webhooks/<provider>, tested with recorded/mock payloads ONLY.
- Exposing them to the internet is STOP-WEBHOOK (see Open decisions D2). Until Ran decides, inbound for Meta/TikTok
  uses polling where the API allows (marked "בעיכוב") and WhatsApp/Telegram/email use local paths.
Acceptance (C)
- /social and Settings > אינטגרציות render the SAME ConnectCard for every registry entry (snapshot test both
  mounts with the same props); connecting in one place updates the other without reload.
- Every connector: not_connected → connect (mock) → connected → check → disconnect, with tokens only in the
  encrypted store (test reads the store file and asserts ciphertext; browser responses contain no token fields).
- Each card shows its limitsHe; TikTok DMs, Google messages and X DMs (without tier) show as unavailable/limited.
- WhatsApp QR renders locally (no request to api.qrserver.com — test asserts no external URL).
Tests (C): services/social-meta/test/registry.test.mjs (shape of every connector, capabilities, limitsHe non-empty),
connectors/*.test.mjs (OAuth state/PKCE, callback rejects bad state, refresh before expiry, disconnect revokes,
webhook signature valid/invalid, Meta verify challenge, Telegram getUpdates offset handling, IMAP parser with a
fixture, WAHA chats/messages mapping), ConnectCard.test.jsx + IntegrationsPanel.test.jsx (states, actions, gate),
WhatsAppConnect wrapper test (no external QR URL).

=====================================================================================================
MODULE D — Publishing
=====================================================================================================
- Compose once (src/pages/social/publish/{Composer.jsx,TargetPicker.jsx,NetworkPreview.jsx,Schedule.jsx,
  History.jsx}): body, link, media (upload / media library / "צור עם AI" → Module E), targets from the registry
  where capabilities.publish matches the media type (FB, IG, TikTok, YouTube Shorts, Google Business Profile,
  X optional). Per-target variant: caption override, hashtags, aspect/crop, TikTok privacy level & consent
  checkboxes as required by TikTok UX rules, YouTube title/description/#Shorts.
- Validation per network (extend src/lib/social/composerRules.js + core/policy.js): IG caption ≤ 2,200 chars and
  ≤ 30 hashtags, IG requires media; X length (280 for standard accounts); TikTok/YouTube need video (vertical
  9:16 for Shorts, ≤ 3 min); GBP post length limits; image/video format and size checks; show errors inline in
  Hebrew per target.
- Previews: one realistic preview per selected network (reuse SocialPreview.jsx style), RTL text, crop overlay.
- Approval: every post requires explicit approval per post by a manager (status pending_approval → approved),
  with a confirm dialog listing exact targets, schedule time (Asia/Jerusalem) and the final text per network.
  Publishing / scheduling is impossible without approved_by. Reuse sendGuard limits (60 s between posts, 5/h,
  15/day, duplicate window, kill switch) across ALL networks.
- Scheduling: native scheduling where the API supports it (FB), otherwise the gateway worker publishes at
  scheduled_at (± 60 s), retries with backoff (max 3), never double-publishes (post_targets.idempotency_key).
- History: list with per-target status, permalink, error code, retry (needs approval again if text changed),
  cancel scheduled.
- Drafts: migrate the current localStorage drafts (loadDrafts) into posts once Module A is applied; keep
  localStorage as fallback.
Acceptance (D): compose → preview → approve → schedule → mock-publish to FB+IG+TikTok(+X) end-to-end in mock;
no target publishes without approval; per-network validation blocks invalid posts; history shows statuses;
a scheduled post fires once even if the gateway restarts.
Tests (D): composerRules/policy unit tests per network; approval gate (server rejects publish without
approved_by); scheduler idempotency (fake timers, restart simulation); TikTok consent required; preview snapshots.

=====================================================================================================
MODULE E — Cloud media generation (images + video), provider abstraction
=====================================================================================================
- services/social-meta/media/provider.mjs interface:
  { id, kinds:['image','video'], models(config), estimateCost(req) → usd, generate(req, {signal}) → {jobId,
  providerRequestId}, poll(job) → {status, url|bytes, durationMs, costUsd?}, cancel(job) }.
  Implementations: xai.mjs (DEFAULT; images /v1/images/generations + /v1/images/edits, video
  /v1/videos/generations + GET /v1/videos/{request_id}; Bearer key), openai.mjs (images; video only if enabled
  for the account), google.mjs (Gemini API Imagen for images, Veo for video — long-running operation polling),
  localFlux.mjs (calls services/menu-import /api/menu-import/image over loopback with header
  X-iCaffeOS-MenuImport: 1; images only; 512 px). Model ids and prices in services/social-meta/media/config.json
  (no secrets) — chosen via config, no vendor lock; adding a provider = one file + config entry.
- Fallback chain (configurable): selected provider → if unavailable/limit reached and the request is an image,
  offer local_flux (ask, don't auto-switch silently); video has no local fallback ("אין יצירת וידאו מקומית").
- Keys: entered once in a write-only form (ConnectCard for media_* connectors) → POST connect/:id/submit →
  encrypted store; or server env XAI_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY read by the gateway only. The
  browser sees "מחובר · ****1a2b". Do NOT use VITE_GROK_API_KEY / VITE_GEMINI_API_KEY for this feature; document
  them as legacy to remove (src/services/grokService.js, geminiService.js) — removing them is a separate approved
  change (they power other features).
- Cost & limits: estimate before generating (images: per-image price × n; video: per-second × duration ×
  resolution factor from config) and show it on the button ("יצירה · כ־$0.40"); hard caps from media_limits
  (daily/monthly USD, max video seconds, images/day; defaults: $3/day, $30/month, 10 s video, 20 images/day);
  video requires manager elevation; usage page (Settings > אינטגרציות > שימוש): today/month by provider and kind,
  from ai_usage_ledger; jobs over cap are refused server-side with a Hebrew reason.
- Jobs: queued → running → done/failed/expired with polling every 3–5 s, cancel, timeout (image 120 s, video
  10 min); provider temporary URLs are downloaded immediately by the gateway and stored per D6; prompt + params +
  model saved on media_assets for reproducibility; content-policy refusals surface the provider message.
- UX: "צור עם AI" in the post composer and in the inbox composer → MediaGeneratorDialog (prompt in Hebrew or
  English, optional "תרגם לאנגלית" via Maya suggestion, style presets (menu photo / story / promo), aspect 1:1,
  4:5, 9:16, 16:9, image or video, duration for video, reference image from the media library / menu image_url
  for image-to-video), provider picker = the same ConnectCard list filtered to media connectors with the default
  marked (xAI). On accept the asset is attached straight into the composer (post or reply).
- Media library tab in /social listing media_assets (filter generated/upload, provider, kind), reuse in both
  composers.
Acceptance (E): with mock providers, generating an image (xAI default) and a video, seeing the estimate, cancel,
cap refusal, and attaching to a post all work; switching default to OpenAI or Google in Settings is reflected on
/social immediately; with cloud keys missing, local FLUX still generates images (if menu-import is up); no key
ever reaches the browser or logs.
Tests (E): provider contract tests for xai/openai/google/localFlux against mocked HTTP (request shape, polling
done/failed/expired, temp-URL download, cancel), cost estimator table, caps (daily/monthly/video seconds),
fallback offer logic, MediaGeneratorDialog (estimate shown, disabled when over cap, attaches asset), log-scrub test
(no "Bearer", no key prefix in any log line).

=====================================================================================================
MODULE F — Tests, screenshots, phased plan, STOP points
=====================================================================================================
Test commands: `cd frontend_source && npm run test:run`; `cd services/social-meta && npm test`;
`cd services/menu-import && node --test test/*.test.mjs` (must stay green); SQL tests in the throwaway DB.
Screenshots: `npx vite preview --host 127.0.0.1 --port <free port ≠ 4028/3001/4177>` from your worktree build,
gateway in mock (META_GRAPH_MOCK=1, SOCIAL_HUB_MOCK=1), at 1280×800 and 390×844: /social publish, /social inbox
(list+thread), connections drawer, Settings > אינטגרציות, media generator dialog, usage page. Save under
docs/antigravity/screens/social-hub/ (no customer PII — mock data only).
Phases
- Phase 0 (read-only): worktree; verify Ground truth; diff feature/social-inbox-2026-11 and list what you will port;
  read provider docs for current limits/model ids; report. No code.
- Phase 1: Module A files + dry-run + types. STOP-MIGRATION (report; nothing applied).
- Phase 2: Module C registry + ConnectCard + Settings section + mocks for every connector; WhatsApp QR fix;
  /social route gate.
- Phase 3: Module B inbox on the mock hub + SMS hook fix (dry-run only).
- Phase 4: Module E providers (mock HTTP) + generator dialog + caps + usage.
- Phase 5: Module D publishing + approval + scheduler (mock).
- Phase 6: screenshots, full test run, report with remaining STOP items.
STOP points (write a report and wait for Ran)
- STOP-MIGRATION: applying 20261130100000 anywhere (needs approval + verified backup).
- STOP-WEBHOOK: any public URL for webhooks/OAuth callbacks (Tailscale Funnel, Cloudflare Tunnel, ngrok, router
  port-forward …) — NOT allowed automatically, not even "temporarily".
- STOP-LIVE: creating real provider apps (Meta, TikTok, X, Google, Telegram bot), entering real keys, turning off
  dry-run/mock, or any real send/publish/generation that costs money.
- STOP-PORT: any new listening port or binding other than 127.0.0.1.
- STOP-PREVIEW: anything requiring a restart of the live 4028 preview or the 8081 backend.
- STOP-SECRETS: changing business_secrets, removing VITE_* keys used elsewhere, or touching .env files.

=====================================================================================================
OPEN DECISIONS (recommended defaults — implement the default in mock; ask Ran before going live)
=====================================================================================================
D1 Media storage for generated assets: default = Supabase Storage bucket 'social-media' on the LOCAL project with
   per-business paths (videos are too big for data URLs, unlike menu images); alternative = gateway file store.
   (The migration only stores the URL; bucket creation is part of the approved migration.)
D2 Webhook/OAuth public exposure: default = none for now (polling + mocks); recommended when going live = a
   separate minimal receiver that exposes ONLY /api/social/hub/webhooks/* and /callback via a Cloudflare Tunnel
   on a dedicated subdomain, signature-verified, rate-limited — Ran's explicit approval required.
D3 Who may reply in the inbox: default = managers + elevated staff only; option = any signed-in employee.
D4 X API tier: default = X publishing hidden ("דורש מנוי API בתשלום") until Ran chooses a tier.
D5 WhatsApp transport: default = WAHA (local, unofficial, ban risk; rate-limited, no bulk); alternative = official
   WhatsApp Business Cloud API (templates, public webhook, per-conversation cost).
D6 Media cost caps defaults ($3/day, $30/month, 10 s video, 20 images/day) — confirm numbers.
D7 Meta/TikTok/Google apps: one iCaffeOS-owned app per provider (never reuse Kehi/AbraCadabra apps) — confirm the
   owning business account for App Review / verification.

=====================================================================================================
HARD RULES (non-negotiable) — copied from docs/antigravity/HARD_RULES.md
=====================================================================================================
1. Work in a NEW git worktree and a NEW local branch, created from `preview/2026-11-29`:
     cd /Users/rani/Projects/icaffeos
     git worktree add /Users/rani/Projects/icaffeos-ag-social-hub -b ag/social-hub preview/2026-11-29
   Then do all work inside that worktree. Do NOT work in /Users/rani/Projects/icaffeos itself (often dirty with
   unrelated in-progress UI; the live preview is served from this checkout).
2. No git push. No force-push. No deploy to production, Vercel, Cloudflare, or icaffeos.com. No PR against
   production.
3. No production / cloud Supabase writes. Do not use the cloud project `gxzsxvbercpkgxraiaex`. Do not touch the
   Supabase projects Crypto, Delivery, or ResortOS. Local read-only inspection of scarlet-zodiac (local Supabase on
   :54322) is allowed; writes and migrations are not, unless Ran has approved a migration and a verified restore
   point exists.
4. Do not apply any database migration without Ran's explicit approval AND a verified backup / restore point taken
   immediately before apply. You MAY add unapplied migration files and matching down files under
   `frontend_source/supabase/migrations/` and `frontend_source/supabase/migrations_down/`. Mark them clearly as
   unapplied in the docs.
5. Never start the Vite dev server (`npm run dev`, `vite --port`, etc.). Never bind 0.0.0.0. Never use port 4028
   (the Studio preview already runs there). Never touch ports 3001 or 4028, and never touch processes with PIDs
   15637, 21157, or 749. If you need a local preview, use `npx vite preview --host 127.0.0.1 --port <free-port>`
   where the port is NOT 4028, 3001, 4177, or other ports already in use. Do not run `vite build` inside the main
   checkout — build only inside your worktree.
6. Never put secrets, passwords, API keys, tokens, PINs, OTPs, or credentials in git, logs, screenshots, commit
   messages, or reports. Do not print them. `.env*` is gitignored and must stay that way.
7. Run the relevant tests before you finish: `cd frontend_source && npm run test:run`, plus
   `cd services/social-meta && npm test` and `cd services/menu-import && node --test test/*.test.mjs`. Do not leave
   failing tests. Add or update tests for the behaviour you changed.
8. Follow GUIDELINES_FOR_AI.md: do not "modernize" or restyle UI unless the task explicitly asks for a layout
   change (this task explicitly asks for a light, unified /social + Settings integrations UI; keep everything else
   as is). Hebrew is the source UI language; wrap new strings in tr() from `@/lib/i18n/tr`.
9. Do not mention ResortOS, Mialis, Resorty, or hospitality work in any user-facing iCaffeOS copy or the public
   landing.
10. Stop and write a short report if a change could take the player, the POS, or the live preview down, or if you
    need a migration, a secret, a deploy, or a design decision from Ran.
Extra for this task:
11. No real sends or publishes of any kind (SMS, WhatsApp, Messenger, Instagram, TikTok, X, YouTube, Google
    Business Profile, Telegram, email) during development — mocks and dry-run only. Never message real customer
    numbers/handles, not even "a test to myself", without Ran's explicit approval.
12. No exposing any service to the internet and no new ports without Ran's approval: no Tailscale Funnel, no
    Cloudflare Tunnel, no ngrok, no 0.0.0.0. Everything binds 127.0.0.1.
13. No real cloud generation calls (they cost money) without Ran's approval — provider tests use mocked HTTP.
14. Do not start/stop WAHA, ComfyUI, the 8081 backend or the 4028 preview processes.
15. Commit locally in your worktree branch only, small commits per module, messages without secrets.
````
