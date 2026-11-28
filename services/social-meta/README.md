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

## To go live (needs Ran's approval, nothing below has been done)
1. **Own Meta app for iCaffeOS** (never share the Kehi/AbraCadabra apps): Business-type app, Facebook Login for
   Business configuration with `pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic,
   instagram_content_publish`; redirect URI `https://<icaffeos-domain>/api/social/meta/callback`; deauthorize and
   data-deletion URLs; privacy policy URL; App Review + Business Verification before other businesses can connect.
2. **Server env only (never git):** `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`, `META_REDIRECT_URI`,
   `META_TOKEN_KEK` (32+ random chars), `META_MEDIA_PUBLIC_BASE_URL`, optional `META_PUBLISH_KILL_SWITCH`.
3. **Adapter:** an iCaffeOS backend route set mounting the contract above, keyed per business
   (`business_id`) and gated on owner/manager (same PIN gate as owner-settings). Tokens stay in the server file
   store (encrypted); no Supabase table is required. If post history should live in Supabase, a migration is a
   separate proposal.
4. A public HTTPS origin Meta can pull images from.
