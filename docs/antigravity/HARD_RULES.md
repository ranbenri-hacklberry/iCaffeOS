# כללי ברזל לכל משימת Antigravity

הדבק את הבלוק הזה בכל prompt. אלה כללים שאינם ניתנים למשא ומתן.

```
HARD RULES (non-negotiable):

1. Work in a NEW git worktree and a NEW local branch, created from
   `preview/2026-11-29` (or the current Studio preview branch tip).
   Recommended:
     cd /Users/rani/Projects/icaffeos
     git worktree add /Users/rani/Projects/icaffeos-ag-<short-task> \
       -b ag/<short-task> preview/2026-11-29
   Then do all work inside that worktree.
   Do NOT work in /Users/rani/Projects/icaffeos itself: the working tree is
   often dirty with unrelated in-progress UI, and the live preview is served
   from this checkout.

2. No git push. No force-push. No deploy to production, Vercel, Cloudflare,
   or icaffeos.com. No PR against production.

3. No production / cloud Supabase writes. Do not use the cloud project
   `gxzsxvbercpkgxraiaex`. Do not touch the Supabase projects Crypto,
   Delivery, or ResortOS. Local read-only inspection of scarlet-zodiac
   (local Supabase on :54322) is allowed; writes and migrations are not,
   unless Ran has approved a migration and a verified restore point exists.

4. Do not apply any database migration without Ran's explicit approval AND
   a verified backup / restore point taken immediately before apply.
   You MAY add unapplied migration files and matching down files under
   `frontend_source/supabase/migrations/` and
   `frontend_source/supabase/migrations_down/`. Mark them clearly as
   unapplied in the docs.

5. Never start the Vite *dev* server (`npm run dev`, `vite --port`, etc.).
   Never bind 0.0.0.0. Never use port 4028 (the Studio preview already
   runs there: `https://max.tail9a5357.ts.net:4028`).
   Never touch ports 3001 or 4028, and never touch processes with
   PIDs 15637, 21157, or 749.
   If you need a local preview, use `npx vite preview --host 127.0.0.1 --port <free-port>`
   where the port is NOT 4028, 3001, 4177, or other ports already in use.
   Do not run `vite build` inside the main checkout — it would overwrite
   the dist the live 4028 preview is serving. Build only inside your
   private worktree.

6. Never put secrets, passwords, API keys, tokens, PINs, OTPs, or
   credentials in git, logs, screenshots, commit messages, or reports.
   Do not print them. `.env*` is gitignored and must stay that way.

7. Run the relevant tests before you finish:
     cd frontend_source && npm run test:run
   Plus any package tests under services/* that you touched
   (`node --test` / `npm test`). Do not leave failing tests.
   Add or update tests for the behaviour you changed.

8. Follow /Users/rani/Projects/icaffeos/GUIDELINES_FOR_AI.md:
   do not "modernize" or restyle UI unless the task explicitly asks
   for a layout change. Hebrew is the source UI language; wrap new
   strings in tr() from `@/lib/i18n/tr`. Product images in the DB
   (`image_url`) are the source of truth.

9. Do not mention ResortOS, Mialis, Resorty, or hospitality work in
   any user-facing iCaffeOS copy or the public landing.

10. Stop and write a short report if a change could take the player,
    the POS, or the live preview down, or if you need a migration,
    a secret, a deploy, or a design decision from Ran.
```
