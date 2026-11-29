# 05 — כניסת קיוסק/עמדה ב־PIN בלבד (בלי SMS)

**יעד:** Antigravity מכין מיגרציה; ההרצה רק אחרי אישור · **עדיפות:** P1 · **סיכון:** גבוה

## למה
עמדות קיוסק וקופה צריכות להישאר מחוברות עם PIN (או passkey אחרי קישור), בלי לשלוח OTP ב־SMS בכל כניסה. זרימת הטלפון+OTP מתאימה להזמנת עובדים ולניהול מרחוק, לא לקיiosk שעומד באולם.

## קריטריוני קבלה (הכנה)
- תוכנית זרימה: התחברות מכשיר/קיוסק ב־PIN מקומי או מאומת בשרת, בלי SMS; OTP/passkey נשארים לנתיבים שצריכים אותם.
- מיגרציה + down לא מורצים, אם נדרש שינוי סכמה/RPC.
- לא להחליש את אבטחת ה־PIN (לא לחזור לקריאה גלויה של `pin_code`; להסתמך על ה־RPC המאובטח אחרי שיופעל).
- מגבלת ניסיונות, בלי לוג של PIN/OTP.
- בדיקות יחידה לזרימה החדשה ככל שאפשר בלי להריץ מיגרציה.
- יציאת צוות מהקיוסק (לחיצה ארוכה + PIN) נשארת כמתואר ב־README של הקיוסק.

## קבצים
- `frontend_source/docs/PHONE_OTP_AND_PASSKEYS.md`
- `frontend_source/docs/PIN_SECURITY_QR_AND_ELEVATION.md`
- `frontend_source/docs/customer-kiosk/README.md`
- `frontend_source/supabase/migrations/20261129100000_webauthn_and_phone_mapping.sql` (לא מורצת)
- `frontend_source/src/pages/login/LoginScreen.jsx`, `ModeSelectionScreen.jsx`
- `frontend_source/src/pages/customer-kiosk/` (יציאת צוות דרך PinCodeModal)
- הקשרי auth ו־`PosEntryGuard.jsx`

## Prompt (English, paste into Antigravity)

```
You are working on iCaffeOS device / kiosk authentication. Use a NEW git worktree, not the live Studio checkout.

TASK: Design and implement (code + unapplied migration only) a PIN-only login path for kiosk / counter stations that does not require an SMS OTP on each sign-in. Do not apply the migration. Do not weaken remote staff OTP/passkey flows.

Context:
- Phone OTP + passkey flow is documented in frontend_source/docs/PHONE_OTP_AND_PASSKEYS.md. Migration 20261129100000_webauthn_and_phone_mapping.sql is NOT applied.
- Secure PIN RPCs are documented in frontend_source/docs/PIN_SECURITY_QR_AND_ELEVATION.md (also unapplied). There must be no fallback to querying employees.pin_code from the client and no rescue PIN.
- Customer kiosk at /kiosk is entered after the business is already logged in on the tablet; staff exit is a 2s long-press on the business name then PinCodeModal (see frontend_source/docs/customer-kiosk/README.md).
- The gap: station/kiosk boot or re-auth should work with PIN (and passkey once enrolled) without sending SMS. SMS OTP remains for inviting staff / first phone link / recovery, not for every kiosk unlock.

Plan:
1) Read the docs and login/kiosk/auth code. Map current paths (SMS OTP, passkey, PIN, kiosk staff exit).
2) Propose a PIN-only device path. Prefer the secure verify_*_pin RPCs. Rate-limit attempts. Never log PIN/OTP.
3) If schema/RPC changes are required, add unapplied migration + down files only. Do not apply. Do not write to cloud.
4) Implement the client path behind a clear device-mode / kiosk flag so existing phone OTP is unchanged.
5) Tests for the new branch of logic. Run frontend tests.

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

When done, report the flow, files, unapplied SQL, tests, and the exact approval needed to apply. Do not apply, do not push, do not print secrets.
```
