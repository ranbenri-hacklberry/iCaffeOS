# Cloud-pending: menu translation + SKU / VAT columns

**Not applied.** Prepared for Ran's approval (translations: t3388s16064; `sku` / `vat_rate`: t3391s16088). This folder is a plan and SQL only. It has not been run against `gxzsxvbercpkgxraiaex`, and local `sync_settings` were not changed.

## What it changes

One additive migration. Columns use `ADD COLUMN IF NOT EXISTS`, match the local scarlet-zodiac types (checked 2026-11-28), and have **no defaults that would rewrite rows**. No data updates, no deletes, no trigger/RPC/sync-settings changes.

| Table            | Column / object                    | Local type / definition | Notes |
|------------------|------------------------------------|-------------------------|-------|
| `item_category`  | `name_en`                          | nullable `text`, no default | English category name in the editor / kiosk |
| `item_category`  | `name_ar`                          | nullable `text`, no default | Arabic category name |
| `menu_items`     | `name_ar`                          | nullable `text`, no default | Arabic item name |
| `menu_items`     | `english_name`                     | nullable `text`; local also has a long-standing `default ''::text` | English item name (this is the real column; there is no `menu_items.name_en`). This file does **not** attach that default, so a newly created cloud column stays NULL and existing rows are not rewritten. If the column already exists, `IF NOT EXISTS` leaves its current default alone. |
| `menu_items`     | `sku`                              | nullable `text`, no default | Merchant SKU / item code. **Not unique** (imports may repeat a SKU inside a business). |
| `menu_items`     | `vat_rate`                         | nullable `numeric(5,2)`, no default | Item VAT rate in percent; NULL = use the business default. |
| `menu_items`     | `CHECK menu_items_vat_rate_range`  | `vat_rate IS NULL OR (vat_rate >= 0 AND vat_rate <= 100)` | Added `NOT VALID` then `VALIDATE`, same as local `20261128090000`. Skipped if the constraint name already exists. |
| `menu_items`     | `INDEX menu_items_business_sku_idx`| `(business_id, sku) WHERE sku IS NOT NULL` | `CREATE INDEX IF NOT EXISTS`. Not unique. Empty/cheap if `sku` is new (all NULL). |

Empty editor fields stay `NULL`; the kiosk falls back to Hebrew.

Files:

- `20261128150000_cloud_menu_translations.sql` — apply (also covers `sku` / `vat_rate` as of t3391s16088)
- `20261128150000_cloud_menu_translations.down.sql` — rollback (does **not** drop `english_name` by default; drops the sku index, vat_rate check, `sku`, and `vat_rate` only if preflight showed they were new)
- `preflight.sql` — read-only column / count / vat_rate-range / constraint / index check, run before apply
- `restore-point-plan.md` — exact `pg_dump` / verify / apply / rollback commands, credential placeholders only
- `optional-item-category-sync.sql` — **not** part of this apply (see below)

## Does the sync receiver / RPC / trigger need a code change?

**No, not for `menu_items`.** Local `push_to_remote_worker()` (trigger `tr_sync_menu_items`) already does `v_payload := to_jsonb(NEW)` and `POST`s it to `{remote_url}/rest/v1/menu_items` with `Prefer: resolution=merge-duplicates`. There is no column allow-list and no cloud RPC in front of that table. The "receiver" is PostgREST on the table itself. Once the columns exist on the cloud table (and PostgREST has been reloaded — the apply file sends `NOTIFY pgrst, 'reload schema'`), new payloads that include `name_ar` / `english_name` / `sku` / `vat_rate` will be accepted. Missing keys on old payloads just leave those columns at NULL.

**`item_category` is not in the sync path today.** There is no `tr_sync_*` on `item_category`, and `sync_queue` has 0 rows for that table. Category `name_en` / `name_ar` saved in the local editor will therefore **not** flow to the cloud after this migration. That is existing behaviour (categories were already unsynced), not a regression. An optional local trigger that reuses `push_to_remote_worker()` is in `optional-item-category-sync.sql` for a later decision — it is not required for the column migration and must not be applied with it.

No change to `sync_settings` is included or required for the column add.

## Risk

Low, if the restore point is taken and verified first.

