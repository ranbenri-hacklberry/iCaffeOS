import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { supabase } from '@/lib/supabase';
import { getWebAuthnRpId, isWebAuthnAvailable } from '@/lib/secureContext';

export { isWebAuthnAvailable };

const SAFE_ERROR_MESSAGE_LEN = 180;

function logWebAuthnEvent(event, details = {}) {
  if (typeof console === 'undefined' || !console.info) return;
  const safe = { event, reason: details.reason, errorName: details.errorName };
  console.info('[webauthn]', safe);
}

async function readInvokePayload(data, error) {
  if (data && typeof data === 'object') return data;
  const context = error?.context;
  if (context && typeof context.json === 'function' && !context.bodyUsed) {
    try {
      return await context.json();
    } catch {
      return null;
    }
  }
  return null;
}

async function invoke(action, body = {}) {
  const { data, error } = await supabase.functions.invoke('webauthn', {
    body: { action, rpId: getWebAuthnRpId(), origin: typeof window !== 'undefined' ? window.location.origin : '', ...body },
  });
  const payload = await readInvokePayload(data, error);
  if (payload && payload.ok === true) return payload;
  if (payload && payload.ok === false) {
    logWebAuthnEvent('invoke_rejected', { reason: payload.reason, errorName: payload.errorName });
    return {
      ok: false,
      reason: payload.reason || 'error',
      errorName: payload.errorName || error?.name,
      errorMessage: payload.errorMessage,
    };
  }
  const reason = error?.message?.includes('not found') ? 'rpc_missing' : 'error';
  const errorName = error?.name || 'FunctionsError';
  logWebAuthnEvent('invoke_error', { reason, errorName });
  return { ok: false, reason, errorName };
}

/** Classify a browser WebAuthn exception without leaking credential material. */
export function classifyClientWebAuthnError(error, operation = 'register') {
  const errorName = error?.name || error?.code || 'Error';
  const rawMessage = String(error?.message || '').slice(0, SAFE_ERROR_MESSAGE_LEN);
  let reason = 'canceled_or_failed';
  if (errorName === 'InvalidStateError') reason = 'already_registered';
  else if (errorName === 'NotAllowedError' || errorName === 'AbortError') reason = 'not_allowed';
  else if (errorName === 'NotSupportedError' || errorName === 'ConstraintError') reason = 'not_supported';
  else if (errorName === 'SecurityError') reason = 'security_error';
  else if (errorName === 'NotReadableError' || errorName === 'UnknownError') reason = 'authenticator_error';
  logWebAuthnEvent(`${operation}_client_error`, { reason, errorName });
  return { ok: false, reason, errorName, errorMessage: rawMessage, operation };
}

export function passkeyErrorMessage(result, translate = (s) => s, operation = 'register') {
  const name = result?.errorName ? ` (${result.errorName})` : '';
  const reason = result?.reason;
  if (reason === 'insecure_or_unavailable') {
    return operation === 'assert'
      ? translate('כדי להיכנס עם טביעת אצבע צריך חיבור מאובטח (HTTPS).')
      : translate('כדי לשמור טביעת אצבע צריך חיבור מאובטח (HTTPS).');
  }
  if (reason === 'migration_not_applied' || reason === 'rpc_missing') {
    return translate('מפתח הגישה יוצע אחרי שההגירה תאושר ותוחל.');
  }
  if (reason === 'not_authenticated') {
    return translate('יש להיכנס פעם אחת עם Google או עם קוד, ואז אפשר להשתמש בטביעת האצבע.');
  }
  if (reason === 'already_registered') {
    return translate('טביעת האצבע כבר שמורה במכשיר הזה.');
  }
  if (reason === 'not_allowed') {
    return translate('הדפדפן דחה את הבקשה. לחצו שוב מיד, או בדקו את הגדרות טביעת האצבע ב-Safari.{0}', name);
  }
  if (reason === 'not_supported') {
    return translate('המכשיר הזה לא תומך בשמירת טביעת אצבע באפליקציית Safari הזו.{0}', name);
  }
  if (reason === 'security_error') {
    return translate('שמירת טביעת האצבע נחסמה בגלל כתובת האתר. צריך HTTPS באותה כתובת.{0}', name);
  }
  if (reason === 'challenge_expired' || reason === 'bad_origin' || reason === 'rp_origin_mismatch') {
    return translate('פג תוקף האימות או שהכתובת לא תואמת. נסו שוב.{0}', name);
  }
  if (reason === 'verification_failed' || reason === 'store_failed') {
    return translate('השרת לא הצליח לשמור את טביעת האצבע. נסו שוב.{0}', name);
  }
  if (operation === 'sudo') {
    return translate('לא הצלחנו לאשר עם טביעת האצבע. אפשר לנסות שוב או לסרוק את הקוד במכשיר המנהל.{0}', name);
  }
  if (operation === 'assert') {
    return translate('לא הצלחנו להיכנס עם טביעת האצבע. אפשר להמשיך עם Google או עם קוד.{0}', name);
  }
  return translate('לא הצלחנו לשמור את טביעת האצבע כרגע.{0}', name);
}

export async function startRegisterOptions() {
  if (!isWebAuthnAvailable()) {
    return { ok: false, reason: 'insecure_or_unavailable' };
  }
  return invoke('start_register');
}

export async function startAssertOptions() {
  if (!isWebAuthnAvailable()) {
    return { ok: false, reason: 'insecure_or_unavailable' };
  }
  return invoke('start_assert');
}

/**
 * Complete registration with options that were already fetched.
 * Call this directly from a click handler so Safari still has a user gesture.
 */
export async function completePasskeyRegistration(start) {
  if (!start?.ok || !start.options) return start || { ok: false, reason: 'error' };
  try {
    const attResp = await startRegistration({ optionsJSON: start.options });
    return invoke('finish_register', { response: attResp });
  } catch (error) {
    return classifyClientWebAuthnError(error, 'register');
  }
}

export async function completePasskeyAssertion(start) {
  if (!start?.ok || !start.options) return start || { ok: false, reason: 'error' };
  try {
    const asrt = await startAuthentication({ optionsJSON: start.options });
    return invoke('finish_assert', { response: asrt });
  } catch (error) {
    return classifyClientWebAuthnError(error, 'assert');
  }
}

export async function registerPasskey(prefetched) {
  if (!isWebAuthnAvailable()) {
    return { ok: false, reason: 'insecure_or_unavailable' };
  }
  const start = prefetched?.ok && prefetched.options ? prefetched : await startRegisterOptions();
  return completePasskeyRegistration(start);
}

export async function assertPasskey(prefetched) {
  if (!isWebAuthnAvailable()) {
    return { ok: false, reason: 'insecure_or_unavailable' };
  }
  const start = prefetched?.ok && prefetched.options ? prefetched : await startAssertOptions();
  return completePasskeyAssertion(start);
}
