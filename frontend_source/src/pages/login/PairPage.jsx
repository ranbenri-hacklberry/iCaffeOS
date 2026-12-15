import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { tr, uiDir } from '@/lib/i18n/tr';
import { deviceTypeLabel } from '@/lib/devices/deviceTypes';
import { clearPending, parsePairParams, setPending } from '@/lib/devices/pairing';
import { landingFor, runPendingClaim } from '@/lib/devices/runPendingClaim';

const REASONS = {
  invalid: 'הקוד לא תקין או שכבר נוצל. צרו קוד חדש במחשב הראשי.',
  expired: 'פג תוקף הקוד (10 דקות). צרו קוד חדש במחשב הראשי.',
  offline: 'אין חיבור לשרת. בדקו שהמכשיר באותה רשת ונסו שוב.',
  wrong_business: 'הקוד שייך לעסק אחר מזה שמחובר במכשיר.',
};

/** Public route /pair?b=<business>&c=<code> — target of the pairing QR. */
export default function PairPage() {
  const { search } = useLocation();
  const navigate = useNavigate();
  const { currentUser, isLoading } = useAuth();
  const [state, setState] = useState({ phase: 'working' });
  const started = useRef(false);

  useEffect(() => {
    const p = parsePairParams(search);
    if (!p) { setState({ phase: 'error', reason: 'invalid' }); return undefined; }
    setPending(p);
    if (isLoading) return undefined;
    if (!currentUser) { navigate('/login', { replace: true }); return undefined; } // claim continues after login (DeviceTypeGate)
    if (started.current) return undefined; // the auth object changes identity; claim exactly once
    started.current = true;
    runPendingClaim({ businessId: currentUser.business_id }).then((r) => {
      if (r?.ok) {
        setState({ phase: 'done', device: r.device });
        setTimeout(() => navigate(landingFor(r.device.type), { replace: true }), 1500);
      } else if (r) setState({ phase: 'error', reason: r.reason });
    });
  }, [search, currentUser, isLoading, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 font-heebo" dir={uiDir()} data-testid="pair-page">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-lg">
        {state.phase === 'working' && <p className="text-base font-bold text-slate-700" data-testid="pair-working">{tr('מחבר את המכשיר...')}</p>}
        {state.phase === 'done' && (
          <>
            <p className="text-3xl">✓</p>
            <h1 className="mt-2 text-xl font-extrabold text-slate-900" data-testid="pair-done">{tr('המכשיר חובר')}</h1>
            <p className="mt-1 text-sm text-slate-500">{state.device.name} · {tr(deviceTypeLabel(state.device.type))}</p>
          </>
        )}
        {state.phase === 'error' && (
          <>
            <h1 className="text-lg font-extrabold text-red-700" data-testid="pair-error">{tr('החיבור נכשל')}</h1>
            <p className="mt-2 text-sm text-slate-600">{tr(REASONS[state.reason] || REASONS.invalid)}</p>
            <button type="button" onClick={() => { clearPending(); navigate('/', { replace: true }); }} className="mt-4 h-11 rounded-xl bg-slate-900 px-5 font-bold text-white">{tr('המשך')}</button>
          </>
        )}
      </div>
    </div>
  );
}
