/**
 * Staff-side view of guest draft orders + guest payments, per business, in localStorage and shared live (floorSync).
 * UI-only cache until the migration's guest_draft_orders / table_payments exist; the server (RPC) is the writer of
 * new drafts/payments and broadcasts them as {t:'draft'} / {t:'pay'} messages.
 *   draft: { id, tableId, code, items[{id,name,price,quantity}], total, note, source:'guest_qr', status:'draft'|'confirmed'|'cancelled',
 *            createdAt, confirmedBy, confirmedAt, orderId, orderNumber, waiterId }
 */
const DK = (b) => `icaffeos.guest.drafts.v1.${b}`;
const PK = (b) => `icaffeos.table.payments.v1.${b}`;
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const read = (k, storage) => { try { const v = JSON.parse(storage?.getItem(k) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };

export const loadDrafts = (biz, { storage = store() } = {}) => read(DK(biz), storage) || {};
export const saveDrafts = (biz, v, { storage = store() } = {}) => { storage?.setItem(DK(biz), JSON.stringify(v)); return v; };
export const loadPayments = (biz, { storage = store() } = {}) => { const v = read(PK(biz), storage); return Array.isArray(v) ? v : []; };
export const savePayments = (biz, v, { storage = store() } = {}) => { storage?.setItem(PK(biz), JSON.stringify(v.slice(-200))); return v; };

/** Idempotent, last-writer-wins by draft.updatedAt. Returns the same object when ignored. */
export function applyDraftMessage(drafts, msg) {
  if (msg.t !== 'draft' || !msg.tableId) return drafts;
  const cur = drafts[msg.tableId];
  const at = msg.draft?.updatedAt || msg.ts || 0;
  if (cur && (cur.updatedAt || cur.createdAt || 0) > at) return drafts;
  if (cur && msg.draft && cur.id === msg.draft.id && JSON.stringify(cur) === JSON.stringify(msg.draft)) return drafts;
  const next = { ...drafts };
  if (msg.draft && msg.draft.status !== 'cancelled') next[msg.tableId] = msg.draft; else delete next[msg.tableId];
  return next;
}

export const pendingDrafts = (drafts) => Object.values(drafts).filter((d) => d.status === 'draft');

export function applyPayment(payments, p) {
  if (!p?.id || payments.some((x) => x.id === p.id)) return payments;
  return [...payments, p];
}

/** Who gets the alert: the assigned waiter, or everyone (waiters + host) when nobody is assigned. */
export const alertsMe = (draft, hostEntry, meId) => {
  const assigned = hostEntry?.waiter?.id || draft?.waiterId || null;
  return !assigned || !meId || String(assigned) === String(meId);
};

/** Pre-fill for the POS cart when staff opens a table that has a pending guest draft (POS reads sessionStorage.pendingCartState). */
export function draftToCart(draft, now = Date.now()) {
  return (draft?.items || []).map((i, n) => ({
    id: i.id, name: i.name, price: Number(i.price) || 0, image_url: i.image_url || null, category: i.category || null,
    quantity: Number(i.quantity) || 1, selectedOptions: [], signature: `${i.id}|`, tempId: `guest-${now}-${n}`, isDelayed: false, fromGuest: true,
  }));
}
export function stagePosCartFromDraft(draft, storage = (typeof sessionStorage !== 'undefined' ? sessionStorage : null)) {
  storage?.setItem('pendingCartState', JSON.stringify({ cartItems: draftToCart(draft) }));
}
