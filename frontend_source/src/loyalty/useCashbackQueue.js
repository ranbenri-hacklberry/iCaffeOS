/**
 * Flushes parked cashback calls (orders that had no server id when they were paid, or whose call failed on the network).
 * Runs on mount, when the browser comes back online, and every minute. Idempotent on the server, so repeats are harmless.
 */
import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { flushCashbackQueue, pendingCashback } from './loyaltyData';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** local ref → server order id: the same uuid if the order already reached the server, else the order carrying that external_ref. */
export async function resolveServerOrderId(ref, client = supabase) {
  try {
    if (UUID.test(String(ref))) {
      const { data } = await client.from('orders').select('id').eq('id', ref).maybeSingle();
      if (data?.id) return data.id;
    }
    const { data } = await client.from('orders').select('id').eq('metadata->>external_ref', String(ref)).maybeSingle();
    return data?.id || null;
  } catch { return null; }
}

export function useCashbackQueueFlush(club) {
  useEffect(() => {
    if (!club?.backend || club.demo) return undefined;
    let busy = false;
    const run = async () => {
      if (busy || !pendingCashback().length || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      busy = true;
      try { await flushCashbackQueue({ backend: club.backend, resolveId: resolveServerOrderId, settings: club.settings }); } finally { busy = false; }
    };
    run();
    const t = setInterval(run, 60000);
    window.addEventListener('online', run);
    return () => { clearInterval(t); window.removeEventListener('online', run); };
  }, [club?.backend, club?.demo, club?.settings]);
}
