# 08 — מודול סושיאל: פרסום ותיבת דואר מאוחדת

**יעד:** Antigravity · **עדיפות:** P2 · **סיכון:** בינוני–גבוה

## למה
מסך הפרסום ושירות ה־mock כבר קיימים בפריוויו. תיבת דואר מאוחדת (WhatsApp, Messenger, IG, תגובות; TikTok מוגבל) קיימת בעץ נפרד ועדיין לא מוזגה. רן רוצה ניהול סושיאל והודעות כחלק מהמוצר, בלי חיבור Meta חי בשלב הזה.

## קריטריוני קבלה
- מיזוג ה־inbox מ־`icaffeos-social-inbox` לענף חדש מעל הפריוויו, עם בדיקות ירוקות.
- מסך מאוחד או לשוניות פרסום + תיבה, מחובר למסך הבית («ניהול סושיאל והודעות») בלי לשבור את הלהאוצ'ר.
- השירות נשאר mock, מאזין רק ל־127.0.0.1, ורק עם `META_GRAPH_MOCK=1`. בלי אפליקציית Meta חיה, בלי טוקנים בגיט.
- TikTok מסומן כהגבלה (DMs מוגבלים) כמו שהוחלט.
- בלי לחשוף פורטים. בלי מיגרציית היסטוריית פוסטים אלא כקובץ לא מורץ אם בכלל נחוץ.

## קבצים
- פריוויו: `frontend_source/src/pages/social/index.jsx`, `frontend_source/src/lib/social/*`, `services/social-meta/`
- עץ inbox: `/Users/rani/Projects/icaffeos-social-inbox` · `feature/social-inbox-2026-11` (קומיטים `9b02820e`, `d3ecc2ac`) — `pages/social/inbox.jsx`, `shared.jsx`, `inboxClient.js`, `tiktokClient.js`
- `services/social-meta/README.md`

## Prompt (English, paste into Antigravity)

```
You are working on the iCaffeOS social publishing + inbox module. Use a NEW git worktree from preview/2026-11-29. You may READ /Users/rani/Projects/icaffeos-social-inbox but do not destroy it.

TASK: Merge the unified social inbox into preview, and make publishing + inbox a coherent in-app module behind the existing feature flag. Keep the Meta/TikTok backends in MOCK-ONLY mode. Do not go live. Do not put tokens in git.

Context:
- preview already has /social and services/social-meta (loopback :8796, refuses to start unless META_GRAPH_MOCK=1 and NODE_ENV!=production). Flag: VITE_FEATURE_SOCIAL_PUBLISHING. README: services/social-meta/README.md.
- Inbox work lives in /Users/rani/Projects/icaffeos-social-inbox branch feature/social-inbox-2026-11 (9b02820e unified mock inbox for WhatsApp, Messenger, IG DMs and FB/IG comments; d3ecc2ac mock TikTok publishing and inbox comments). Not in preview yet. Paths: pages/social/inbox.jsx, shared.jsx, lib/social/inboxClient.js, tiktokClient.js.
- TikTok DMs are limited and must be labelled as restricted.
- Do not create a real Meta app, do not set live env secrets, do not bind 0.0.0.0, do not expose ports.

Plan:
1) Diff the inbox branch against preview. Merge/cherry-pick onto your new branch, resolving Routes and home-tile conflicts carefully.
2) Keep mock mode and CSRF/session rules from the README. Logs must not include PINs, cookies, tokens, or post bodies.
3) Ensure a clear UI for compose/publish history AND inbox. Wire a home entry labelled for social and messages if the committed preview still points elsewhere — do not depend on uncommitted main-checkout edits.
4) Run frontend tests and `npm test` in services/social-meta.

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

When done, report branch, merge notes, files, how to run the mock locally, tests. Do not push, do not enable live Meta.
```
