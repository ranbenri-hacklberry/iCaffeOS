# 03 — העברת תוספות מפריטים מוסתרים לפריטים שנשארים

**יעד:** Antigravity · **עדיפות:** P1 · **סיכון:** בינוני–גבוה (נתוני תפריט)

## למה
חלק ממשתני האספרסו וחלב השקדים מיוצגים כפריטי תפריט כפולים שמוסתרים מהקופה (`is_visible_pos = false`), במקום כתוספות על הפריט שנשאר. זה מבלבל את הקופה, הקיוסק וה־KDS.

דוגמאות שרן ציין (מזהים מקומיים — לאמת בקריאה בלבד, לא להניח):
- אספרסו / פריט 9070: קצר/ארוך, יחיד/כפול, כפול בתוספת ₪2.
- חלב שקדים כתוספת על הפריטים שנשארים 9074 ו־9073.

## קריטריוני קבלה
- קודם דוח קריאה בלבד: פריטים מוסתרים, תוספות קיימות, ומה יועבר. בלי כתיבה עד שהמיפוי ברור.
- בקופה, על הפריטים שנשארים, מופיעות התוספות (קצר/ארוך, יחיד/כפול +₪2, חלב שקדים במחיר הקיים אם יש).
- פריטי הכפילות נשארים מוסתרים (או מבוטלים רק אחרי אישור; לא למחוק בלי אישור).
- KDS מציג את שמות התוספות, בלי כרטיסים כפולים.
- בלי כתיבה ל־Supabase הענן. בלי הרצת מיגרציה. אם חסר שדה — רק קבצי SQL לא מורצים.
- בדיקות למיפוי/מחיר תוספת אם אפשר. לא להדפיס נתוני לקוח.

## קבצים
- `frontend_source/src/pages/menu-ordering-interface/hooks/useMenuItems.js`
- `frontend_source/src/pages/menu-ordering-interface/components/ModifierModal.jsx`
- `frontend_source/src/components/manager/ModifierGroup.jsx`, `MenuOptionsEditor.tsx`
- `frontend_source/src/pages/mobile-menu-editor/`, `frontend_source/src/pages/ipad-menu-editor/`
- `frontend_source/src/utils/kdsUtils.js`
- תיעוד modifiers ב־`frontend_source/docs/customer-kiosk/README.md`

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS menu modifiers. Use a NEW git worktree, not the live Studio checkout.

TASK: Move modifiers that are currently modelled as hidden duplicate menu items onto the kept visible items, starting with the espresso / milk examples below. Inspect first, change second. Do not write to cloud Supabase. Do not apply migrations.

Reported examples (VERIFY with a read-only query on local scarlet-zodiac; IDs may differ):
- Item 9070 (espresso): should expose modifiers short/long and single/double, with double costing +ILS 2, instead of hidden duplicate items.
- Almond milk should be a modifier on kept items 9074 and 9073, not a hidden duplicate item.

Read:
- docs/antigravity/HARD_RULES.md
- frontend_source/src/pages/menu-ordering-interface/hooks/useMenuItems.js (already hides is_visible_pos=false)
- ModifierModal.jsx, ModifierGroup.jsx, MenuOptionsEditor.tsx
- mobile-menu-editor and ipad-menu-editor
- frontend_source/docs/customer-kiosk/README.md (modifier name_en/name_ar in modifiers JSONB)
- kdsUtils.js modifier colour helpers

Plan:
1) Read-only inventory of the relevant local menu items, their is_visible_pos flags, prices, and existing modifiers JSON. Produce a mapping table in your report. Do not print secrets. Do not write.
2) If the data model already supports these modifiers, add/move them on the kept items in the LOCAL database only after the mapping is clear. Prefer additive changes. Do not delete hidden items without an explicit note; leaving them hidden is safer.
3) Make sure POS, kiosk, and KDS show the modifiers on the kept item, including the +ILS 2 for a double shot.
4) Do not apply schema migrations. If a column/RPC is genuinely missing, write unapplied SQL + down file and stop for approval.
5) Tests for modifier selection / price calculation if you change code. Run frontend tests.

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

When done, report the verified IDs (not assumed), mapping, files/data changed (local only), tests, and anything that needs Ran's approval. Do not push. Do not touch cloud.
```
