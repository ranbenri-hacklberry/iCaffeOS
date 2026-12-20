# Proposed database migrations (not applied)

These files fix database-side findings from the security audit. **Nothing here runs automatically.**

`.github/workflows/supabase-migrations.yml` runs `supabase db push` on every push to `main`/`develop` that touches `supabase/migrations/**`. So never copy these files there without reviewing them first. Apply them by hand, one at a time, when you decide to.

## How to apply

1. **Back up first.** Use Supabase Dashboard → Database → Backups (or point-in-time recovery), or `pg_dump` the database.
2. **Rehearse locally** (optional, recommended): `docs/proposed-migrations/test/run_shadow_tests.sh`. It needs a local PostgreSQL 15+, never touches Supabase, and:
   - builds a scratch database from this repo's schema (the production dump plus every migration);
   - applies 001–008 twice;
   - runs 37 behaviour checks as `anon`, staff and customer sessions;
   - rolls everything back and compares the schema with the starting point;
   - exercises 009's guard, apply and rollback.
3. In the Supabase SQL editor (or `psql` with the database connection string), **run one file at a time, in the order below**. Each file is a single transaction: it applies completely or not at all.
4. Run the file's checks (below) and watch the app for a while before the next file.
5. **To undo**, run the matching `.rollback.sql` files **newest first**. Stop at the first rollback error and fix it before continuing: the 001 rollback refuses to run while later files are still applied.

The files check the deployed function signatures and stop without changing anything if production differs from this repo (`006` lists what is missing).

## Files

| # | File | Fixes | Risk | Rollback |
|---|------|-------|------|----------|
| 001 | `001_tenant_guard_foundation.sql` | Adds:<ul><li>the `security_settings` table with the `tenant_enforcement` switch</li><li>`caller_business_id()`</li><li>`assert_business_access()`</li><li>`security_migration_log`, which keeps previous definitions for rollbacks</li></ul> | None: new objects only. | Drops them. |
| 002 | `002_secure_definer_search_path.sql` | About 90 `SECURITY DEFINER` functions had no `search_path`, so a caller could shadow the tables or functions they use. They get `public, extensions, pg_temp`. | Low. A function that relies on the caller's own `search_path` to reach another schema would break; none in this repo does. | Resets exactly the functions it changed. |
| 003 | `003_auth_functions.sql` | <ul><li>`authenticate_employee` accepted `MASTER_KEY_IF_NEEDED` as any account's password.</li><li>`verify_employee_pin` returned every employee's `pin_hash` without checking the PIN.</li><li>New `verify_manager_pin(pin, business_id)`.</li></ul> | Low to medium. PIN login now gets only the matching employee, which `PINPad.tsx` already expects. The master password stops working, which is intended. Hashes written by `update_employee_pin` (pgcrypto `bf`) verify as before. | Restores the previous definitions, which reopens both holes. |
| 004 | `004_loyalty.sql` | <ul><li>`handle_loyalty_purchase` credited the wrong business's card for multi-business customers.</li><li>It could credit one order twice under a race.</li><li>It never reset the 9+1 card.</li><li>`handle_loyalty_adjustment` always failed (`'adjustment'` violates the check constraint).</li></ul> | Medium. Balances are kept at 0–9: a balance of 10+ is normalised on that card's next purchase (`balance % 10` carries over). The POS already reads `balance % 10`. Reports that sum `points_balance` change. | Restores the functions. Already-normalised balances stay, and the POS reads them the same way. |
| 005 | `005_time_clock_business.sql` | Clock-in events had no business, or a business the employee does not belong to. A trigger now takes it from the employee, and existing NULLs are backfilled. | Low. Clocking an employee into another business now fails, which is intended. | Drops the triggers and clears the backfilled rows again. |
| 006 | `006_rpc_tenant_checks.sql` | Checking wrappers in front of `update_order_status_v3`, `get_orders_history`, `submit_order_v3`, `confirm_order_payment`, `toggle_early_delivered`, `refire_item` (if present), `close_business_day`, approve/reject requests, the customer/loyalty sync RPCs and `upsert_business_secret`. Also:<ul><li>revokes `get_business_secrets` from `anon`/`authenticated`;</li><li>credits loyalty server-side, exactly once;</li><li>logs underpriced lines to `order_price_audit`.</li></ul> | Medium: these are the hottest RPCs.<ul><li>In `report-only`, anonymous devices are never rejected. An order id that belongs to another business is refused, which is intended.</li><li>**After this file, change these RPCs in `<name>_unchecked`**: a `CREATE OR REPLACE` of the public name silently removes the checks.</li></ul> | Renames the originals back and restores their grants. It deliberately does **not** give `anon` back `get_business_secrets`. `order_price_audit` is dropped (export it first). |
| 007 | `007_remove_pilot_cafe_fallback.sql` | `current_user_business_id()` returned Pilot Cafe's id for every unidentified caller, which is every device. So rows inserted without `business_id` landed in Pilot Cafe. | Medium. Such rows now get NULL instead. Run the diagnostics below first. | Restores the previous definitions. |
| 008 | `008_rls_phase_a_authenticated.sql` | Customer-app sessions (role `authenticated`, issued after OTP login) could read every business's orders, loyalty data and secrets through `USING (true)` policies. A restrictive policy limits `authenticated` to its own business on staff-only tables. | Low. Staff devices use `anon` and are not affected, and the customer app does not read these tables. | Drops the policies. |
| 009 | `009_rls_phase_b_DEFERRED.sql` | Removes `anon` access to staff tables. | **High: do not apply yet.** It locks out every device without a business session. It refuses to run until `security_settings.rls_phase_b = 'ready'`. | Recreates the saved policies and RLS flags, and sets `report-only`. |

