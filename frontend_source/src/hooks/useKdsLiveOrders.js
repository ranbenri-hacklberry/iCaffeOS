import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { db } from '@/db/database';
import { mapLiveOrders, KDS_LIVE_STATUSES as LIVE_STATUSES } from '@/lib/kdsLiveOrders';

async function fetchFromSupabase(businessId) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const selects = [
        `*, order_items (*, menu_items (name, production_area))`,
        `id, order_number, customer_name, order_status, payment_status, created_at, source, notes,
         order_items (id, menu_item_id, name, quantity, item_status, kds_routing_logic, is_early_delivered, modifiers)`,
    ];
    let lastError = null;
    for (const select of selects) {
        const { data, error } = await supabase
            .from('orders')
            .select(select)
            .eq('business_id', businessId)
            .in('order_status', LIVE_STATUSES)
            .gte('created_at', since)
            .order('created_at', { ascending: false });
        if (!error) return data || [];
        lastError = error;
    }
    throw lastError;
}

async function fetchFromDexie(businessId) {
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const orders = await db.orders
        .where('business_id')
        .equals(businessId)
        .and((order) => {
            const status = String(order.order_status || '').toLowerCase();
            const isRecent = new Date(order.created_at).getTime() > since;
            return isRecent && LIVE_STATUSES.includes(status);
        })
        .toArray();

    const withItems = await Promise.all(orders.map(async (order) => {
        const items = await db.order_items.where('order_id').equals(order.id).toArray();
        return { ...order, order_items: items };
    }));
    return withItems;
}

/**
 * Read-only live kitchen tickets for the home iPad miniature.
 * No status updates, no Dexie cleanup, no auto-complete.
 */
export function useKdsLiveOrders({ businessId, enabled = true, paused = false } = {}) {
    const [currentOrders, setCurrentOrders] = useState([]);
    const [completedOrders, setCompletedOrders] = useState([]);
    const [loading, setLoading] = useState(Boolean(businessId && enabled));
    const channelRef = useRef(null);

    const load = useCallback(async () => {
        if (!businessId || !enabled) {
            setLoading(false);
            return;
        }
        try {
            let rows;
            try {
                rows = await fetchFromSupabase(businessId);
            } catch (err) {
                console.warn('[KdsLive] Supabase read failed, trying Dexie:', err?.message || err);
                rows = await fetchFromDexie(businessId);
            }
            const mapped = mapLiveOrders(rows);
            setCurrentOrders(mapped.currentOrders);
            setCompletedOrders(mapped.completedOrders);
        } catch (err) {
            console.warn('[KdsLive] read failed:', err?.message || err);
        } finally {
            setLoading(false);
        }
    }, [businessId, enabled]);

    useEffect(() => {
        if (!businessId || !enabled) {
            setCurrentOrders([]);
            setCompletedOrders([]);
            setLoading(false);
            return undefined;
        }
        if (paused) {
            return undefined;
        }

        load();

        let debounce;
        try {
            channelRef.current = supabase
                .channel(`home-kds-live-${businessId}`)
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: 'orders', filter: `business_id=eq.${businessId}` },
                    () => {
                        clearTimeout(debounce);
                        debounce = setTimeout(load, 400);
                    },
                )
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: 'order_items' },
                    () => {
                        clearTimeout(debounce);
                        debounce = setTimeout(load, 400);
                    },
                )
                .subscribe();
        } catch (err) {
            console.warn('[KdsLive] realtime unavailable:', err?.message || err);
        }

        return () => {
            clearTimeout(debounce);
            if (channelRef.current) {
                supabase.removeChannel(channelRef.current);
                channelRef.current = null;
            }
        };
    }, [businessId, enabled, paused, load]);

    return { currentOrders, completedOrders, loading };
}
