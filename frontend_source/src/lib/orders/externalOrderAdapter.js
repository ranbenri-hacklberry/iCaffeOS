import { supabase as defaultSupabase } from '@/lib/supabase';
import { db } from '@/db/database';
import { lineToBackendItem, cartTotal } from '@/pages/customer-kiosk/kioskOrder';

const submittedExternalRefs = new Map();

export function clearExternalOrderCache() {
  submittedExternalRefs.clear();
}

/**
 * Builds the identical submit_order_v3 payload shape as kioskOrder.js and attaches
 * p_metadata: { source, external_ref, captured_at } for Edge OCR / external sources.
 */
export function buildExternalOrderPayload({
  source = 'edge_ocr',
  externalRef,
  businessId,
  lines = [],
  customerName = '',
  customerPhone = null,
  orderType = 'dine_in',
  isPaid = false,
  paymentMethod = null,
  capturedAt = new Date().toISOString(),
}) {
  const safeName = [String(customerName || '').trim(), source === 'edge_ocr' ? 'OCR' : null]
    .filter(Boolean)
    .join(' · ') || 'הזמנה חיצונית';

  return {
    p_customer_phone: customerPhone || null,
    p_customer_name: safeName,
    p_items: (lines || []).map(lineToBackendItem),
    p_is_paid: Boolean(isPaid),
    p_customer_id: null,
    p_payment_method: paymentMethod || null,
    p_refund: false,
    p_refund_amount: 0,
    p_refund_method: null,
    p_edit_mode: false,
    p_order_id: null,
    p_original_total: 0,
    p_cancelled_items: [],
    p_final_total: Number(cartTotal(lines || [])) || 0,
    p_original_coffee_count: 0,
    p_is_quick_order: false,
    p_discount_id: null,
    p_discount_amount: 0,
    p_business_id: businessId || null,
    p_order_type: orderType || 'dine_in',
    p_delivery_address: null,
    p_delivery_fee: 0,
    p_delivery_notes: null,
    p_metadata: {
      source,
      external_ref: externalRef,
      captured_at: capturedAt,
    },
  };
}

/**
 * Single sanctioned order-submission path for Edge OCR or external order producers.
 * Never writes directly to orders/order_items — always submits through submit_order_v3
 * so deduction v2 and KDS realtime behave identically to POS.
 */
export async function submitExternalOrder({
  source = 'edge_ocr',
  externalRef,
  businessId,
  items = [],
  customerName = '',
  customerPhone = null,
  orderType = 'dine_in',
  isPaid = false,
  paymentMethod = null,
  supabaseClient = defaultSupabase,
}) {
  if (!externalRef) {
    return { ok: false, error: 'missing_external_ref' };
  }
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: 'empty_items' };
  }

  // Client-side dedupe by externalRef (memory + offline_queue_v3)
  if (submittedExternalRefs.has(externalRef)) {
    return { ok: true, deduped: true, ...submittedExternalRefs.get(externalRef) };
  }

  try {
    if (db?.offline_queue_v3) {
      const existing = await db.offline_queue_v3
        .where('recordId')
        .equals(String(externalRef))
        .first();
      if (existing) {
        return { ok: true, deduped: true, queuedId: existing.id };
      }
    }
  } catch {
    // ignore Dexie read error in environments without IndexedDB
  }

  const normalizedLines = items.map((it) => {
    if (it.item) return it;
    return {
      item: {
        id: it.menuItemId ?? it.item_id ?? it.id,
        name: it.name,
        price: Number(it.price || 0),
        kds_routing_logic: it.kds_routing_logic || 'MADE_TO_ORDER',
        is_hot_drink: Boolean(it.is_hot_drink),
      },
      selectedOptions: it.selectedOptions || [],
      quantity: Number(it.quantity || 1),
      unitPrice: Number(it.unitPrice ?? it.price ?? 0),
    };
  });

  const payload = buildExternalOrderPayload({
    source,
    externalRef,
    businessId,
    lines: normalizedLines,
    customerName,
    customerPhone,
    orderType,
    isPaid,
    paymentMethod,
  });

  const { data, error } = await supabaseClient.rpc('submit_order_v3', payload);
  if (error || data?.success === false) {
    return { ok: false, error: error?.message || data?.error || 'rpc_error' };
  }

  const result = {
    orderId: data?.order_id || null,
    orderNumber: data?.order_number ?? null,
  };
  submittedExternalRefs.set(externalRef, result);
  return { ok: true, deduped: false, ...result };
}
