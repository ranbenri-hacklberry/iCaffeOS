# רפקטור למסך הזמנות המנהל (קוקפיט) — תוכנית מפורטת

**עדיפות:** גבוהה (P0). מתאים ל־Antigravity / Gemini.  
**ענף בסיס:** `preview/2026-11-29` ב־`/Users/rani/Projects/icaffeos`.  
**מסלול המסך:** `/data-manager-interface?tab=orders` (ברירת המחדל).  
**סטטוס הקוד:** לוגיקת הנתונים עובדת; הפריסה בדסקטופ בזבזנית. אין לשנות את לוגיקת החישוב, רק את ה־layout.  
**אין לשנות קוד במסמך הזה** — זה תכנון בלבד. היישום ייעשה בענף עבודה נפרד, לפי הכללים ב־`HARD_RULES.md`.

## למה

רן אמר שהמסך בסדר במובייל, אבל בדסקטופ הוא לא יעיל: כרטיסים גדולים, הרבה שטח מבוזבז, ורשימת ההזמנות החיות מוסתרת מתחת לקפל. מנהל שמסתכל על מסך רחב צריך לראות הזמנות חיות מעל הקפל, עם מדדים ותרשימים בהישג יד — בלי לגלול.

צילום הייחוס (דסקטופ, 29.11.2026): מסך הקוקפיט עם כותרת הזמנות/דוחות/הגדרות, נגן מוזיקה קטן, מאיה, כרטיס מחזור יומי, כרטיס הזמנות/SMS, תרשימי מכירות לפי שעה וזמני הכנה, לשוניות בהכנה/מוכנות/הושלמו, ואז רשימת ההזמנות.

## מבנה נוכחי

### שלד הדף

| קובץ | תפקיד |
|---|---|
| `frontend_source/src/pages/data-manager-interface/index.jsx` | מעטפת הקוקפיט. `h-screen flex flex-col`. תוכן ב־`<main className="flex-1 overflow-y-auto">`. הלשונית `orders` מרנדרת `<SalesDashboard />`. גם דוחות (`WeeklyReport`) והגדרות (`EmployeeManager`). `MayaOverlay forceEnabled`. במובייל (`innerWidth <= 768`) כפתור מאיה נוסף מתחת לכותרת. |
| `frontend_source/src/components/manager/ManagerHeader.jsx` | לשוניות `הזמנות` / `דוחות` / `הגדרות`, כפתור מאיה, סנכרון מהענן, התנתקות. עוטף `UnifiedHeader`. |
| `frontend_source/src/components/UnifiedHeader.jsx` | כותרת משותפת. ב־`lg` ומעלה מציג גם את `MiniMusicPlayer` במרכז. |
| `frontend_source/src/components/music/MiniMusicPlayer.jsx` | נגן מזערי בכותרת. |
| `frontend_source/src/components/maya/MayaOverlay.tsx` | צ'אט מאיה מעל המסך. |
| `frontend_source/src/components/manager/SalesDashboard.jsx` | **כל** תוכן לשונית ההזמנות — כ־1591 שורות, לוגיקה + UI בקובץ אחד. אין קובץ בדיקות ייעודי. |
| `frontend_source/src/Routes.jsx` | הנתיב `/data-manager-interface`. |

`SalesDashboard` מושך נתונים מ־Dexie (`liveQuery` / `db`) ומ־Supabase, מחזיק מצב תאריך/תקופה, מטמון SMS, סינון סטטוס, ומחשב מחזור, השוואה ליום מקביל, מדדי הזמנות, ומערכי התרשימים. **את הלוגיקה הזו אין לשבור ולא חובה לפצל בשלב הראשון**, אלא אם הפיצול נדרש לפריסה החדשה ונשמר בהתנהגות זהה.

### פריסת `SalesDashboard` היום (אחרי `return`, בערך שורה 1394)

השורש הוא עמודה אחת גוללת, עם `space-y-4 pb-20 p-4`:

