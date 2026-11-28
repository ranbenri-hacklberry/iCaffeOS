/**
 * Customer kiosk order logic.
 * - normalizes embedded JSONB modifiers the same way the POS ModifierModal does
 * - builds the submit_order_v3 payload the same way the POS does for a new order
 * Payment is always "pay at the counter": p_is_paid=false, p_payment_method=null,
 * so the order shows up on the KDS as an unpaid order that the cashier settles.
 */
import { isKitchenPrep } from '@/utils/kdsUtils';

export const KIOSK_NAME_TAG = 'קיוסק';

/** Embedded modifiers (menu_items.modifiers) → kiosk option groups. Mirrors ModifierModal. */
export const normalizeModifierGroups = (item) => {
  const groups = Array.isArray(item?.modifiers) ? item.modifiers : [];
  return groups
    .filter((g) => g && Array.isArray(g.items) && g.items.length > 0)
    .map((group, gi) => {
      const isAdditive = group.type === 'additive';
      const isLogicalMulti = !isAdditive && group.logic === 'A' && group.maxSelection !== 1 && group.max_selection !== 1;
      const multi = !!(isAdditive || group.is_multiple_select || isLogicalMulti);
      const required = group.requirement ? group.requirement === 'M' : !!(group.is_required || group.minSelection > 0);
      const minSel = group.requirement === 'O' ? 0 : (group.minSelection || (required ? 1 : 0));
      return {
        id: String(group.id || `g-${gi}-${group.name}`),
        name: group.name,
        name_en: group.name_en || group.english_name,
        name_ar: group.name_ar,
        multi,
        required,
        min: required ? Math.max(1, minSel) : minSel,
        max: group.maxSelection || group.max_selection || (multi ? 99 : 1),
        values: group.items.map((v, vi) => ({
          id: String(v.id || `v-${gi}-${vi}-${v.name}`),
          name: v.name,
          name_en: v.name_en || v.english_name,
          name_ar: v.name_ar,
          price: Number(v.price || 0),
          isDefault: !!(v.isDefault || v.is_default),
          inventory_item_id: v.inventory_item_id || null,
          inhibits_ingredient_id: v.inhibits_ingredient_id || null,
          quantity: v.quantity || null,
          multiplier: v.multiplier || null,
        })),
      };
    });
};

/** Initial selection map: { [groupId]: string[] } with defaults applied. */
export const defaultSelections = (groups) => {
  const sel = {};
  groups.forEach((g) => {
    const defs = g.values.filter((v) => v.isDefault).map((v) => v.id);
    sel[g.id] = g.multi ? defs : defs.slice(0, 1);
  });
  return sel;
};

export const toggleSelection = (groups, selections, groupId, valueId) => {
  const g = groups.find((x) => x.id === groupId);
  if (!g) return selections;
  const cur = selections[groupId] || [];
  let next;
  if (g.multi) {
    if (cur.includes(valueId)) next = cur.filter((id) => id !== valueId);
    else if (cur.length >= g.max) next = cur; // at max
    else next = [...cur, valueId];
  } else {
    next = cur[0] === valueId && !g.required ? [] : [valueId];
  }
  return { ...selections, [groupId]: next };
};

/** Groups whose required minimum is not met. */
export const missingRequired = (groups, selections) =>
  groups.filter((g) => g.required && (selections[g.id] || []).length < g.min);

/** selections → POS-compatible selectedOptions (same shape ModifierModal.handleAdd produces). */
export const toSelectedOptions = (groups, selections) =>
  groups.flatMap((g) => (selections[g.id] || []).map((id) => {
    const v = g.values.find((x) => x.id === id);
    if (!v) return null;
    // POS drops a zero-priced "רגיל" (regular) pick on single groups — it is the default, not a mod
    if (!g.multi && v.name?.includes('רגיל') && v.price === 0) return null;
    return {
      groupId: g.id,
      groupName: g.name,
      valueId: v.id,
      valueName: v.name,
      priceAdjustment: v.price,
      inventory_item_id: v.inventory_item_id,
      replaces_inventory_item_id: v.inhibits_ingredient_id,
      inhibits_ingredient_id: v.inhibits_ingredient_id,
      quantity: v.quantity,
      multiplier: v.multiplier,
      // display-only translations, ignored by the backend payload
      _name_en: v.name_en,
      _name_ar: v.name_ar,
    };
  }).filter(Boolean));

export const basePrice = (item) => Number(item?.price || 0);

