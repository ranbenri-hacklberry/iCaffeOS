# PIN security, QR approval, and manager elevation

Branch: `fix/pin-security-2026-11` (worktree `/Users/rani/Projects/icaffeos-pin-security`).
Base: `feature/integration-2026-11` @ 72927da8.
The integration checkout at `/Users/rani/Projects/icaffeos` is untouched and still serves the 4028 preview.

## This branch is not live

The running preview (`vite preview` on `100.127.14.15:4028`, PID 71823) continues to serve the integration `dist`. Nothing here was built, restarted, pushed, or deployed.

`PinCodeModal` and login PIN now call **unapplied** RPCs (`verify_manager_pin_secure`, `verify_employee_pin_secure`, challenge + elevation RPCs). Until the migration is applied, those calls fail and the UI shows that secure auth is not enabled on the server. There is **no** fallback to the old client-side `employees.pin_code` query and **no** Rescue Mode identity.

## Migration (file only — not applied)

- `frontend_source/supabase/migrations/20261129060000_pin_security_qr_and_elevation.sql`
- Rollback (also unapplied): `frontend_source/supabase/migrations_down/20261129060000_pin_security_qr_and_elevation.down.sql`
- Manual SQL checklist: `frontend_source/supabase/tests/pin_security_qr_and_elevation.sql` (do not run until after an approved apply)

Applying it (future, needs a restore point + Ran's approval) would create attempt/lockout tables, challenge and elevation tables, and the RPCs above. It does **not** rotate PINs, does not hash existing PINs, does not change employee rows, and does not enable RLS on `employees`.

## Client behaviour after this branch (once migration is applied)

1. Login PIN (`PINPad`) uses `verify_employee_pin_secure`. The hardcoded Rescue Mode fallback and PIN console logging are gone.
2. Sudo / "אימות מנהל" (`PinCodeModal`) shows a one-time QR (`/approve?c=<token>`, 60s, single-use, device-bound) and PIN as fallback. Both are rate-limited on the server. The modal never queries `employees` by `pin_code`.
3. A manager already signed in on a phone opens `/approve`, sees the device and action, and taps Approve (Supabase auth if linked; otherwise a manager PIN, checked on the server).
4. Success issues an elevation session token (8 hour max). The token is stored in `sessionStorage` and must validate through `validate_manager_elevation`. This is not a client-only boolean.
5. While elevated, the station can open locked manager screens without re-auth. A "מצב מנהל" indicator and manual exit are visible.
6. Elevation ends only on manual exit, expiry, or entering the POS (cashier) screen at `/`. Before POS, a confirmation dialog warns that moving to the register will remove manager permissions from this station. Cancel stays elevated; confirm ends the session and continues to POS.

## Still needing Ran's approval

- Take a restore point and apply the migration (local first).
- Set a real hashed PIN on Ran's employee row (his chosen PIN).
- Enable RLS on `employees` and stop public/plaintext PIN reads.
- Rotate the two Store accounts that still use the well-known PIN 1111 (he chooses the new PINs).
- Rebuild and restart the 4028 preview (PID 71823) after screenshots — not done here.