1. **רשת כרטיסים** — `grid grid-cols-1 md:grid-cols-2 gap-4`
   - כרטיס מחזור יומי: `h-44`, גרדיאנט כתום, ניווט יום קודם/הבא, סכום ב־`text-3xl sm:text-4xl`, השוואה לשבוע שעבר.
   - כרטיס נתוני הזמנות ומסרונים: `h-44`, שלושה מספרים גדולים (`על הפס` / `הושלמו` / `נשלחו SMS`).
2. **רשת תרשימים** — שוב `grid grid-cols-1 md:grid-cols-2`, כל תרשים `h-40`
   - מכירות לפי שעות (`graphData`, `BarChart` / recharts).
   - זמני הכנה ממוצעים לפי שעות (`hourlyMetrics`).
3. **כדורי סטטוס** — `בהכנה` / `מוכנות` / `הושלמו`, רוחב מלא עד `max-w-lg`.
4. **רשימת הזמנות** — `space-y-3`, כל הזמנה מ־`renderOrderCard` (כרטיס לבן, נפתח בלחיצה, טלפון/SMS, פריטים, זמן הכנה).

ב־`md` (768px) הכרטיסים והתרשימים עומדים בשתי עמודות, אבל עדיין **מעל** הרשימה, בזרימה אנכית אחת. ה־`<main>` של המעטפת הוא זה שגולל — לכן בדסקטופ כל הבלוקים הגבוהים דוחפים את ההזמנות מתחת לקפל.

נקודות שבירה קיימות ולא אחידות:

- מעטפת הקוקפיט: `window.innerWidth <= 768` לכפתור מאיה במובייל.
- `UnifiedHeader`: נגן המוזיקה ב־`lg` (1024px).
- `SalesDashboard`: `md:` (768) לשתי עמודות של כרטיסים/תרשימים. אין פריסת `lg`/`xl` לרשימה לצד המדדים.
- KDS מובייל משתמש גם הוא ב־768 (`KDS_MOBILE_BREAKPOINT_PX`).

### בעיות בדסקטופ

- כרטיסי KPI בגובה קבוע `h-44` + תרשימים `h-40` + ריווח תופסים כמעט את כל הגובה מעל הקפל במסך מחשב נייד טיפוסי (~800–900px אחרי הכותרת).
- רשימת ההזמנות החיות — הדבר שמנהל צריך לראות בזמן אמת — מתחילה מתחת לקפל.
- אין גלילה פנימית לרשימה: גלילת הדף מזיזה גם את המדדים והתרשימים.
- ברוחב גדול נשאר שטח מת משני הצדדים, בעוד הרשימה לא מנצלת את הגובה.
- `console.log` של `currentUser` בתחילת `SalesDashboard` (דיבאג) — להסיר בזהירות, בלי להדפיס נתוני משתמש.

במובייל העמודה האנכית הגיונית, ואין לשנות אותה.

## פריסת יעד בדסקטופ

מובייל (`< 768px`, וגם טאבלט אנכי עד `lg` אם נראה טוב): **נשאר כמו היום**.

דסקטופ (`lg` ומעלה, 1024px+; אם צפוף ב־1024 אפשר להתחיל ב־`xl` 1280 — לבחור אחת ולתעד): המעטפת תופסת את גובה החלון, המדדים דחוסים בשורה, רשימת ההזמנות נראית מעל הקפל וגוללת בתוך החלונית שלה, התרשימים בעמודת צד.

### Wireframe — מצב נוכחי בדסקטופ

