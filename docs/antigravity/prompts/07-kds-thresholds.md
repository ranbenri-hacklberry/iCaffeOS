# 07 — ספי זמן ב־KDS

**יעד:** Antigravity · **עדיפות:** P1 · **סיכון:** בינוני

## למה
ספי «מתעכב» / «מאחר» לא אחידים בין מסמכים לקוד, ולא ניתנים להגדרה לכל עסק. במובייל כרגע 5/10 דקות, בעוד הערה באותו קובץ עדיין מזכירה 15/30.

## קריטריוני קבלה
- אותו סף אזהרה/קריטי ב־KDS דסקטופ ובסקירת המובייל.
- ברירות מחדל לפי המוקאפ המעודכן: אזהרה 5 דקות, קריטי 10 דקות — אלא אם רן יבחר אחרת בדוח.
- אפשר להגדיר לעסק (העדפה: הגדרת עסק קיימת או מקומית; מיגרציה רק כקובץ לא מורץ אם חובה).
- צבעים/מחלקות `.aging-late` וכו' נשארים בשפת העיצוב הקיימת.
- בדיקות ב־`kdsMobileOverview.test.js` (ואם צריך בדסקטופ) מעודכנות. בלי שינוי פריסת כרטיסים מעבר לסף.

## קבצים
- `frontend_source/src/pages/kds/lib/kdsMobileOverview.js` (`KDS_WAIT_WARN_MINUTES = 5`, `CRITICAL = 10`; ההערה הישנה על 15/30)
- `frontend_source/src/pages/kds/lib/kdsMobileOverview.test.js`
- `frontend_source/src/pages/kds/index.jsx` (מחלקות aging)
- `frontend_source/src/pages/kds/hooks/kdsProcessingHelpers.js`
- `frontend_source/src/pages/kds/components/KdsMobileManagerOverview.jsx`

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS KDS wait-time thresholds. Use a NEW git worktree, not the live Studio checkout.

TASK: Make KDS late/warning thresholds consistent across desktop and mobile, with defaults of 5 minutes (warn / "מתעכב") and 10 minutes (critical / "מאחר"), and allow per-business configuration if it can be done safely. Do not restyle the tickets.

Read:
- frontend_source/src/pages/kds/lib/kdsMobileOverview.js
  (exports KDS_WAIT_WARN_MINUTES=5, KDS_WAIT_CRITICAL_MINUTES=10, but the file comment still mentions 15/30)
- kdsMobileOverview.test.js (already has wait-time colour tests)
- frontend_source/src/pages/kds/index.jsx aging CSS (.aging-late and old aliases)
- kdsProcessingHelpers.js (stale-order age is a different concept — 2/7 days; do not confuse it with ticket wait colour)
- KdsMobileManagerOverview.jsx and desktop ticket aging in index.jsx / related components

Plan:
1) Find every place ticket age is classified (warn/critical/late) on desktop and mobile. List mismatches.
2) Use one shared helper and the 5/10 default unless you find a documented reason not to. Fix stale comments.
3) If per-business thresholds are straightforward (existing settings row, local storage keyed by business, or similar), add a small manager setting. If a DB column is required, write an unapplied migration + down file and do not apply it — defaults must work without the migration.
4) Update tests. Do not change ticket layout, columns, or typography except colour class by age.
5) Run `cd frontend_source && npm run test:run`.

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

When done, report the unified thresholds, files, whether a migration was only prepared, tests. Do not push.
```
