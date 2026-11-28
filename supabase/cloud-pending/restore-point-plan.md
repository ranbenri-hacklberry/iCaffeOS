# Restore-point plan — cloud translation + SKU / VAT migration

Target: Supabase project `gxzsxvbercpkgxraiaex` (direct Postgres, usually `db.gxzsxvbercpkgxraiaex.supabase.co:5432`).

**Do not run any of this until Ran approves.** Nothing in this folder has been applied.

Never print, log, or commit passwords, tokens, or service keys. Put credentials in the environment or in `~/.pgpass` (mode 0600), not on the command line if you can avoid it.

## 0. Set connection (placeholders only)

```bash
# Option A — URI (do not `echo` this variable):
#   export CLOUD_DSN='postgresql://postgres.<ref>:<PASSWORD>@db.gxzsxvbercpkgxraiaex.supabase.co:5432/postgres?sslmode=require'
# Option B — ~/.pgpass line (not committed):
#   db.gxzsxvbercpkgxraiaex.supabase.co:5432:postgres:postgres:<PASSWORD>
#   export CLOUD_DSN='postgresql://postgres@db.gxzsxvbercpkgxraiaex.supabase.co:5432/postgres?sslmode=require'
#
# The database password is in the Supabase dashboard: Project Settings → Database.
# The Supabase Management API / `supabase` CLI are NOT currently logged in on this machine
# (see README.md, Access). Do not use the local scarlet-zodiac URL (127.0.0.1:54322) as the target.

STAMP=$(date +%Y%m%d-%H%M%S)
OUT=~/db-backups/cloud-gxzsxv-menu-translations-pre-$STAMP
mkdir -p "$(dirname "$OUT")"
```

`psql` and `pg_dump` below all take `"$CLOUD_DSN"`. Check connectivity first:

```bash
psql "$CLOUD_DSN" -c 'select current_database(), current_user, now();'
```

(If this prints the password because it was passed with `-W` or in `set -x`, rotate it.)

## 1. Preflight (read-only) — save the output

```bash
psql "$CLOUD_DSN" -v ON_ERROR_STOP=1 \
  -f supabase/cloud-pending/preflight.sql \
  > "$OUT-preflight.out" 2>&1
```

Keep `$OUT-preflight.out` next to the dump (`2>&1` captures the vat_rate range NOTICE from query 4b). The down file must only drop columns, the vat_rate check, and the sku index that this file showed were **missing** before apply. In particular:

- if `menu_items.english_name` already exists, do **not** drop it on rollback
- if `menu_items_vat_rate_range` or `menu_items_business_sku_idx` already exist, comment those drops out of the down file
- if query 1 shows `vat_rate` already present with a type other than `numeric(5,2)`, stop and decide manually — this migration will not alter an existing type
- if query 4b reports `out_of_range` greater than 0, do **not** apply: `VALIDATE CONSTRAINT` would fail and roll back, but you should fix or inspect those rows first

## 2. Restore point — schema + data of the affected tables

```bash
# Custom format, two tables only. No roles, no other schemas.
# The vat_rate check and sku index live on menu_items, so they are included.
pg_dump "$CLOUD_DSN" -Fc --no-owner --no-acl \
  -t public.item_category \
  -t public.menu_items \
  -f "$OUT.dump"

# Human-readable schema snapshot (easy to diff after apply).
pg_dump "$CLOUD_DSN" --schema-only --no-owner --no-acl \
  -t public.item_category \
  -t public.menu_items \
  -f "$OUT-schema.sql"
```

## 3. Verify the dump before touching the cloud

```bash
# The archive lists both tables and their TABLE DATA.
pg_restore -l "$OUT.dump" | grep -E 'TABLE(\sDATA)?.*public.(item_category|menu_items)'

# Row counts in the dump should match preflight.
# Restore into a NEW local throwaway database — not the live scarlet-zodiac `postgres` database.
createdb -h 127.0.0.1 -p 54322 -U postgres verify_cloud_translations_$STAMP
# If restore complains about missing extensions, create the DB from template0 and
# add postgis/vector first — same approach as the 2026-11-28 local backup verification.
pg_restore -h 127.0.0.1 -p 54322 -U postgres \
  -d verify_cloud_translations_$STAMP --no-owner --no-acl "$OUT.dump"
psql -h 127.0.0.1 -p 54322 -U postgres -d verify_cloud_translations_$STAMP \
  -c "select 'item_category' as t, count(*) from public.item_category
      union all select 'menu_items', count(*) from public.menu_items;"
# Compare with $OUT-preflight.out, then:
dropdb -h 127.0.0.1 -p 54322 -U postgres verify_cloud_translations_$STAMP
```

Also record a checksum of the dump file (`shasum -a 256 "$OUT.dump"`).

## 4. Apply (only after approval + a verified restore point)

```bash
psql "$CLOUD_DSN" -v ON_ERROR_STOP=1 -1 \
  -f supabase/cloud-pending/20261128150000_cloud_menu_translations.sql

# Confirm the six columns, the vat_rate check, and the sku index now exist,
# and that row counts are unchanged:
psql "$CLOUD_DSN" -v ON_ERROR_STOP=1 \
  -f supabase/cloud-pending/preflight.sql
```

`-1` runs the file in a single transaction. `ADD COLUMN IF NOT EXISTS` on a nullable `text` or `numeric(5,2)` column with no default is a metadata-only catalog change on PostgreSQL 11+ (brief AccessExclusiveLock, no table rewrite). `VALIDATE CONSTRAINT` and `CREATE INDEX` are not metadata-only: both are cheap if `vat_rate` / `sku` are new (all NULL; the partial index matches no rows). They can take a lock and a scan if those columns already hold data — see README.md, Risk.

Do **not** change local `sync_settings` as part of this apply.

## 5. Rollback

Preferred: restore the two tables from the dump (restores data as well as schema, including the pre-apply constraint/index state):

```bash
# This replaces public.item_category and public.menu_items in the CLOUD database
# with the pre-apply snapshot. Only do this if the migration must be undone and
# no valuable new rows were added to those tables after apply.
pg_restore "$CLOUD_DSN" --clean --if-exists --no-owner --no-acl \
  -d postgres "$OUT.dump"
```

If the preflight snapshot showed that only the new objects need to come off, and no translation / sku / vat data must be kept:

```bash
# Edit the down file first:
#   keep english_name commented out unless preflight proved this migration created it
#   comment out DROP INDEX / DROP CONSTRAINT if preflight already listed those objects
#   comment out DROP COLUMN for sku / vat_rate / name_ar if they already existed
# Then:
psql "$CLOUD_DSN" -v ON_ERROR_STOP=1 -1 \
  -f supabase/cloud-pending/20261128150000_cloud_menu_translations.down.sql
```