```
+------------------------------------------------------------------+
| קוקפיט מנהלים   [הזמנות] [דוחות] [הגדרות]    [נגן]  מאיה  סנכרן |
+----------------------------------+-------------------------------+
|  מחזור המכירות של היום (h-44)    |  נתוני הזמנות ומסרונים (h-44) |
|  <<  ₪••••  >>                   |  על הפס | הושלמו | נשלחו SMS |
+----------------------------------+-------------------------------+
|  מכירות לפי שעות (h-40)          |  זמני הכנה ממוצעים (h-40)     |
+------------------------------------------------------------------+
|                 [ בהכנה ]  [ מוכנות ]  [ הושלמו ]                |
+------------------------------------------------------------------+
|  ▼ רשימת הזמנות — מתחילה מתחת לקפל, נגללת עם כל הדף            |
|  ...                                                             |
+------------------------------------------------------------------+
```

### Wireframe — יעד בדסקטופ (שתי עמודות; אפשר שלוש אם המדדים בשורה עליונה)

```
+------------------------------------------------------------------+
| קוקפיט מנהלים   [הזמנות] [דוחות] [הגדרות]    [נגן]  מאיה  סנכרן |
+------------------------------------------------------------------+
| KPI strip דחוס (שורה אחת, בלי h-44):                             |
|  << יום >>  ₪מחזור  (+/-%)   |  על הפס  |  הושלמו  |  SMS       |
+----------------------------------------+-------------------------+
| [בהכנה] [מוכנות] [הושלמו]              |  מכירות לפי שעות        |
|                                        |  (תרשים קומפקטי)        |
| רשימת הזמנות חיה                       |                         |
| (גלילה פנימית, תמיד מעל הקפל)          |  זמני הכנה ממוצעים      |
| כרטיס הזמנה קומפקטי יותר ברוחב         |                         |
|                                        |                         |
+----------------------------------------+-------------------------+
```

המלצה: יחס בערך `2fr / 1fr` או `minmax(0,1fr)` לרשימה מול `20rem–28rem` לתרשימים. פס ה־KPI לכל רוחב הרשת, מעל שתי העמודות, גובה טבעי (בערך 72–96px) ולא `h-44`.

אל תצמצם מידע: המחזור, ההשוואה ליום מקביל, ניווט הימים, שלושת המדדים, שני התרשימים, הלשוניות והכרטיסים — כולם נשארים. רק הצפיפות והמיקום משתנים בדסקטופ.

## רכיבים משותפים ונקודות שבירה

- לא חובה לחלק את `SalesDashboard` לקבצים בשלב הראשון. אם מפצלים, לשמור על קבצים ממוקדים למשל:
  - `SalesDashboard.jsx` — state, data, composition
  - `SalesKpiStrip.jsx` — מדדים + ניווט יום (וריאנט קומפקטי לדסקטופ, וריאנט הכרטיסים הנוכחי למובייל)
  - `SalesHourlyCharts.jsx` — שני התרשימים
  - `SalesOrderList.jsx` / `SalesOrderCard.jsx` — הלשוניות + `renderOrderCard`
- מעטפת: ב־`lg+`, `<main>` צריך להיות `flex-1 min-h-0 overflow-hidden` כאשר `activeTab === 'orders'`, כדי שהגלילה תעבור לחלונית הרשימה ולא לכל הדף. ללשוניות דוחות/הגדרות אפשר להשאיר `overflow-y-auto` כמו היום.
- נקודת שבירה מומלצת לפריסת הדסקטופ: `lg` (1024). אם 1024 צפוף מדי, `xl` (1280). לא להמציא breakpoint חדש אם אפשר להשתמש ב־Tailwind.
- מובייל נשאר `innerWidth <= 768` / `max-lg` לפי מה שמתאים, בלי לשבור את כפתור מאיה הקיים.
- לא לשנות את `UnifiedHeader`, הנגן, או התנהגות מאיה, אלא אם הפריסה החדשה דורשת תיקון גובה קטן במעטפת.
- עיצוב: לשמור על השפה הקיימת (כרטיסים לבנים, כתום למחזור, ענבר/ירוק/אפור ללשוניות, Heebo, פינות מעוגלות). אין "מתיחת פנים" חדשה.
- תרגום: כל מחרוזת חדשה ב־`tr()`.
- נגישות: ניווט הימים והלשוניות חייבים להישאר שמישים במקלדת; לא לשבור `aria-label` קיימים.
- RTL: `dir={uiDir()}` נשאר.