- `ADD COLUMN IF NOT EXISTS` + nullable + no default does not rewrite the table and does not change existing data (`text` and `numeric(5,2)` alike, PostgreSQL 11+).
- If a column already exists (very likely for `menu_items.english_name`), the statement is a no-op and the existing type/default is left alone. The apply does **not** alter a pre-existing `vat_rate` type (e.g. if cloud already has a different precision). Preflight query 1 must be checked for type mismatches before apply; a mismatch would be a manual decision, not something this file fixes.
- Rollback of `english_name` is intentionally conservative: the down file will not drop it unless preflight proved this migration created it. The same rule applies to the sku index and the vat_rate check: comment those drops out if preflight already listed the objects.
- **`VALIDATE CONSTRAINT menu_items_vat_rate_range`:** if `vat_rate` is new, every row is NULL and the check succeeds cheaply. If `vat_rate` already exists with any value outside 0..100, `VALIDATE` fails and the whole apply transaction rolls back (the file is run with `-1`). Preflight query 4 / 4b reports this (`out_of_range`). No rows are rewritten either way.
- **`CREATE INDEX menu_items_business_sku_idx`:** if `sku` is new, the partial predicate `sku IS NOT NULL` matches no rows and the build is cheap. If `sku` already exists with many values, index creation takes a lock and some time; `IF NOT EXISTS` is a no-op when the same name is already there (it will not rebuild or reshape a different existing definition — check preflight query 6).

## Effect on the 487 stuck `sync_queue` items when sync resumes

Local snapshot (read-only, 2026-11-28): 487 rows, **not modified** by this pack.

| action | table            | count | notes |
|--------|------------------|------:|-------|
| UPDATE | inventory_items  |   354 | unrelated to this migration |
| INSERT | inventory_items  |    15 | unrelated |
| INSERT | menu_items       |   110 | queued 2026-05-22 to 2026-05-29 |
| DELETE | menu_items       |     8 | payload is `{id}` only |

Of the 110 stuck `menu_items` INSERTs:

- all 110 payloads already include `english_name`
- none include `name_ar`, `sku`, or `vat_rate`

So:

- **Applying this migration on the cloud does not rewrite or delete those 487 rows** (they live on local scarlet-zodiac).
- **Resuming sync after this migration should not fail because of the new columns.** The 110 INSERTs already send `english_name` (which this migration guarantees exists remotely, or already existed). They do not send `name_ar`, `sku`, or `vat_rate`, so those columns stay NULL. The 8 DELETEs only need `id`. Inventory rows are unaffected.
- **If sync is resumed before this migration is applied**, those same 110 INSERTs would still be fine *provided* `english_name` already exists on the cloud (likely). They would not be blocked by the absence of `name_ar` / `sku` / `vat_rate`. The reason to apply first is so that **future** editor / kiosk / menu-import saves that include those keys are accepted, and so a later unsuspend does not hit a schema mismatch on new queue rows.
- The 487 items have been stuck since May 2026 for some other reason (the local `remote_service_key` is a placeholder, and/or earlier schema drift). This migration does not fix or retry that queue.

## Access check (read-only, no writes)

Performed 2026-11-28, Asia/Jerusalem. Nothing was executed against `gxzsxvbercpkgxraiaex`.

- **Supabase MCP (`user-Supabase`) is connected** and `list_projects` returned five projects in one org: Crypto, mitzpe, Delivery, Resorty, ResortOS. **`gxzsxvbercpkgxraiaex` is not among them.** This connector therefore does **not** currently have access to the iCaffeOS cloud project. (No `execute_sql`, no describe, no migration apply was run on any project.)
- **Supabase CLI** (`/opt/homebrew/bin/supabase`) is installed but **not logged in** (`Access token not provided`).
- **Local config:** `frontend_source/supabase/config.toml` is linked to the local project `scarlet-zodiac`, not to the cloud ref. There is no `.env` / `.env.local` in the kiosk worktree pointing at the cloud project.
- **Local `sync_settings`** (scarlet-zodiac) has `remote_url` = `https://gxzsxvbercpkgxraiaex.supabase.co` and `is_sync_active` = `true`. The service-key value was not printed; it is a placeholder from earlier inspection and was not used.

To apply later, Ran will need dashboard database credentials (or a CLI login with access to that project) as described in `restore-point-plan.md`.
