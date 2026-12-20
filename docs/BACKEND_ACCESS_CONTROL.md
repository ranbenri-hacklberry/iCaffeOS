# Backend access control (`frontend_source/backend_server.js`)

The Express backend used to accept every request from anywhere, with CORS `*`. It now has two layers. Both are designed so that **deploying them does not lock out existing tablets**.

1. **Privileged-route guard, always on.** These routes need a device token, or a caller on a local network whose browser `Origin` (if any) is also local:
   - Table purge, backups, mirror/dump, destructive sync and `archive-stale`.
   - SMS and WhatsApp sending.
   - `/upload-apk`, the E2E runner and `/api/lab/*`.
   - The legacy `POST /orders`, `PUT /orders/:id`, `POST /submit-order` and `/loyalty` routes. They write orders and loyalty with the service key and take totals from the request body; nothing in this repo calls them.
2. **Auth mode** for everything else, controlled by `BACKEND_AUTH_MODE`. The default is `report-only`: nothing new is blocked; the server only logs what stricter modes would reject.

Implementation: `frontend_source/backend/middleware/accessControl.js` (tests in `accessControl.test.js`).

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `BACKEND_AUTH_MODE` | `report-only` | `off`, `report-only`, `enforce-remote`, or `enforce` (see below). |
| `BACKEND_DEVICE_TOKENS` | empty | Comma-separated `token:businessUuid` entries. `token:*` is an admin token valid for every business. |
| `BACKEND_PRIVILEGED_NETWORKS` | `loopback,lan,tailscale` | Networks that may call privileged routes without a token (below `enforce`). The recommended hardening is `loopback,tailscale`. |
| `BACKEND_TRUST_PROXY_HEADERS` | `loopback` | Honour `X-Forwarded-For` / `X-Real-IP` only when the TCP peer is a proxy on this machine. Set `none` to ignore them. |
| `BACKEND_ALLOWED_ORIGINS` | `https://icaffeos.tail9a5357.ts.net` | Extra browser origins treated as local for privileged routes. |
| `BACKEND_CORS_ORIGINS` | empty (`*`) | When set, CORS only answers these origins. |
| `BACKEND_HOST` | `0.0.0.0` | Bind address. Use `127.0.0.1` when only local proxies (production_server, Tailscale serve, nginx) should reach the API, or the machine's Tailscale IP. |
| `PROXY_FORWARD_CLIENT_IP` | `false` | In `production_server.js`, adds `X-Forwarded-For` to backend requests so the backend sees tablet IPs instead of `127.0.0.1`. |

### Modes

| Mode | Non-public routes | Privileged routes |
|---|---|---|
| `off` | open | token, or local network + local Origin |
| `report-only` (default) | open; logs callers from outside loopback/LAN/Tailscale and business mismatches | same as above |
| `enforce-remote` | local networks open; everyone else needs a token | same as above |
| `enforce` | token required | token required |

These routes never need a token: `/health`, `/api/public/*`, `/api/auth/otp/*` (rate-limited to 3 sends per phone per 10 minutes and 30 per client per hour), `/api/translate`, `/api/hardware/send-modem-sms` (which has its own `MODEM_BRIDGE_KEY`), and `GET` on `/music/stream`, `/music/cover`, `/pos_new.apk`, `/api/kds/ping`. Media `GET`s are exempt because `<audio>` and `<img>` tags cannot send headers.

### The business comes from the token
With a business-scoped token in `enforce-remote` or `enforce` mode:
- A request naming another business (`businessId`, `business_id` or `p_business_id` in the query or JSON body, or `X-Business-Id`) gets **403**.
- A `GET` that names no business is scoped to the token's business, so "all businesses" fallbacks cannot widen access.
- `getRequestBusinessId(req)` returns the token's business. `enforceBusinessId`, SMS send, sync-cloud-to-local, archive-stale, backup trigger and mirror pull use it.

## How devices send the token
Devices send the token in the existing `X-Device-Trusted-Token` header, which `src/utils/apiInterceptor.js` adds to requests for this deployment's own backend, and never to third parties. The first value found wins:

1. `device_trusted_token` in the server config the app caches as `localStorage.icaffe_server_config`.
2. `localStorage.device_trusted_token`. You can set it on a tablet from the browser console:
   ```js
   localStorage.setItem('device_trusted_token', '<token>')
   ```
3. The build-time `VITE_BACKEND_DEVICE_TOKEN`. This token ships in the JS bundle, so use it only for builds that are served on the café network.

## Rollout
1. **Deploy as is.** `report-only` changes nothing for tablets on the café Wi-Fi or Tailscale. Watch the logs for lines like:
   - `⚠️ [Access:report-only] Would reject ...`: callers from outside the local networks.
   - `🛑 [Access] Rejected ...`: privileged routes, for example a public caller or a browser page from another site.
2. **Create tokens** with `openssl rand -hex 32`, one per tablet or per business. Put them in `BACKEND_DEVICE_TOKENS`, for example:
   ```
   BACKEND_DEVICE_TOKENS=<pos-token>:<business-uuid>,<owner-laptop-token>:*
   ```
   Restart the backend and set the token on each device (see above).
3. **Switch to `BACKEND_AUTH_MODE=enforce-remote`** once the report-only log is clean. From then on, the internet, Tailscale Funnel and public reverse proxies need tokens.
4. **Switch to `enforce`** once every tablet sends a token. A request without one gets `401 device token required`.
5. **Optionally harden further:**
   - `BACKEND_PRIVILEGED_NETWORKS=loopback,tailscale`, so guest Wi-Fi cannot reach privileged routes without a token.
   - `BACKEND_HOST=127.0.0.1` when only local proxies should reach the API.
   - `BACKEND_CORS_ORIGINS` set to the real app origins.

To roll back, set `BACKEND_AUTH_MODE=off` or `report-only` and restart. The privileged guard stays on in every mode. As a last resort, `BACKEND_PRIVILEGED_NETWORKS=any` disables its network check, which is not recommended.

## Known limits
- **Proxies hide client IPs.** Traffic that reaches the backend through a proxy on the same machine looks like `127.0.0.1` unless that proxy adds `X-Forwarded-For`:
  - `production_server.js` only adds it when `PROXY_FORWARD_CLIENT_IP=true`.
  - nginx and Cloudflare add it.
  - If you expose the app with **Tailscale Funnel**, do not rely on network classification; use `enforce-remote` or `enforce`.
- **`enforce` blocks Stampa promotions.** In `enforce` modes, the customer app's manager "send regional promotion" call needs a token, which the public app does not have.
- **The RanTunes WebSocket is not covered.** It runs on port 8082 next to the static image server, outside this middleware.
- **Tokens are shared secrets, not per-user logins.** Real staff sessions (backend-issued JWTs after PIN verification) are the next step, together with the RLS changes in `docs/proposed-migrations/`.
