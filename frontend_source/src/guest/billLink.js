/**
 * The per-visit "bill" QR the waiter/host shows on her device for an OPEN table:
 *   <base_url>/t/<table code>?s=<session_token>
 * Scanning it stores the visit token in the guest's browser (guestConfig.saveGuestToken) → bill + pay (+ order).
 * When the visit closes the token stops working and the same page falls back to the view-only menu.
 * The token comes from staff_table_guest_link (staff-only RPC). If it is not deployed / offline, we fall back to the
 * plain table URL (then the guest sees the bill only while the table is open and require_staff_qr is off).
 */
import { supabase } from '@/lib/supabase';
import { createSettingsRemote } from '@/lib/devices/deviceRegistry';
import { loadGuestSettings, loadGuestSettingsLocal } from './guestConfig';

export function billUrl({ base, code, token }) {
  const b = String(base || '').replace(/\/$/, '');
  return `${b}/t/${code}${token ? `?s=${encodeURIComponent(token)}` : ''}`;
}

export async function buildBillQr({ businessId, table, rpc = (n, a) => supabase.rpc(n, a), settingsLoader, origin = (typeof window !== 'undefined' ? window.location.origin : ''), toDataUrl } = {}) {
  let s = loadGuestSettingsLocal(businessId);
  if (!s.table_codes?.[table.id]) {
    try { s = await (settingsLoader ? settingsLoader(businessId) : loadGuestSettings(businessId, createSettingsRemote(supabase))); } catch { /* offline */ }
  }
  const code = s.table_codes?.[table.id];
  if (!code) return { error: 'לשולחן עוד אין קוד QR (הגדרות › הזמנה מהשולחן).' };
  let token = null;
  try { const r = await rpc('staff_table_guest_link', { p_table_id: table.id }); token = r?.data?.session_token || r?.session_token || null; } catch { /* not deployed */ }
  const url = billUrl({ base: s.base_url || origin, code, token });
  let dataUrl = null;
  try {
    const enc = toDataUrl || (await import('qrcode')).default.toDataURL;
    dataUrl = await enc(url, { margin: 1, width: 320, errorCorrectionLevel: 'M' });
  } catch { /* keep url */ }
  return { url, dataUrl, tokenBound: !!token };
}
