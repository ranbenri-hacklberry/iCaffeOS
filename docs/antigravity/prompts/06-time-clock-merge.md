# 06 — מיזוג שעון הנוכחות לתוך האפליקציה

**יעד:** Antigravity · **עדיפות:** P1 · **סיכון:** בינוני–גבוה

## למה
שעון נוכחות עם QR (כניסה/יציאה אוטומטית, אנימציית לאטה, התאמה לערכת נושא) כבר קיים בעץ עבודה נפרד, ועדיין לא בענף הפריוויו. רן רוצה אותו בתוך האפליקציה, לא ככלי חיצוני.

## קריטריוני קבלה
- המיזוג נעשה לענף חדש מעל `preview/2026-11-29` ב־worktree נפרד, בלי לדרוס שינויים לא קשורים.
- המיגרציה `20261129120000_time_clock_challenges.sql` מועתקת אך **לא מורצת**.
- מסכי QR / כניסה-יציאה נגישים מהאפליקציה (בית או קוקפיט), תואמים לשפה הוויזואלית, עם בדיקות קיימות שעברו אחרי המיזוג.
- בלי push, בלי ענן, בלי לגעת בפורט 4028.

## קבצים
- Worktree קיים: `/Users/rani/Projects/icaffeos-time-clock` · ענף `feature/time-clock-2026-11`
- קומיטים: `124d5d2b`, `a79a618c`
- `frontend_source/src/components/timeClock/*`, `frontend_source/src/lib/timeClock/*`, `frontend_source/src/pages/shift/ShiftPhonePage.jsx`
- `frontend_source/supabase/migrations/20261129120000_time_clock_challenges.sql` (+ down)
- בפריוויו כרגע: `frontend_source/src/services/timeClockService.js`, `useTimeClockSession.js`, מודאלי שעון במאיה — אין עדיין את מסך ה־QR החדש

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS time clock. Use a NEW git worktree from preview/2026-11-29, not the live Studio checkout and not the existing time-clock worktree as your working copy (you may READ that worktree).

TASK: Merge the existing time-clock feature into a new branch on top of preview/2026-11-29 so staff can clock in/out from inside the app (QR auto in/out). Do not apply its migration.

Source worktree (read / cherry-pick / merge from, do not trash it):
- /Users/rani/Projects/icaffeos-time-clock
- branch feature/time-clock-2026-11
- commits 124d5d2b (QR shift clock-in/out + daily latte-art) and a79a618c (one QR auto in/out, follow app light/dark theme)
- Key paths in that tree: frontend_source/src/components/timeClock/*, lib/timeClock/*, pages/shift/ShiftPhonePage.jsx, hooks/useBusinessHoursLogout.js, migration 20261129120000_time_clock_challenges.sql + down, tests under lib/timeClock/__tests__/
- preview/2026-11-29 already has an older timeClockService.js, useTimeClockSession.js, and Maya clock-in modals, but not the QR shift screens.

Plan:
1) Diff the time-clock branch against preview/2026-11-29. Resolve conflicts carefully (Routes.jsx, ThemeContext, tailwind, home/dashboard entry points).
2) Bring the feature onto your new branch. Keep the migration files unapplied. Document that apply needs Ran's approval + restore point.
3) Wire a clear in-app entry (home or manager cockpit) without breaking the home launcher work that may exist only as uncommitted files in the main checkout — start from the committed preview tip.
4) Keep following the app theme. Do not expose the service to the internet. Do not print secrets.
5) Run all frontend tests plus the time-clock unit tests. Fix breakages.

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

When done, report branch, worktree, merge conflicts, files, test results, and that the migration was not applied. Do not push.
```
