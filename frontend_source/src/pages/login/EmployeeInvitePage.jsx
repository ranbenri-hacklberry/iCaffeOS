import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { tr, uiDir } from '@/lib/i18n/tr';
import LanguageSwitcher from '@/components/settings/LanguageSwitcher';
import { fetchAuthProviderSettings, isGoogleProviderEnabled, lookupEmployeeInvite, maskPhone, signInWithGoogle } from '@/lib/employeeInvite';
import PhoneOtpForm from '@/components/auth/PhoneOtpForm';
import { isWebAuthnAvailable, registerPasskey } from '@/lib/webauthnClient';
import { useAuth } from '@/context/AuthContext';
import { findEmployeeForAuthUser, linkEmployeeIdentity } from '@/lib/resolveEmployeeSession';

const GoogleMark = () => (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
);

const EmployeeInvitePage = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { login } = useAuth();
    const token = searchParams.get('t') || '';
    const [pendingEmployee, setPendingEmployee] = useState(null);
    const [loading, setLoading] = useState(true);
    const [invite, setInvite] = useState(null);
    const [reason, setReason] = useState('');
    const [session, setSession] = useState(null);
    const [otpVerified, setOtpVerified] = useState(false);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const found = await lookupEmployeeInvite(supabase, token);
            if (cancelled) return;
            if (found.ok) setInvite(found.invite);
            else setReason(found.reason || 'lookup_failed');
            const { data } = await supabase.auth.getSession();
            if (!cancelled && data?.session) setSession(data.session);
            setLoading(false);
        })();
        return () => { cancelled = true; };
    }, [token]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const settings = await fetchAuthProviderSettings(supabase);
            if (cancelled) return;
            if (!isGoogleProviderEnabled(settings)) {
                setError(tr('כניסה עם Google עדיין לא הופעלה במערכת הזו'));
            }
        })();
        return () => { cancelled = true; };
    }, []);

    const handleGoogle = async () => {
        setBusy(true);
        setError('');
        const result = await signInWithGoogle(supabase, {
            redirectTo: `${window.location.origin}/invite?t=${encodeURIComponent(token)}`,
        });
        if (!result.ok) {
            setError(tr('כניסה עם Google עדיין לא הופעלה במערכת הזו'));
            setBusy(false);
        }
    };

    const enterWithEmployee = async (employee) => {
        if (!employee) {
            navigate('/mode-selection');
            return;
        }
        await login(employee);
        if (employee.is_super_admin) navigate('/super-admin');
        else navigate('/mode-selection');
    };

    const handleOtpVerified = async (result) => {
        setError('');
        setInfo('');
        const user = result?.user || (await supabase.auth.getUser()).data?.user;
        const found = await findEmployeeForAuthUser(supabase, user);
        if (found.employee) {
            setPendingEmployee(found.employee);
            linkEmployeeIdentity(supabase, user, found.employee).catch(() => {});
        }
        setOtpVerified(true);
    };

    const handleRegisterPasskey = async () => {
        setBusy(true);
        setError('');
        const result = await registerPasskey();
        setBusy(false);
        if (!result.ok) {
            if (['migration_not_applied', 'rpc_missing'].includes(result.reason)) {
                setInfo(tr('מפתח הגישה יוצע אחרי שההגירה תאושר ותוחל.'));
            } else if (result.reason === 'insecure_or_unavailable') {
                setError(tr('כדי לשמור טביעת אצבע צריך חיבור מאובטח (HTTPS).'));
            } else {
                setError(tr('לא הצלחנו לשמור את טביעת האצבע כרגע.'));
            }
            return;
        }
        setInfo(tr('נשמר. בפעם הבאה אפשר להיכנס עם טביעת אצבע או זיהוי פנים.'));
        await enterWithEmployee(pendingEmployee);
    };

    const reasonText = {
        missing_token: tr('חסר קישור הזמנה תקין'),
        migration_not_applied: tr('ההזמנה עדיין לא זמינה במסד — ההגירה לא הוחלה.'),
        not_found: tr('ההזמנה לא נמצאה'),
        expired: tr('פג תוקף ההזמנה'),
        not_pending: tr('ההזמנה כבר נוצלה או בוטלה'),
    }[reason];

    return (
        <div className="min-h-screen min-h-[100dvh] bg-[#F8FAFC] font-heebo flex flex-col items-center justify-center px-4 py-8" dir={uiDir()} data-testid="employee-invite-page">
            <div className="w-full max-w-md flex flex-col items-center">
                <div className="flex justify-center mb-5">
                    <LanguageSwitcher variant="compact" />
                </div>
                <div
                    className="bg-white rounded-[16px] w-full overflow-hidden border border-[#E2E8F0] px-6 pt-8 pb-8 sm:px-8"
                    style={{ boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px rgba(15, 23, 42, 0.06)' }}
                >
                    <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#F97316] text-center mb-2">iCaffeOS</p>
                    <h1 className="text-[22px] font-bold text-[#0F172A] text-center leading-tight">{tr('כניסה למערכת')}</h1>
                    {invite && (
                        <div className="text-[13px] text-[#64748B] text-center mt-2 leading-relaxed" data-testid="invite-details">
                            <p>{tr('שלום {0}', invite.employee_name)}</p>
                            <p className="mt-1">
                                {invite.masked_phone || maskPhone(invite.phone_e164)}
                                {invite.business_name ? ` · ${invite.business_name}` : ''}
                            </p>
                        </div>
                    )}

                    {loading ? (
                        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#F97316]" /></div>
                    ) : (
                        <div className="mt-6 space-y-4">
                            {reasonText && (
                                <div className="flex items-start gap-2 text-sm text-[#0F172A] bg-[#FFF7ED] border border-[#FED7AA] rounded-xl px-3 py-2">
                                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#F97316]" />
                                    <span>{reasonText}</span>
                                </div>
                            )}
                            {error && <p className="text-sm text-center text-red-600" data-testid="google-provider-unavailable" role="alert">{error}</p>}
                            {info && <p className="text-sm text-center text-emerald-700">{info}</p>}

                            {!session && (
                                <button
                                    type="button"
                                    onClick={handleGoogle}
                                    disabled={busy || !token}
                                    data-testid="invite-google-button"
                                    className="w-full h-[52px] rounded-xl bg-[#F97316] text-white font-semibold shadow-none hover:bg-[#ea580c] disabled:opacity-60 flex items-center justify-center gap-3"
                                >
                                    {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <><GoogleMark /><span>{tr('המשך עם')} <bdi>Google</bdi></span></>}
                                </button>
                            )}

                            {session && !otpVerified && invite && (
                                <div className="space-y-3">
                                    <p className="text-sm text-center text-[#64748B]">
                                        {tr('כמעט סיימנו! נשלח לך קוד בהודעה כדי לוודא שזה באמת אתה.')}
                                    </p>
                                    <PhoneOtpForm testId="invite-otp-form" onVerified={handleOtpVerified} />
                                </div>
                            )}

                            {otpVerified && (
                                <div className="space-y-3" data-testid="invite-passkey-offer">
                                    <p className="text-sm text-center text-[#64748B]">
                                        {tr('רוצה להיכנס בפעם הבאה עם טביעת אצבע או זיהוי פנים?')}
                                    </p>
                                    {info && <p className="text-sm text-center text-emerald-700">{info}</p>}
                                    <button
                                        type="button"
                                        onClick={handleRegisterPasskey}
                                        disabled={busy || !isWebAuthnAvailable()}
                                        data-testid="invite-passkey-register"
                                        className="w-full h-[52px] rounded-xl bg-[#F97316] text-white font-semibold shadow-none hover:bg-[#ea580c] disabled:opacity-60"
                                    >
                                        {busy ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : tr('כן, לשמור טביעת אצבע או זיהוי פנים')}
                                    </button>
                                    <button type="button" onClick={() => enterWithEmployee(pendingEmployee)} className="block w-full text-center text-sm text-[#64748B] hover:text-[#0F172A]">{tr('לא עכשיו')}</button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default EmployeeInvitePage;
