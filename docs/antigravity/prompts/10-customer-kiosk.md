# 10 — השלמת קיוסק ההזמנה העצמית

**יעד:** Antigravity · **עדיפות:** P2 · **סיכון:** בינוני

## למה
הקיוסק ב־`/kiosk` כבר מוזג (משיכה, תפריט, תוספות, עגלה, תשלום בקופה). חסרים ליטוש, כיסוי בדיקות, והשלמות זהירות מול הקופה — בלי אופליין מלא ובלי מיגרציית ענן.

## קריטריוני קבלה
- הזרימה המתועדת ב־README עובדת: שפה he/en/ar, איפוס בחוסר פעילות, יציאת צוות בלחיצה ארוכה + PIN, הזמנה דרך `submit_order_v3` כלא משולמת, סימון «קיוסק» בשם.
- תרגומי פריטים נופלים חזרה לעברית כשחסר EN/AR.
- בדיקות `kioskOrder.test.js` וכל בדיקה חדשה ירוקות.
- אופליין: נשאר «להזמין בקופה», בלי תור הזמנות חדש אלא אם זה קטן, בטוח, ומכוסה בבדיקות.
- בלי מיגרציית ענן, בלי לשבור את הקופה.

## קבצים
- `frontend_source/docs/customer-kiosk/README.md`
- `frontend_source/src/pages/customer-kiosk/` (`index.jsx`, `kioskOrder.js`, `kioskI18n.js`, `useKioskMenu.js`, `__tests__/kioskOrder.test.js`)
- מיגרציות תרגום מקומיות (לא להחיל על הענן): `20261128140000_menu_translations_ar_en.sql`

## Prompt (English, paste into Antigravity)

```
You are working on the iCaffeOS customer self-service kiosk. Use a NEW git worktree, not the live Studio checkout.

TASK: Complete and harden the existing /kiosk flow. Do not invent a second order pipeline. Do not apply cloud migrations.

Read first: frontend_source/docs/customer-kiosk/README.md and everything under frontend_source/src/pages/customer-kiosk/ (kioskOrder.js, kioskI18n.js, useKioskMenu.js, tests).

Already implemented: attract (dine-in / take-away + language) -> menu -> item sheet with modifiers/qty -> cart -> pay-at-counter summary -> confirmation with auto reset. Languages he/en/ar reset each session. Idle timeouts as in the README. Staff exit: 2s long-press on business name -> PinCodeModal -> /mode-selection. Orders use submit_order_v3 like POS, unpaid, customer name tagged as kiosk / take-away. Offline currently asks the guest to order at the counter.

Work:
1) Walk the flow and fix real bugs (layout, RTL/LTR, modifier/price, order payload, idle reset, staff exit).
2) Menu translations: show name_en / name_ar / english_name when present, else Hebrew. Do not write to live menu rows in a way that would enqueue cloud sync.
3) Expand tests beyond kioskOrder.test.js where you change behaviour.
4) Do not add loyalty, discounts, or client-side stock decrement unless they are small, clearly safe, and tested. Prefer leaving those POS-only.
5) Run `cd frontend_source && npm run test:run`. Screenshots in a worktree preview (127.0.0.1, never 4028).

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

When done, report remaining gaps vs POS, files, tests, screenshots. Do not push, do not apply cloud SQL.
```
