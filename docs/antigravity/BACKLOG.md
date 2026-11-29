# באקלוג מסירת פיתוח ל־Antigravity (Gemini)

עודכן: 29.11.2026 (Asia/Jerusalem).  
ענף המקור בסטודיו: `preview/2026-11-29` ב־`/Users/rani/Projects/icaffeos`.  
מטרה: להעביר משימות פיתוח מורכבות ל־Google Antigravity עם Gemini, כדי לחסוך טוקנים כאן. משימות קצרות או כאלה שבאמצע עבודה בצ'אט הזה נשארות כאן.

איך להשתמש: לפתוח את קובץ ה־prompt המתאים ב־`docs/antigravity/prompts/`, להעתיק את כולו לסוכן. כל prompt כולל את כללי הברזל והוא מספיק לעצמו. הכללים המלאים: `HARD_RULES.md`.  
למסך המנהל יש גם תוכנית מפורטת: `manager-dashboard-refactor.md`.

**חשוב:** ב־checkout הראשי יש לעיתים שינויים לא־commit (מסך בית, אייקונים, מאיה בקוקפיט). Antigravity חייב לעבוד ב־**worktree חדש** מענף חדש מ־`preview/2026-11-29`, לא בתוך `/Users/rani/Projects/icaffeos`, ולא לבנות על `dist` של הפריוויו החי בפורט 4028.

אין push, אין deploy, אין מיגרציית DB בלי אישור רן ונקודת שחזור. אין להפעיל את שרת ה־dev של Vite ואין לגעת בפורטים 3001/4028 או ב־PIDs 15637/21157/749.

---

## סדר מומלץ

| # | משימה | יעד | סיכון | קובץ prompt |
|---|---|---|---|---|
| 1 | רפקטור פריסת מסך הזמנות המנהל בדסקטופ | Antigravity | בינוני (UI גדול, בלי מיגרציה) | `prompts/01-manager-dashboard-refactor.md` + `manager-dashboard-refactor.md` |
| 2 | קופה במובייל: כותרת «הזמנה» כפולה וכפתורי +/- כמות | אפשר כאן אם יש מקום; אחרת Antigravity | נמוך–בינוני. `SmartCart.jsx` מסומן כקובץ נעול | `prompts/02-mobile-pos-cart.md` |
| 3 | העברת תוספות (אספרסו 9070, חלב שקדים 9074/9073) מפריטים מוסתרים לפריטים שנשארים | Antigravity | בינוני–גבוה (נתוני תפריט; בלי כתיבה לענן) | `prompts/03-menu-modifiers-from-hidden-items.md` |
| 4 | PIN מגובב + החמרת RLS | Antigravity מכין בלבד; ההרצה רק אחרי אישור רן | גבוה (אבטחה + מיגרציה) | `prompts/04-hashed-pin-rls.md` |
| 5 | כניסת קיוסק/עמדה ב־PIN בלבד, בלי SMS | Antigravity מכין מיגרציה; ההרצה רק אחרי אישור | גבוה (אותנטיקציה + מיגרציה) | `prompts/05-kiosk-pin-only-login.md` |
| 6 | מיזוג שעון הנוכחות לתוך האפליקציה | Antigravity | בינוני–גבוה (ענף קיים + מיגרציה לא מורצת) | `prompts/06-time-clock-merge.md` |
| 7 | ספי זמן ב־KDS (מותאמים ועקביים) | Antigravity | בינוני | `prompts/07-kds-thresholds.md` |
| 8 | ~~מודול סושיאל: פרסום + תיבת דואר מאוחדת~~ — **הוחלף ב־#17** | — | — | `prompts/08-social-publishing-inbox.md` (לא להריץ) |
| 9 | ייבוא תפריט מ־Excel עם AI מקומי — השלמה וליטוש | Antigravity | בינוני | `prompts/09-menu-import-polish.md` |
| 10 | קיוסק הזמנה עצמית ללקוח — השלמה | Antigravity | בינוני | `prompts/10-customer-kiosk.md` |
| 11 | השלמת תרגומי EN/AR | Antigravity | בינוני (היקף גדול, סיכון נמוך לכל מחרוזת) | `prompts/11-i18n-en-ar.md` |
| 12 | שיפור איכות העוזרת מאיה | Antigravity | בינוני | `prompts/12-maya-quality.md` |
| 13 | ערכת נושא כהה לכל המוצר | Antigravity | בינוני (היקף UI רחב) | `prompts/13-dark-theme.md` |
| 14 | נתוני דמו לרשתות / רב־סניפים | Antigravity | בינוני (נתונים מקומיים בלבד) | `prompts/14-demo-chains.md` |
| 15 | רענון דף הנחיתה icaffeos.com | Antigravity (ריפו נפרד) | בינוני; **אסור לפרוס** בלי צילומים ואישור רן | `prompts/15-landing-refresh.md` |
| 17 | הודעות, רשתות ופרסום + יצירת תמונות/וידאו בענן (xAI Grok כברירת מחדל) — מחליף את #8 | Antigravity; מיגרציה מוכנה בלבד | גבוה (חיבורים חיצוניים, טוקנים, מיגרציה; בלי שליחה אמיתית, בלי חשיפה לאינטרנט) | `prompts/social-messaging-publishing.md` |