## תוכנית שלבים

1. **עץ עבודה נפרד** לפי `HARD_RULES.md`. לא לגעת ב־checkout של הפריוויו.
2. **למדוד את המצב הקיים** בצילומי 390, 768, 1280 ו־1440/1512 (רק localhost ב־worktree, לא פורט 4028). לתעד מה מתחת לקפל ב־1280×800 ו־1440×900.
3. **מעטפת:** ב־`data-manager-interface/index.jsx`, בלשונית הזמנות בדסקטופ, למנוע גלילת `<main>` ולהעביר את מילוי הגובה ל־`SalesDashboard`.
4. **פריסת דסקטופ בתוך `SalesDashboard`:** פס KPI קומפקטי + עמודה ראשית לרשימה + עמודת תרשימים. המובייל ממשיך לרנדר את העץ הנוכחי (כרטיסים `h-44` + תרשימים מעל הרשימה). אפשר `lg:hidden` / `hidden lg:flex` במקום לשכפל לוגיקה.
5. **רשימה:** גלילה פנימית (`min-h-0 flex-1 overflow-y-auto`). כרטיס הזמנה יכול להיות מעט דחוס יותר ברוחב הדסקטופ, בלי להוריד שדות.
6. **לא לשנות** חישובי מחזור, השוואה, סינון שעה מהתרשים, SMS, סטטוסים, או Dexie/Supabase.
7. **להסיר** את `console.log` הדיבאג של המשתמש בתחילת הקומפוננטה. לא להוסיף לוגים עם נתוני לקוח/טלפון.
8. **בדיקות:** אין היום `SalesDashboard` test. להוסיף בדיקות קלות (Vitest + Testing Library אם כבר בשימוש בפרויקט) לפחות עבור: סינון בהכנה/מוכנות/הושלמו, ונוכחות אזור הרשימה / פס המדדים. לא לשבור בדיקות קיימות. להריץ `cd frontend_source && npm run test:run`.
9. **צילומים אחרי השינוי** באותם רוחבים, כולל מובייל שצריך להיראות כמו לפני. לצרף לדוח.
10. **לא לבצע push, deploy, או build ב־checkout הראשי.**

## קריטריוני קבלה

- במובייל (390 ו־768) הפריסה וההתנהגות נשארות כמו היום, כולל כרטיסי המחזור והמדדים הגדולים מעל התרשימים והרשימה.
- בדסקטופ (1280 ו־1440, גובה ~800–900) רשימת ההזמנות החיות נראית מעל הקפל בלי גלילת הדף. יש הזמנות מדומות/קיימות בלשונית בהכנה כדי להוכיח זאת.
- פס המדדים בדסקטופ מציג את אותו מידע: מחזור היום, ניווט יום, השוואה לשבוע שעבר, על הפס, הושלמו, נשלחו SMS.
- שני התרשימים נשארים גלויים בדסקטופ (עמודת צד) ובמובייל (מעל הרשימה).
- לשוניות בהכנה/מוכנות/הושלמו עובדות, מונות נכון, ומשנות את הרשימה.
- פתיחת כרטיס הזמנה, SMS, וניווט תאריכים עובדים כמו קודם.
- לשוניות דוחות והגדרות לא נשברו.
- כותרת, נגן, מאיה וסנכרון נשארים.
- אין שינוי בלוגיקת נתונים, אין מיגרציה, אין סודות בלוגים, אין push/deploy.
- הבדיקות רצות בירוק.
- העבודה בענף וב־worktree נפרדים.

## Prompt מוכן ל־Antigravity (אנגלית)

העתק את כל הבלוק הבא לסוכן. הוא כולל את כללי הברזל.

