/**
 * PinCodeModal - Sudo Mode manager verification
 * If a manager is already signed in on this device, the existing face scan
 * (or a passkey) is enough; the station then approves via the session RPC.
 * Otherwise QR approval on a signed-in manager phone, with PIN as a
 * rate-limited fallback when the business login method is PIN.
 * Does not query employees.pin_code from the client. Does not send SMS.
 */
import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Lock, X, AlertCircle, Shield, Delete, Fingerprint, Camera } from 'lucide-react';
import { tr, uiDir, trJsx } from '@/lib/i18n/tr';
import { useAuth } from '@/context/AuthContext';
import { verifyManagerPinSecure, pinFailureMessage } from '@/lib/pinAuth';
import {
    createApprovalChallenge,
    pollApprovalStatus,
    consumeApprovalChallenge,
    qrImageUrl,
} from '@/lib/managerApproval';
import { fetchBusinessLoginMethod, resolveBusinessIdFromLocalUser } from '@/lib/loginMethod';
import { isWebAuthnAvailable, assertPasskey, startAssertOptions, passkeyErrorMessage } from '@/lib/webauthnClient';
import {
    resolveSignedInManager,
    verifyFaceAgainstManager,
    elevateWithSignedInSession,
} from '@/lib/managerStepUp';

const FaceScannerReusable = lazy(() => import('@/components/maya/FaceScannerReusable'));

const CLIENT_MAX_ATTEMPTS = 5;

