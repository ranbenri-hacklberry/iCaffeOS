# 02 — קופה במובייל: כותרת «הזמנה» כפולה וכפתורי כמות

**יעד:** אפשר להשאיר כאן אם יש קיבולת; אחרת Antigravity · **עדיפות:** P0/P1 · **סיכון:** נמוך–בינוני

## למה
בקופה הטיפוגרפית בטלפון, כשגיליון העגלה פתוח, הכותרת «ההזמנה» מופיעה פעמיים, ואין כפתורי +/– לשינוי כמות אחרי שהפריט בעגלה.

## קריטריוני קבלה
- בגיליון הפתוח יש כותרת הזמנה אחת בלבד.
- לכל פריט בעגלה (מובייל) יש כפתורי + ו־– שמשנים כמות, מעדכנים סכום, ומסירים את הפריט כשהכמות יורדת ל־0 (או מאשרים מחיקה, לפי ההתנהגות הקיימת בקופה בדסקטופ אם יש).
- המסך הרחב/דסקטופ של העגלה לא נשבר.
- `SmartCart.jsx` מסומן כקובץ נעול בראשו. עדיף לא לערוך אותו: להסתיר את הכותרת הכפולה מהגיליון (`PosMobileCartSheet`) ולהוסיף +/- בלי לפרוץ את הנעילה. אם חייבים לגעת ב־SmartCart — לעצור ולציין שדרוש אישור רן.
- בדיקות ירוקות; צילומי מובייל לפני/אחרי. בלי מיגרציה.

## קבצים
- `frontend_source/src/pages/menu-ordering-interface/components/PosMobileCartSheet.jsx` (כותרת «ההזמנה» כשהגיליון פתוח, עוטף SmartCart)
- `frontend_source/src/pages/menu-ordering-interface/components/SmartCart.jsx` (h2 «ההזמנה» סביב שורה 377; CartItem מציג כמות בלי +/-; קובץ נעול)
- `frontend_source/src/pages/menu-ordering-interface/components/ProductDetailModal.jsx` (כבר יש +/- בעת הוספה)
- `frontend_source/src/pages/menu-ordering-interface/index.jsx` ו־hooks של העגלה

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS typographic mobile POS. Use a NEW git worktree, not the live Studio checkout.

TASK: On the phone POS cart sheet:
1) Remove the duplicate order header so the order title appears once when the sheet is open.
2) Add working +/- quantity controls on each cart line in the mobile cart.

Read:
- docs/antigravity/HARD_RULES.md
- frontend_source/src/pages/menu-ordering-interface/components/PosMobileCartSheet.jsx
  (open state already has a title for the order around the handle; it then renders SmartCart)
- frontend_source/src/pages/menu-ordering-interface/components/SmartCart.jsx
  IMPORTANT: the file header marks it LOCKED — do not edit without Ran's approval.
  It already renders an h2 order title (~line 377) and CartItem shows quantity as a prefix when quantity > 1, with Plus/Minus imported but not used on the line.
- ProductDetailModal.jsx already has +/- when adding an item. Match that typographic language if you add controls in the sheet.
- Find the existing cart quantity updater used on desktop/other views and reuse it. Do not invent a second cart state.

Approach: prefer fixing this in PosMobileCartSheet (hide SmartCart's heading when embedded, add +/- in the sheet or via a non-locked wrapper) so you do not edit the locked SmartCart.jsx. If a SmartCart edit is unavoidable, STOP and report that you need Ran's approval.

Acceptance:
- Open mobile cart sheet: a single header.
- +/- changes quantity, totals update, quantity 0 follows existing remove behaviour.
- Desktop / non-sheet cart unchanged unless a shared fix is clearly safe.
- New strings in tr(). Tests green. Screenshots at a phone width. No migration.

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

When done, report branch, worktree, files changed, whether SmartCart was touched (should be no), tests, screenshots. Do not push.
```
