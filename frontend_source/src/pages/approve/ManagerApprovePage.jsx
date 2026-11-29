import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Shield, CheckCircle, AlertCircle, Lock } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { useAuth } from '@/context/AuthContext';
import { fetchApprovalChallenge, approveApprovalChallenge } from '@/lib/managerApproval';
import { pinFailureMessage } from '@/lib/pinAuth';

function isManagerRole(user) {
    const level = (user?.access_level || user?.role || '').toLowerCase();
    return ['admin', 'manager', 'owner'].includes(level);
}

const ManagerApprovePage = () => {
    const [params] = useSearchParams();
    const token = params.get('c') || '';
    const navigate = useNavigate();
    const { currentUser } = useAuth();
    const [challenge, setChallenge] = useState(null);
    const [error, setError] = useState('');
    const [status, setStatus] = useState('loading');
    const [pin, setPin] = useState('');
    const [busy, setBusy] = useState(false);

    const needsPin = useMemo(() => !isManagerRole(currentUser), [currentUser]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            if (!token) {
                setStatus('missing');
                return;
            }
            const result = await fetchApprovalChallenge(token);
            if (cancelled) return;
            if (!result.ok) {
                setStatus(result.reason === 'rpc_missing' ? 'rpc_missing' : 'missing');
                return;
            }
            setChallenge(result.challenge);
            setStatus(result.challenge.status || 'pending');
        })();
        return () => { cancelled = true; };
    }, [token]);

    const handleApprove = async () => {
        setBusy(true);
        setError('');
        try {
            const result = await approveApprovalChallenge(token, needsPin ? (pin || null) : null);
            if (result.ok) {
                setStatus('approved');
                return;
            }
            if (result.reason === 'auth_required') {
                setError(tr('התחברו כמנהל כדי לאשר, או הזינו PIN מנהל'));
            } else if (result.reason === 'forbidden') {
                setError(tr('אין הרשאת מנהל לאישור'));
            } else {
                setError(pinFailureMessage(result, tr) || tr('לא ניתן לאשר את הבקשה'));
            }
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 font-heebo" dir={uiDir()}>
            <div className="bg-white rounded-3xl shadow-xl p-6 max-w-md w-full border border-slate-200">
                <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 bg-indigo-100 rounded-2xl flex items-center justify-center">
                        <Shield size={22} className="text-indigo-600" />
                    </div>
                    <div>
                        <h1 className="text-xl font-black text-slate-900">{tr('אישור מנהל')}</h1>
                        <p className="text-xs text-slate-500 font-medium">{tr('אישור חד-פעמי לעמדת עבודה')}</p>
                    </div>
                </div>

                {status === 'loading' && <p className="text-sm text-slate-500">{tr('טוען...')}</p>}
                {status === 'rpc_missing' && (
                    <p className="text-sm font-bold text-amber-700">{tr('אימות מאובטח עדיין לא הופעל בשרת')}</p>
                )}
                {status === 'missing' && (
                    <p className="text-sm font-bold text-red-600">{tr('האתגר פג או אינו תקין')}</p>
                )}

                {challenge && status === 'pending' && (
                    <>
                        <div className="space-y-2 mb-5 text-sm">
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                <p className="text-xs text-slate-500">{tr('פעולה')}</p>
                                <p className="font-bold text-slate-900">
                                    {challenge.feature_name || (challenge.purpose === 'login' ? tr('כניסה למערכת') : tr('אימות מנהל'))}
                                </p>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                <p className="text-xs text-slate-500">{tr('מכשיר')}</p>
                                <p className="font-bold text-slate-900">{challenge.device_label || tr('עמדה')}</p>
                            </div>
                        </div>

                        {needsPin && (
                            <div className="mb-4">
                                <label className="block text-sm font-bold text-slate-700 mb-2">
                                    {currentUser ? tr('אשרו עם PIN מנהל') : tr('התחברו כמנהל כדי לאשר, או הזינו PIN מנהל')}
                                </label>
                                <input
                                    type="password"
                                    inputMode="numeric"
                                    autoComplete="off"
                                    maxLength={6}
                                    value={pin}
                                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                    className="w-full rounded-xl border border-slate-200 px-4 py-3 text-center tracking-[0.5em] text-lg"
                                    aria-label={tr('PIN מנהל')}
                                />
                            </div>
                        )}

                        {error && (
                            <div className="mb-3 p-2.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2">
                                <AlertCircle size={16} className="text-red-600 shrink-0" />
                                <p className="text-sm font-bold text-red-700">{error}</p>
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={handleApprove}
                            disabled={busy || (needsPin && pin.length < 4)}
                            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold disabled:opacity-40 flex items-center justify-center gap-2"
                        >
                            <Lock size={16} />
                            {tr('אשר')}
                        </button>
                    </>
                )}

                {status === 'approved' && (
                    <div className="text-center py-4">
                        <CheckCircle size={40} className="text-emerald-500 mx-auto mb-3" />
                        <p className="font-bold text-slate-900">{tr('הבקשה אושרה. אפשר לחזור לעמדה.')}</p>
                    </div>
                )}

                {challenge && status && !['loading', 'pending', 'approved', 'missing', 'rpc_missing'].includes(status) && (
                    <p className="text-sm font-bold text-slate-600">{tr('האתגר פג או כבר שומש')}</p>
                )}

                <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="mt-5 w-full py-2 text-sm font-bold text-slate-500 hover:text-slate-800"
                >
                    {tr('חזרה')}
                </button>
            </div>
        </div>
    );
};

export default ManagerApprovePage;
