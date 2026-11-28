# menu-import service

Small local HTTP service behind the iCaffeOS "import menu from file" wizard and the per-item image editor.
It is a thin, bounded gateway to three local engines. Nothing here talks to the internet.

| Route (all under `/api/menu-import`) | What | Engine |
|---|---|---|
| `GET /health` | which features are up, limits | - |
| `POST /map` | column mapping proposal (headers + <=8 short sample rows) | Ollama, JSON-schema output |
| `POST /enrich` | per-row category/description/en/ar suggestions + price/duplicate flags (<=40 rows, **never receives or returns prices**) | Ollama |
| `POST /image` -> `GET /image/:id`, `/image/:id/file`, `POST /image/:id/cancel` | single-job image queue (512px, 4 steps) | ComfyUI + FLUX.2 klein 9B Q8 (existing install) |
| `POST /bg-remove` | background removal for one image (<=3MB) | rembg / u2net via `bgremove.py` |
| `GET /admin/stats`, `POST /admin/kill`, `POST /admin/enable` | kill switch | local machine only |

## Run

```
cd services/menu-import
node server.mjs            # listens on 127.0.0.1:8799
node --test test/*.test.mjs
```

The frontend reaches it through the Vite proxy (`/api/menu-import` -> 127.0.0.1:8799, `xfwd`), same origin, so no CORS.
Run the proxy with `vite preview --host 127.0.0.1 --port <n>` (never bind 0.0.0.0).

## Built-in image prompt (`images.mjs`, `buildImagePrompt`)

Default template, used for the B2B demo photos, 512x512, 4 steps, euler (FLUX.2 klein 9B Q8):

`Appetizing professional food photograph of <english dish name>, appetizing food photo, no text, no logo, no brand, on a light neutral studio surface, centered, soft natural window light, shallow depth of field, sharp focus, restaurant menu photo, no text, no people, no hands, no logos`

Styles `plain` / `rustic` only swap the surface. A caller's `prompt` is appended after the default extra. For best results send a descriptive English `nameEn` (dish name + key ingredients); if it is missing the service translates the Hebrew name with the local LLM.

## Safety rules enforced in code

* Binds loopback only; refuses ports 4028, 4177, 3001, 8797, 8798; refuses the protected model; upstream URLs must be loopback.
* POST requires header `X-iCaffeOS-MenuImport: 1`; Origin allowlist (`MENU_IMPORT_ALLOWED_ORIGINS`) when an Origin is present.
* Body size caps, row caps, per-client and global rate limits (see `.env.example`).
* Image queue: one job at a time, per-job timeout, cancel only interrupts **its own** ComfyUI `prompt_id` (ComfyUI is shared with other tools), waits if ComfyUI is busy, unloads models (`/free`) after idle, only when ComfyUI has nothing else queued.
* Kill switch: `POST /api/menu-import/admin/kill` stops running work and rejects new work until `/admin/enable`. Admin routes answer only to a direct loopback socket with Host `127.0.0.1`/`localhost` and no Origin/Referer/X-Forwarded-For/CF headers, so they are unreachable through a proxy.
* Job ownership is per client key; a client cannot read or cancel another client's image job.

## If a public demo is ever wanted (needs explicit owner approval, nothing is exposed today)

Forward **only** `/api/menu-import/*` from the proxy/tunnel to this service, nothing else (in particular not `/ollama`, `/api`, ComfyUI).
Set `MENU_IMPORT_TRUST_PROXY=1`, `MENU_IMPORT_DEMO_TOKEN`, `MENU_IMPORT_ALLOWED_ORIGINS`, and lower the image quotas. Expect ~1 min per image
and a cold model load of up to ~100 s; keep the per-hour image quota small and surface the queue position to the visitor.
