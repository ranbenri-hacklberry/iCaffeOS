// GoTrue Send SMS Hook -> GlobalSMS.
// Never logs the OTP, API key, or raw phone. Default is dry-run.
// GLOBAL_SMS_API_KEY in supabase/.env MUST be single-quoted: the key contains
// # and $, and an unquoted env value is truncated (errDesc "e 1" from GlobalSMS).
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0';

const APPROVED_TEST_DIGITS = '972548317887';
const PER_PHONE_COOLDOWN_MS = 60 * 1000;
const PER_PHONE_WINDOW_MS = 15 * 60 * 1000;
const PER_PHONE_WINDOW_MAX = 3;
const GLOBAL_HOUR_MAX = 10;

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function hookError(http_code: number, message: string) {
  return json({ error: { http_code, message } }, http_code);
}

function digitsOf(phone: string) {
  return String(phone || '').replace(/\D/g, '');
}

/** GlobalSMS expects a local Israeli 0-prefixed destination (054...), not +972. */
function toSmsDestination(phone: string) {
  let d = digitsOf(phone);
  if (d.startsWith('972') && d.length >= 12) d = `0${d.slice(3)}`;
  return d;
}

function maskPhone(phone: string) {
  const d = digitsOf(phone);
  if (d.length < 4) return '***';
  return `***${d.slice(-4)}`;
}

function isApprovedTestPhone(phone: string) {
  return digitsOf(phone) === APPROVED_TEST_DIGITS || digitsOf(phone) === `0${APPROVED_TEST_DIGITS.slice(3)}`;
}

async function sha256Hex(value: string) {
  const data = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function verifyHookPayload(rawBody: string, headers: Headers) {
  const hookSecret = Deno.env.get('SEND_SMS_HOOK_SECRET') || '';
  if (!hookSecret) throw new Error('missing_hook_secret');
  const base64Secret = hookSecret.replace(/^v1,whsec_/, '');
  const wh = new Webhook(base64Secret);
  const headerMap: Record<string, string> = {};
  headers.forEach((value, key) => {
    headerMap[key] = value;
  });
  return wh.verify(rawBody, headerMap) as {
    user?: { phone?: string; id?: string };
    sms?: { otp?: string };
  };
}

async function rateLimit(admin: ReturnType<typeof createClient>, phoneHash: string) {
  const now = Date.now();
  const { data: recent, error } = await admin
    .from('otp_sms_send_log')
    .select('created_at')
    .eq('phone_hash', phoneHash)
    .gte('created_at', new Date(now - PER_PHONE_WINDOW_MS).toISOString())
    .order('created_at', { ascending: false });
  if (error) {
    console.error('[send-sms-hook] rate-limit read failed');
    return { ok: false, reason: 'rate_limit_store' };
  }
  const rows = recent || [];
  if (rows[0] && now - new Date(rows[0].created_at).getTime() < PER_PHONE_COOLDOWN_MS) {
    return { ok: false, reason: 'cooldown' };
  }
  if (rows.length >= PER_PHONE_WINDOW_MAX) {
    return { ok: false, reason: 'phone_window' };
  }
  const { count, error: countErr } = await admin
    .from('otp_sms_send_log')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', new Date(now - 60 * 60 * 1000).toISOString());
  if (countErr) {
    console.error('[send-sms-hook] global rate-limit read failed');
    return { ok: false, reason: 'rate_limit_store' };
  }
  if ((count || 0) >= GLOBAL_HOUR_MAX) {
    return { ok: false, reason: 'global_hour' };
  }
  return { ok: true };
}

async function realSendCount(admin: ReturnType<typeof createClient>) {
  const { count, error } = await admin
    .from('otp_sms_send_log')
    .select('id', { count: 'exact', head: true })
    .eq('dry_run', false)
    .eq('outcome', 'sent');
  if (error) throw new Error('real_send_count_failed');
  return count || 0;
}

async function logSend(
  admin: ReturnType<typeof createClient>,
  phoneHash: string,
  dryRun: boolean,
  outcome: string,
) {
  const { error } = await admin.from('otp_sms_send_log').insert({
    phone_hash: phoneHash,
    dry_run: dryRun,
    outcome,
  });
  if (error) console.error('[send-sms-hook] audit insert failed');
}

async function sendGlobalSms(phone: string, message: string) {
  const apiKey = Deno.env.get('GLOBAL_SMS_API_KEY') || '';
  const originator = Deno.env.get('GLOBAL_SMS_ORIGINATOR') || '';
  const base = (Deno.env.get('GLOBAL_SMS_API_URL') || 'https://sapi.itnewsletter.co.il/api/restApiSms').replace(/\/$/, '');
  if (!apiKey || !originator) throw new Error('missing_provider_config');
  const dest = toSmsDestination(phone);
  const res = await fetch(`${base}/sendSmsToRecipients`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      ApiKey: apiKey,
      txtOriginator: originator,
      destinations: dest,
      txtSMSmessage: message,
      dteToDeliver: '',
      txtAddInf: '',
    }),
  });
  const text = await res.text();
  if (text.trim().startsWith('<')) throw new Error(`provider_html:${res.status}`);
  let parsed: { success?: boolean | string; errDesc?: string; result?: unknown } | null = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`provider_nonjson:${res.status}:${text.slice(0, 80)}`);
  }
  const ok = parsed.success === true || parsed.success === 'true';
  if (!ok) {
    throw new Error(`provider_failed:http=${res.status};success=${parsed.success};result=${parsed.result};errDesc=${String(parsed.errDesc || '').slice(0, 160)};destLen=${dest.length};destPrefix=${dest.slice(0, 2)}`);
  }
  return true;
}


