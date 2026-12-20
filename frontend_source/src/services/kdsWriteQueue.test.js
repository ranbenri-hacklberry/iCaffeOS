import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const server = vi.hoisted(() => ({
    orders: new Map(),
    items: new Map(),
    failWith: null,
    rpcCalls: [],
    updates: []
}));

vi.mock('@/lib/supabase', () => {
    const builder = (table) => {
        const filters = {};
        let payload = null;
        const rows = () => (table === 'orders' ? server.orders : server.items);
        const api = {
            select() { return api; },
            update(values) { payload = values; return api; },
            eq(column, value) { filters[column] = value; return api; },
            async maybeSingle() {
                if (server.failWith) return { data: null, error: { message: server.failWith } };
                const row = rows().get(filters.id);
                const matches = row && Object.entries(filters).every(([key, value]) => row[key] === value);
                return { data: matches ? { ...row } : null, error: null };
            },
            then(resolve, reject) {
                const run = async () => {
                    if (server.failWith) return { error: { message: server.failWith } };
                    const row = rows().get(filters.id);
                    if (row && Object.entries(filters).every(([key, value]) => row[key] === value)) Object.assign(row, payload);
                    server.updates.push({ table, filters: { ...filters }, payload });
                    return { error: null };
                };
                return run().then(resolve, reject);
            }
        };
        return api;
    };
    return {
        supabase: {
            from: (table) => builder(table),
            rpc: async (name, args) => {
                if (server.failWith) return { data: null, error: { message: server.failWith } };
                server.rpcCalls.push({ name, args });
                const row = server.orders.get(args.p_order_id);
                if (!row) return { data: { success: false, error: 'Order not found' }, error: null };
                row.order_status = args.p_new_status;
                return { data: { success: true }, error: null };
            }
        }
    };
});

import { db } from '@/db/database';
import {
    shouldReplay,
    enqueueKdsWrite,
    flushKdsWriteQueue,
    hasQueuedKdsWrite,
    markKdsWriteConfirmed,
    MAX_AGE_MS
} from './kdsWriteQueue';

const BUSINESS = 'biz-1';

async function seedLocalOrder(status, itemStatus = status) {
    await db.orders.put({ id: 'o1', business_id: BUSINESS, order_status: status, pending_sync: true });
    await db.order_items.bulkPut([
        { id: 'i1', order_id: 'o1', item_status: itemStatus, pending_sync: true },
        { id: 'i2', order_id: 'o1', item_status: itemStatus, pending_sync: true }
    ]);
}

const orderIntent = (fromStatus, toStatus) => ({
    kind: 'order_status',
    key: 'o1',
    businessId: BUSINESS,
    fromStatus,
    toStatus,
    payload: { p_order_id: 'o1', p_new_status: toStatus, p_business_id: BUSINESS, p_item_status: toStatus }
});

describe('shouldReplay', () => {
    it('applies when nobody else touched the row', () => {
        expect(shouldReplay({ fromStatus: 'in_progress', toStatus: 'ready', serverStatus: 'in_progress' })).toBe(true);
        expect(shouldReplay({ fromStatus: 'ready', toStatus: 'in_progress', serverStatus: 'ready' })).toBe(true);
    });

    it('keeps changes made elsewhere unless the intent moves the row further forward', () => {
        expect(shouldReplay({ fromStatus: 'in_progress', toStatus: 'ready', serverStatus: 'completed' })).toBe(false);
        expect(shouldReplay({ fromStatus: 'ready', toStatus: 'in_progress', serverStatus: 'completed' })).toBe(false);
        expect(shouldReplay({ fromStatus: 'in_progress', toStatus: 'completed', serverStatus: 'ready' })).toBe(true);
    });

    it('never touches cancelled, missing or already-updated rows', () => {
        expect(shouldReplay({ fromStatus: 'in_progress', toStatus: 'ready', serverStatus: 'cancelled' })).toBe(false);
        expect(shouldReplay({ fromStatus: 'in_progress', toStatus: 'ready', serverStatus: null })).toBe(false);
        expect(shouldReplay({ fromStatus: 'in_progress', toStatus: 'ready', serverStatus: 'ready' })).toBe(false);
    });
});