---

## מה להשאיר כאן (לא Antigravity)

עבודה קצרה, או שכבר רצה בצ'אט הזה על `preview/2026-11-29`:

- תיקוני מסך הבית שעוד פתוחים ב־working tree: כותרות באנגלית ממורכזות מתחת למסכים, בלי אייקון ובלי תווית מצב; תצוגת KDS חיה שתואמת את המסך האמיתי בלי כרטיס כפול; העברת «הכנות/משימות» לסרגל התחתון במקום אייקון המלון; משבצת «ניהול סושיאל והודעות»; אייקון האפליקציה בלי רקע משובץ/שקוף.
- סריקת פנים / שמירת טביעת אצבע / רישום פנים ראשוני שנתקע וחוזר למסך הבית — באגים שבטיפול בשיחה הזו.
- ליטוש ויזואלי אחרי צילומים שרן שולח בזמן אמת.
- הרצת מיגרציות, פריסה לפרודקשן, והפעלת מפתחות — רק אחרי אישור מפורש של רן, לא אצל סוכן חיצוני לבד.

---

## סיכום קצר לכל משימה

### 1. רפקטור מסך הזמנות המנהל — Antigravity, P0

בדסקטופ הכרטיסים והתרשימים דוחפים את רשימת ההזמנות מתחת לקפל. יעד: פס מדדים דחוס, רשימה חיה מעל הקפל עם גלילה פנימית, תרשימים בצד. מובייל נשאר כמו שהוא. בלי שינוי לוגיקת נתונים.  
קבצים: ראו `manager-dashboard-refactor.md`.

### 2. קופה במובייל: כותרת כפולה ו־+/- — עדיף כאן אם אפשר

בגיליון העגלה הטיפוגרפי, `PosMobileCartSheet` מציג «ההזמנה» וגם `SmartCart` מציג `<h2>ההזמנה</h2>` (סביב שורה 377). ב־`CartItem` הכמות מוצגת כ־`x{quantity}` בלי כפתורי Plus/Minus, למרות שהם מיובאים. `ProductDetailModal` כן כולל +/- בזמן הוספה.  
שימו לב: בראש `SmartCart.jsx` יש אזהרת נעילה — לא לערוך בלי אישור. עדיף להסתיר את הכותרת הכפולה מהגיליון ולא לפרוץ את הקובץ הנעול, אלא אם רן מאשר.  
קבצים: `frontend_source/src/pages/menu-ordering-interface/components/PosMobileCartSheet.jsx`, `SmartCart.jsx`, `MenuItemCard.jsx`, `ProductDetailModal.jsx`.

### 3. תוספות מפריטים מוסתרים — Antigravity

האספרסו (מזהה מקומי 9070) צריך תוספות קצר/ארוך וגם יחיד/כפול בתוספת ₪2, במקום פריטי כפילות מוסתרים (`is_visible_pos = false`). חלב שקדים צריך לעבור כתוספת לפריטים שנשארים (9074 / 9073). קודם קריאה בלבד ב־DB המקומי scarlet-zodiac; בלי כתיבה לענן; בלי מיגרציית סכמה אלא אם באמת חסר שדה — ואז רק קובץ, בלי הרצה.  
קבצים: `useMenuItems.js` (כבר מסנן `is_visible_pos`), `ModifierModal.jsx`, `ModifierGroup.jsx`, `MenuOptionsEditor.tsx`, עורך התפריט בנייד/אייפד.

### 4. PIN מגובב + RLS — הכנה בלבד

הקוד של `verify_manager_pin_secure` / `verify_employee_pin_secure` כבר מוזג לפריוויו. המיגרציה `frontend_source/supabase/migrations/20261129060000_pin_security_qr_and_elevation.sql` **לא הורצה**. היא עדיין לא מגביה PINs קיימים ולא מפעילה RLS על `employees`. נשאר (רק אחרי אישור + שחזור): להריץ מקומית, לגבב PIN נבחר של רן, להפעיל RLS, לסובב חשבונות Store עם 1111, בלי fallback ל־PIN גלוי.  
תיעוד: `frontend_source/docs/PIN_SECURITY_QR_AND_ELEVATION.md`.