const PinCodeModal = ({ isOpen, onClose, onSuccess, featureName }) => {
    const { currentUser, isLoading: authLoading } = useAuth();
    const [pin, setPin] = useState('');
    const [error, setError] = useState('');
    const [isVerifying, setIsVerifying] = useState(false);
    const [locked, setLocked] = useState(false);
    const [attempts, setAttempts] = useState(0);
    const [challenge, setChallenge] = useState(null);
    const [qrStatus, setQrStatus] = useState('idle');
    const [loginMethod, setLoginMethod] = useState(null);
    const [step, setStep] = useState('boot'); // boot | scan | qr | pin
    const [signedIn, setSignedIn] = useState(null);
    const [scanBusy, setScanBusy] = useState(false);
    const pollRef = useRef(null);
    const startingRef = useRef(false);
    const assertOptionsRef = useRef(null);
    const webauthnOk = isWebAuthnAvailable();

    const clearPoll = () => {
        if (pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
        }
    };

    const startChallenge = async () => {
        if (startingRef.current) return;
        startingRef.current = true;
        setQrStatus('loading');
        const result = await createApprovalChallenge({ purpose: 'sudo', featureName });
        startingRef.current = false;
        if (!result.ok) {
            setQrStatus(result.reason === 'rpc_missing' ? 'rpc_missing' : 'error');
            return;
        }
        setChallenge(result);
        setQrStatus('pending');
    };

    const finishWithElevation = (consumed) => {
        onSuccess({
            ...consumed.employee,
            elevation_token: consumed.elevationToken,
            elevation_expires_at: consumed.elevationExpiresAt,
        });
        onClose();
    };

    const completeWithSession = async () => {
        setScanBusy(true);
        setError('');
        try {
            const consumed = await elevateWithSignedInSession({ purpose: 'sudo', featureName });
            if (consumed.ok) {
                finishWithElevation(consumed);
                return true;
            }
            if (consumed.reason === 'auth_required') {
                setError(tr('כדי לאשר בלי SMS צריך שהמנהל יהיה מחובר בחשבון. עוברים לסריקת הקוד.'));
                setStep('qr');
                await startChallenge();
                return false;
            }
            setError(tr('לא ניתן להשלים את האישור. נסו שוב'));
            return false;
        } finally {
            setScanBusy(false);
        }
    };

    const handleFaceScan = async (embedding) => {
        if (scanBusy || !signedIn?.manager) return;
        setScanBusy(true);
        setError('');
        try {
            const matched = await verifyFaceAgainstManager({
                embedding,
                manager: signedIn.manager,
                businessId: signedIn.manager.business_id,
            });
            if (!matched.ok) {
                const message = matched.reason === 'mismatch'
                    ? tr('הסריקה לא תואמת למנהל שמחובר במכשיר זה')
                    : matched.reason === 'unavailable'
                        ? tr('זיהוי הפנים לא זמין כרגע. אפשר לנסות שוב או לאשר במכשיר אחר')
                        : tr('לא הצלחנו לזהות את הפנים. נסו שוב');
                setError(message);
                return;
            }
            await completeWithSession();
        } finally {
            setScanBusy(false);
        }
    };

    const handlePasskey = async () => {
        if (scanBusy) return;
        setScanBusy(true);
        setError('');
        try {
            const prefetched = assertOptionsRef.current;
            assertOptionsRef.current = null;
            const asserted = await assertPasskey(prefetched);
            if (!asserted.ok) {
                setError(passkeyErrorMessage(asserted, tr, 'assert'));
                startAssertOptions().then((start) => { assertOptionsRef.current = start; });
                return;
            }
            await completeWithSession();
        } finally {
            setScanBusy(false);
        }
    };

    const showQrFallback = async () => {
        setError('');
        setStep('qr');
        if (!challenge) await startChallenge();
    };

    useEffect(() => {
        if (!isOpen) {
            setLoginMethod(null);
            setSignedIn(null);
            setStep('boot');
            return undefined;
        }
        let cancelled = false;
        (async () => {
            const { supabase } = await import('@/lib/supabase');
            const method = await fetchBusinessLoginMethod(supabase, resolveBusinessIdFromLocalUser());
            if (!cancelled) setLoginMethod(method);
        })();
        return () => { cancelled = true; };
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return undefined;
        if (authLoading) return undefined;
        let cancelled = false;
        (async () => {
            const resolved = await resolveSignedInManager({ currentUser });
            if (cancelled) return;
            setSignedIn(resolved);
        })();
        return () => { cancelled = true; };
    }, [isOpen, currentUser, authLoading, featureName]);

    useEffect(() => {
        if (isOpen) {
            setPin('');
            setError('');
            setLocked(false);
            setAttempts(0);
            setChallenge(null);
            setQrStatus('idle');
            setScanBusy(false);
        } else {
            clearPoll();
            setChallenge(null);
        }
        return clearPoll;
    }, [isOpen, featureName]);

    const canScan = !!signedIn?.canApproveWithSession;
    const resolvedReady = !!signedIn && !authLoading && !!loginMethod;

    useEffect(() => {
        if (!isOpen || step !== 'scan' || !webauthnOk) return undefined;
        let cancelled = false;
        startAssertOptions().then((start) => {
            if (!cancelled) assertOptionsRef.current = start;
        });
        return () => { cancelled = true; };
    }, [isOpen, step, webauthnOk]);

    useEffect(() => {
        if (!isOpen || !resolvedReady) return;
        if (canScan) {
            setStep('scan');
            return;
        }
        if (loginMethod === 'pin') {
            setStep('pin');
            return;
        }
        setStep((prev) => (prev === 'qr' ? prev : 'qr'));
        if (!startingRef.current && qrStatus === 'idle' && !challenge) {
            startChallenge();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, resolvedReady, canScan, loginMethod, featureName]);

    useEffect(() => {
        clearPoll();
        if (!isOpen || !challenge?.token || qrStatus !== 'pending' || step !== 'qr') return;

        const tick = async () => {
            const status = await pollApprovalStatus(challenge.token);
            if (!status.ok) {
                if (status.reason === 'rpc_missing') setQrStatus('rpc_missing');
                return;
            }
            if (status.status === 'expired') {
                setQrStatus('expired');
                clearPoll();
                return;
            }
            if (status.status === 'approved') {
                clearPoll();
                setQrStatus('consuming');
                const consumed = await consumeApprovalChallenge(challenge.token);
                if (consumed.ok) {
                    setQrStatus('approved');
                    finishWithElevation(consumed);
                } else {
                    setQrStatus('error');
                    setError(tr('לא ניתן להשלים את האישור. נסו שוב'));
                }
            }
        };

        tick();
        pollRef.current = setInterval(tick, 1500);
        return clearPoll;
    }, [isOpen, challenge, qrStatus, step, onSuccess, onClose]);

    const handleDigitPress = (digit) => {
        if (isVerifying || locked) return;
        setError('');
        const newPin = pin + digit;
        if (newPin.length <= 4) {
            setPin(newPin);
            if (newPin.length === 4) {
                verifyPin(newPin);
            }
        }
    };

    const handleBackspace = () => {
        if (isVerifying || locked) return;
        setPin((prev) => prev.slice(0, -1));
        setError('');
    };

    const handleClear = () => {
        if (isVerifying || locked) return;
        setPin('');
        setError('');
    };

    const verifyPin = async (pinCode) => {
        setIsVerifying(true);
        setError('');
        try {
            const result = await verifyManagerPinSecure(pinCode);
            if (result.ok) {
                onSuccess({
                    ...result.employee,
                    elevation_token: result.elevationToken,
                    elevation_expires_at: result.elevationExpiresAt,
                });
                onClose();
                return;
            }
            if (result.reason === 'locked' || result.reason === 'rpc_missing') {
                setLocked(result.reason === 'locked');
                setError(pinFailureMessage(result, tr));
                setPin('');
                return;
            }
            const next = attempts + 1;
            setAttempts(next);
            if (next >= CLIENT_MAX_ATTEMPTS) {
                setLocked(true);
                setError(tr('המערכת נעולה זמנית. נסו שוב מאוחר יותר'));
            } else {
                setError(pinFailureMessage(result, tr));
            }
            setPin('');
        } finally {
            setIsVerifying(false);
        }
    };

    const numpadRows = [
        ['1', '2', '3'],
        ['4', '5', '6'],
        ['7', '8', '9'],
    ];

    const qrPanel = (
        <div className="mb-4 p-3 bg-slate-50 rounded-xl border border-slate-200 text-center" data-testid="manager-qr-panel">
            <p className="text-sm font-bold text-slate-800 mb-1">{tr('אשרו במכשיר המנהל')}</p>
            <p className="text-xs text-slate-500 mb-3">
                {tr('סירקו את הקוד באפליקציה במכשיר שבו אתם מחוברים כמנהל')}
            </p>
            {challenge?.url && qrStatus === 'pending' && (
                <img
                    src={qrImageUrl(challenge.url)}
                    alt={tr('קוד אישור מנהל')}
                    className="w-[min(180px,32vh)] h-[min(180px,32vh)] mx-auto bg-white rounded-xl"
                />
            )}
            {qrStatus === 'loading' && (
                <p className="text-xs font-bold text-indigo-600">{tr('מכין קוד...')}</p>
            )}
            {qrStatus === 'pending' && (
                <p className="text-xs font-medium text-slate-500 mt-2">{tr('ממתין לאישור מנהל...')}</p>
            )}
            {qrStatus === 'expired' && (
                <button
                    type="button"
                    onClick={startChallenge}
                    className="mt-2 px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-sm font-bold"
                >
                    {tr('הקוד פג. לחצו לרענון')}
                </button>
            )}
            {qrStatus === 'rpc_missing' && (
                <p className="text-xs font-bold text-amber-700">{tr('אימות מאובטח עדיין לא הופעל בשרת')}</p>
            )}
            {qrStatus === 'error' && (
                <button
                    type="button"
                    onClick={startChallenge}
                    className="mt-2 px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-sm font-bold"
                >
                    {tr('שגיאה בהכנת הקוד. לחצו לניסיון נוסף')}
                </button>
            )}
        </div>
    );

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-black/70 backdrop-blur-sm py-4 sm:py-6"
                    onClick={onClose}
                >
                    <motion.div
                        initial={{ scale: 0.9, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.9, opacity: 0 }}
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white rounded-3xl shadow-2xl p-4 sm:p-6 max-w-sm w-full mx-4 my-auto max-h-[min(92dvh,720px)] overflow-y-auto"
                        dir={uiDir()}
                    >
                        <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center">
                                    <Shield size={20} className="text-indigo-600" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-black text-slate-900">{tr('אימות מנהל')}</h3>
                                    <p className="text-xs text-slate-500 font-medium">Sudo Mode</p>
                                </div>
                            </div>
                            <button
                                onClick={onClose}
                                className="w-10 h-10 flex items-center justify-center rounded-xl hover:bg-slate-100 transition-colors"
                            >
                                <X size={20} className="text-slate-400" />
                            </button>
                        </div>

                        <div className="mb-4 p-3 bg-blue-50 rounded-xl border border-blue-100">
                            <p className="text-sm font-bold text-blue-900">
                                {trJsx('{0}גישה ל: {1}', <Lock size={14} className="inline ml-1" />, <span className="text-blue-600">{featureName}</span>)}
                            </p>
                        </div>

                        {step === 'scan' && (
                            <div className="mb-2" data-testid="approve-face-scan">
                                <p className="text-sm font-bold text-slate-800 text-center mb-1">
                                    {tr('שלום {0}, מספיק לסרוק את הפנים', signedIn?.manager?.name || tr('מנהל'))}
                                </p>
                                <p className="text-xs text-slate-500 text-center mb-3">
                                    {tr('כי כבר מחוברים במכשיר, אין צורך בקוד SMS')}
                                </p>
                                <Suspense fallback={<p className="text-xs text-center text-indigo-600 font-bold">{tr('טוען מצלמה...')}</p>}>
                                    <FaceScannerReusable
                                        compact
                                        autoStart
                                        showInstructions
                                        appearance="light"
                                        onScanComplete={handleFaceScan}
                                        onError={(message) => setError(message || tr('לא הצלחנו לפתוח את המצלמה'))}
                                        onTimeout={() => setError(tr('לא הצלחנו לזהות את הפנים בזמן. אפשר לנסות שוב, לאשר עם טביעת אצבע, או לסרוק את הקוד במכשיר המנהל'))}
                                    />
                                </Suspense>
                                {webauthnOk && (
                                    <button
                                        type="button"
                                        onClick={handlePasskey}
                                        disabled={scanBusy}
                                        className="mt-3 w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-40"
                                        data-testid="approve-passkey"
                                    >
                                        <Fingerprint size={18} />
                                        {tr('אשר עם טביעת אצבע או זיהוי פנים')}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={showQrFallback}
                                    disabled={scanBusy}
                                    className="mt-2 w-full py-2 text-sm font-bold text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1"
                                    data-testid="approve-qr-fallback"
                                >
                                    <Camera size={14} />
                                    {tr('אין זיהוי? סירקו את הקוד במכשיר המנהל')}
                                </button>
                            </div>
                        )}

                        {step === 'qr' && loginMethod !== 'pin' && qrPanel}

                        {step === 'boot' && (
                            <p className="text-xs font-bold text-center text-indigo-600 mb-3">{tr('בודק אם המנהל כבר מחובר...')}</p>
                        )}

                        {error && (
                            <div className="mb-3 p-2.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2">
                                <AlertCircle size={16} className="text-red-600 shrink-0" />
                                <p className="text-sm font-bold text-red-700">{error}</p>
                            </div>
                        )}

                        {step === 'pin' && loginMethod === 'pin' && (
                        <p className="text-sm text-center text-slate-500 mb-3">
                            {tr('הזינו את קוד המנהל')}
                        </p>
                        )}
                        {step === 'pin' && loginMethod === 'pin' && (<>
                        <div className="flex justify-center gap-3 mb-4" dir="ltr">
                            {[0, 1, 2, 3].map((i) => (
                                <div
                                    key={i}
                                    className={`w-4 h-4 rounded-full border-2 ${pin.length > i ? 'bg-indigo-600 border-indigo-600' : 'border-slate-300'}`}
                                />
                            ))}
                        </div>

                        <div className="flex flex-col items-center gap-2">
                            {numpadRows.map((row) => (
                                <div key={row.join('')} className="flex gap-2">
                                    {row.map((digit) => (
                                        <button
                                            key={digit}
                                            type="button"
                                            onClick={() => handleDigitPress(digit)}
                                            disabled={isVerifying || locked}
                                            className="w-20 h-14 bg-slate-100 hover:bg-slate-200 active:bg-indigo-100 active:scale-95 rounded-xl text-2xl font-black text-slate-800 transition-all duration-100 disabled:opacity-40 select-none touch-manipulation"
                                        >
                                            {digit}
                                        </button>
                                    ))}
                                </div>
                            ))}
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={handleClear}
                                    disabled={isVerifying || locked || pin.length === 0}
                                    className="w-20 h-14 bg-red-50 hover:bg-red-100 active:bg-red-200 active:scale-95 rounded-xl text-sm font-bold text-red-600 transition-all duration-100 disabled:opacity-30 select-none touch-manipulation"
                                >
                                    {tr('נקה')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleDigitPress('0')}
                                    disabled={isVerifying || locked}
                                    className="w-20 h-14 bg-slate-100 hover:bg-slate-200 active:bg-indigo-100 active:scale-95 rounded-xl text-2xl font-black text-slate-800 transition-all duration-100 disabled:opacity-40 select-none touch-manipulation"
                                >
                                    0
                                </button>
                                <button
                                    type="button"
                                    onClick={handleBackspace}
                                    disabled={isVerifying || locked || pin.length === 0}
                                    className="w-20 h-14 bg-amber-50 hover:bg-amber-100 active:bg-amber-200 active:scale-95 rounded-xl flex items-center justify-center transition-all duration-100 disabled:opacity-30 select-none touch-manipulation"
                                >
                                    <Delete size={22} className="text-amber-700" />
                                </button>
                            </div>
                        </div>

                        <p className="text-xs text-center text-slate-400 mt-3">
                            {tr('PIN נכון יאפשר גישה חד-פעמית ללא התנתקות')}
                        </p>
                        </>)}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};

export default PinCodeModal;
