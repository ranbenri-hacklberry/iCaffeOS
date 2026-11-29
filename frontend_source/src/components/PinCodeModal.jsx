/**
 * PinCodeModal - Sudo Mode manager verification
 * QR approval on a signed-in manager phone, with PIN as a rate-limited fallback.
 * Does not query employees.pin_code from the client.
 */
import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Lock, X, AlertCircle, Shield, Delete } from 'lucide-react';
import { tr, uiDir, trJsx } from '@/lib/i18n/tr';
import { verifyManagerPinSecure, pinFailureMessage } from '@/lib/pinAuth';
import {
    createApprovalChallenge,
    pollApprovalStatus,
    consumeApprovalChallenge,
    qrImageUrl,
} from '@/lib/managerApproval';
import { fetchBusinessLoginMethod, resolveBusinessIdFromLocalUser } from '@/lib/loginMethod';

const CLIENT_MAX_ATTEMPTS = 5;

const PinCodeModal = ({ isOpen, onClose, onSuccess, featureName }) => {
    const [pin, setPin] = useState('');
    const [error, setError] = useState('');
    const [isVerifying, setIsVerifying] = useState(false);
    const [locked, setLocked] = useState(false);
    const [attempts, setAttempts] = useState(0);
    const [challenge, setChallenge] = useState(null);
    const [qrStatus, setQrStatus] = useState('idle');
    const [loginMethod, setLoginMethod] = useState(null);
    const pollRef = useRef(null);
    const startingRef = useRef(false);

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

    useEffect(() => {
        if (!isOpen) {
            setLoginMethod(null);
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
        if (isOpen) {
            setPin('');
            setError('');
            setLocked(false);
            setAttempts(0);
            setChallenge(null);
            setQrStatus('idle');
            if (loginMethod === 'qr') startChallenge();
        } else {
            clearPoll();
            setChallenge(null);
        }
        return clearPoll;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, featureName, loginMethod]);

    useEffect(() => {
        clearPoll();
        if (!isOpen || !challenge?.token || qrStatus !== 'pending') return;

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
                    onSuccess({
                        ...consumed.employee,
                        elevation_token: consumed.elevationToken,
                        elevation_expires_at: consumed.elevationExpiresAt,
                    });
                    onClose();
                } else {
                    setQrStatus('error');
                    setError(tr('לא ניתן להשלים את האישור. נסו שוב'));
                }
            }
        };

        tick();
        pollRef.current = setInterval(tick, 1500);
        return clearPoll;
    }, [isOpen, challenge, qrStatus, onSuccess, onClose]);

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

                        {loginMethod !== 'pin' && (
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
                                <p className="text-xs font-bold text-amber-700">
                                    {tr('אימות מאובטח עדיין לא הופעל בשרת')}
                                </p>
                            )}
                        </div>
                        )}

                        {loginMethod === 'pin' && (
                        <p className="text-xs text-center text-slate-400 font-bold mb-3">{tr('הזינו PIN מנהל')}</p>
                        )}

                        {loginMethod === 'pin' && (<>
                        <div className="mb-5">
                            <label className="block text-sm font-bold text-slate-700 mb-3 text-center">
                                {tr('הכנס PIN (4 ספרות)')}
                            </label>
                            <div className="flex justify-center gap-4" dir="ltr">
                                {[0, 1, 2, 3].map((index) => (
                                    <div
                                        key={index}
                                        className={`w-14 h-14 rounded-xl border-2 flex items-center justify-center transition-all duration-200 ${
                                            pin.length > index
                                                ? 'bg-indigo-500 border-indigo-500 scale-105'
                                                : pin.length === index
                                                    ? 'border-indigo-400 bg-indigo-50 shadow-md shadow-indigo-100'
                                                    : 'border-slate-200 bg-slate-50'
                                        }`}
                                    >
                                        {pin.length > index ? (
                                            <div className="w-3.5 h-3.5 bg-white rounded-full" />
                                        ) : null}
                                    </div>
                                ))}
                            </div>
                        </div>

                        <AnimatePresence>
                            {error && (
                                <motion.div
                                    initial={{ opacity: 0, y: -10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -10 }}
                                    className="mb-3 p-2.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2"
                                >
                                    <AlertCircle size={16} className="text-red-600 shrink-0" />
                                    <p className="text-sm font-bold text-red-700">{error}</p>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {isVerifying && (
                            <div className="text-center mb-3">
                                <div className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-50 rounded-xl">
                                    <div className="w-4 h-4 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
                                    <span className="text-sm font-bold text-indigo-600">{tr('מאמת...')}</span>
                                </div>
                            </div>
                        )}

                        <div className="space-y-2" dir="ltr">
                            {numpadRows.map((row, rowIdx) => (
                                <div key={rowIdx} className="flex justify-center gap-2">
                                    {row.map((digit) => (
                                        <button
                                            key={digit}
                                            onClick={() => handleDigitPress(digit)}
                                            disabled={isVerifying || locked}
                                            className="w-20 h-14 bg-slate-100 hover:bg-slate-200 active:bg-indigo-100 active:scale-95 rounded-xl text-2xl font-black text-slate-800 transition-all duration-100 disabled:opacity-40 select-none touch-manipulation"
                                        >
                                            {digit}
                                        </button>
                                    ))}
                                </div>
                            ))}
                            <div className="flex justify-center gap-2">
                                <button
                                    onClick={handleClear}
                                    disabled={isVerifying || locked || pin.length === 0}
                                    className="w-20 h-14 bg-red-50 hover:bg-red-100 active:bg-red-200 active:scale-95 rounded-xl text-sm font-bold text-red-600 transition-all duration-100 disabled:opacity-30 select-none touch-manipulation"
                                >
                                    {tr('נקה')}
                                </button>
                                <button
                                    onClick={() => handleDigitPress('0')}
                                    disabled={isVerifying || locked}
                                    className="w-20 h-14 bg-slate-100 hover:bg-slate-200 active:bg-indigo-100 active:scale-95 rounded-xl text-2xl font-black text-slate-800 transition-all duration-100 disabled:opacity-40 select-none touch-manipulation"
                                >
                                    0
                                </button>
                                <button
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