### 5. כניסת קיוסק/עמדה ב־PIN בלי SMS — הכנה בלבד

עמדות קיוסק וקופה צריכות להתחבר ב־PIN (או passkey אחרי קישור) בלי OTP ב־SMS בכל כניסה. זרימת הטלפון+OTP+passkey מתועדת ב־`frontend_source/docs/PHONE_OTP_AND_PASSKEYS.md`; מיגרציית WebAuthn `20261129100000_webauthn_and_phone_mapping.sql` לא הורצה. יש לתכנן נתיב PIN-only לעמדת מכשיר, עם מיגרציה לא מורצת, בלי להחליש את ה־OTP לניהול מרחוק.

### 6. מיזוג שעון נוכחות

עבודה קיימת ב־worktree `/Users/rani/Projects/icaffeos-time-clock`, ענף `feature/time-clock-2026-11` (QR כניסה/יציאה, אנימציית לאטה, ThemeToggle). מיגרציה לא מורצת: `frontend_source/supabase/migrations/20261129120000_time_clock_challenges.sql`. צריך למזג אל ענף חדש מעל `preview/2026-11-29` (בלי להריץ את המיגרציה), לחבר למסך הבית/הקוקפיט, ולכסות בבדיקות. בפריוויו הנוכחי אין עדיין `src/components/timeClock` או `/shift`.

### 7. ספי KDS

קבועים לא אחידים: `KDS_WAIT_WARN_MINUTES = 5` ו־`CRITICAL = 10` ב־`frontend_source/src/pages/kds/lib/kdsMobileOverview.js`, בזמן שההערה באותו קובץ עדיין מזכירה 15/30. יש לאחד ספים בין דסקטופ למובייל, ולאפשר הגדרה לכל עסק (ברירות מחדל 5/10 לפי המוקאפ המעודכן), בלי לשבור את העיצוב. בדיקות כבר קיימות ב־`kdsMobileOverview.test.js`.

### 8. סושיאל ופרסום

מסך `/social` + שירות mock ב־`services/social-meta` (127.0.0.1:8796, רק עם `META_GRAPH_MOCK=1`). דגל `VITE_FEATURE_SOCIAL_PUBLISHING`. תיבת דואר מאוחדת (WhatsApp, Messenger, IG, תגובות, TikTok מוגבל) נמצאת ב־worktree `/Users/rani/Projects/icaffeos-social-inbox` (`feature/social-inbox-2026-11`) ועדיין לא בענף הפריוויו. למזג את ה־inbox, לחבר למסך הבית, בלי אפליקציית Meta חיה ובלי טוקנים בגיט. README: `services/social-meta/README.md`.

### 9. ייבוא תפריט מ־Excel

האשף והשירות המקומי (Ollama למיפוי עמודות והעשרה, FLUX לתמונות, עורך תמונה) כבר מוזגו לפריוויו. שירות: `services/menu-import` על 127.0.0.1:8799. מיגרציית `name_ar`/`sku`/`vat_rate` מקומית לפי `docs/menu-import-migration.md`; ענן לא. ליטוש: יציבות, בדיקות, חוויית שגיאות, בלי לחשוף את השירות לאינטרנט.

### 10. קיוסק לקוח

`/kiosk` מוזג. זרימה: משיכה → תפריט → תוספות → עגלה → סיכום «תשלום בקופה» → אישור. תיעוד: `frontend_source/docs/customer-kiosk/README.md`. חסר יחסית לקופה: מלאי בצד הלקוח, מועדונים, הנחות, תור אופליין (כשיש אופליין מופיעה בקשה להזמין בקופה). תרגומי פריטים תלויים בעמודות EN/AR. להשלים ליטוש וכיסוי בדיקות, בלי מיגרציית ענן.

### 11. תרגומי EN/AR

שכבת `tr()` + מילוני `frontend_source/src/locales/ui/{en,ar}.json` (כ־3804 מפתחות כל אחד). `frontend_source/src/locales/ar.json` של i18next הישן ריק (`{}`). להשלים מחרוזות UI שטרם עטופות, לבדוק RTL/LTR, לא לשבור עברית כמקור, לרוץ על סקריפטים ב־`frontend_source/scripts/i18n/`.

### 12. איכות מאיה