describe('KDS write queue', () => {
    beforeEach(async () => {
        await Promise.all([db.orders.clear(), db.order_items.clear(), db.kds_write_queue.clear()]);
        server.orders.clear();
        server.items.clear();
        server.failWith = null;
        server.rpcCalls.length = 0;
        server.updates.length = 0;
    });

    it('merges changes for the same order and keeps the status the server last had', async () => {
        await enqueueKdsWrite(orderIntent('in_progress', 'ready'));
        await enqueueKdsWrite(orderIntent('ready', 'completed'));

        const entries = await db.kds_write_queue.toArray();
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ fromStatus: 'in_progress', toStatus: 'completed', revision: 1 });
        expect(entries[0].payload.p_new_status).toBe('completed');
    });

    it('replays a queued change once the server is reachable and clears the pending flags', async () => {
        await seedLocalOrder('ready');
        server.orders.set('o1', { id: 'o1', business_id: BUSINESS, order_status: 'in_progress' });
        await enqueueKdsWrite(orderIntent('in_progress', 'ready'));

        const summary = await flushKdsWriteQueue();

        expect(summary).toMatchObject({ applied: 1, superseded: 0, remaining: 0 });
        expect(server.rpcCalls).toEqual([{ name: 'update_order_status_v3', args: orderIntent('in_progress', 'ready').payload }]);
        expect(server.orders.get('o1').order_status).toBe('ready');
        expect((await db.orders.get('o1')).pending_sync).toBe(false);
        expect((await db.order_items.toArray()).every(item => item.pending_sync === false)).toBe(true);
    });

    it('does not revert a change another device made while this one was offline', async () => {
        await seedLocalOrder('ready');
        server.orders.set('o1', { id: 'o1', business_id: BUSINESS, order_status: 'completed' });
        await enqueueKdsWrite(orderIntent('in_progress', 'ready'));

        const summary = await flushKdsWriteQueue();

        expect(summary).toMatchObject({ applied: 0, superseded: 1, remaining: 0 });
        expect(server.rpcCalls).toHaveLength(0);
        expect(server.orders.get('o1').order_status).toBe('completed');
        expect((await db.orders.get('o1')).pending_sync).toBe(false);
    });

    it('keeps entries while the network is down and retries them later', async () => {
        server.orders.set('o1', { id: 'o1', business_id: BUSINESS, order_status: 'in_progress' });
        await enqueueKdsWrite(orderIntent('in_progress', 'ready'));
        await enqueueKdsWrite({ ...orderIntent('in_progress', 'ready'), key: 'o2' });

        server.failWith = 'TypeError: Failed to fetch';
        const offline = await flushKdsWriteQueue();
        expect(offline.remaining).toBe(2);
        const entries = await db.kds_write_queue.orderBy('createdAt').toArray();
        expect(entries[0].attempts).toBe(1);
        expect(entries[1].attempts).toBe(0);

        server.failWith = null;
        const online = await flushKdsWriteQueue();
        expect(online.applied).toBe(1);
        expect(online.superseded).toBe(1);
        expect(online.remaining).toBe(0);
    });

    it('replays item changes scoped to their order', async () => {
        await db.order_items.put({ id: 'i1', order_id: 'o1', item_status: 'in_progress', pending_sync: true });
        server.items.set('i1', { id: 'i1', order_id: 'o1', item_status: 'held' });
        await enqueueKdsWrite({
            kind: 'item', key: 'i1', orderId: 'o1', fromStatus: 'held', toStatus: 'in_progress',
            payload: { item_status: 'in_progress', item_fired_at: '2026-12-13T10:00:00.000Z' }
        });
        expect(await hasQueuedKdsWrite('item', 'i1')).toBe(true);

        await flushKdsWriteQueue();

        expect(server.updates).toEqual([{
            table: 'order_items',
            filters: { id: 'i1', order_id: 'o1' },
            payload: { item_status: 'in_progress', item_fired_at: '2026-12-13T10:00:00.000Z' }
        }]);
        expect(server.items.get('i1').item_status).toBe('in_progress');
        expect(await hasQueuedKdsWrite('item', 'i1')).toBe(false);
        expect((await db.order_items.get('i1')).pending_sync).toBe(false);
    });

    it('gives up on stale entries without touching the server', async () => {
        await seedLocalOrder('ready');
        server.orders.set('o1', { id: 'o1', business_id: BUSINESS, order_status: 'in_progress' });
        await enqueueKdsWrite(orderIntent('in_progress', 'ready'));
        await db.kds_write_queue.toCollection().modify({ createdAt: Date.now() - MAX_AGE_MS - 1 });

        const summary = await flushKdsWriteQueue();

        expect(summary).toMatchObject({ expired: 1, remaining: 0 });
        expect(server.rpcCalls).toHaveLength(0);
        expect((await db.orders.get('o1')).pending_sync).toBe(false);
    });

    it('confirming a direct write leaves items that still have their own queued change pending', async () => {
        await seedLocalOrder('ready');
        await enqueueKdsWrite({
            kind: 'item', key: 'i2', orderId: 'o1', fromStatus: 'in_progress', toStatus: 'ready',
            payload: { item_status: 'ready' }
        });

        await markKdsWriteConfirmed('order_status', 'o1');

        expect((await db.orders.get('o1')).pending_sync).toBe(false);
        expect((await db.order_items.get('i1')).pending_sync).toBe(false);
        expect((await db.order_items.get('i2')).pending_sync).toBe(true);
    });
});
