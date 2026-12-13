import { describe, it, expect, vi, beforeEach } from 'vitest';

const localOrders = vi.hoisted(() => new Map());

vi.mock('@/db/database', () => ({
    db: { orders: { get: async (id) => localOrders.get(id) } },
}));

import { isForeignRecord, orderItemBelongsToBusiness } from './tenantGuard';

describe('isForeignRecord', () => {
    it('flags rows that explicitly belong to another business', () => {
        expect(isForeignRecord({ id: 1, business_id: 'biz-b' }, 'biz-a')).toBe(true);
    });

    it('keeps own rows and rows without a business id', () => {
        expect(isForeignRecord({ id: 1, business_id: 'biz-a' }, 'biz-a')).toBe(false);
        expect(isForeignRecord({ id: 1 }, 'biz-a')).toBe(false);
        expect(isForeignRecord({}, 'biz-a')).toBe(false);
        expect(isForeignRecord(null, 'biz-a')).toBe(false);
    });
});

describe('orderItemBelongsToBusiness', () => {
    beforeEach(() => {
        localOrders.clear();
    });

    it('uses the item business_id when present', async () => {
        await expect(orderItemBelongsToBusiness({ id: 'i1', business_id: 'biz-a' }, 'biz-a')).resolves.toBe(true);
        await expect(orderItemBelongsToBusiness({ id: 'i2', business_id: 'biz-b' }, 'biz-a')).resolves.toBe(false);
    });

    it('falls back to the locally mirrored parent order for legacy rows', async () => {
        localOrders.set('order-own', { id: 'order-own', business_id: 'biz-a' });
        localOrders.set('order-other', { id: 'order-other', business_id: 'biz-b' });

        await expect(orderItemBelongsToBusiness({ id: 'i1', order_id: 'order-own' }, 'biz-a')).resolves.toBe(true);
        await expect(orderItemBelongsToBusiness({ id: 'i2', order_id: 'order-other' }, 'biz-a')).resolves.toBe(false);
        await expect(orderItemBelongsToBusiness({ id: 'i3', order_id: 'unknown' }, 'biz-a')).resolves.toBe(false);
    });

    it('rejects payloads it cannot attribute', async () => {
        await expect(orderItemBelongsToBusiness({ id: 'i1' }, 'biz-a')).resolves.toBe(false);
        await expect(orderItemBelongsToBusiness(null, 'biz-a')).resolves.toBe(false);
        await expect(orderItemBelongsToBusiness({ id: 'i1', business_id: 'biz-a' }, null)).resolves.toBe(false);
    });
});
