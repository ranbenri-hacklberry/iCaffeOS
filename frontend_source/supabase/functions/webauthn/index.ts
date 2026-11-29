// Local-only WebAuthn start/finish helper. Do not deploy to production
// until the unapplied migration is approved and a restore point exists.
// Intended to run with: supabase functions serve webauthn --env-file (gitignored).
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json();
    const action = body?.action;
    // Placeholder: real @simplewebauthn/server verification is wired
    // after the webauthn tables migration is applied on the local DB.
    return new Response(
      JSON.stringify({
        ok: false,
        reason: 'migration_not_applied',
        action,
        message: 'Passkey tables are not applied yet. Approve the migration first.',
      }),
      { headers: { ...cors, 'Content-Type': 'application/json' }, status: 501 },
    );
  } catch (error) {
    return new Response(JSON.stringify({ ok: false, reason: 'error' }), {
      headers: { ...cors, 'Content-Type': 'application/json' },
      status: 400,
    });
  }
});
