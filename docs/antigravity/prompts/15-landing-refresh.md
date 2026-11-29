# 15 — רענון דף הנחיתה icaffeos.com

**יעד:** Antigravity (ריפו נפרד) · **עדיפות:** P2 · **סיכון:** בינוני; אסור לפרוס בלי אישור

## למה
דף הנחיתה הציבורי מתעדכן בריפו נפרד. יש כבר גלריה חדשה, מסגרות מכשירים, סושיאל, השוואת ענן/מקומי. אסור לפרוס ל־icaffeos.com או לשנות DNS עד שרן רואה צילומים ומאשר במפורש.

## קריטריוני קבלה
- עבודה רק ב־`/Users/rani/Projects/icaffeos-landing` (או עותק/ענף מקומי שלו), לא בתוך ריפו האפליקציה.
- תצוגה מקומית רק על `127.0.0.1:4177` (לא 3001, לא 4028, לא 0.0.0.0).
- תלת-לשון אם חסר (he/en/ar). אין כניסה ישירה למערכת מהדף. אין מחירון אם רן ביקש להוריד מחירים מהדף (בדוק README).
- אין אזכור ל־ResortOS, Mialis, Resorty או אירוח.
- צילומי desktop + mobile לפני בקשת פריסה. **אין deploy, אין שינוי DNS, אין רכישה.**

## קבצים
- ריפו: `/Users/rani/Projects/icaffeos-landing` · README שם מחייב
- `index.html`, `styles.css`, `en/`, `ar/`, `images/`, `serve.sh`
- אסור לגעת ב־`dns-backup-*.json` כדי «לתקן» DNS

## Prompt (English, paste into Antigravity)

```
You are working on the public iCaffeOS landing page. This is a SEPARATE repo: /Users/rani/Projects/icaffeos-landing (branch landing-new-screens-2026-11-29). Do not modify the app repo except perhaps a short note in docs/antigravity if you need to cross-link screenshots.

TASK: Continue the landing refresh (accurate device frames, current product screens, trilingual copy as needed). Do NOT deploy. Do NOT change DNS. Do NOT buy anything. Do NOT point icaffeos.com at a new project.

Read the landing README first — it is authoritative:
- Local serve only: 127.0.0.1:4177 (./serve.sh or python3 -m http.server 4177 --bind 127.0.0.1). Never 0.0.0.0, never ports 3001 or 4028.
- No production deploy to icaffeos.com / www until Ran explicitly approves after new screenshots.
- www.icaffeos.com currently serves the app itself; switching the domain would replace the app — never do that in this task.
- No pricing on the page unless the README / latest copy says otherwise (pricing was removed by request).
- No direct public login into the production system. Demo access is by arrangement, not a live login button to prod.
- Never mention ResortOS, Mialis, Resorty, or hospitality. Showcased work is iCaffeOS (and not those products).
- Guest names on KDS shots stay blurred. Do not use real sales-report screenshots.

Work:
1) Inspect current he/en/ar pages and gallery. Fix layout bugs, unrealistic frames, or outdated screens if new approved app shots exist locally (do not invent numbers).
2) Keep Open Graph / favicon work already done. Do not recommit checkered transparent icons as the app mark if a solid icon exists.
3) Take desktop (1440) and mobile (390) full-page and above-the-fold screenshots from 127.0.0.1:4177. Put them in shots/ (often gitignored — say where they are).
4) Stop before any Vercel/Cloudflare/DNS change. Write a short "what would be deployed" note for Ran, and do not execute it.

HARD RULES (also apply here, adapted to this repo):
- New local branch; no push; no deploy; no DNS edits.
- Never bind 0.0.0.0; never touch ports 3001/4028 or PIDs 15637/21157/749.
- Never put secrets in git or logs.
- Do not start the iCaffeOS Vite dev server.

When done, report branch, files, screenshot paths, and a deploy request draft (not executed). Do not push or deploy.
```
