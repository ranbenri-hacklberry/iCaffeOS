/**
 * Live floor sync between devices (host, waiters, POS) — no refresh needed.
 *
 *  transports (both optional, both best-effort):
 *   - BroadcastChannel  → other tabs of the same browser
 *   - Supabase Realtime BROADCAST channel `floor:<businessId>` → every other device on the LAN stack
 *     (works with the stack's existing Realtime service; needs no table or migration)
 *  Source of truth later = `table_sessions` rows (migration proposed); then postgres_changes replaces broadcast,
 *  the messages below stay the same shape.
 *
 *  messages: {t:'host', tableId, entry|null, ts} {t:'link', tableId, link|null, ts} {t:'waitlist', list, ts}
 *            {t:'hello', from} {t:'snapshot', host, links, to}      — all carry `from` (sender id)
 */
import { supabase } from '@/lib/supabase';

const buses = new Map(); // businessId -> { refs, bc, ch, listeners:Set, id }
export const CLIENT_ID = `c_${Math.random().toString(36).slice(2, 10)}`;

function dispatch(bus, msg) {
  if (!msg || msg.from === CLIENT_ID) return;
  if (msg.to && msg.to !== CLIENT_ID) return;
  bus.listeners.forEach((fn) => { try { fn(msg); } catch { /* listener errors never break the bus */ } });
}

/** Join the floor channel for a business. Returns { publish(msg), subscribe(fn)->unsubscribe, close() } (ref-counted). */
export function joinFloor(businessId, { client = supabase, BC = globalThis.BroadcastChannel } = {}) {
  if (!businessId) return { publish() {}, subscribe: () => () => {}, close() {} };
  let bus = buses.get(businessId);
  if (!bus) {
    bus = { refs: 0, listeners: new Set(), bc: null, ch: null, ready: false };
    try { bus.bc = BC ? new BC(`icaffeos.floor.${businessId}`) : null; if (bus.bc) bus.bc.onmessage = (e) => dispatch(bus, e.data); } catch { bus.bc = null; }
    try {
      bus.ch = client.channel(`floor:${businessId}`, { config: { broadcast: { self: false } } });
      bus.ch.on('broadcast', { event: 'floor' }, ({ payload }) => dispatch(bus, payload)).subscribe((status) => { bus.ready = status === 'SUBSCRIBED'; });
    } catch { bus.ch = null; }
    buses.set(businessId, bus);
  }
  bus.refs += 1;
  const publish = (msg) => {
    const m = { ...msg, from: CLIENT_ID };
    try { bus.bc?.postMessage(m); } catch { /* closed */ }
    try { bus.ch?.send({ type: 'broadcast', event: 'floor', payload: m }); } catch { /* offline */ }
  };
  return {
    publish,
    subscribe: (fn) => { bus.listeners.add(fn); return () => bus.listeners.delete(fn); },
    close: () => {
      bus.refs -= 1;
      if (bus.refs > 0) return;
      try { bus.bc?.close(); } catch { /* ignore */ }
      try { bus.ch && client.removeChannel?.(bus.ch); } catch { /* ignore */ }
      buses.delete(businessId);
    },
  };
}

/** Fire-and-forget publish from non-React code (storage helpers). No-op when nobody joined. */
export function publishFloor(businessId, msg) {
  const bus = buses.get(businessId);
  if (!bus) return;
  const m = { ...msg, from: CLIENT_ID };
  try { bus.bc?.postMessage(m); } catch { /* closed */ }
  try { bus.ch?.send({ type: 'broadcast', event: 'floor', payload: m }); } catch { /* offline */ }
}
