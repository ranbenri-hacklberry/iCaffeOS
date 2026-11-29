# 13 — ערכת נושא כהה לכל המוצר

**יעד:** Antigravity · **עדיפות:** P2 · **סיכון:** בינוני (היקף UI)

## למה
יש כבר `ThemeContext` (`isDarkMode`, מחלקת `dark`, localStorage), וחלק מהמסכים מכבדים אותו. אין ערכה כהה אחידה לקופה, KDS, בית וקוקפיט. ברירת המחדל נשארת בהירה.

## קריטריוני קבלה
- מתג ערכה נגיש (פרופיל / הגדרות / כניסה) ועקבי. אפשר לקחת השראה מ־`ThemeToggle` בענף שעון הנוכחות, בלי למזג את כל הענף.
- מסכים מרכזיים קריאים בכהה: בית, קופה, עגלה, KDS, קוקפיט (הזמנות), התחברות. קיוסק לקוח יכול להישאר בהיר אלא אם הכהה נראה טוב ולא פוגע במשיכה.
- ברירת המחדל למי שאין לו העדפה: בהיר. העדפה שמורה נכבדת.
- בלי שינוי שפה ויזואלית בערכת הבהיר. צילומים בהיר/כהה. בדיקות ירוקות.

## קבצים
- `frontend_source/src/context/ThemeContext.jsx`
- שימושי `isDarkMode` / `useTheme` בקופה, עורכי תפריט, כותרות
- התייחסות: `/Users/rani/Projects/icaffeos-time-clock` · `frontend_source/src/components/timeClock/ThemeToggle.jsx` (לקריאה בלבד)
- `frontend_source/tailwind.config.js` (אם חסרים אסימוני dark)

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS dark theme. Use a NEW git worktree, not the live Studio checkout.

TASK: Complete a consistent dark theme for the main staff surfaces, without changing the default light look. Honour the existing ThemeContext.

Read:
- frontend_source/src/context/ThemeContext.jsx (isDarkMode, localStorage 'isDarkMode', `dark` class on documentElement)
- Existing useTheme / isDarkMode usage (POS cart already branches on isDarkMode; several editors do too)
- You may READ ThemeToggle.jsx in /Users/rani/Projects/icaffeos-time-clock (feature/time-clock-2026-11) as a reference; do not merge the whole time-clock branch in this task.
- tailwind.config.js and global CSS

Work:
1) Add or finish a clear theme toggle (profile/settings/login) that uses ThemeContext. Persist as today.
2) Cover home launcher, typographic POS, KDS, manager orders cockpit, and login so text contrast is readable in dark mode. Customer kiosk may stay light if dark would hurt the attract screen — document the choice.
3) Do not restyle the light theme. Do not invent a new brand colour system; use existing dark: branches and Tailwind darkMode if already configured.
4) Screenshots light vs dark at 390 and 1280 in a worktree preview (127.0.0.1, never 4028).
5) Run frontend tests. Wrap new strings in tr().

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

When done, report screens covered/not covered, files, screenshots, tests. Do not push.
```
