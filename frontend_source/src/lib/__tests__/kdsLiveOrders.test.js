import { describe, expect, it } from 'vitest';
import { isPrepItem, mapLiveOrders, parseLiveModifiers } from '@/lib/kdsLiveOrders';

describe('kds live order mapping', () => {
    it('parses modifiers and drops KDS overrides', () => {
        expect(parseLiveModifiers('["סויה","רותח"]')).toEqual([{ text: 'סויה' }, { text: 'רותח' }]);
        expect(parseLiveModifiers([{ name: 'בלי בצל' }, { text: 'KDS_OVERRIDE' }])).toEqual([{ text: 'בלי בצל' }]);
    });

    it('hides grab-and-go and finished items from the preparing lane', () => {
        expect(isPrepItem({ kds_routing_logic: 'GRAB_AND_GO', item_status: 'new' })).toBe(false);
        expect(isPrepItem({ kds_routing_logic: 'MADE_TO_ORDER', item_status: 'in_progress' })).toBe(true);
        expect(isPrepItem({ kds_routing_logic: 'MADE_TO_ORDER', item_status: 'ready' })).toBe(false);
    });

    it('splits active and ready tickets without writing fields', () => {
        const mapped = mapLiveOrders([
            {
                id: 'a',
                order_number: '142',
                customer_name: 'דנה',
                order_status: 'in_progress',
                payment_status: 'paid',
                created_at: '2026-11-29T09:00:00.000Z',
                order_items: [
                    { id: '1', name: 'הפוך', quantity: 2, item_status: 'in_progress', kds_routing_logic: 'MADE_TO_ORDER', modifiers: ['סויה'] },
                    { id: '2', name: 'מים', quantity: 1, item_status: 'new', kds_routing_logic: 'GRAB_AND_GO' },
                ],
            },
            {
                id: 'b',
                order_number: '141',
                customer_name: 'אורי',
                order_status: 'ready',
                created_at: '2026-11-29T08:50:00.000Z',
                order_items: [{ id: '3', name: 'טוסט', quantity: 1, item_status: 'ready' }],
            },
        ]);
        expect(mapped.currentOrders).toHaveLength(1);
        expect(mapped.currentOrders[0].orderNumber).toBe('142');
        expect(mapped.currentOrders[0].isPaid).toBe(true);
        expect(mapped.currentOrders[0].items).toEqual([
            expect.objectContaining({ name: 'הפוך', quantity: 2, modifiers: [{ text: 'סויה' }] }),
        ]);
        expect(mapped.completedOrders).toHaveLength(1);
        expect(mapped.completedOrders[0].orderNumber).toBe('141');
    });
});
