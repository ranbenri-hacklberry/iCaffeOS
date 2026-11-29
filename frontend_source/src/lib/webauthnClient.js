import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { supabase } from '@/lib/supabase';
import { getWebAuthnRpId, isWebAuthnAvailable } from '@/lib/secureContext';

export { isWebAuthnAvailable };

async function invoke(action, body = {}) {
  const { data, error } = await supabase.functions.invoke('webauthn', {
    body: { action, rpId: getWebAuthnRpId(), origin: typeof window !== 'undefined' ? window.location.origin : '', ...body },
  });
  if (error) {
    return { ok: false, reason: error.message?.includes('not found') ? 'rpc_missing' : 'error', error };
  }
  if (!data || data.ok !== true) {
    return { ok: false, reason: data?.reason || 'error', error: data };
  }
  return data;
}

export async function registerPasskey() {
  if (!isWebAuthnAvailable()) {
    return { ok: false, reason: 'insecure_or_unavailable' };
  }
  const start = await invoke('start_register');
  if (!start.ok || !start.options) return start;
  try {
    const attResp = await startRegistration(start.options);
    return invoke('finish_register', { response: attResp });
  } catch (error) {
    return { ok: false, reason: 'canceled_or_failed', error };
  }
}

export async function assertPasskey() {
  if (!isWebAuthnAvailable()) {
    return { ok: false, reason: 'insecure_or_unavailable' };
  }
  const start = await invoke('start_assert');
  if (!start.ok || !start.options) return start;
  try {
    const asrt = await startAuthentication(start.options);
    return invoke('finish_assert', { response: asrt });
  } catch (error) {
    return { ok: false, reason: 'canceled_or_failed', error };
  }
}