export const unitPriceOf = (item, selectedOptions) =>
  basePrice(item) + (selectedOptions || []).reduce((s, o) => s + Number(o.priceAdjustment || 0), 0);

export const lineKey = (item, selectedOptions) =>
  `${item.id}|${(selectedOptions || []).map((o) => `${o.groupId}:${o.valueId}`).sort().join(',')}`;

export const cartTotal = (lines) => lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
export const cartCount = (lines) => lines.reduce((s, l) => s + l.quantity, 0);

/** Add a line, merging identical item+options. */
export const addLine = (lines, item, selectedOptions, quantity = 1) => {
  const key = lineKey(item, selectedOptions);
  const existing = lines.find((l) => l.key === key);
  if (existing) return lines.map((l) => (l.key === key ? { ...l, quantity: l.quantity + quantity } : l));
  return [...lines, { key, item, selectedOptions, quantity, unitPrice: unitPriceOf(item, selectedOptions) }];
};

/** One cart line → submit_order_v3 p_items element (mirrors POS prepareItemForBackend for new orders). */
export const lineToBackendItem = (line) => {
  const { item, selectedOptions = [], quantity, unitPrice } = line;
  const options = selectedOptions.map((o) => o.valueName).filter(Boolean);
  const modsPayload = selectedOptions.map((o) => ({
    name: o.valueName,
    inventory_item_id: o.inventory_item_id || null,
    quantity: o.quantity || null,
    inhibits_ingredient_id: o.inhibits_ingredient_id || o.replaces_inventory_item_id || null,
  }));
  const forKds = { ...item, selectedOptions };
  let status;
  if (item.kds_routing_logic === 'GRAB_AND_GO' || item.kds_routing_logic === 'prep_override') status = 'completed';
  else status = isKitchenPrep(forKds) ? 'in_progress' : 'ready';
  return {
    item_id: item.id,
    name: item.name,
    order_item_id: null,
    quantity,
    price: unitPrice,
    final_price: unitPrice,
    discount_applied: 0,
    selected_options: options,
    mods: [
      ...modsPayload,
      ...((item.kds_routing_logic === 'MADE_TO_ORDER' || item.is_hot_drink) ? ['__KDS_OVERRIDE__'] : []),
    ],
    notes: null,
    item_status: status,
    course_stage: 1,
    is_hot_drink: !!item.is_hot_drink,
  };
};

export const KIOSK_TAKEAWAY_TAG = 'לקחת';

/**
 * Name shown on the KDS ticket. Staff-facing, so always Hebrew regardless of the customer's UI language.
 * Take-away is flagged here (not via order_type) so the order is a regular order on the KDS.
 */
export const kioskCustomerName = (name, orderType) => {
  const n = (name || '').trim().slice(0, 40);
  const parts = [n, KIOSK_NAME_TAG, ...(orderType === 'takeaway' ? [KIOSK_TAKEAWAY_TAG] : [])].filter(Boolean);
  return parts.join(' · ');
};

export const buildKioskOrderPayload = ({ lines, businessId, customerName, orderType, now = Date.now(), rand = Math.random }) => ({
  p_customer_phone: `GUEST_${now}_${rand().toString(36).substring(2, 11)}`,
  p_customer_name: kioskCustomerName(customerName, orderType),
  p_items: lines.map(lineToBackendItem),
  p_is_paid: false, // pay at the counter
  p_customer_id: null,
  p_payment_method: null,
  p_refund: false,
  p_refund_amount: 0,
  p_refund_method: null,
  p_edit_mode: false,
  p_order_id: null,
  p_original_total: 0,
  p_cancelled_items: [],
  p_final_total: Number(cartTotal(lines)) || 0,
  p_original_coffee_count: 0,
  p_is_quick_order: false,
  p_discount_id: null,
  p_discount_amount: 0,
  p_business_id: businessId || null,
  p_order_type: 'dine_in', // same value the POS uses → regular order on the KDS; take-away is flagged in the customer name
  p_delivery_address: null,
  p_delivery_fee: 0,
  p_delivery_notes: null,
});

/** Submit through the normal orders pipeline (same RPC as the POS). */
export const submitKioskOrder = async (supabase, args) => {
  if (!args.lines?.length) return { ok: false, error: 'empty' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, error: 'offline' };
  const payload = buildKioskOrderPayload(args);
  const { data, error } = await supabase.rpc('submit_order_v3', payload);
  if (error) return { ok: false, error: error.message || 'rpc_error' };
  return { ok: true, orderId: data?.order_id || null, orderNumber: data?.order_number ?? null };
};
