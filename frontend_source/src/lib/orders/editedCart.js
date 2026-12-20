/**
 * What changed between the items an order was opened with (edit mode) and the cart being
 * saved. Items loaded from the order keep their order_items id; items added in this session
 * carry the menu item's id instead, so they never match an original id.
 *
 * useCart's cartHistory holds snapshots of previous carts, not typed actions, so it cannot
 * answer this.
 */
const optionsKey = (item) => JSON.stringify([item?.selectedOptions ?? [], item?.notes ?? null]);

export function diffEditedCart(originalItems = [], cartItems = []) {
    const originals = new Map(
        (originalItems || []).filter(item => item?.id != null).map(item => [String(item.id), item])
    );
    const kept = new Set();
    let added = false;
    let removed = false;
    let modified = false;

    for (const item of cartItems || []) {
        if (!item || item.isDeliveryFee) continue;
        const original = item.id != null ? originals.get(String(item.id)) : undefined;
        if (!original) {
            added = true;
            continue;
        }
        kept.add(String(item.id));
        const before = Number(original.quantity) || 1;
        const after = Number(item.quantity) || 1;
        if (after > before) added = true;
        if (after < before) removed = true;
        if (optionsKey(item) !== optionsKey(original)) modified = true;
    }
    for (const id of originals.keys()) {
        if (!kept.has(id)) removed = true;
    }

    return { added, removed, modified, changed: added || removed || modified };
}
