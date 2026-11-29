# 09 — ליטוש ייבוא תפריט מ־Excel עם AI מקומי

**יעד:** Antigravity · **עדיפות:** P2 · **סיכון:** בינוני

## למה
האשף והשירות המקומי כבר מוזגו (מיפוי עמודות ב־Ollama, העשרה, תמונות FLUX, עורך תמונה). נשאר ליטוש יציבות, שגיאות, בדיקות, והשלמות round-trip — בלי לחשוף את השירות החוצה ובלי מיגרציית ענן.

## קריטריוני קבלה
- ייבוא קובץ לדוגמה מ־`frontend_source/public/menu-import-samples` עובד דרך האשף מול השירות המקומי.
- מיפוי עמודות והעשרה נכשלים בצורה ברורה כשאין LLM, בלי קריסה.
- אין שליחת מחירים ל־`/enrich` (כבר כלל בשירות — לא לשבור).
- בדיקות `frontend_source/src/lib/menuImport/__tests__` ו־`services/menu-import/test` ירוקות.
- השירות נשאר על 127.0.0.1:8799, בלי 0.0.0.0 ובלי פורט 4028.
- מיגרציית `name_ar`/`sku`/`vat_rate` לענן לא מורצת.

## קבצים
- `docs/menu-import-migration.md`
- `frontend_source/src/pages/menu-import/` (`MenuImportWizard.jsx`, …)
- `frontend_source/src/lib/menuImport/`
- `services/menu-import/` (`server.mjs`, `llm.mjs`, `images.mjs`, README)
- `frontend_source/public/menu-import-samples`

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS Excel/CSV menu import with local AI. Use a NEW git worktree, not the live Studio checkout.

TASK: Polish and harden the already-merged menu-import wizard and local service. Do not expose the service to the internet. Do not apply the cloud migration for name_ar/sku/vat_rate.

Read:
- docs/menu-import-migration.md
- services/menu-import/README.md (loopback :8799, Ollama mapping/enrichment, FLUX images, rembg, kill switch, safety rules)
- frontend_source/src/pages/menu-import/* and frontend_source/src/lib/menuImport/*
- existing tests: frontend_source/src/lib/menuImport/__tests__/menuImport.test.js and services/menu-import/test
- sample files in frontend_source/public/menu-import-samples

Focus:
1) Walk the wizard against a sample file (service on 127.0.0.1 only). Fix crashes, dead ends, and unclear errors (especially when Ollama or ComfyUI is down).
2) Keep safety: enrich must never receive or return prices; bind loopback only; refuse ports 4028/3001/etc. as the README already does.
3) Fill test gaps that you touch (mapping, VAT normalisation, extrasDropped when columns are missing).
4) Do not apply cloud SQL in supabase/cloud-pending. Do not start ComfyUI in a way that fights other local tools; respect the existing single-job queue and /free behaviour.
5) Run frontend tests and `node --test` / npm test in services/menu-import.

HARD RULES (non-negotiable):
1. Work in a NEW git worktree and a NEW local branch created from `preview/2026-11-29`.
   Example: `git worktree add /Users/rani/Projects/icaffeos-ag-<task> -b ag/<task> preview/2026-11-29`
   Do NOT work in `/Users/rani/Projects/icaffeos` (often dirty; hosts the live 4028 preview).
2. No git push, no force-push, no deploy to production, Vercel, Cloudflare, or icaffeos.com.
3. No production / cloud Supabase writes. Do not use project `gxzsxvbercpkgxraiaex`.
   Do not touch Supabase projects Crypto, Delivery, or ResortOS. Local scarlet-zodiac
   read-only inspection is allowed. No writes/migrations unless Ran approved a
   migration and a verified restore point exists.
4. You MAY add unapplied migration + down files. Do NOT apply them.
5. Never start the Vite dev server. Never bind 0.0.0.0. Never use port 4028.
   Never touch ports 3001 or 4028, or PIDs 15637, 21157, 749.
   Preview only as: `npx vite preview --host 127.0.0.1 --port <free-port>` (not 4028/3001/4177).
   Do not run `vite build` in the main checkout (it would overwrite the live preview dist).
6. Never put secrets, passwords, API keys, tokens, PINs, OTPs, or credentials in git, logs, screenshots, or reports.
7. Run tests: `cd frontend_source && npm run test:run`, plus tests for any `services/*` you touched. Leave them green. Add tests for behaviour you change.
8. Follow GUIDELINES_FOR_AI.md. Do not restyle UI unless this task asks for a layout change. Hebrew is the source UI language; wrap new strings in tr() from `@/lib/i18n/tr`.
9. Do not mention ResortOS, Mialis, Resorty, or hospitality in user-facing copy.
10. Stop and report if you need a migration apply, a secret, a deploy, or a design decision from Ran.

When done, report remaining issues, files, tests, and anything still blocked on local models. Do not push, do not expose the service.
```
