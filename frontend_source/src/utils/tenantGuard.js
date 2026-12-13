import { db } from '@/db/database';

/**
 * Realtime postgres_changes for order_items / menu_items are not filtered by
 * business (and RLS on those tables is open), so rows from every tenant on the
 * same Supabase instance arrive in this browser. Use these guards before writing
 * realtime payloads into the local Dexie mirror.
 */

/**
 * @param {object | null | undefined} record
 * @param {string | null | undefined} businessId
 * @returns {boolean} true only when the row explicitly belongs to another business
 */
export function isForeignRecord(record, businessId) {
    return !!(record && businessId && record.business_id && record.business_id !== businessId);
}

/**
 * Legacy order_items rows may lack business_id; those are accepted only when
 * their parent order is already mirrored locally for this business.
 * @param {object | null | undefined} item
 * @param {string | null | undefined} businessId
 * @returns {Promise<boolean>}
 */
export async function orderItemBelongsToBusiness(item, businessId) {
    if (!item || !businessId) return false;
    if (item.business_id) return item.business_id === businessId;
    if (!item.order_id) return false;
    const parentOrder = await db.orders.get(item.order_id);
    return parentOrder?.business_id === businessId;
}
