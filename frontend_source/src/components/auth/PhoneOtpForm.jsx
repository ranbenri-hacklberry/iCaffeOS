import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import { requestPhoneOtp, verifyPhoneOtp } from '@/lib/phoneOtp';

export const OTP_LENGTH = 6;

const inputClass = 'w-full h-[52px] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-4 text-[15px] text-[#0F172A] placeholder:text-[#94A3B8] outline-none focus:border-[#F97316] focus:ring-2 focus:ring-[#F97316]/15 transition-all';

function onlyDigits(value) {
    return String(value || '').replace(/\D/g, '');
}

/**
 * Two-step phone OTP: (1) phone + send button, (2) code field only, auto-submits.
 */
export default function PhoneOtpForm({
    onVerified,
    initialPhone = '',
    testId = 'phone-otp-form',
}) {
    const [step, setStep] = useState('phone');
    const [phone, setPhone] = useState(initialPhone);
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const submittingRef = useRef(false);
    const codeRef = useRef(null);
    const verifyTypeRef = useRef('sms');

    useEffect(() => {
        if (step === 'code') {
            codeRef.current?.focus();
        }
    }, [step]);

    const handleSend = async (e) => {
        if (e) e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        setInfo('');
        const result = await requestPhoneOtp(phone);
        setBusy(false);
        if (!result.ok) {
            setError(result.reason === 'invalid_phone'
                ? tr('מספר הטלפון לא נראה תקין')
                : tr('לא הצלחנו לשלוח את הקוד כרגע. נסו שוב בעוד רגע.'));
            return;
        }
        verifyTypeRef.current = result.verifyType || 'sms';
        if (result.alreadyConfirmed) {
            onVerified?.(result);
            return;
        }
        setCode('');
        setStep('code');
        setInfo('');
    };

    const handleVerify = async (rawCode) => {
        const token = onlyDigits(rawCode).slice(0, OTP_LENGTH);
        if (token.length < OTP_LENGTH || submittingRef.current || busy) return;
        submittingRef.current = true;
        setBusy(true);
        setError('');
        const result = await verifyPhoneOtp(phone, token, verifyTypeRef.current);
        setBusy(false);
        if (!result.ok) {
            submittingRef.current = false;
            setCode('');
            setError(tr('הקוד לא התאים או שפג תוקפו. אפשר לנסות שוב.'));
            return;
        }
        onVerified?.(result);
    };

    const handleCodeChange = (value) => {
        const token = onlyDigits(value).slice(0, OTP_LENGTH);
        setCode(token);
        if (token.length === OTP_LENGTH) {
            handleVerify(token);
        }
    };

    const handlePaste = (e) => {
        const text = e.clipboardData?.getData('text') || '';
        const token = onlyDigits(text).slice(0, OTP_LENGTH);
        if (!token) return;
        e.preventDefault();
        handleCodeChange(token);
    };

    const handleChangeNumber = () => {
        submittingRef.current = false;
        setStep('phone');
        setCode('');
        setError('');
        setInfo('');
    };

    const handleResend = async () => {
        if (busy) return;
        setCode('');
        submittingRef.current = false;
        await handleSend();
    };

    return (
        <div className="space-y-4" data-testid={testId} data-otp-step={step}>
            {step === 'phone' ? (
                <form onSubmit={handleSend} className="space-y-4" data-testid={`${testId}-phone`}>
                    <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={tr('מספר הטלפון שלך')}
                        className={inputClass}
                        dir="ltr"
                        autoComplete="tel"
                        inputMode="tel"
                        data-testid={`${testId}-phone-input`}
                    />
                    {error && <p className="text-sm text-center text-red-600" role="alert">{error}</p>}
                    <button
                        type="submit"
                        disabled={busy}
                        data-testid={`${testId}-send`}
                        className="w-full h-[52px] rounded-xl bg-[#F97316] text-white font-semibold shadow-none hover:bg-[#ea580c] disabled:opacity-60"
                    >
                        {busy ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : tr('שלחו לי קוד')}
                    </button>
                </form>
            ) : (
                <div className="space-y-4" data-testid={`${testId}-code`}>
                    <input
                        ref={codeRef}
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        name="one-time-code"
                        pattern="[0-9]*"
                        maxLength={OTP_LENGTH}
                        value={code}
                        onChange={(e) => handleCodeChange(e.target.value)}
                        onPaste={handlePaste}
                        placeholder={tr('הקוד מההודעה')}
                        className={inputClass}
                        dir="ltr"
                        data-testid={`${testId}-code-input`}
                        aria-label={tr('הקוד מההודעה')}
                    />
                    {error && <p className="text-sm text-center text-red-600" role="alert">{error}</p>}
                    {info && <p className="text-sm text-center text-emerald-700">{info}</p>}
                    {busy && <div className="flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#F97316]" /></div>}
                    <div className="flex items-center justify-center gap-4 text-sm">
                        <button
                            type="button"
                            onClick={handleChangeNumber}
                            className="text-[#64748B] hover:text-[#0F172A]"
                            data-testid={`${testId}-change-number`}
                        >
                            {tr('שינוי מספר')}
                        </button>
                        <button
                            type="button"
                            onClick={handleResend}
                            disabled={busy}
                            className="text-[#64748B] hover:text-[#0F172A] disabled:opacity-60"
                            data-testid={`${testId}-resend`}
                        >
                            {tr('שלחו שוב')}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
