/**
 * Offline queue for KDS order-status changes (PR #2).
 *
 * Previously a failed update_order_status_v3 call (e.g. Wi-Fi drop) was logged and the
 * barista's tap was silently lost. Now the change is applied to Dexie with pending_sync
 * and queued here (localStorage), then replayed in order when the connection returns.
 */
export const KDS_STATUS_QUEUE_KEY = 'kds_pending_status_updates_v1';
export const MAX_ATTEMPTS = 10;
export const MAX_QUEUE_LENGTH = 500;

const defaultStorage = () => (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);

export function readQueue(storage = defaultStorage()) {
    if (!storage) return [];
    try {
        const parsed = JSON.parse(storage.getItem(KDS_STATUS_QUEUE_KEY) || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function writeQueue(queue, storage = defaultStorage()) {
    if (!storage) return;
    try {
        storage.setItem(KDS_STATUS_QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE_LENGTH)));
    } catch (e) {
        console.error('[KDS queue] failed to persist queue', e);
    }
}

/**
 * Queue a status change. A newer change for the same order replaces the older one,
 * because only the final status matters when replaying.
 */
export function enqueueStatusUpdate({ orderId, newStatus, businessId, itemStatus }, storage = defaultStorage(), now = Date.now()) {
    if (!orderId || !newStatus) return readQueue(storage);
    const queue = readQueue(storage).filter((e) => e.orderId !== orderId);
    queue.push({ orderId, newStatus, businessId: businessId ?? null, itemStatus: itemStatus ?? null, queuedAt: now, attempts: 0 });
    writeQueue(queue, storage);
    return queue;
}

export function pendingOrderIds(storage = defaultStorage()) {
    return new Set(readQueue(storage).map((e) => e.orderId));
}

let flushing = false;

/**
 * Replay queued updates in order. Stops at the first failure so ordering is kept.
 * @param {(entry) => Promise<{ error?: any }>} send  - performs the RPC
 * @param {(entry) => Promise<void>} [onSynced]       - e.g. clear pending_sync in Dexie
 * @returns {Promise<{ sent: number, remaining: number, dropped: number }>}
 */
export async function flushStatusQueue(send, onSynced, storage = defaultStorage()) {
    if (flushing) return { sent: 0, remaining: readQueue(storage).length, dropped: 0 };
    flushing = true;
    let sent = 0;
    let dropped = 0;
    try {
        let queue = readQueue(storage);
        while (queue.length > 0) {
            const entry = queue[0];
            let error = null;
            try {
                const result = await send(entry);
                error = result?.error ?? null;
            } catch (e) {
                error = e;
            }
            if (error) {
                entry.attempts = (entry.attempts || 0) + 1;
                if (entry.attempts >= MAX_ATTEMPTS) {
                    console.error('[KDS queue] giving up on status update after ' + MAX_ATTEMPTS + ' attempts', entry, error);
                    queue.shift();
                    dropped++;
                    writeQueue(queue, storage);
                    continue;
                }
                writeQueue(queue, storage);
                break;
            }
            queue.shift();
            sent++;
            writeQueue(queue, storage);
            if (onSynced) {
                try { await onSynced(entry); } catch (e) { console.warn('[KDS queue] onSynced failed', e); }
            }
            queue = readQueue(storage);
        }
        return { sent, remaining: readQueue(storage).length, dropped };
    } finally {
        flushing = false;
    }
}
