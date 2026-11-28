# Menu import: Arabic name, SKU, VAT columns (migration NOT applied)

File: `frontend_source/supabase/migrations/20261128090000_menu_items_ar_sku_vat.sql`
Rollback: `frontend_source/supabase/migrations_down/20261128090000_menu_items_ar_sku_vat.down.sql` (outside `migrations/` so it is never auto-applied).

## What it changes (table `public.menu_items` only)
| column | type | notes |
|---|---|---|
| `name_ar` | `text` NULL | Arabic display name |
| `sku` | `text` NULL | merchant code, not unique; partial index `menu_items_business_sku_idx (business_id, sku) WHERE sku IS NOT NULL` |
| `vat_rate` | `numeric(5,2)` NULL | percent 0..100, `CHECK menu_items_vat_rate_range` (added NOT VALID then validated; all rows are NULL) |

Additive, idempotent (`IF NOT EXISTS` / guarded constraint), no defaults, no data touched. The three-table `item_category`, `optiongroups`, `optionvalues`, `menuitemoptions` are unchanged.

## App behaviour (no flag needed)
* The wizard feature-detects the columns with a read-only `select <col> limit 1` per column (`detectExtraColumns`).
* Columns present: import writes `name_ar`, `sku`, `vat_rate` (VAT normalised: 17, "17%" or 0.17 -> 17; out of range -> NULL).
* Columns missing: nothing extra is written and the wizard shows the "not saved yet" note. If detection passes but the insert is rejected for a missing column, the importer retries once without the extras (`result.extrasDropped`).
* `menu_items` has a sync trigger (`tr_sync_menu_items`) that queues `to_jsonb(NEW)`. After applying locally, the cloud/remote copy of the table needs the same columns before the sync worker replays rows containing them (or the worker may reject unknown columns).

## Restore point (run BEFORE applying; use the right connection string, never paste secrets into chat/logs)
```bash
# full custom-format dump (restorable with pg_restore)
export PGURL='postgresql://<user>@<host>:<port>/<db>'   # password via ~/.pgpass or PGPASSWORD env, not on the command line
STAMP=$(date +%Y%m%d-%H%M%S)
pg_dump "$PGURL" --format=custom --no-owner --file ~/db-backups/pre-menu-items-ar-sku-vat-$STAMP.dump
# plus a quick, human-readable copy of the one table
pg_dump "$PGURL" --table=public.menu_items --data-only --column-inserts --file ~/db-backups/menu_items-$STAMP.sql
pg_restore --list ~/db-backups/pre-menu-items-ar-sku-vat-$STAMP.dump | head   # sanity check the dump is readable
```
Apply: `psql "$PGURL" -v ON_ERROR_STOP=1 -f frontend_source/supabase/migrations/20261128090000_menu_items_ar_sku_vat.sql`
Verify: `psql "$PGURL" -c "\d public.menu_items"` shows the three columns.
Roll back (drops the three columns and their values; export them first, see the comment in the down file):
`psql "$PGURL" -v ON_ERROR_STOP=1 -f frontend_source/supabase/migrations_down/20261128090000_menu_items_ar_sku_vat.down.sql`
Full restore only if something unrelated broke: `pg_restore --clean --if-exists --no-owner -d "$PGURL" <dump>` (stop writers first).

## Tested without touching any real DB
Up, up again (idempotent), constraint rejects vat_rate=150, down, down again, rows intact, on a throwaway Postgres 17 cluster (unix socket only, deleted afterwards).
