# 11 — השלמת תרגומי אנגלית וערבית

**יעד:** Antigravity · **עדיפות:** P2 · **סיכון:** בינוני (היקף גדול)

## למה
שכבת `tr()` ומילוני UI ל־EN/AR כבר קיימים (~3804 מפתחות). עדיין יש מחרוזות עבריות לא עטופות, ומילון ה־i18next הישן `locales/ar.json` ריק. המוצר והנחיתה אמורים להיות תלת-לשוניים.

## קריטריוני קבלה
- מסכים מרכזיים (קופה, KDS, בית, קוקפיט, קיוסק צוות, הגדרות, סושיאל) עוברים ל־en ול־ar בלי עברית חשופה ב־UI, מלבד תוכן תפריט שחסר לו תרגום פריט.
- עברית נשארת שפת המקור וזהות כשהשפה he.
- RTL לערבית, LTR לאנגלית, כולל `i18n-ltr.css`.
- מפתחות חדשים בשני `locales/ui/{en,ar}.json`. לא לרוקן מילונים קיימים.
- כלי `frontend_source/scripts/i18n/` ו־checker אם שימושיים. בדיקות ירוקות.
- לא לשנות תרגומי תפריט ב־DB הענן.

## קבצים
- `frontend_source/src/lib/i18n/tr.js`
- `frontend_source/src/locales/ui/en.json`, `ar.json`
- `frontend_source/src/locales/ar.json` (i18next ישן, כרגע `{}`)
- `frontend_source/src/styles/i18n-ltr.css`, `frontend_source/src/i18n.js`
- `frontend_source/scripts/i18n/`, `frontend_source/.agent/skills/i18n-localization/`

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS UI translations (Hebrew source, English and Arabic). Use a NEW git worktree, not the live Studio checkout.

TASK: Complete EN/AR coverage for remaining staff UI strings. Do not break Hebrew. Do not machine-translate into committed files without a pass for cafe-domain terms (keep existing dictionary style).

Read:
- frontend_source/src/lib/i18n/tr.js (Hebrew text is the key; tr() is identity in he; dicts in src/locales/ui/{en,ar}.json, ~3804 keys each)
- frontend_source/src/i18n.js and src/locales/{en,he,ar}.json — note ar.json for i18next is currently empty {}
- frontend_source/src/styles/i18n-ltr.css
- frontend_source/scripts/i18n/* and .agent/skills/i18n-localization

Plan:
1) Inventory remaining hardcoded Hebrew in user-visible UI (POS, KDS, home, manager cockpit, settings, social, kiosk staff chrome — kiosk guest strings live in kioskI18n.js and should stay complete too).
2) Wrap with tr() / trJsx() without splitting sentences. Add keys to both ui/en.json and ui/ar.json.
3) Verify LTR English and RTL Arabic layouts (arrows, padding, mirrored CSS). Fallback to Hebrew when a key is missing.
4) Do not overwrite or shrink existing dictionaries. Do not change product design. Do not write menu content to cloud DB.
5) Run tests. Spot-check screenshots in he/en/ar at least on home, POS, and KDS if you can run a worktree preview.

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

When done, report remaining unwrapped areas, key counts, files, tests, screenshots. Do not push.
```
