import { supabase } from '@/lib/supabase';
import { DEVICE_TYPES } from './deviceTypes';
import { createSettingsRemote } from './deviceRegistry';
import { claimInvite, clearPending, getPending } from './pairing';

let inflight = null;

/** Where a freshly paired device goes: its type's landing, or the normal home for a full POS. */
export const landingFor = (type) => DEVICE_TYPES.find((d) => d.id === type)?.landing || '/mode-selection';

/**
 * Spend the pending pairing code (stored by /pair) for the signed-in business. Idempotent while running.
 * Resolves { ok, device } | { ok:false, reason } | null when nothing is pending.
 */
export function runPendingClaim({ businessId, remote = createSettingsRemote(supabase) } = {}) {
  if (inflight) return inflight;
  const pending = getPending();
  if (!pending) return Promise.resolve(null);
  if (!businessId) return Promise.resolve(null);
  if (pending.businessId !== String(businessId)) { clearPending(); return Promise.resolve({ ok: false, reason: 'wrong_business' }); }
  inflight = claimInvite({ businessId, code: pending.code, remote })
    .then((r) => { if (r.ok || r.reason !== 'offline') clearPending(); return r; })
    .finally(() => { inflight = null; });
  return inflight;
}
