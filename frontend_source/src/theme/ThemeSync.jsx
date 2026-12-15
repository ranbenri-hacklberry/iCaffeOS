import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { deviceKindForPath, setDeviceKind, storedBusinessId, syncBusinessTheme } from './themeStore';

/**
 * Mount once inside <Router> + <AuthProvider>. Keeps <html> in step with: the route (device kind → per-device override)
 * and the signed-in business (loads its theme, refreshes on focus and every 90 s so other devices follow a change).
 */
export default function ThemeSync() {
  const { pathname } = useLocation();
  const auth = useAuth?.() || {};
  const bid = auth.currentUser?.business_id || storedBusinessId();

  useEffect(() => { setDeviceKind(deviceKindForPath(pathname)); }, [pathname]);

  useEffect(() => {
    if (!bid) return undefined;
    let alive = true;
    const run = () => { if (alive && !document.hidden) syncBusinessTheme(supabase, bid).catch(() => {}); };
    run();
    const id = setInterval(run, 90_000);
    document.addEventListener('visibilitychange', run);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', run); };
  }, [bid]);

  return null;
}
