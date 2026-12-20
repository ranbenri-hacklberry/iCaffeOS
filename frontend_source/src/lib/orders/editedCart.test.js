import { describe, it, expect } from 'vitest';
import { diffEditedCart } from './editedCart';

const original = [
    { id: 'oi-1', menu_item_id: 7, quantity: 1, selectedOptions: [{ valueName: 'oat' }] },
    { id: 'oi-2', menu_item_id: 9, quantity: 2, selectedOptions: [] }
];

describe('diffEditedCart', () => {
    it('reports no change for the cart the order was opened with', () => {
        expect(diffEditedCart(original, original.map(item => ({ ...item })))).toEqual({
            added: false, removed: false, modified: false, changed: false
        });
    });

    it('detects new items by their menu item id', () => {
        const cart = [...original, { id: 7, quantity: 1, tempId: 'cart-1' }];
        expect(diffEditedCart(original, cart)).toMatchObject({ added: true, removed: false, changed: true });
    });

    it('detects removed items and quantity changes', () => {
        expect(diffEditedCart(original, [original[0]])).toMatchObject({ removed: true, added: false });
        expect(diffEditedCart(original, [original[0], { ...original[1], quantity: 1 }])).toMatchObject({ removed: true });
        expect(diffEditedCart(original, [original[0], { ...original[1], quantity: 3 }])).toMatchObject({ added: true });
    });

    it('detects changed modifiers and ignores the delivery fee line', () => {
        const cart = [{ ...original[0], selectedOptions: [{ valueName: 'soy' }] }, original[1], { id: 'delivery-fee', isDeliveryFee: true }];
        expect(diffEditedCart(original, cart)).toMatchObject({ modified: true, added: false, removed: false, changed: true });
    });

    it('treats every item of a new order as added', () => {
        expect(diffEditedCart([], [{ id: 7, quantity: 1 }]).added).toBe(true);
        expect(diffEditedCart(undefined, []).changed).toBe(false);
    });
});
