# Proposed migrations — REVIEWED, NOT APPLIED

These files are intentionally **outside `supabase/migrations/`**.
`.github/workflows/supabase-migrations.yml` runs `supabase db push` against production on every
merge to `main`, so anything placed there would go live immediately.

How to use:
1. Read each file top to bottom. Each one starts with its risk and the app paths it can break.
2. Dump the current production definition of every function you are about to replace
   (`select pg_get_functiondef('public.fn_name(args)'::regprocedure);`) and diff it against the file.
3. Apply on a **staging/branch database** first, run the POS/KDS/loyalty smoke test, then move the
   file into `supabase/migrations/` with a fresh timestamp in its own PR.

Order: 01 → 02 → 03 → 04 → 05. 03 (RLS) is the riskiest: it will break any client path that still
reads `employees`/`customers`/`orders` with the anon key and no JWT (see R-C2 in PR #1).
