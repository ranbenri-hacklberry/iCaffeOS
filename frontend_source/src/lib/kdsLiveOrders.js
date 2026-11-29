const ACTIVE_STATUSES = ['new', 'preparing', 'fired', 'in_progress'];
const READY_STATUSES = ['ready'];
const LIVE_STATUSES = [...ACTIVE_STATUSES, ...READY_STATUSES];
const DONE_ITEM = new Set(['ready', 'ready_for_pickup', 'completed', 'shipped']);

export function parseLiveModifiers(raw) {
    let value = raw;
    if (typeof raw === 'string') {
        try { value = JSON.parse(raw); } catch { return raw ? [{ text: raw }] : []; }
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        value = value.selectedOptions || value.modifiers || [];
    }
    if (!Array.isArray(value)) return [];
    return value
        .map((entry) => {
            const text = typeof entry === 'string'
                ? entry
                : (entry?.text || entry?.name || entry?.valueName || '');
            return { text: String(text || '').trim() };
        })
        .filter((entry) => entry.text && !entry.text.includes('KDS_OVERRIDE'));
}

export function isPrepItem(item) {
    const logic = item?.kds_routing_logic;
    const delivered = item?.is_early_delivered || logic === 'GRAB_AND_GO' || logic === 'prep_override';
    const needsPrep = logic === 'MADE_TO_ORDER' || !delivered;
    const status = String(item?.item_status || item?.status || '').toLowerCase();
    return needsPrep && !DONE_ITEM.has(status);
}

function itemName(item) {
    return item?.menu_items?.name || item?.name || item?.item_name || 'פריט';
}

export function mapLiveOrders(rawOrders = []) {
    const current = [];
    const completed = [];

    rawOrders.forEach((order) => {
        const items = (order.order_items || order.items || [])
            .map((item) => ({
                id: item.id,
                menuItemId: item.menu_item_id,
                name: itemName(item),
                quantity: item.quantity || 1,
                status: item.item_status || item.status || 'in_progress',
                modifiers: parseLiveModifiers(item.modifiers || item.mods),
                production_area: item.production_area || item.menu_items?.production_area || null,
                kds_routing_logic: item.kds_routing_logic,
                is_early_delivered: !!(item.is_early_delivered || item.early_delivered_at),
                course_stage: item.course_stage || 1,
                item_fired_at: item.item_fired_at,
                urgent_at: item.urgent_at,
            }))
            .filter(isPrepItem);

        const status = String(order.order_status || '').toLowerCase();
        const isReady = READY_STATUSES.includes(status);
        if (!isReady && items.length === 0) return;

        const ticket = {
            id: order.id,
            originalOrderId: order.id,
            orderNumber: order.order_number || `#${String(order.id).slice(0, 8)}`,
            customerName: order.customer_name || order.customerName || '',
            orderStatus: order.order_status,
            isPaid: !!(order.is_paid || order.isPaid || ['paid', 'completed'].includes(String(order.payment_status || '').toLowerCase())),
            source: order.source || order.order_type || '',
            created_at: order.created_at,
            notes: order.notes || '',
            items: isReady ? (order.order_items || []).map((item) => ({
                id: item.id,
                name: itemName(item),
                quantity: item.quantity || 1,
                status: item.item_status || item.status,
                modifiers: parseLiveModifiers(item.modifiers || item.mods),
                production_area: item.production_area || item.menu_items?.production_area || null,
            })) : items,
        };

        if (isReady) completed.push(ticket);
        else if (ACTIVE_STATUSES.includes(status)) current.push(ticket);
    });

    current.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    completed.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return { currentOrders: current, completedOrders: completed };
}

export const KDS_LIVE_STATUSES = LIVE_STATUSES;