`004` must run before `006`, which calls it. `007` should run after `006`, which stops `close_business_day(NULL)` from using the fallback.

## The `tenant_enforcement` switch (001, used by 003/004/006)

```sql
SELECT value FROM public.security_settings WHERE key = 'tenant_enforcement';
UPDATE public.security_settings SET value = 'report-only' WHERE key = 'tenant_enforcement';  -- default
```

| Value | Anonymous devices and customer sessions calling staff RPCs |
|-------|-----------------------------------------------------------|
| `off` | Allowed, not logged. |
| `report-only` | Allowed, logged: Supabase → Logs → Postgres, search `tenant_enforcement=report-only`. |
| `enforce` | Rejected with SQLSTATE 42501. |

Callers whose business is known are always checked, and a mismatch is always rejected. A business is known from a JWT `business_id` claim or an employee linked to `auth.uid()`. Switch to `enforce` only once every device sends such a session (phase B below). Until then, `enforce` stops the POS.

## Diagnostics before 007

Count recent rows filed under Pilot Cafe. If Pilot Cafe is not an active business, these came from devices of other businesses through the fallback:

```sql
SELECT 'orders' AS tbl, count(*) FROM orders WHERE business_id = '11111111-1111-1111-1111-111111111111' AND created_at > now() - interval '30 days'
UNION ALL SELECT 'menu_items', count(*) FROM menu_items WHERE business_id = '11111111-1111-1111-1111-111111111111'
UNION ALL SELECT 'inventory_items', count(*) FROM inventory_items WHERE business_id = '11111111-1111-1111-1111-111111111111'
UNION ALL SELECT 'optiongroups', count(*) FROM optiongroups WHERE business_id = '11111111-1111-1111-1111-111111111111'
UNION ALL SELECT 'optionvalues', count(*) FROM optionvalues WHERE business_id = '11111111-1111-1111-1111-111111111111';
```

Rows that should belong to another business need to be moved by hand. Inserts that omit `business_id` should be fixed in the app before or after 007; with 007 they get NULL.

## Checks after each file

```sql
-- 001
SELECT * FROM public.security_settings;
-- 002: should return 0
SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%');
-- 003: no rows, then one row without pin_hash (use a real PIN of your business)
SELECT * FROM public.authenticate_employee('<email>', 'MASTER_KEY_IF_NEEDED');
SELECT * FROM public.verify_employee_pin('<pin>', '<business uuid>');
-- 004: create a test order on the POS with a loyalty phone; the card balance stays 0-9
SELECT customer_phone, business_id, points_balance FROM public.loyalty_cards ORDER BY last_updated DESC LIMIT 5;
-- 006: false; then POS orders, KDS status changes and payments keep working
SELECT has_function_privilege('anon', 'public.get_business_secrets(uuid)', 'execute');
SELECT * FROM public.order_price_audit ORDER BY id DESC LIMIT 20;
-- 007: NULL from the SQL editor
SELECT public.current_user_business_id();
```

The POS shows `loyalty_points_added` handling in the console ("Server handled loyalty atomically") once 006 is live.

## Phase B prerequisites (before 009 or `enforce`)

1. **Device sessions.** After PIN login (or with the device token from `BACKEND_DEVICE_TOKENS`), the backend mints a short-lived JWT with:
   - `role: authenticated`;
   - `business_id: <uuid>`;
   - optionally `sub` = the employee's `auth_user_id`.

   It signs it with `SUPABASE_JWT_SECRET`, as it already does for customer OTP sessions. The frontend passes it to Supabase (`global.headers.Authorization` or `auth.setSession`) and refreshes it.
2. **PIN login through `verify_employee_pin`** (003) instead of `core/store.js` reading `employees.pin_code` directly. Offline login should compare a per-device salted hash rather than a plaintext `pin_code` synced into Dexie.
3. Then set `tenant_enforcement = 'enforce'`, watch the logs, and set `rls_phase_b = 'ready'` and apply 009.

## Known gaps these files do not close

- **`employees` has RLS disabled.** Anyone with the anon key can read and change every employee of every business, including `pin_code`/`pin_hash`. This needs phase B items 1–2. The interim fix is the PIN-login change in item 2, followed by revoking the PIN columns from `anon`.
- `customers` is readable by `anon` (`"Anyone can read customers"`), and `menu_items` accepts `anon` insert/update/delete. These need the phase B design. The customer app reads `customers` directly too.
- `submit_order_v3` still trusts the client's totals; 006 only records underpriced lines. Review `order_price_audit`, then decide on enforcement.
- PINs are 4 digits and online guessing is not rate limited.
- `sms_queue` has no `business_id` column, so it cannot be tenant-scoped.
- `refire_item` is called by the KDS but is not defined in this repo's SQL. 006 wraps it only if it exists.
- Two migration trees exist: `supabase/migrations` (pushed by CI) and `frontend_source/supabase/migrations` (production dump plus later migrations, applied by hand). Production is assumed to match both.
