# כניסה בטלפון, QR לקופה, ו-Passkey

המיגרציה `supabase/migrations/20261129100000_webauthn_and_phone_mapping.sql`
**לא הורצה**. יש לאשר אותה בנפרד, עם נקודת שחזור חדשה, לפני שימוש אמיתי ב-Passkey.

## הזרימה

```
[טלפון]                     [עמדת קופה]
   |                              |
   |  1. כניסה חד-פעמית           |
   |     עם OTP למספר הטלפון      |
   |                              |
   |  2. (אחרי OTP ראשון)         |
   |     רישום Passkey            |
   |     Face ID / טביעת אצבע    |
   |                              |
   |                    3. העמדה מציגה QR
   |                    לכניסת קופה או לאישור מנהל
   |                              |
   |  4. סריקת ה-QR               |
   |     ואישור במכשיר:           |
   |     Passkey אם קיים,         |
   |     אחרת OTP / PIN מנהל      |
   |                              |
   |                    5. העמדה נפתחת
```

## WebAuthn דורש הקשר מאובטח

Passkey עובד רק ב-HTTPS או ב-localhost. הפריוויו ב-HTTP על
`100.127.14.15:4028` **לא** מאפשר רישום.

בדיקה מקומית בלי Funnel ובלי פתיחת פורטים:

1. `tailscale cert --cert-file ~/certs/max.tail9a5357.ts.net.crt --key-file ~/certs/max.tail9a5357.ts.net.key max.tail9a5357.ts.net`
2. הרצת `vite preview` עם `ICAFFEOS_PREVIEW_CERT` / `ICAFFEOS_PREVIEW_KEY`
   וקישור רק ל-`100.127.14.15` (כתובת ה-tailnet).
3. פתיחה בטלפון/דפדפן ב-tailnet: `https://max.tail9a5357.ts.net:4028/`
4. חלופה למחשב עצמו בלבד: `https://localhost:...` אם מוגדר אישור מקומי.
   לא להשתמש ב-Funnel ולא ב-Cloudflare.

חידוש האישור (בערך כל 90 יום): אותה פקודת `tailscale cert` כמו למעלה.

אם אין הקשר מאובטח, או ש-Passkey אינו זמין במכשיר — חוזרים ל-OTP.

## SMS לייצור (לא מוגדר כאן)

הספק של iCaffeOS הוא GlobalSMS (`sapi.itnewsletter.co.il`).
מפתח הספק נשמר רק בקובץ env מקומי gitignored, לא ב-git.
לייצור: hook / ספק SMS של Supabase Auth עם סודות במנהל הסודות של הסביבה,
לא בקוד. אין להגדיר ספק ייצור בפריוויו הזה.
