# 04 — PIN מגובב והחמרת RLS

**יעד:** Antigravity מכין בלבד; ההרצה רק אחרי אישור רן · **עדיפות:** P1 · **סיכון:** גבוה

## למה
קוד האימות המאובטח כבר בענף הפריוויו, אבל המיגרציה לא הורצה, PINs קיימים עדיין לא מגובבים, ו־RLS על `employees` עדיין לא הופעל. יש גם חשבונות Store עם PIN ידוע 1111.

## קריטריוני קבלה (לשלב ההכנה — בלי הרצה)
- סקירת הקוד והמיגרציה הקיימים, פערים מול היעד (גיבוב PINs קיימים, RLS, ביטול קריאה גלויה ל־`pin_code`, ללא fallback ל־Rescue PIN).
- אם חסר SQL: קבצי up/down חדשים, לא מורצים, עם הערות ברורות.
- תוכנית הרצה: נקודת שחזור, הרצה מקומית קודם, סיבוב PIN לחשבונות 1111 (רן בוחר ערכים — לא לכתוב PINs בגיט/בלוג), בדיקות.
- בלי להריץ מיגרציה, בלי לגעת בענן, בלי לשנות PINs חיים.
- בדיקות קיימות/חדשות ל־RPC נשארות ירוקות על מה שאפשר בלי DB חי.

## קבצים
- `frontend_source/docs/PIN_SECURITY_QR_AND_ELEVATION.md`
- `frontend_source/supabase/migrations/20261129060000_pin_security_qr_and_elevation.sql`
- `frontend_source/supabase/migrations_down/20261129060000_pin_security_qr_and_elevation.down.sql`
- `frontend_source/supabase/tests/pin_security_qr_and_elevation.sql`
- `PinCodeModal`, `PINPad`, `frontend_source/src/lib/managerElevation.js`, `managerApproval.js`

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS PIN security. Use a NEW git worktree, not the live Studio checkout.

TASK: Prepare hashed PINs and employees RLS hardening. Do NOT apply any migration. Do NOT rotate live PINs. Do NOT write to cloud Supabase.

Already in preview (unapplied):
- Docs: frontend_source/docs/PIN_SECURITY_QR_AND_ELEVATION.md
- Migration: frontend_source/supabase/migrations/20261129060000_pin_security_qr_and_elevation.sql
  and the matching down file + frontend_source/supabase/tests/pin_security_qr_and_elevation.sql
- Client already calls verify_manager_pin_secure / verify_employee_pin_secure (no rescue PIN, no client-side pin_code query). Until the migration is applied those RPCs fail closed.

The existing unapplied migration does NOT hash existing PINs and does NOT enable RLS on employees. Remaining work (prepare only):
1) Read the docs, migration, down file, test SQL, PinCodeModal, PINPad, managerElevation, managerApproval.
2) Write a short gap analysis: what is already coded, what is still missing to (a) hash existing PINs, (b) enable RLS on employees so plaintext pin_code cannot be read, (c) remove any remaining public/plaintext PIN reads, (d) rotate the well-known Store PIN 1111 — Ran will choose the new PINs; never write PIN values into git, logs, or the report.
3) If more SQL is needed, add NEW unapplied migration + down files. Do not modify applied history. Do not apply anything.
4) Write a runbook: restore point commands (no secrets in the file), local-first apply, verify queries (no PIN values printed), rollback. Leave a clear "STOP — needs Ran's approval" at the apply step.
5) Add or extend tests that can run without applying the migration if possible.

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

When done, report gap analysis, any new SQL paths, runbook path, and the exact approval you need from Ran. Do not apply, do not push, do not print PINs.
```
