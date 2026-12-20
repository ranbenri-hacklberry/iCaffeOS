# Edge Function caller checks

`supabase/functions/*` is not deployed by CI. These changes reach production only when you run `supabase functions deploy <name>`. Read this before deploying either function.

## `google-auth`

**Before:** the function called `auth.getUser()` without the caller's token, so it never found a user. Every action (`exchange`, `upload_file`, `share_folder`, `backup_orders`) then ran with the service-role key on the `business_id` from the request body. Anyone with the public anon key could:
- store their own Google tokens on another business;
- share that business's Drive folder with any email;
- back up its orders.

**Now:** the caller's JWT is verified. The business comes from the signed-in user's employee record (`employees.auth_user_id`, then `employees.email`). A `business_id` in the body that names a different business gets 403. Without a verified user the function answers 401.

**Compatibility:** the POS signs employees in with PINs and has no Supabase Auth session. Today's callers (Google connect button, Google callback, accountant sharing) send only the anon key, so **in strict mode these Google features stop working**. You have two options:

| Option | How | Effect |
| --- | --- | --- |
| Keep the old deployment | Don't deploy `google-auth` yet | Old behaviour and old exposure. |
| Deploy in legacy mode | `supabase secrets set GOOGLE_AUTH_TRUST_BODY_BUSINESS=true`, then deploy | Same behaviour as today, plus a log warning on every unverified call. |
| Deploy strict (recommended once possible) | Sign managers in with Supabase Auth and link `employees.auth_user_id`, unset the flag, then deploy | Closes the cross-business access. |

**Verify:**
- In strict mode, call the function with only the anon key and `{"action":"get_url","business_id":"<any>"}`. It should answer 401.
- With a signed-in manager's access token it should answer 200.

## `process-sms-queue`

**Before:** it had no caller check, so anyone could make it send every pending row in `sms_queue`.

**Now:** the request must carry either of these:
- `Authorization: Bearer <service-role key>`;
- `x-cron-secret: <value of SMS_QUEUE_CRON_SECRET>`, after `supabase secrets set SMS_QUEUE_CRON_SECRET=<random value>`.

Nothing in this repo triggers it, so update whatever schedules it (dashboard cron, database webhook or external scheduler) to send one of those headers **before** deploying. Otherwise queued SMS stop going out.

**Verify:** a call with only the anon key answers 401, and the scheduled call still answers 200 (`{"message":"No pending SMS"}` or a `processed` count).

## Tests

`deno test supabase/functions/_shared/callerContext.test.ts` covers the decision logic. `deno check supabase/functions/google-auth/index.ts supabase/functions/process-sms-queue/index.ts` type-checks both functions.