מאיה כבר משולבת (`MayaOverlay.tsx`, `MayaGateway*.tsx`, `frontend_source/src/pages/maya`, `services/aiService.js`). רן ביקש להוסיף אותה למסך המנהלים בנייד ולבדוק את איכות התשובות. לשפר דיוק תפעולי (בלי להמציא מחירים/מלאי), כלים למצב האמיתי של העסק, בדיקות/הערכה, בלי לחשוף מפתחות.

### 13. ערכת נושא כהה

`ThemeContext` (`isDarkMode`, מחלקת `dark`, localStorage) כבר קיים, וחלק מהמסכים (עגלת הקופה, עורכי תפריט) מכבדים אותו. אין ערכה כהה אחידה לכל המוצר. בענף שעון הנוכחות יש `ThemeToggle`. להשלים כיסוי לקופה, KDS, קוקפיט, בית, קיוסק (או לצאת ממנו אם הקיוסק צריך להישאר בהיר), בלי לשבור את השפה הבהירה כברירת מחדל.

### 14. דמו לרשתות / רב־סניפים

רן רוצה הצגת White Label לרשתות ומופע דמו עם נתונים לא־אמיתיים, בנפרד מהייצור. אין עדיין חבילת דמו רב־סניפית מוכנה בפריוויו. לבנות נתוני דמו מקומיים (כמה סניפים, תפריט, הזמנות, KDS) בלי נתוני לקוחות אמיתיים ובלי לגעת בענן. לא לחשוף שירות לאינטרנט בלי אישור.

### 15. דף הנחיתה icaffeos.com

ריפו נפרד: `/Users/rani/Projects/icaffeos-landing` (ענף `landing-new-screens-2026-11-29`). סטטי HTML/CSS, תצוגה מקומית רק על `127.0.0.1:4177`. **אסור לפרוס ל־icaffeos.com / www, ואסור לשנות DNS, בלי צילומים ואישור מפורש.** אין מחיר בדף. אין כניסה ישירה למערכת מהדף הציבורי. אין אזכור ל־ResortOS/Mialis. README בריפו הנחיתה מפרט את המגבלות.

---

### 17. הודעות, רשתות ופרסום + מדיה בענן — Antigravity, P1

תיבת הודעות מאוחדת (SMS, וואטסאפ, Messenger, אינסטגרם, טלגרם, מייל, תגובות וביקורות), רישום מחברים אחד עם אותו רכיב חיבור במסך `/social` ובהגדרות › אינטגרציות (כולל TikTok, X, YouTube Shorts, Google Business Profile) ומגבלות API כנות לכל ערוץ, פרסום מתוזמן עם אישור לכל פוסט, ויצירת תמונות וסרטונים: xAI Grok כברירת מחדל, OpenAI/Google כחלופות, FLUX מקומי כגיבוי. מפתחות בצד השרת בלבד. מיגרציה `20261130100000_social_messaging_hub.sql` מוכנה בלבד. בלי שליחה אמיתית ובלי חשיפת webhooks לאינטרנט — נקודות עצירה לרן. מחליף את #8 ומשתמש בעבודה מ־`feature/social-inbox-2026-11`.

## עצי עבודה ומיגרציות קשורים (לא להריץ)

| נושא | מיקום | הערה |
|---|---|---|
| שעון נוכחות | `/Users/rani/Projects/icaffeos-time-clock` · `feature/time-clock-2026-11` | מיגרציה `20261129120000_time_clock_challenges.sql` לא מורצת |
| סושיאל + inbox | `/Users/rani/Projects/icaffeos-social-inbox` · `feature/social-inbox-2026-11` | לא בענף הפריוויו |
| אבטחת PIN | הקוד כבר בפריוויו; תיעוד ב־`frontend_source/docs/PIN_SECURITY_QR_AND_ELEVATION.md` | מיגרציה `20261129060000_…` לא מורצת |
| OTP / passkey | `frontend_source/docs/PHONE_OTP_AND_PASSKEYS.md` | `20261129100000_webauthn_and_phone_mapping.sql` לא מורצת |
| תרגומי תפריט לענן | `supabase/cloud-pending/` | לא להחיל על הענן |
| נחיתה | `/Users/rani/Projects/icaffeos-landing` | ריפו נפרד, בלי פריסה |
| פריוויו חי | `https://max.tail9a5357.ts.net:4028` · `100.127.14.15:4028` | לא לגעת בתהליך, לא לבנות על אותו `dist` |

בדיקות בדרך כלל: `cd frontend_source && npm run test:run`. שירותים: `services/menu-import` ו־`services/social-meta` עם `npm test` / `node --test`.
