# 12 — שיפור איכות העוזרת מאיה

**יעד:** Antigravity · **עדיפות:** P2 · **סיכון:** בינוני

## למה
מאיה כבר משולבת בקוקפיט ובשער הכניסה. רן שאל אם היא כבר יודעת לענות טוב, וביקש אותה גם במסך המנהלים בנייד. צריך דיוק תפעולי (בלי להמציא מחירים, מלאי או הבטחות) וכיסוי לשאלות אמיתיות של בית קפה.

## קריטריוני קבלה
- מאיה זמינה במסכי מנהל גם בנייד (אם עדיין חסר בענף הנקי — לא להסתמך רק על שינויים לא־commit ב־checkout הראשי).
- תשובות על מחיר, מלאי, הזמנות פתוחות וסטטוס משמרת מתבססות על כלים/נתונים אמיתיים, או נכשלות במפורש — בלי המצאות.
- סט בדיקות או הערכת רגרסיה (לפחות מקרי קצה: «מה המחיר של…», «כמה הזמנות פתוחות», «מי במשמרת», שאלה מחוץ לתחום).
- בלי הדפסת מפתחות/סודות. בלי שינוי ספקי AI בלי תיעוד.

## קבצים
- `frontend_source/src/components/maya/MayaOverlay.tsx`, `MayaGateway.tsx`, `MayaGatewayComplete.tsx`
- `frontend_source/src/pages/maya/index.jsx`
- `frontend_source/src/services/aiService.js`, `frontend_source/src/services/mcpClient.js`
- `frontend_source/src/test/auto/Maya.test.jsx`
- מסמכי MAYA_*.md בשורש הריפו (חלקם ישנים — לקרוא בזהירות מול הקוד)

## Prompt (English, paste into Antigravity)

```
You are working on Maya, the in-app cafe assistant for iCaffeOS. Use a NEW git worktree, not the live Studio checkout.

TASK: Improve Maya's answer quality for real cafe/manager questions, and make sure managers can open her from the manager cockpit on mobile as well as desktop. She must not invent prices, stock, hours, or promises.

Read:
- frontend_source/src/components/maya/MayaOverlay.tsx, MayaGateway.tsx, MayaGatewayComplete.tsx
- frontend_source/src/pages/maya/index.jsx
- frontend_source/src/services/aiService.js, mcpClient.js, and any tools Maya already has
- frontend_source/src/test/auto/Maya.test.jsx
- MAYA_*.md at the repo root (some are historical; trust the code if they disagree)
- How the cockpit opens Maya (data-manager-interface and ManagerHeader dispatch 'maya:open')

Work:
1) Map what tools/context Maya actually has (orders, menu, clock, settings). List gaps.
2) Tighten system instructions and tool use so unknown facts are admitted, not invented. Prefer live local data over guesses.
3) Ensure a reliable manager entry point on mobile and desktop without breaking POS.
4) Add evaluation tests or a fixture script for a small set of questions (price lookup, open orders, who is clocked in, out-of-scope). Do not log secrets or customer PII.
5) Run frontend tests. Do not change API keys or commit .env.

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

When done, report quality gaps still open, files, tests / sample Q&A (no secrets), and any model/key needs for Ran. Do not push.
```
