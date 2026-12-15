/**
 * Guest-side API (unauthenticated phone). EVERYTHING goes through SECURITY DEFINER RPCs from
 * supabase/migrations-proposed/20261204190000_host_table_sessions.sql — a guest has no table access at all.
 * The printed QR only carries a short static table code; ordering/paying needs the session_token of the OPEN table_session.
 *   guest_resolve_table(p_code)                     → { ok, business_id, business_name, table_id, table_label }
 *   guest_join_table(p_code)                        → { ok, state:'open'|'closed', session_token? }
 *   guest_menu(p_business_id)                       → { business, enabled, payment_enabled, categories, items }
 *   guest_table_state(p_code,p_session_token,p_payer) → { open, can_order, draft, order{number,stage,ahead}, pay{total,paid,balance,units[{key,paid,locked,mine}]...} } | { open:false, closed:true }
 *   guest_submit_draft(p_code,p_session_token,p_items,p_note)
 *   guest_lock_units(p_code,p_session_token,p_payer,p_units)   → { ok, attempt_id, expires_at, amount }  (60 s hold on ONLY those units)
 *   guest_release_units(p_code,p_session_token,p_payer,p_attempt,p_reason)
 *   guest_record_payment(p_code,p_session_token,p_payer,p_mode,p_attempt,p_equal_n,p_amount,p_tip,p_provider,p_provider_ref) → ledger row; closes the table at 100 %
 * The server re-checks everything (session open + token, flags, amounts, locked items, one open draft, rate limit).
 */
import { supabase } from '@/lib/supabase';

async function rpc(name, args, client = supabase) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw error;
  return data;
}

export const resolveTable = (code, client) => rpc('guest_resolve_table', { p_code: code }, client);
export const joinTable = (code, client) => rpc('guest_join_table', { p_code: code }, client);
export const fetchGuestMenu = (businessId, client) => rpc('guest_menu', { p_business_id: businessId }, client);
export const fetchTableState = ({ code, token, payer }, client) => rpc('guest_table_state', { p_code: code, p_session_token: token || '', p_payer: payer || null }, client);
export const submitDraft = ({ code, token, items, note }, client) =>
  rpc('guest_submit_draft', { p_code: code, p_session_token: token || '', p_items: items, p_note: note || '' }, client);
export const lockUnits = ({ code, token, payer, units }, client) =>
  rpc('guest_lock_units', { p_code: code, p_session_token: token || '', p_payer: payer, p_units: units }, client);
export const releaseUnits = ({ code, token, payer, attemptId, reason }, client) =>
  rpc('guest_release_units', { p_code: code, p_session_token: token || '', p_payer: payer, p_attempt: attemptId, p_reason: reason || 'cancelled' }, client);
export const recordPayment = ({ code, token, payer, attemptId, plan, tip, provider, providerRef }, client) =>
  rpc('guest_record_payment', {
    p_code: code, p_session_token: token || '', p_payer: payer, p_mode: plan.mode, p_attempt: attemptId || null, p_equal_n: plan.equalN || null,
    p_amount: plan.amount, p_tip: tip, p_provider: provider, p_provider_ref: providerRef,
  }, client);

/** Order status shown to the guest. Mirrors what the kitchen screen (KDS) knows. */
export const ORDER_STAGES = [
  { id: 'received', label: 'התקבלה' },
  { id: 'preparing', label: 'בהכנה' },
  { id: 'ready', label: 'מוכנה' },
  { id: 'served', label: 'הוגשה' },
];
export const stageIndex = (s) => Math.max(0, ORDER_STAGES.findIndex((x) => x.id === s));

export const draftTotal = (items) => Math.round((items || []).reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0) * 100) / 100;
