# 14 — נתוני דמו לרשתות ולרב־סניפים

**יעד:** Antigravity · **עדיפות:** P2 · **סיכון:** בינוני (נתונים מקומיים)

## למה
רן רוצה להציג White Label לרשתות ומופע דמו עם נתונים לא־אמיתיים, נפרד מייצור. אין עדיין חבילת דמו רב־סניפית מוכנה בפריוויו.

## קריטריוני קבלה
- סט דמו מקומי בלבד: לפחות שני סניפים של אותה רשת בדיונית, תפריט, כמה הזמנות ל־KDS/קופה, בלי שמות או טלפונים אמיתיים.
- אפשר לטעון/לאפס את הדמו במכונה המקומית בלי לגעת בענן ובלי is_sync לענן.
- מסמך קצר: איך טוענים, מה כולל, ואיך מוחקים.
- בלי לחשוף שירות לאינטרנט. בלי לשנות נתוני העסק החי ב־scarlet-zodiac בלי מסלול מבודד (עסק דמו נפרד או DB scratch).
- אם נדרשת סכמה לרשת/סניף ואין אותה: רק מיגרציה לא מורצת + תיעוד.

## קבצים
- חיפוש קודם: `businesses`, `business_id`, onboarding, `frontend_source/demo/`, `supabase/migrations/20260208_business_assets_seeds.sql`
- קופה / KDS / בית — רק כדי לוודא שהדמו נראה טוב
- לא לגעת ב־`supabase/cloud-pending/` לצורך סינכרון חי

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS demo data for a multi-branch / chain pitch. Use a NEW git worktree, not the live Studio checkout.

TASK: Create a repeatable, fictional, local-only demo dataset for a cafe chain (at least two branches), with menu and live-looking orders. Do not touch production or cloud Supabase. Do not use real customer names or phones.

Context:
- The public product story includes white-label for chains and a separate demo instance with non-real data. Production stays private.
- Inspect how businesses, branches, and menus are modelled (businesses table, business_id on orders/items, onboarding, frontend_source/demo/, seeds). If a true chain/parent organisation is missing, prepare unapplied SQL + down files and a design note — do not apply.

Work:
1) Design a fictional brand (not a real Israeli chain's trademarks beyond generic cafe fare). Two or more branches, shared-or-overridable menus, a handful of in-progress / ready / completed orders, and staff PINs that are clearly demo-only (never real PINs; never commit actual PIN values if they are secrets — use a documented demo PIN only in a gitignored or clearly fake fixture).
2) Provide a load/reset path that cannot sync to cloud (do not activate push-to-remote for these rows). Prefer a scratch DB or a clearly flagged demo business_id.
3) Write a short README under docs/ (or docs/antigravity/) explaining how to load and wipe the demo.
4) Do not expose any service to the internet. Do not copy data from the live iCaffe business.
5) Add tests for the loader/reset if they are code. Run frontend tests if you change app code.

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

When done, report the data model, load/reset steps, files, and any unapplied SQL. Do not push, do not apply migrations, do not touch cloud.
```
