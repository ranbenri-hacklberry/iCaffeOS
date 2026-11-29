import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Shield, CheckCircle, AlertCircle, Lock, Fingerprint, Phone } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { useAuth } from '@/context/AuthContext';
import { fetchApprovalChallenge, approveApprovalChallenge } from '@/lib/managerApproval';
import { pinFailureMessage } from '@/lib/pinAuth';
import { requestPhoneOtp, verifyPhoneOtp } from '@/lib/phoneOtp';
import { assertPasskey, isWebAuthnAvailable, registerPasskey } from '@/lib/webauthnClient';
import { supabase } from '@/lib/supabase';
import { fetchBusinessLoginMethod } from '@/lib/loginMethod';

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
    const [phone, setPhone] = useState('');
    const [otpCode, setOtpCode] = useState('');
    const [otpSent, setOtpSent] = useState(false);
    const [authUser, setAuthUser] = useState(null);
    const [passkeyReady, setPasskeyReady] = useState(false);
    const [loginMethod, setLoginMethod] = useState('qr');
    const webauthnOk = isWebAuthnAvailable();

    const sessionIsManager = isManagerRole(currentUser) || isManagerRole(authUser);
    const pinMode = loginMethod === 'pin';
    const needsPin = useMemo(() => pinMode && !sessionIsManager && !authUser, [pinMode, sessionIsManager, authUser]);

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
            const method = await fetchBusinessLoginMethod(supabase, result.challenge.business_id);
            if (!cancelled) setLoginMethod(method);
        })();
        return () => { cancelled = true; };
    }, [token]);

    const handleSendOtp = async () => {
        setBusy(true);
        setError('');
        try {
            const result = await requestPhoneOtp(phone);
            if (!result.ok) {
                setError(tr('לא הצלחנו לשלוח קוד. בדקו את המספר ונסו שוב'));
                return;
            }
            setOtpSent(true);
        } finally {
            setBusy(false);
        }
    };

    const handleVerifyOtp = async () => {
        setBusy(true);
        setError('');
        try {
            const result = await verifyPhoneOtp(phone, otpCode);
            if (!result.ok) {
                setError(tr('קוד חד-פעמי שגוי או שפג תוקפו'));
                return;
            }
            setAuthUser(result.user || { phone: true });
            setOtpSent(false);
        } finally {
            setBusy(false);
        }
    };

    const handleRegisterPasskey = async () => {
        setBusy(true);
        setError('');
        try {
            const result = await registerPasskey();
            if (!result.ok) {
                setError(tr('לא ניתן לשמור Passkey כרגע. אפשר להמשיך עם OTP'));
                return;
            }
            setPasskeyReady(true);
        } finally {
            setBusy(false);
        }
    };

    const handleApprove = async ({ withPasskey = false } = {}) => {
        setBusy(true);
        setError('');
        try {
            if (withPasskey) {
                const asserted = await assertPasskey();
                if (!asserted.ok) {
                    setError(tr('האישור עם Passkey נכשל. נסו OTP או PIN'));
                    return;
                }
            }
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
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 font-heebo" dir={uiDir()} data-testid="manager-approve-page">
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

                        {!pinMode && !sessionIsManager && !authUser && (
                            <div className="mb-4 p-3 rounded-xl border border-indigo-100 bg-indigo-50/50" data-testid="approve-otp-form">
                                <p className="text-sm font-bold text-slate-800 mb-2 flex items-center gap-2">
                                    <Phone size={16} /> {tr('כניסה עם מספר טלפון')}
                                </p>
                                <input
                                    type="tel"
                                    autoComplete="tel"
                                    value={phone}
                                    onChange={(e) => setPhone(e.target.value)}
                                    placeholder={tr('מספר טלפון')}
                                    className="w-full rounded-xl border border-slate-200 px-4 py-3 mb-2"
                                    aria-label={tr('מספר טלפון')}
                                />
                                {otpSent && (
                                    <input
                                        type="password"
                                        inputMode="numeric"
                                        autoComplete="one-time-code"
                                        maxLength={8}
                                        value={otpCode}
                                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                                        placeholder={tr('קוד חד-פעמי')}
                                        className="w-full rounded-xl border border-slate-200 px-4 py-3 mb-2 text-center tracking-[0.4em]"
                                        aria-label={tr('קוד חד-פעמי')}
                                    />
                                )}
                                <button
                                    type="button"
                                    onClick={otpSent ? handleVerifyOtp : handleSendOtp}
                                    disabled={busy}
                                    className="w-full py-2.5 rounded-xl bg-white border border-indigo-200 text-indigo-700 font-bold disabled:opacity-40"
                                >
                                    {otpSent ? tr('אימות הקוד') : tr('שליחת קוד ב-SMS')}
                                </button>
                            </div>
                        )}

                        {!pinMode && authUser && webauthnOk && !passkeyReady && (
                            <button
                                type="button"
                                onClick={handleRegisterPasskey}
                                disabled={busy}
                                className="w-full mb-3 py-2.5 rounded-xl bg-slate-900 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-40"
                                data-testid="register-passkey"
                            >
                                <Fingerprint size={16} />
                                {tr('שמירת Passkey (Face ID)')}
                            </button>
                        )}

                        {!pinMode && webauthnOk && (authUser || passkeyReady) && (
                            <button
                                type="button"
                                onClick={() => handleApprove({ withPasskey: true })}
                                disabled={busy}
                                className="w-full mb-3 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-40"
                                data-testid="assert-passkey"
                            >
                                <Fingerprint size={16} />
                                {tr('אישור עם Face ID / Passkey')}
                            </button>
                        )}

                        {!pinMode && !webauthnOk && (
                            <p className="text-xs text-slate-500 mb-3">{tr('Passkey דורש HTTPS. בינתיים אפשר לאשר עם OTP או PIN')}</p>
                        )}

                        {needsPin && (
                            <div className="mb-4" data-testid="approve-pin-form">
                                <label className="block text-sm font-bold text-slate-700 mb-2">
                                    {currentUser ? tr('אשרו עם PIN מנהל') : tr('או הזינו PIN מנהל')}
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
                            onClick={() => handleApprove({ withPasskey: false })}
                            disabled={busy || (needsPin && pin.length < 4 && !authUser)}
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
