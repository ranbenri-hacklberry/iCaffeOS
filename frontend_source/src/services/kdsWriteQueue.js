/**
 * KDS status changes that could not reach Supabase.
 *
 * The KDS writes Dexie first; when the server write fails the intent is stored here and
 * replayed later. Replays are compare-and-set: an intent is applied only if the server row
 * still has the status we last saw, or if it moves the row forward. A change made on
 * another device in the meantime therefore wins over an old offline tap instead of being
 * reverted by it.
 */
import { db } from '@/db/database';
import { supabase } from '@/lib/supabase';

export const MAX_ATTEMPTS = 20;
export const MAX_AGE_MS = 6 * 60 * 60 * 1000;

const STATUS_RANK = {
    held: 0,
    new: 1, pending: 1, confirmed: 1, in_progress: 1, preparing: 1, fired: 1,
    ready: 2,
    shipped: 3, delivered: 3, completed: 3, done: 3,
    archived: 4
};

const TARGETS = {
    order_status: { table: 'orders', column: 'order_status' },
    item: { table: 'order_items', column: 'item_status' }
};

export function shouldReplay({ fromStatus, toStatus, serverStatus }) {
    if (serverStatus == null) return false;
    if (serverStatus === toStatus) return false;
    if (serverStatus === 'cancelled') return false;
    if (serverStatus === fromStatus) return true;
    return (STATUS_RANK[toStatus] ?? -1) > (STATUS_RANK[serverStatus] ?? -1);
}

export function isConnectivityError(err) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    const message = String(err?.message || err || '');
    return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|timed out|ECONN|ENOTFOUND|EAI_AGAIN/i.test(message);
}

const findEntry = (kind, key) =>
    db.kds_write_queue.where('key').equals(key).filter(entry => entry.kind === kind).first();

export async function hasQueuedKdsWrite(kind, key) {
    return Boolean(await findEntry(kind, key));
}

/**
 * Queue (or merge into the queued) change for one order or item. The original fromStatus
 * is kept when merging because the server has not seen any of the queued changes yet.
 */
export async function enqueueKdsWrite({ kind, key, orderId = null, businessId = null, fromStatus, toStatus, payload }) {
    await db.transaction('rw', db.kds_write_queue, async () => {
        const existing = await findEntry(kind, key);
        if (existing) {
            await db.kds_write_queue.update(existing.id, {
                toStatus,
                payload: { ...existing.payload, ...payload },
                createdAt: Date.now(),
                attempts: 0,
                revision: (existing.revision || 0) + 1
            });
        } else {
            await db.kds_write_queue.add({
                kind, key, orderId, businessId, fromStatus, toStatus, payload,
                createdAt: Date.now(), attempts: 0, revision: 0
            });
        }
    });
}

async function clearPendingFlags(entry) {
    if (entry.kind === 'item') {
        await db.order_items.update(entry.key, { pending_sync: false });
        return;
    }
    await db.orders.update(entry.key, { pending_sync: false });
    const queuedItemIds = new Set(
        (await db.kds_write_queue.where('kind').equals('item').toArray()).map(item => item.key)
    );
    await db.order_items.where('order_id').equals(entry.key).modify(item => {
        if (item.pending_sync && !queuedItemIds.has(item.id)) item.pending_sync = false;
    });
}

/** The server accepted a direct write: the local row is no longer waiting for sync. */
export async function markKdsWriteConfirmed(kind, key) {
    await db.transaction('rw', db.kds_write_queue, db.orders, db.order_items, () => clearPendingFlags({ kind, key }));
}

async function settle(entry, appliedStatus) {
    await db.transaction('rw', db.kds_write_queue, db.orders, db.order_items, async () => {
        const current = await db.kds_write_queue.get(entry.id);
        if (current && current.revision !== entry.revision) {
            // A newer change was queued while this one was in flight; it now starts from what we applied.
            if (appliedStatus) await db.kds_write_queue.update(entry.id, { fromStatus: appliedStatus });
            return;
        }
        await db.kds_write_queue.delete(entry.id);
        await clearPendingFlags(entry);
    });
}

async function replay(entry) {
    const { table, column } = TARGETS[entry.kind];
    let query = supabase.from(table).select(column).eq('id', entry.key);
    if (entry.kind === 'order_status' && entry.businessId) query = query.eq('business_id', entry.businessId);
    if (entry.kind === 'item' && entry.orderId) query = query.eq('order_id', entry.orderId);

    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    if (!shouldReplay({ fromStatus: entry.fromStatus, toStatus: entry.toStatus, serverStatus: data?.[column] })) {
        return 'superseded';
    }

    if (entry.kind === 'order_status') {
        const { data: result, error: rpcError } = await supabase.rpc('update_order_status_v3', entry.payload);
        if (rpcError) throw rpcError;
        if (result && result.success === false) return 'superseded';
    } else {
        let update = supabase.from('order_items').update(entry.payload).eq('id', entry.key);
        if (entry.orderId) update = update.eq('order_id', entry.orderId);
        const { error: updateError } = await update;
        if (updateError) throw updateError;
    }
    return 'applied';
}

async function runFlush() {
    const summary = { applied: 0, superseded: 0, expired: 0, remaining: 0 };
    if (!db.kds_write_queue) return summary;

    const entries = await db.kds_write_queue.orderBy('createdAt').toArray();
    for (const entry of entries) {
        if (Date.now() - entry.createdAt > MAX_AGE_MS || (entry.attempts || 0) >= MAX_ATTEMPTS) {
            console.warn(`🗑️ [KDS Queue] Giving up on ${entry.kind} ${entry.key} -> ${entry.toStatus} (${entry.lastError || 'expired'})`);
            await settle(entry, null);
            summary.expired++;
            continue;
        }
        try {
            const outcome = await replay(entry);
            await settle(entry, outcome === 'applied' ? entry.toStatus : null);
            summary[outcome]++;
            if (outcome === 'superseded') {
                console.warn(`↩️ [KDS Queue] ${entry.kind} ${entry.key} changed elsewhere; keeping the server state`);
            }
        } catch (err) {
            await db.kds_write_queue.update(entry.id, {
                attempts: (entry.attempts || 0) + 1,
                lastError: String(err?.message || err)
            });
            if (isConnectivityError(err)) break;
        }
    }
    summary.remaining = await db.kds_write_queue.count();
    return summary;
}

let inFlight = null;

export function flushKdsWriteQueue() {
    if (!inFlight) {
        inFlight = runFlush()
            .catch(err => {
                console.error('❌ [KDS Queue] Flush failed:', err);
                return null;
            })
            .finally(() => { inFlight = null; });
    }
    return inFlight;
}