async function probeBalance() {
  const apiKey = Deno.env.get('GLOBAL_SMS_API_KEY') || '';
  const base = (Deno.env.get('GLOBAL_SMS_API_URL') || 'https://sapi.itnewsletter.co.il/api/restApiSms').replace(/\/$/, '');
  console.info(`[send-sms-hook] boot keyLen=${apiKey.length} originatorLen=${(Deno.env.get('GLOBAL_SMS_ORIGINATOR') || '').length} urlSet=${Boolean(base)}`);
  if (!apiKey) return;
  try {
    const res = await fetch(`${base}/getBalance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ ApiKey: apiKey }),
    });
    const parsed = JSON.parse(await res.text());
    console.info(`[send-sms-hook] boot getBalance http=${res.status} success=${parsed?.success} result=${parsed?.result} errDesc=${String(parsed?.errDesc || '').slice(0, 80)}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 120) : 'unknown';
    console.error(`[send-sms-hook] boot getBalance failed: ${msg}`);
  }
}

void probeBalance();

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200 });
  if (req.method !== 'POST') return hookError(405, 'method_not_allowed');

  const rawBody = await req.text();
  let payload: { user?: { phone?: string }; sms?: { otp?: string } };
  try {
    payload = verifyHookPayload(rawBody, req.headers);
  } catch (err) {
    console.error('[send-sms-hook] webhook verify failed');
    return hookError(401, 'invalid_hook_signature');
  }

  const phone = String(payload?.user?.phone || '');
  const otp = String(payload?.sms?.otp || '');
  if (!phone || !otp) return hookError(400, 'missing_phone_or_otp');

  const dryRunEnv = Deno.env.get('OTP_SMS_DRY_RUN') !== '0';
  const allowOneReal = Deno.env.get('OTP_SMS_ALLOW_ONE_REAL') === '1';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || 'http://127.0.0.1:54321';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!serviceKey) return hookError(500, 'missing_service_role');
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const phoneHash = await sha256Hex(digitsOf(phone));
  const limited = await rateLimit(admin, phoneHash);
  if (!limited.ok) {
    await logSend(admin, phoneHash, true, `blocked:${limited.reason}`);
    console.info(`[send-sms-hook] blocked ${maskPhone(phone)} reason=${limited.reason}`);
    return hookError(429, 'rate_limited');
  }

  const wantReal = !dryRunEnv && allowOneReal;
  if (wantReal) {
    if (!isApprovedTestPhone(phone)) {
      await logSend(admin, phoneHash, true, 'blocked:not_approved_number');
      console.info(`[send-sms-hook] real send blocked for ${maskPhone(phone)} (not the approved test number)`);
      return hookError(403, 'number_not_allowed');
    }
    const already = await realSendCount(admin);
    if (already >= 1) {
      await logSend(admin, phoneHash, true, 'blocked:one_real_cap');
      console.info('[send-sms-hook] hard cap: one real SMS already sent');
      return hookError(429, 'real_send_cap');
    }
    const message = `הקוד שלך ל-iCaffeOS: ${otp}`;
    try {
      await sendGlobalSms(phone, message);
    } catch (err) {
      const hint = err instanceof Error ? err.message.replace(/provider_failed:?/, '').slice(0, 120) : '';
      await logSend(admin, phoneHash, false, 'provider_error');
      console.error(`[send-sms-hook] provider error for ${maskPhone(phone)} ${hint}`);
      return hookError(500, 'provider_error');
    }
    await logSend(admin, phoneHash, false, 'sent');
    console.info(`[send-sms-hook] REAL sent to ${maskPhone(phone)}`);
    return json({});
  }

  await logSend(admin, phoneHash, true, 'dry_run');
  console.info(`[send-sms-hook] dry-run; not sent to ${maskPhone(phone)}`);
  return json({});
});
