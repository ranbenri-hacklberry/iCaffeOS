import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

const BASE = '/api/social/hub';

const cache = new Map(); // businessId -> { state, connections, defaults, mode, error }
const listeners = new Set();

function notify() {
  for (const fn of listeners) {
    try { fn(); } catch { /* ignore listener errors */ }
  }
}

export function resetConnectionsCache() {
  cache.clear();
  notify();
}

async function hubFetch(path, { businessId, method = 'GET', body } = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const url = `${BASE}${path}${businessId ? `${sep}businessId=${encodeURIComponent(businessId)}` : ''}`;
  try {
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-iCaffeOS-Social': '1',
      },
      body: body !== undefined ? JSON.stringify({ ...body, businessId }) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'UNREACHABLE' } };
  }
}

export async function refreshConnections(businessId) {
  if (!businessId) return null;
  const r = await hubFetch('/connections', { businessId });
  let entry;
  if (r.status === 401 && r.data?.code === 'PIN_REQUIRED') {
    entry = { state: 'pin_required', connections: [], defaults: { media: 'media_xai' }, mode: 'mock', error: null };
  } else if (!r.ok) {
    entry = { state: 'unavailable', connections: [], defaults: { media: 'media_xai' }, mode: 'mock', error: r.data?.error || 'UNAVAILABLE' };
  } else {
    entry = {
      state: 'ready',
      connections: Array.isArray(r.data.connections) ? r.data.connections : [],
      defaults: r.data.defaults || { media: 'media_xai' },
      mode: r.data.mode || 'mock',
      error: null,
    };
  }
  cache.set(businessId, entry);
  notify();
  return entry;
}

export async function unlockHubSession(businessId, pin) {
  let accessToken = '';
  try {
    accessToken = (await supabase?.auth?.getSession?.())?.data?.session?.access_token || '';
  } catch { /* optional */ }
  const r = await hubFetch('/session', {
    businessId,
    method: 'POST',
    body: { pin: String(pin || ''), ...(accessToken ? { accessToken } : {}) },
  });
  if (r.ok) await refreshConnections(businessId);
  return r;
}

export async function lockHubSession(businessId) {
  const r = await hubFetch('/session/logout', { businessId, method: 'POST', body: {} });
  await refreshConnections(businessId);
  return r;
}

export async function startConnectorFlow(businessId, providerId) {
  return hubFetch(`/connect/${encodeURIComponent(providerId)}/start`, {
    businessId,
    method: 'POST',
    body: {},
  });
}

export async function submitConnectorCredentials(businessId, providerId, payload) {
  const r = await hubFetch(`/connect/${encodeURIComponent(providerId)}/submit`, {
    businessId,
    method: 'POST',
    body: payload,
  });
  if (r.ok) await refreshConnections(businessId);
  return r;
}

export async function checkConnector(businessId, providerId) {
  const r = await hubFetch(`/connections/${encodeURIComponent(providerId)}/check`, {
    businessId,
    method: 'POST',
    body: {},
  });
  if (r.ok) await refreshConnections(businessId);
  return r;
}

export async function disconnectConnector(businessId, providerId) {
  const r = await hubFetch(`/connections/${encodeURIComponent(providerId)}/disconnect`, {
    businessId,
    method: 'POST',
    body: { confirm: true },
  });
  if (r.ok) await refreshConnections(businessId);
  return r;
}

export async function setDefaultConnector(businessId, providerId) {
  const r = await hubFetch(`/connections/${encodeURIComponent(providerId)}/default`, {
    businessId,
    method: 'POST',
    body: {},
  });
  if (r.ok) await refreshConnections(businessId);
  return r;
}

/**
 * Shared hook used by both /social and Settings > אינטגרציות.
 * Maintains a single synchronized cache so connecting in one view updates the other immediately.
 */
export function useConnections(businessId) {
  const [, setTick] = useState(0);
  const [loading, setLoading] = useState(false);

  const entry = (businessId && cache.get(businessId)) || {
    state: 'loading',
    connections: [],
    defaults: { media: 'media_xai' },
    mode: 'mock',
    error: null,
  };

  const reload = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    try {
      await refreshConnections(businessId);
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    const listener = () => setTick((n) => n + 1);
    listeners.add(listener);
    if (businessId && !cache.has(businessId)) {
      reload();
    }
    const onMessage = (ev) => {
      if (ev?.data?.type === 'icaffeos-social-connect' && businessId) {
        reload();
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('message', onMessage);
    };
  }, [businessId, reload]);

  const byId = Object.fromEntries((entry.connections || []).map((c) => [c.id, c]));

  return {
    state: entry.state,
    loading,
    mode: entry.mode,
    error: entry.error,
    connections: entry.connections,
    defaults: entry.defaults,
    byId,
    reload,
    unlockSession: (pin) => unlockHubSession(businessId, pin),
    lockSession: () => lockHubSession(businessId),
    startConnect: (id) => startConnectorFlow(businessId, id),
    submitCredentials: (id, payload) => submitConnectorCredentials(businessId, id, payload),
    check: (id) => checkConnector(businessId, id),
    disconnect: (id) => disconnectConnector(businessId, id),
    setDefault: (id) => setDefaultConnector(businessId, id),
  };
}
