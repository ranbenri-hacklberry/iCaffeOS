/**
 * Shared GlobalSMS helpers for the Studio local hook and unit tests.
 * Never log API keys, raw phones, or message text.
 */
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_GLOBAL_SMS_BASE = 'https://sapi.itnewsletter.co.il/api/restApiSms';
export const SEND_PATH = '/sendSmsToRecipients';

export function digitsOf(phone) {
  return String(phone || '').replace(/\D/g, '');
}

/** GlobalSMS expects a local Israeli 0-prefixed destination (054...), not +972. */
export function toSmsDestination(phone) {
  let d = digitsOf(phone);
  if (d.startsWith('972') && d.length >= 12) d = `0${d.slice(3)}`;
  return d;
}

export function maskPhone(phone) {
  const d = digitsOf(phone);
  if (d.length < 4) return '***';
  return `***${d.slice(-4)}`;
}

export function destPrefix(phone) {
  return toSmsDestination(phone).slice(0, 2);
}

/**
 * Read a value literally from env files (no dotenv-expand).
 * Required because GlobalSMS keys may contain `#` and `$`; Vite loadEnv
 * interpolates `$` and truncates the key (GlobalSMS errDesc "e 1").
 */
export function readQuotedEnvValue(name, { cwd = process.cwd(), files } = {}) {
  const list = files || [
    path.resolve(cwd, '.env.local'),
    path.resolve(cwd, '.env'),
    path.resolve(cwd, 'supabase/.env'),
  ];
  const pattern = new RegExp(`^${name}\\s*=\\s*(.*)$`, 'm');
  for (const file of list) {
    if (!fs.existsSync(file)) continue;
    const match = fs.readFileSync(file, 'utf8').match(pattern);
    if (!match) continue;
    let raw = match[1].trim();
    if (
      (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) ||
      (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2)
    ) {
      raw = raw.slice(1, -1);
    }
    if (raw) return raw;
  }
  return '';
}

export function resolveSmsProviderConfig(env = {}, options = {}) {
  const fileKey = readQuotedEnvValue('GLOBAL_SMS_API_KEY', options) || readQuotedEnvValue('SMS_API_KEY', options);
  const envKey = String(env.GLOBAL_SMS_API_KEY || env.SMS_API_KEY || process.env.GLOBAL_SMS_API_KEY || process.env.SMS_API_KEY || '').trim();
  // Prefer the literal file value. loadEnv/`env` may have expanded `$` in the key.
  const key = fileKey || envKey;
  const keySource = fileKey ? 'file' : envKey ? 'env' : 'missing';

  const fileOriginator = readQuotedEnvValue('GLOBAL_SMS_ORIGINATOR', options) || readQuotedEnvValue('SMS_ORIGINATOR', options);
  const envOriginator = String(env.GLOBAL_SMS_ORIGINATOR || env.SMS_ORIGINATOR || process.env.GLOBAL_SMS_ORIGINATOR || process.env.SMS_ORIGINATOR || '').trim();
  const originator = fileOriginator || envOriginator;
  const originatorSource = fileOriginator ? 'file' : envOriginator ? 'env' : 'missing';

  const fileUrl = readQuotedEnvValue('GLOBAL_SMS_API_URL', options);
  const envUrl = String(env.GLOBAL_SMS_API_URL || process.env.GLOBAL_SMS_API_URL || '').trim();
  const base = (fileUrl || envUrl || DEFAULT_GLOBAL_SMS_BASE).replace(/\/$/, '');

  return {
    key,
    originator,
    baseUrl: base,
    sendUrl: `${base}${SEND_PATH}`,
    hookConfigured: Boolean(key && originator),
    keyLen: key.length,
    originatorLen: originator.length,
    keySource,
    originatorSource,
  };
}

export function buildSendPayload({ apiKey, originator, dest, text }) {
  return {
    ApiKey: apiKey,
    txtOriginator: originator,
    destinations: dest,
    txtSMSmessage: text,
    dteToDeliver: '',
    txtAddInf: '',
  };
}

function maskErrDesc(value) {
  let s = String(value || '').slice(0, 160);
  s = s.replace(/0\d{8,9}/g, (m) => `***${m.slice(-4)}`);
  s = s.replace(/\+?972\d{8,9}/g, (m) => `***${m.slice(-4)}`);
  return s;
}

/**
 * Interpret a GlobalSMS sendSmsToRecipients response.
 * HTTP 200 alone is not success — the body carries success / errDesc / result.
 */
export function interpretGlobalSmsResponse(httpStatus, rawText) {
  const text = String(rawText ?? '');
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, error: 'empty_body', httpStatus };
  }
  if (trimmed.startsWith('<')) {
    return { ok: false, error: 'provider_html', httpStatus };
  }
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'provider_nonjson', httpStatus };
  }
  const ok = parsed.success === true || parsed.success === 'true';
  return {
    ok,
    error: ok ? undefined : 'provider_failed',
    httpStatus,
    success: parsed.success,
    result: parsed.result,
    errDesc: maskErrDesc(parsed.errDesc || ''),
  };
}

export function providerLogFields(interpretation, { dest, keyLen, originatorLen } = {}) {
  return {
    phone: dest ? maskPhone(dest) : undefined,
    destLen: dest ? toSmsDestination(dest).length : undefined,
    destPrefix: dest ? destPrefix(dest) : undefined,
    keyLen,
    originatorLen,
    http: interpretation.httpStatus,
    ok: interpretation.ok,
    success: interpretation.success,
    result: interpretation.result,
    errDesc: interpretation.errDesc,
    error: interpretation.error,
  };
}
