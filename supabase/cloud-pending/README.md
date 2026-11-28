# Cloud-pending: menu translation columns

**Not applied.** Prepared for Ran's approval (t3388s16064). This folder is a plan and SQL only. It has not been run against `gxzsxvbercpkgxraiaex`, and local `sync_settings` were not changed.

## What it changes

One additive migration, four nullable `text` columns, `IF NOT EXISTS`, no defaults, no row updates, no deletes:

| Table            | Column          | Why |
|------------------|-----------------|-----|
| `item_category`  | `name_en`       | English category name in the editor / kiosk |
| `item_category`  | `name_ar`       | Arabic category name |
| `menu_items`     | `name_ar`       | Arabic item name |
| `menu_items`     | `english_name`  | English item name (this is the real column; there is no `menu_items.name_en`) |

Empty editor fields stay `NULL`; the kiosk falls back to Hebrew.

Files:

- `20261128150000_cloud_menu_translations.sql` — apply
- `20261128150000_cloud_menu_translations.down.sql` — rollback (does **not** drop `english_name` by default)
- `preflight.sql` — read-only column + count check, run before apply
- `restore-point-plan.md` — exact `pg_dump` / verify / apply / rollback commands, credential placeholders only
- `optional-item-category-sync.sql` — **not** part of this apply (see below)

## Does the sync receiver / RPC / trigger need a code change?

**No, not for `menu_items`.** Local `push_to_remote_worker()` (trigger `tr_sync_menu_items`) already does `v_payload := to_jsonb(NEW)` and `POST`s it to `{remote_url}/rest/v1/menu_items` with `Prefer: resolution=merge-duplicates`. There is no column allow-list and no cloud RPC in front of that table. The "receiver" is PostgREST on the table itself. Once the columns exist on the cloud table (and PostgREST has been reloaded — the apply file sends `NOTIFY pgrst, 'reload schema'`), new payloads that include `name_ar` / `english_name` will be accepted. Missing keys on old payloads just leave those columns at NULL.

**`item_category` is not in the sync path today.** There is no `tr_sync_*` on `item_category`, and `sync_queue` has 0 rows for that table. Category `name_en` / `name_ar` saved in the local editor will therefore **not** flow to the cloud after this migration. That is existing behaviour (categories were already unsynced), not a regression. An optional local trigger that reuses `push_to_remote_worker()` is in `optional-item-category-sync.sql` for a later decision — it is not required for the column migration and must not be applied with it.

No change to `sync_settings` is included or required for the column add.

## Risk

Low, if the restore point is taken and verified first.

- `ADD COLUMN IF NOT EXISTS` + nullable + no default does not rewrite the table and does not change existing data.
- If a column already exists (very likely for `menu_items.english_name`), the statement is a no-op and the existing type/default is left alone.
- Rollback of `english_name` is intentionally conservative: the down file will not drop it unless preflight proved this migration created it.
- Residual (out of scope, but related): local `menu_items` also has `sku` and `vat_rate` from an earlier local-only migration (`20261128090000`). Those are **not** in this cloud migration. A **new** local UPDATE/INSERT after those columns existed will put `sku` / `vat_rate` in `to_jsonb(NEW)` and the cloud upsert will fail until those columns exist remotely too. The already-queued `menu_items` rows do not contain those keys (see below).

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
- **Resuming sync after this migration should not fail because of the new translation columns.** The 110 INSERTs already send `english_name` (which this migration guarantees exists remotely, or already existed). They do not send `name_ar`, so the new column stays NULL. The 8 DELETEs only need `id`. Inventory rows are unaffected.
- **If sync is resumed before this migration is applied**, those same 110 INSERTs would still be fine *provided* `english_name` already exists on the cloud (likely). They would not be blocked by the absence of `name_ar`. The reason to apply first is so that **future** editor/kiosk saves that include `name_ar` (and `english_name` on older clouds that somehow lack it) are accepted, and so a later unsuspend does not hit a schema mismatch on new queue rows.
- The 487 items have been stuck since May 2026 for some other reason (the local `remote_service_key` is a placeholder, and/or earlier schema drift). This migration does not fix or retry that queue.

## Access check (read-only, no writes)

Performed 2026-11-28, Asia/Jerusalem. Nothing was executed against `gxzsxvbercpkgxraiaex`.

- **Supabase MCP (`user-Supabase`) is connected** and `list_projects` returned five projects in one org: Crypto, mitzpe, Delivery, Resorty, ResortOS. **`gxzsxvbercpkgxraiaex` is not among them.** This connector therefore does **not** currently have access to the iCaffeOS cloud project. (No `execute_sql`, no describe, no migration apply was run on any project.)
- **Supabase CLI** (`/opt/homebrew/bin/supabase`) is installed but **not logged in** (`Access token not provided`).
- **Local config:** `frontend_source/supabase/config.toml` is linked to the local project `scarlet-zodiac`, not to the cloud ref. There is no `.env` / `.env.local` in the kiosk worktree pointing at the cloud project.
- **Local `sync_settings`** (scarlet-zodiac) has `remote_url` = `https://gxzsxvbercpkgxraiaex.supabase.co` and `is_sync_active` = `true`. The service-key value was not printed; it is a placeholder from earlier inspection and was not used.

To apply later, Ran will need dashboard database credentials (or a CLI login with access to that project) as described in `restore-point-plan.md`.
