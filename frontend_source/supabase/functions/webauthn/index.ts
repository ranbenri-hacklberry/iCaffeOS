// Local WebAuthn registration + assertion.
// Uses existing webauthn_credentials / webauthn_challenges / employee_auth_identities
// via the service role (RLS is enabled and client roles are revoked).
// Bind with: supabase functions serve webauthn  (Kong stays on 127.0.0.1:54321)
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from 'npm:@simplewebauthn/server@11.0.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ALLOWED_RP_IDS = new Set(['localhost', '127.0.0.1', 'max.tail9a5357.ts.net']);
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function resolveRpId(hostname: string | null | undefined) {
  if (!hostname) return null;
  if (hostname === '127.0.0.1') return 'localhost';
  if (ALLOWED_RP_IDS.has(hostname)) return hostname;
  if (hostname.endsWith('.ts.net')) return hostname;
  return null;
}

function resolveRpAndOrigin(body: { rpId?: string; origin?: string }) {
  let originHost: string | null = null;
  let origin = String(body?.origin || '');
  try {
    const url = new URL(origin);
    originHost = url.hostname;
    const localHttp = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
    if (url.protocol !== 'https:' && !localHttp) origin = '';
  } catch {
    origin = '';
  }
  const rpId = resolveRpId(body?.rpId || originHost);
  if (!rpId || !origin) return { ok: false as const, reason: 'bad_origin' };
  const originUrl = new URL(origin);
  if (resolveRpId(originUrl.hostname) !== rpId && !(rpId === 'localhost' && (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1'))) {
    return { ok: false as const, reason: 'rp_origin_mismatch' };
  }
  return { ok: true as const, rpId, origin };
}

function toBase64Url(value: Uint8Array | ArrayBuffer | string) {
  if (typeof value === 'string') return value;
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function adminClient() {
  const url = Deno.env.get('SUPABASE_URL') || 'http://127.0.0.1:54321';
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!key) throw new Error('missing_service_role');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function requireUser(req: Request) {
  const header = req.headers.get('Authorization') || '';
  const jwt = header.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return { ok: false as const, reason: 'not_authenticated' };
  const supabase = adminClient();
  const { data, error } = await supabase.auth.getUser(jwt);
  if (error || !data?.user) return { ok: false as const, reason: 'not_authenticated' };
  return { ok: true as const, user: data.user, supabase };
}

async function storeChallenge(supabase: ReturnType<typeof adminClient>, row: {
  auth_user_id: string;
  kind: 'register' | 'assert';
  challenge: string;
  rp_id: string;
}) {
  await supabase
    .from('webauthn_challenges')
    .update({ consumed_at: new Date().toISOString() })
    .eq('auth_user_id', row.auth_user_id)
    .eq('kind', row.kind)
    .is('consumed_at', null);
  const { data, error } = await supabase
    .from('webauthn_challenges')
    .insert({
      auth_user_id: row.auth_user_id,
      kind: row.kind,
      challenge: row.challenge,
      rp_id: row.rp_id,
      expires_at: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
    })
    .select('id, challenge, expires_at')
    .single();
  if (error) throw error;
  return data;
}

async function consumeChallenge(supabase: ReturnType<typeof adminClient>, userId: string, kind: 'register' | 'assert') {
  const { data, error } = await supabase
    .from('webauthn_challenges')
    .select('id, challenge, rp_id, expires_at, consumed_at')
    .eq('auth_user_id', userId)
    .eq('kind', kind)
    .is('consumed_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (new Date(data.expires_at).getTime() < Date.now()) return null;
  await supabase
    .from('webauthn_challenges')
    .update({ consumed_at: new Date().toISOString() })
    .eq('id', data.id);
  return data;
}

async function employeeIdForUser(supabase: ReturnType<typeof adminClient>, authUserId: string) {
  const { data } = await supabase
    .from('employee_auth_identities')
    .select('employee_id')
    .eq('auth_user_id', authUserId)
    .maybeSingle();
  return data?.employee_id ?? null;
}

async function startRegister(req: Request, body: Record<string, unknown>) {
  const auth = await requireUser(req);
  if (!auth.ok) {
    console.info(`[webauthn] start_register failed reason=${auth.reason}`);
    return json({ ok: false, reason: auth.reason }, 401);
  }
  const ctx = resolveRpAndOrigin(body as { rpId?: string; origin?: string });
  if (!ctx.ok) {
    console.info(`[webauthn] start_register failed reason=${ctx.reason}`);
    return json({ ok: false, reason: ctx.reason }, 400);
  }

  const { data: existing } = await auth.supabase
    .from('webauthn_credentials')
    .select('credential_id, transports')
    .eq('auth_user_id', auth.user.id);

  const options = await generateRegistrationOptions({
    rpName: 'iCaffeOS',
    rpID: ctx.rpId,
    userName: auth.user.email || auth.user.phone || auth.user.id,
    userDisplayName: auth.user.email || auth.user.phone || 'employee',
    userID: new TextEncoder().encode(auth.user.id),
    attestationType: 'none',
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
    excludeCredentials: (existing || []).map((row) => ({
      id: row.credential_id,
      type: 'public-key' as const,
      transports: row.transports || undefined,
    })),
  });

  await storeChallenge(auth.supabase, {
    auth_user_id: auth.user.id,
    kind: 'register',
    challenge: options.challenge,
    rp_id: ctx.rpId,
  });

  console.info(`[webauthn] start_register ok rpId=${ctx.rpId}`);
  return json({ ok: true, options });
}

async function finishRegister(req: Request, body: Record<string, unknown>) {
  const auth = await requireUser(req);
  if (!auth.ok) return json({ ok: false, reason: auth.reason }, 401);
  const ctx = resolveRpAndOrigin(body as { rpId?: string; origin?: string });
  if (!ctx.ok) return json({ ok: false, reason: ctx.reason }, 400);
  const challengeRow = await consumeChallenge(auth.supabase, auth.user.id, 'register');
  if (!challengeRow) return json({ ok: false, reason: 'challenge_expired' }, 400);

  const verification = await verifyRegistrationResponse({
    response: body.response as never,
    expectedChallenge: challengeRow.challenge,
    expectedOrigin: ctx.origin,
    expectedRPID: challengeRow.rp_id || ctx.rpId,
    requireUserVerification: false,
  });
  if (!verification.verified) {
    console.info('[webauthn] verification_failed');
    return json({ ok: false, reason: 'verification_failed' }, 400);
  }

  const info = verification.registrationInfo || ({} as Record<string, unknown>);
  const credential = (info as { credential?: { id?: string; publicKey?: Uint8Array; counter?: number; transports?: string[] } }).credential;
  const credentialId = credential?.id || toBase64Url((info as { credentialID?: Uint8Array }).credentialID || new Uint8Array());
  const publicKeyBytes = credential?.publicKey || (info as { credentialPublicKey?: Uint8Array }).credentialPublicKey;
  const signCount = credential?.counter ?? (info as { counter?: number }).counter ?? 0;
  if (!credentialId || !publicKeyBytes) return json({ ok: false, reason: 'verification_failed' }, 400);

  const employeeId = await employeeIdForUser(auth.supabase, auth.user.id);
  const { error } = await auth.supabase.from('webauthn_credentials').insert({
    auth_user_id: auth.user.id,
    employee_id: employeeId,
    credential_id: credentialId,
    public_key: toBase64Url(publicKeyBytes as Uint8Array),
    sign_count: signCount,
    transports: credential?.transports || (body.response as { response?: { transports?: string[] } })?.response?.transports || null,
    device_type: (info as { credentialDeviceType?: string }).credentialDeviceType || null,
    backed_up: (info as { credentialBackedUp?: boolean }).credentialBackedUp ?? null,
  });
  if (error) return json({ ok: false, reason: 'store_failed' }, 500);
  console.info(`[webauthn] registered credential employee=${employeeId || 'none'}`);
  return json({ ok: true, employee_id: employeeId });
}

function normalizePhoneE164(input: string) {
  const raw = String(input || '').trim();
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) {
    const rest = digits.slice(1).replace(/\D/g, '');
    return rest ? `+${rest}` : '';
  }
  const d = digits.replace(/\D/g, '');
  if (d.startsWith('972')) return `+${d}`;
  if (d.startsWith('0') && d.length >= 9) return `+972${d.slice(1)}`;
  if (d.length === 9 && d.startsWith('5')) return `+972${d}`;
  return d ? `+${d}` : '';
}

function phonesMatch(a: string, b: string) {
  const left = normalizePhoneE164(a);
  const right = normalizePhoneE164(b);
  return Boolean(left && right && left === right);
}

async function findEmployeeRow(supabase: ReturnType<typeof adminClient>, user: { id: string; phone?: string; email?: string }) {
  const { data: byId } = await supabase
    .from('employees')
    .select('id, auth_user_id, phone, whatsapp_phone, email')
    .eq('auth_user_id', user.id)
    .maybeSingle();
  if (byId) return byId;
  const { data: rows } = await supabase
    .from('employees')
    .select('id, auth_user_id, phone, whatsapp_phone, email, is_active')
    .eq('is_active', true);
  const list = rows || [];
  if (user.phone) {
    const byPhone = list.find((row) => phonesMatch(row.phone, user.phone || '') || phonesMatch(row.whatsapp_phone, user.phone || ''));
    if (byPhone) return byPhone;
  }
  if (user.email) {
    const email = String(user.email).trim().toLowerCase();
    const byEmail = list.find((row) => String(row.email || '').trim().toLowerCase() === email);
    if (byEmail) return byEmail;
  }
  return null;
}

async function linkIdentity(req: Request, _body: Record<string, unknown>) {
  const auth = await requireUser(req);
  if (!auth.ok) return json({ ok: false, reason: auth.reason }, 401);
  const employee = await findEmployeeRow(auth.supabase, {
    id: auth.user.id,
    phone: auth.user.phone,
    email: auth.user.email,
  });
  if (!employee) return json({ ok: false, reason: 'employee_not_found' }, 404);

  const phoneE164 = normalizePhoneE164(auth.user.phone || employee.phone || employee.whatsapp_phone || '');
  const { error: upsertError } = await auth.supabase.from('employee_auth_identities').upsert({
    employee_id: employee.id,
    auth_user_id: auth.user.id,
    phone_e164: phoneE164 || null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'employee_id' });
  if (upsertError) {
    console.error('[webauthn] link identity upsert failed');
    return json({ ok: false, reason: 'store_failed' }, 500);
  }
  if (!employee.auth_user_id || employee.auth_user_id === auth.user.id) {
    await auth.supabase.from('employees').update({ auth_user_id: auth.user.id }).eq('id', employee.id);
  }
  await auth.supabase
    .from('webauthn_credentials')
    .update({ employee_id: employee.id })
    .eq('auth_user_id', auth.user.id)
    .is('employee_id', null);
  console.info(`[webauthn] linked employee`);
  return json({ ok: true, employee_id: employee.id });
}

async function issueEmailSession(supabase: ReturnType<typeof adminClient>, userId: string) {
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error || !data?.user?.email) return {};
  const link = await supabase.auth.admin.generateLink({ type: 'magiclink', email: data.user.email });
  const hashed = link.data?.properties?.hashed_token;
  if (link.error || !hashed) return {};
  return { token_hash: hashed, email: data.user.email };
}

function challengeFromAssertion(response: Record<string, unknown> | undefined) {
  const inner = (response?.response || response || {}) as { clientDataJSON?: string };
  const encoded = inner.clientDataJSON;
  if (!encoded || typeof encoded !== 'string') return '';
  try {
    const json = JSON.parse(new TextDecoder().decode(fromBase64Url(encoded))) as { challenge?: string };
    return String(json.challenge || '');
  } catch {
    return '';
  }
}

async function consumeChallengeByValue(supabase: ReturnType<typeof adminClient>, challenge: string, rpId: string) {
  if (!challenge) return null;
  const { data, error } = await supabase
    .from('webauthn_challenges')
    .select('id, challenge, rp_id, expires_at, consumed_at, auth_user_id')
    .eq('kind', 'assert')
    .eq('challenge', challenge)
    .is('consumed_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  if (data.rp_id && data.rp_id !== rpId) return null;
  if (new Date(data.expires_at).getTime() < Date.now()) return null;
  await supabase.from('webauthn_challenges').update({ consumed_at: new Date().toISOString() }).eq('id', data.id);
  return data;
}

async function startAssert(req: Request, body: Record<string, unknown>) {
  const ctx = resolveRpAndOrigin(body as { rpId?: string; origin?: string });
  if (!ctx.ok) return json({ ok: false, reason: ctx.reason }, 400);
  const supabase = adminClient();
  const auth = await requireUser(req);

  let allowCredentials: { id: string; type: 'public-key'; transports?: string[] }[] | undefined;
  let authUserId: string | null = null;
  if (auth.ok) {
    authUserId = auth.user.id;
    const { data: existing } = await supabase
      .from('webauthn_credentials')
      .select('credential_id, transports')
      .eq('auth_user_id', auth.user.id);
    allowCredentials = (existing || []).map((row) => ({
      id: row.credential_id,
      type: 'public-key' as const,
      transports: row.transports || undefined,
    }));
  }

  const options = await generateAuthenticationOptions({
    rpID: ctx.rpId,
    userVerification: 'preferred',
    allowCredentials,
  });

  await supabase.from('webauthn_challenges').insert({
    auth_user_id: authUserId,
    kind: 'assert',
    challenge: options.challenge,
    rp_id: ctx.rpId,
    expires_at: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
  });

  console.info('[webauthn] start_assert ok');
  return json({ ok: true, options });
}

async function finishAssert(req: Request, body: Record<string, unknown>) {
  const ctx = resolveRpAndOrigin(body as { rpId?: string; origin?: string });
  if (!ctx.ok) return json({ ok: false, reason: ctx.reason }, 400);
  const supabase = adminClient();
  const auth = await requireUser(req);

  const response = body.response as { id?: string; rawId?: string };
  const credentialId = response?.id || response?.rawId;
  if (!credentialId) return json({ ok: false, reason: 'missing_credential' }, 400);

  let challengeRow = null;
  if (auth.ok) {
    challengeRow = await consumeChallenge(supabase, auth.user.id, 'assert');
  }
  if (!challengeRow) {
    challengeRow = await consumeChallengeByValue(supabase, challengeFromAssertion(body.response as Record<string, unknown>), ctx.rpId);
  }
  if (!challengeRow) return json({ ok: false, reason: 'challenge_expired' }, 400);

  let credQuery = supabase
    .from('webauthn_credentials')
    .select('id, auth_user_id, employee_id, credential_id, public_key, sign_count, transports')
    .eq('credential_id', credentialId);
  if (auth.ok) credQuery = credQuery.eq('auth_user_id', auth.user.id);
  const { data: cred } = await credQuery.maybeSingle();
  if (!cred) return json({ ok: false, reason: 'unknown_credential' }, 400);

  const transports = Array.isArray(cred.transports)
    ? cred.transports
    : (typeof cred.transports === 'string' && cred.transports ? [cred.transports] : undefined);
  // @simplewebauthn/server v11 expects `credential`, not the old `authenticator` shape.
  const verification = await verifyAuthenticationResponse({
    response: body.response as never,
    expectedChallenge: challengeRow.challenge,
    expectedOrigin: ctx.origin,
    expectedRPID: challengeRow.rp_id || ctx.rpId,
    requireUserVerification: false,
    credential: {
      id: cred.credential_id,
      publicKey: fromBase64Url(cred.public_key),
      counter: Number(cred.sign_count) || 0,
      transports,
    },
  } as never);
  if (!verification.verified) {
    console.info('[webauthn] verification_failed');
    return json({ ok: false, reason: 'verification_failed' }, 400);
  }

  const info = verification.authenticationInfo || ({} as { newCounter?: number });
  await supabase
    .from('webauthn_credentials')
    .update({
      sign_count: info.newCounter ?? cred.sign_count,
      last_used_at: new Date().toISOString(),
    })
    .eq('id', cred.id);

  const sessionBits = auth.ok ? {} : await issueEmailSession(supabase, cred.auth_user_id);
  console.info('[webauthn] assertion verified');
  return json({ ok: true, ...sessionBits });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json();
    const action = String(body?.action || '');
    if (action === 'start_register') return await startRegister(req, body);
    if (action === 'finish_register') return await finishRegister(req, body);
    if (action === 'start_assert') return await startAssert(req, body);
    if (action === 'finish_assert') return await finishAssert(req, body);
    if (action === 'link_identity') return await linkIdentity(req, body);
    return json({ ok: false, reason: 'unknown_action' }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'error';
    const reason = message === 'missing_service_role' ? 'misconfigured' : 'error';
    const name = error instanceof Error ? error.name : 'Error';
    const safeMessage = String(message).replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]').slice(0, 180);
    console.info(`[webauthn] handler error reason=${reason} name=${name} message=${safeMessage}`);
    // 200 so the browser client can read reason/errorName (non-2xx becomes FunctionsHttpError).
    return json({ ok: false, reason, errorName: name, errorMessage: safeMessage });
  }
});
