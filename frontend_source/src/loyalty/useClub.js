/** Shared hook: loyalty backend (real or labelled demo) + the business's club settings. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { createLoyaltyBackend, isLoyaltyDemo } from './loyaltyData';
import { normalizeLoyaltySettings } from './loyaltyLogic';

export const businessIdOf = (u) => u?.business_id || (typeof localStorage !== 'undefined' && (localStorage.getItem('business_id') || localStorage.getItem('businessId'))) || null;

export function useClub({ backend: injected } = {}) {
  const { currentUser } = useAuth() || {};
  const businessId = businessIdOf(currentUser);
  const demo = useMemo(() => (injected ? !!injected.demo : isLoyaltyDemo()), [injected]);
  // keyed on the business id only: auth objects are often re-created per render and must not rebuild the backend
  const userRef = useRef(currentUser);
  userRef.current = currentUser;
  const backend = useMemo(() => injected || createLoyaltyBackend({ user: { ...(userRef.current || {}), business_id: businessId }, demo }), [injected, businessId, demo]);
  const [settings, setLocal] = useState(() => ({ ...normalizeLoyaltySettings(null), saved: false }));
  const [ready, setReady] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    let alive = true;
    backend.loadSettings(businessId).then((v) => { if (alive) { setLocal(v); setReady(true); } }).catch(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [backend, businessId]);
  // set synchronously, persist after (two quick toggles never overwrite each other)
  const save = useCallback((next) => {
    const v = { ...normalizeLoyaltySettings(next), saved: true };
    setLocal(v);
    const my = ++seq.current;
    return backend.saveSettings(businessId, v).then((r) => (my === seq.current ? r : v));
  }, [backend, businessId]);
  return { backend, businessId, demo, settings, save, ready };
}
