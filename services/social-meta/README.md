# iCaffeOS · Social publishing (Facebook Page + Instagram)

Status: **frontend screen + vendored core only. Not wired to a server, no Meta app, nothing published.**

## Where the core comes from
`core/*.js` is copied verbatim (no changes) from `kehi-community-meta/social/meta/core` @ `deb215d`,
which itself is vendored from the AbraCadabra studio (`kehi-meta-publishing`, branch
`feature/meta-publishing-pro` @ `01c613d`). It has no app-specific imports and no env reads:

| file | role |
|---|---|
| `graphClient.js` | Graph API client, every call signed with `appsecret_proof`, error classification |
| `oauth.js` | Facebook Login for Business: login URL, code → long-lived token → page tokens, signed_request |
| `tokenCrypto.js` | AES-256-GCM token encryption (KEK from server env) |
| `store.js` | file store (0600) for connections, posts, media, idempotency keys |
| `policy.js` | server-side rules: no groups, owner-uploaded images only, IG caption/hashtag limits |
| `media.js`, `mediaHost.js` | JPEG pipeline (sharp or macOS sips), 48 h unguessable media URLs |
| `publisher.js` | FB `/photos` `/feed` (+ native scheduling), IG container → publish, IG queue |
| `sendGuard.js` | frozen hard limits, breaker, kill switch, duplicate window, cancel cap |
| `mockGraph.js` | mocked Graph for local tests/demo |

Not copied: the Express/worker adapters (`handler.js`, `service.mjs`, Kehi plan gating). iCaffeOS needs its own
thin adapter (see below) because its identity is the business + manager PIN, not a Kehi/AbraCadabra profile.

## Contract the frontend expects (`src/lib/social/metaSocialClient.js`)
Same REST shape as AbraCadabra (`/api/social/meta/*`, same-origin, session cookie / bearer):
`GET status` · `GET start` (OAuth popup) · `GET callback` · `POST select-page` · `POST check` · `POST disconnect` ·
`POST media` (raw image body) · `GET posts` · `POST posts` (`confirm: true` + `idempotencyKey` required) ·
`POST posts/:id/cancel` · `POST deauthorize` · `POST data-deletion`.

The screen only calls the server when `VITE_FEATURE_SOCIAL_PUBLISHING=1`; otherwise it runs in draft/preview mode.

## Local service (this folder) — MOCK ONLY
`server.mjs` is the iCaffeOS adapter around the vendored core (`core/handler.js` copied unchanged from
kehi-community-meta @ deb215d). Plain `node:http`, **binds 127.0.0.1 only** (default port 8796), and **refuses to start
unless `META_GRAPH_MOCK=1` and `NODE_ENV!=production`** — no Meta app, no real tokens, nothing leaves the machine.

- **Identity = business + manager PIN.** `POST /api/social/meta/session {businessId, pin}` → HMAC-signed session cookie
  (`HttpOnly; SameSite=Strict; Path=/api/social/meta`, 8 h; `Secure` when the app origin is https). PIN failures are
  rate limited (5 / 15 min per business+client → 429). Profile id == business id, so connection, tokens, limits and
  history are per business; a session for business A gets 403 on business B. `POST session/logout` ends it.
- **PIN verifiers** (`session.mjs`): `demo` (mock only — one random local demo PIN from the gitignored `.env.local`,
  not a real staff PIN) and `supabase` (go-live: the device's own Supabase session is forwarded once and the existing
  `current_user_business_id()` + `verify_manager_pin(p_pin)` RPCs decide; no service-role key on this server).
- Every POST needs header `X-iCaffeOS-Social: 1` (CSRF guard on top of SameSite).
- Send guard from the core: 60 s between posts, 5/hour, 15/day, write caps, 24 h duplicate block, breaker, scheduled
  cap, cancel cap. **Kill switch:** `META_PUBLISH_KILL_SWITCH=1` or a `KILL_SWITCH` file in `<dataDir>/meta/`.
- Logs method/path/status/ms only — never PINs, cookies, tokens or post text.

Run (local demo): `cp .env.example .env.local`, fill `SOCIAL_DEMO_PIN`/`SOCIAL_SESSION_KEY` with random values,
`node server.mjs`. The Vite config proxies `/api/social/meta` → `SOCIAL_META_URL` (default `http://127.0.0.1:8796`).
Build the UI with `VITE_FEATURE_SOCIAL_PUBLISHING=1` set **in the shell only** for the demo.
Tests: `npm test` (adapter tests + vendored core tests). E2E mock demo + screenshots:
`frontend_source/scripts/social/demo-mock.mjs`.

## To go live (needs Ran's approval, nothing below has been done)
1. **Own Meta app for iCaffeOS** (never share the Kehi/AbraCadabra apps): Business-type app, Facebook Login for
   Business configuration with `pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic,
   instagram_content_publish`; redirect URI `https://<icaffeos-domain>/api/social/meta/callback`; deauthorize and
   data-deletion URLs; privacy policy URL; App Review + Business Verification before other businesses can connect.
2. **Server env only (never git):** `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`, `META_REDIRECT_URI`,
   `META_TOKEN_KEK` (32+ random chars), `META_MEDIA_PUBLIC_BASE_URL`, optional `META_PUBLISH_KILL_SWITCH`.
3. **Adapter:** done locally in mock (`server.mjs`). For live: drop the mock-only refusal behind an explicit
   `SOCIAL_META_ALLOW_LIVE` decision, switch `SOCIAL_PIN_VERIFIER=supabase`, run it as a service on the host that
   serves the app (127.0.0.1 behind the app's reverse proxy), persistent `SOCIAL_SESSION_KEY` + `META_TOKEN_KEK`.
   Tokens stay in the server file store (encrypted); no Supabase table is required. If post history should live in
   Supabase, a migration is a separate proposal.
4. A public HTTPS origin Meta can pull images from.
