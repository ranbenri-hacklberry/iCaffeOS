import React, { useEffect, useRef } from 'react';
import { useLocation, useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { useThisDevice } from '@/hooks/useThisDevice';
import { landingRedirect, lockRedirect } from '@/lib/devices/deviceTypes';
import { createSettingsRemote, syncThisDevice } from '@/lib/devices/deviceRegistry';
import { getPending } from '@/lib/devices/pairing';
import { landingFor, runPendingClaim } from '@/lib/devices/runPendingClaim';

const LANDING_FLAG = 'icaffeos.device.landingDone';

/** Marks the session as landed (so Home buttons are never trapped), then navigates. */
function LandingRedirect({ to }) {
  const navigate = useNavigate();
  useEffect(() => {
    try { sessionStorage.setItem(LANDING_FLAG, '1'); } catch { /* ignore */ }
    navigate(to, { replace: true });
  }, [to, navigate]);
  return null;
}

/**
 * Applies this device's type to routing:
 *  - waiter: locked to /waiter (login stays reachable) — no main menu, no other routes
 *  - host / kitchen: first visit of the session to "/" or "/mode-selection" lands on /tables or /kds
 *  - full (default, or no device identity yet): does nothing
 * Also, once signed in, registers the device and adopts the type the owner assigned in Settings.
 */
export default function DeviceTypeGate({ children }) {
  const location = useLocation();
  const { currentUser } = useAuth();
  const device = useThisDevice();
  const type = device?.type || 'full';
  const businessId = currentUser?.business_id;
  const synced = useRef(null);
  const navigate = useNavigate();

  // A pairing code scanned before sign-in (see /pair) is spent right after login.
  useEffect(() => {
    if (!businessId || location.pathname === '/pair' || !getPending()) return;
    runPendingClaim({ businessId }).then((r) => { if (r?.ok) navigate(landingFor(r.device.type), { replace: true }); });
  }, [businessId, location.pathname, navigate]);

  useEffect(() => {
    if (!businessId || synced.current === businessId) return;
    if (getPending()) return; // spend the pairing code first, or this sync could re-register the device with its old type
    synced.current = businessId;
    syncThisDevice(businessId, createSettingsRemote(supabase)).catch(() => { /* stay local */ });
  }, [businessId, location.pathname]);

  const lock = lockRedirect(type, location.pathname);
  if (lock) return <Navigate to={lock} replace />;

  const explicitPos = new URLSearchParams(location.search).get('new') === 'true' || new URLSearchParams(location.search).has('editOrderId');
  let visited = false;
  try { visited = sessionStorage.getItem(LANDING_FLAG) === '1'; } catch { /* ignore */ }
  const landing = landingRedirect(type, location.pathname, { visited, explicitPos });
  if (landing) return <LandingRedirect to={landing} />;
  return children;
}
