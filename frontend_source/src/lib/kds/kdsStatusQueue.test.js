import { describe, it, expect, vi } from 'vitest';
import { enqueueStatusUpdate, readQueue, flushStatusQueue, MAX_ATTEMPTS } from './kdsStatusQueue';

const memStorage = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

describe('kdsStatusQueue', () => {
    it('keeps only the latest status per order, in order', () => {
        const s = memStorage();
        enqueueStatusUpdate({ orderId: 'a', newStatus: 'in_progress', businessId: 'b1' }, s, 1);
        enqueueStatusUpdate({ orderId: 'b', newStatus: 'ready', businessId: 'b1' }, s, 2);
        enqueueStatusUpdate({ orderId: 'a', newStatus: 'ready', businessId: 'b1' }, s, 3);
        const q = readQueue(s);
        expect(q.map((e) => [e.orderId, e.newStatus])).toEqual([['b', 'ready'], ['a', 'ready']]);
    });

    it('flushes successful entries and calls onSynced', async () => {
        const s = memStorage();
        enqueueStatusUpdate({ orderId: 'a', newStatus: 'ready' }, s);
        enqueueStatusUpdate({ orderId: 'b', newStatus: 'completed' }, s);
        const send = vi.fn().mockResolvedValue({ error: null });
        const onSynced = vi.fn();
        const res = await flushStatusQueue(send, onSynced, s);
        expect(res).toEqual({ sent: 2, remaining: 0, dropped: 0 });
        expect(onSynced).toHaveBeenCalledTimes(2);
    });

    it('stops at the first failure and keeps the entry (offline)', async () => {
        const s = memStorage();
        enqueueStatusUpdate({ orderId: 'a', newStatus: 'ready' }, s);
        enqueueStatusUpdate({ orderId: 'b', newStatus: 'ready' }, s);
        const send = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        const res = await flushStatusQueue(send, undefined, s);
        expect(res.sent).toBe(0);
        expect(res.remaining).toBe(2);
        expect(send).toHaveBeenCalledTimes(1);
        expect(readQueue(s)[0].attempts).toBe(1);
    });

    it('drops an entry that keeps failing after MAX_ATTEMPTS', async () => {
        const s = memStorage();
        enqueueStatusUpdate({ orderId: 'a', newStatus: 'ready' }, s);
        const send = vi.fn().mockResolvedValue({ error: { message: 'permission denied' } });
        for (let i = 0; i < MAX_ATTEMPTS; i++) await flushStatusQueue(send, undefined, s);
        expect(readQueue(s)).toEqual([]);
    });
});
