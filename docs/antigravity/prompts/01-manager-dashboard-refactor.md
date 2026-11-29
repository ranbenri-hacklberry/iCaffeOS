# 01 — רפקטור פריסת מסך הזמנות המנהל

**יעד:** Antigravity · **עדיפות:** P0 · **סיכון:** בינוני (UI גדול, בלי מיגרציה)

## למה
בדסקטופ כרטיסי המדדים והתרשימים גבוהים, ורשימת ההזמנות החיות יורדת מתחת לקפל. במובייל הפריסה בסדר וצריך לשמור עליה.

## קריטריוני קבלה
ראו גם `docs/antigravity/manager-dashboard-refactor.md`.
- מובייל 390/768 נשאר כמו היום.
- בדסקטופ 1280/1440 בגובה ~800–900 הרשימה החיה נראית מעל הקפל, עם גלילה פנימית.
- אותו מידע: מחזור, ניווט יום, השוואה, על הפס / הושלמו / SMS, שני תרשימים, לשוניות בהכנה/מוכנות/הושלמו.
- אין שינוי בלוגיקת נתונים. דוחות/הגדרות/כותרת/מאיה/נגן לא נשברים.
- בדיקות ירוקות. בלי push/deploy/מיגרציה.

## קבצים
- תוכנית מלאה + wireframe: `docs/antigravity/manager-dashboard-refactor.md`
- `frontend_source/src/pages/data-manager-interface/index.jsx`
- `frontend_source/src/components/manager/SalesDashboard.jsx`
- `frontend_source/src/components/manager/ManagerHeader.jsx`
- `frontend_source/src/components/UnifiedHeader.jsx`

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS. Use a NEW git worktree, not the live Studio checkout.

TASK: Refactor the desktop layout of the manager Orders cockpit so live orders are visible above the fold. Do not change data logic. Keep the mobile layout as it is.

Read first:
- docs/antigravity/HARD_RULES.md
- docs/antigravity/manager-dashboard-refactor.md (structure, problems, target layout, ASCII wireframes, breakpoints, step-by-step plan, acceptance criteria)
- frontend_source/src/pages/data-manager-interface/index.jsx
- frontend_source/src/components/manager/ManagerHeader.jsx
- frontend_source/src/components/UnifiedHeader.jsx
- frontend_source/src/components/manager/SalesDashboard.jsx (~1591 lines; return ~1394; renderOrderCard ~1058)
- GUIDELINES_FOR_AI.md

CURRENT: one vertical scroller — two h-44 KPI cards, two h-40 hourly charts, status pills, then the order list. On desktop the list starts below the fold.

TARGET:
- Below lg (or xl if 1024 is tight; pick one Tailwind breakpoint and document it): keep today's stack.
- lg+ : compact one-row KPI strip (daily revenue with day nav and week-ago comparison; on-the-line / completed / SMS counts); main pane with בהכנה / מוכנות / הושלמו + a scrollable order list visible above the fold; side column with the two existing recharts.
- On desktop, the Orders tab shell must fill the viewport (do not scroll KPIs away). Reports/Settings may keep page scroll.
- Do not change UnifiedHeader, MiniMusicPlayer, Maya, or visual language beyond density/placement.
- Do not change Dexie/Supabase queries, totals, comparison math, SMS, or status filters.
- Remove the debug console.log of currentUser in SalesDashboard. Do not log PII.
- Wrap new UI strings in tr() from @/lib/i18n/tr.
- Add focused tests if practical. Run `cd frontend_source && npm run test:run`.
- Before/after screenshots in the worktree preview (127.0.0.1, never port 4028) at 390, 768, 1280, 1440.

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

When done, report: branch, worktree path, files changed, breakpoint chosen, test results, screenshot paths. Do not push.
```