```
You are working on iCaffeOS, a cafe POS/KDS/admin app. Repo checkout to use: a NEW git worktree (see hard rules), not the live Studio checkout.

TASK: Refactor the desktop layout of the manager Orders cockpit so live orders are visible above the fold. Do not change data logic. Keep the mobile layout as it is.

Read first:
- /Users/rani/Projects/icaffeos/docs/antigravity/HARD_RULES.md
- /Users/rani/Projects/icaffeos/docs/antigravity/manager-dashboard-refactor.md
  (this plan, including ASCII wireframes, file list, breakpoints, and acceptance criteria)
- frontend_source/src/pages/data-manager-interface/index.jsx
- frontend_source/src/components/manager/ManagerHeader.jsx
- frontend_source/src/components/UnifiedHeader.jsx
- frontend_source/src/components/manager/SalesDashboard.jsx  (~1591 lines; the return starts around line 1394; renderOrderCard around 1058)
- GUIDELINES_FOR_AI.md

CURRENT PROBLEM:
The Orders tab is a single vertical scroller: two tall h-44 KPI cards, two h-40 hourly charts, then status pills, then the order list. On a desktop laptop the live order list starts below the fold. On mobile this stack is fine and must stay.

TARGET:
- < lg (or < xl if 1024 is tight — pick one Tailwind breakpoint and document it): keep today's stacked layout.
- lg+ desktop: compact one-row KPI strip (same data: daily revenue with day prev/next and week-ago comparison; on-the-line / completed / SMS counts) across the top; a main pane with בהכנה / מוכנות / הושלמו filters + a scrollable order list that is visible above the fold; a side column with the two existing recharts (sales by hour, average prep time by hour).
- The page shell (data-manager-interface) must fill the viewport on desktop for the Orders tab (main should not scroll the KPIs away). Reports and Settings tabs may keep whole-page scroll.
- Do not change UnifiedHeader, MiniMusicPlayer, Maya, or visual language (colors, typography, card radius) beyond density/placement.
- Do not change Dexie/Supabase queries, totals, comparison math, SMS, or status filtering behaviour.
- Remove the debug console.log of currentUser at the top of SalesDashboard. Do not log PII.
- Wrap any new UI strings in tr() from @/lib/i18n/tr.
- Add focused tests if practical; run `cd frontend_source && npm run test:run`.
- Take before/after screenshots in the worktree preview (127.0.0.1, never port 4028) at 390, 768, 1280, and 1440 widths.

HARD RULES (non-negotiable):
1. Work in a NEW git worktree and a NEW local branch created from preview/2026-11-29. Recommended: git worktree add /Users/rani/Projects/icaffeos-ag-manager-dashboard -b ag/manager-dashboard preview/2026-11-29. Do NOT work in /Users/rani/Projects/icaffeos (dirty tree + live preview).
2. No git push, no force-push, no deploy.
3. No production / cloud Supabase writes. Do not use project gxzsxvbercpkgxraiaex. No writes to Crypto, Delivery, or ResortOS.
4. No database migration without Ran's approval and a verified restore point. This task must not need a migration.
5. Never start the Vite dev server. Never bind 0.0.0.0. Never use port 4028. Never touch ports 3001 or 4028, or PIDs 15637, 21157, 749. If you need a preview: npx vite preview --host 127.0.0.1 --port <free-port>. Do not run vite build in the main checkout.
6. Never put secrets, passwords, API keys, tokens, PINs, or credentials in git, logs, screenshots, or reports.
7. Run the relevant tests (frontend_source: npm run test:run) and leave them green.
8. Follow GUIDELINES_FOR_AI.md. Do not restyle the product. Hebrew is the source UI language.
9. Do not mention ResortOS, Mialis, Resorty, or hospitality in user-facing copy.
10. Stop and report if you would need a migration, a secret, a deploy, or a design decision.

When done, report: branch name, worktree path, files changed, breakpoint chosen, test results, and screenshot paths. Do not push.
```
