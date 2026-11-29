import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { loginEmployee, clockEvent } from '../../lib/employees/employeeService';
import { Loader2, User, KeyRound, ArrowRight, CheckCircle, AlertTriangle, Eye, EyeOff, Keyboard } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import VirtualKeyboard from '../../components/ui/VirtualKeyboard';
import { tr, uiDir } from '@/lib/i18n/tr';
import LanguageSwitcher from '../../components/settings/LanguageSwitcher';
import { fetchAuthProviderSettings, isGoogleProviderEnabled, signInWithGoogle } from '@/lib/employeeInvite';
import PhoneOtpForm from '@/components/auth/PhoneOtpForm';
import { isWebAuthnAvailable, registerPasskey, assertPasskey, startRegisterOptions, startAssertOptions, passkeyErrorMessage } from '@/lib/webauthnClient';
import { findEmployeeForAuthUser, linkEmployeeIdentity, resolveLoginGate } from '@/lib/resolveEmployeeSession';

const GoogleMark = () => (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
);

const LoginScreen = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const showDevFallback = searchParams.get('dev') === '1';
    const { login, currentUser } = useAuth();

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const [googleSession, setGoogleSession] = useState(null);
    const [googleUnavailable, setGoogleUnavailable] = useState(false);
    const [otpStep, setOtpStep] = useState(false);
    const [passkeyOffered, setPasskeyOffered] = useState(false);
    const [pendingEmployee, setPendingEmployee] = useState(null);
    const [booting, setBooting] = useState(true);

    const [matchedEmployees, setMatchedEmployees] = useState([]);
    const [showSelector, setShowSelector] = useState(false);

    const [showKeyboard, setShowKeyboard] = useState(false);
    const [activeField, setActiveField] = useState(null);
    const emailRef = useRef(null);
    const passwordRef = useRef(null);
    const registerOptionsRef = useRef(null);
    const assertOptionsRef = useRef(null);

    React.useEffect(() => {
        if (currentUser) {
            if (currentUser.is_super_admin) {
                navigate('/super-admin');
            } else {
                navigate('/mode-selection');
            }
        }
    }, [currentUser, navigate]);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const emailParam = params.get('email');
        if (emailParam && showDevFallback) {
            setEmail(emailParam);
        }
    }, [showDevFallback]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setBooting(true);
            const { data } = await supabase.auth.getSession();
            if (cancelled) return;
            if (data?.session?.user) setGoogleSession(data.session);
            const gate = await resolveLoginGate(supabase, data?.session);
            if (cancelled) return;
            if (gate.step === 'enter') {
                setPendingEmployee(gate.employee);
                setBooting(false);
                await finalizeLogin(gate.employee);
                return;
            }
            if (gate.step === 'otp') setOtpStep(true);
            if (gate.step === 'unlinked') {
                setError(tr('הטלפון אומת, אבל לא מצאנו עובד משויך למספר הזה.'));
            }
            setBooting(false);
        })();
        const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
            if (event === 'SIGNED_OUT') {
                setGoogleSession(null);
                setOtpStep(false);
                setPasskeyOffered(false);
                setPendingEmployee(null);
                return;
            }
            if (session?.user) setGoogleSession(session);
        });
        return () => {
            cancelled = true;
            sub?.subscription?.unsubscribe?.();
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const settings = await fetchAuthProviderSettings(supabase);
            if (cancelled) return;
            if (!isGoogleProviderEnabled(settings)) {
                setGoogleUnavailable(true);
                setError(tr('כניסה עם Google עדיין לא הופעלה במערכת הזו'));
            }
        })();
        return () => { cancelled = true; };
    }, []);

    const handleGoogle = async () => {
        setIsLoading(true);
        setError('');
        setInfo('');
        const result = await signInWithGoogle(supabase, {
            redirectTo: `${window.location.origin}/login`,
        });
        if (!result.ok) {
            setGoogleUnavailable(true);
            setError(tr('כניסה עם Google עדיין לא הופעלה במערכת הזו'));
            setIsLoading(false);
            return;
        }
        // Redirect is handled by the provider when configured.
    };

    const handleOtpVerified = async (result) => {
        setError('');
        setInfo('');
        const user = result?.user || (await supabase.auth.getUser()).data?.user;
        const found = await findEmployeeForAuthUser(supabase, user);
        if (!found.employee) {
            setError(tr('הטלפון אומת, אבל לא מצאנו עובד משויך למספר הזה.'));
            return;
        }
        setPendingEmployee(found.employee);
        linkEmployeeIdentity(supabase, user, found.employee).catch(() => {});
        setPasskeyOffered(true);
    };

    useEffect(() => {
        if (!passkeyOffered || !isWebAuthnAvailable()) return undefined;
        let cancelled = false;
        startRegisterOptions().then((start) => {
            if (!cancelled) registerOptionsRef.current = start;
        });
        return () => { cancelled = true; };
    }, [passkeyOffered]);

    useEffect(() => {
        if (passkeyOffered || otpStep || !isWebAuthnAvailable()) return undefined;
        let cancelled = false;
        startAssertOptions().then((start) => {
            if (!cancelled) assertOptionsRef.current = start;
        });
        return () => { cancelled = true; };
    }, [passkeyOffered, otpStep]);

    const handleRegisterPasskey = async () => {
        setIsLoading(true);
        setError('');
        const prefetched = registerOptionsRef.current;
        registerOptionsRef.current = null;
        const result = await registerPasskey(prefetched);
        setIsLoading(false);
        if (result.ok || result.reason === 'already_registered') {
            setInfo(result.reason === 'already_registered'
                ? passkeyErrorMessage(result, tr, 'register')
                : tr('נשמר. בפעם הבאה אפשר להיכנס עם טביעת אצבע או זיהוי פנים.'));
            if (pendingEmployee) await finalizeLogin(pendingEmployee);
            else navigate('/mode-selection');
            return;
        }
        if (['migration_not_applied', 'rpc_missing'].includes(result.reason)) {
            setInfo(passkeyErrorMessage(result, tr, 'register'));
        } else {
            setError(passkeyErrorMessage(result, tr, 'register'));
        }
        startRegisterOptions().then((start) => { registerOptionsRef.current = start; });
    };

    const handleSkipPasskey = async () => {
        if (pendingEmployee) await finalizeLogin(pendingEmployee);
        else navigate('/mode-selection');
    };

    const handlePasskeyLogin = async () => {
        setIsLoading(true);
        setError('');
        const prefetched = assertOptionsRef.current;
        assertOptionsRef.current = null;
        const result = await assertPasskey(prefetched);
        if (!result.ok) {
            setIsLoading(false);
            setError(passkeyErrorMessage(result, tr, 'assert'));
            startAssertOptions().then((start) => { assertOptionsRef.current = start; });
            return;
        }
        if (result.token_hash && result.email) {
            const { error: verifyError } = await supabase.auth.verifyOtp({
                type: 'email',
                token_hash: result.token_hash,
                email: result.email,
            });
            if (verifyError) {
                setIsLoading(false);
                setError(tr('לא הצלחנו להיכנס עם טביעת האצבע. אפשר להמשיך עם Google.'));
                return;
            }
        }
        const { data } = await supabase.auth.getSession();
        const found = await findEmployeeForAuthUser(supabase, data?.session?.user);
        setIsLoading(false);
        if (!found.employee) {
            setError(tr('הטלפון אומת, אבל לא מצאנו עובד משויך למספר הזה.'));
            return;
        }
        await finalizeLogin(found.employee);
    };

    const handleLogin = async (e) => {
        if (e) e.preventDefault();
        setIsLoading(true);
        setError('');

        const timeoutPromise = new Promise((_, reject) => {
            setTimeout(() => reject(new Error('TIMEOUT')), 60000);
        });

        try {
            const { data: employees, error: authError } = await Promise.race([
                supabase.rpc('authenticate_employee', {
                    p_email: email.trim().toLowerCase(),
                    p_password: password
                }),
                timeoutPromise
            ]);

            if (authError) {
                console.error('Authentication error:', authError);
                throw authError;
            }

            if (!employees || employees.length === 0) {
                setError(tr('אימייל או סיסמה שגויים'));
                setIsLoading(false);
                return;
            }

            if (employees.length > 1) {
                setMatchedEmployees(employees);
                setShowSelector(true);
                setIsLoading(false);
                return;
            }

            let employee = employees[0];
            if (employee.is_super_admin === undefined) {
                try {
                    const { data: fullEmployee } = await supabase
                        .from('employees')
                        .select('is_super_admin, access_level')
                        .eq('id', employee.id)
                        .single();
                    if (fullEmployee) {
                        employee = { ...employee, is_super_admin: fullEmployee.is_super_admin, access_level: fullEmployee.access_level };
                    }
                } catch (enrichErr) {
                    console.warn('Could not enrich is_super_admin:', enrichErr);
                }
            }
            await finalizeLogin(employee);
        } catch (err) {
            console.error('Login error:', err);
            if (err.message === 'TIMEOUT') {
                setError(tr('הזמן הקצוב עבר - בדוק את החיבור לאינטרנט'));
            } else if (err.message?.includes('Load failed') || err.message?.includes('fetch')) {
                setError(tr('בעיית חיבור - בדוק את הרשת'));
            } else {
                setError(tr('שגיאה בהתחברות לשירות'));
            }
            setIsLoading(false);
        }
    };

    const finalizeLogin = async (employee) => {
        try {
            setIsLoading(true);
            await login(employee);
            clockEvent(employee.id, 'clock_in').catch(() => {});
            if (employee.is_super_admin) {
                localStorage.removeItem('kiosk_mode');
                navigate('/super-admin');
            } else {
                navigate('/mode-selection');
            }
        } catch (err) {
            console.error('Finalize login error:', err);
            setError(tr('שגיאה בכניסה הסופית למערכת'));
            setIsLoading(false);
        }
    };

    const inputClass = 'w-full h-[52px] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-4 text-[15px] text-[#0F172A] placeholder:text-[#94A3B8] outline-none focus:border-[#F97316] focus:ring-2 focus:ring-[#F97316]/15 transition-all';

    return (
        <div className="min-h-screen min-h-[100dvh] bg-[#F8FAFC] font-heebo flex flex-col items-center justify-center px-4 py-8" dir={uiDir()} data-testid="login-screen">
            <div className="w-full max-w-md flex flex-col items-center">
                <div className="flex justify-center mb-5">
                    <LanguageSwitcher variant="compact" />
                </div>
                <div
                    className="bg-white rounded-[16px] w-full overflow-hidden border border-[#E2E8F0]"
                    style={{ boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px rgba(15, 23, 42, 0.06)' }}
                >
                    <div className="px-6 pt-8 pb-8 sm:px-8">
                        <div className="text-center mb-7">
                            <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#F97316] mb-2">iCaffeOS</p>
                            <h1 className="text-[22px] font-bold text-[#0F172A] leading-tight">{tr('כניסה למערכת')}</h1>
                            <p className="text-[13px] text-[#64748B] mt-2 leading-relaxed" data-testid="login-subtitle">
                                {passkeyOffered
                                    ? tr('רוצה להיכנס בפעם הבאה עם טביעת אצבע או זיהוי פנים?')
                                    : otpStep
                                        ? tr('כמעט סיימנו! נשלח לך קוד בהודעה כדי לוודא שזה באמת אתה.')
                                        : <>{tr('נכנסים עם')}{' '}<bdi>Google</bdi>{'. '}</>}
                            </p>
                        </div>

                        {booting ? (
                            <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#F97316]" /></div>
                        ) : <AnimatePresence mode="wait">
                            {showSelector ? (
                                <motion.div
                                    key="selector"
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    className="space-y-3"
                                >
                                    <h3 className="text-center font-semibold text-[#0F172A] mb-4">{tr('בחר סניף להתחברות')}</h3>
                                    {matchedEmployees.map((emp) => (
                                        <button
                                            key={emp.id}
                                            type="button"
                                            onClick={() => finalizeLogin(emp)}
                                            className="w-full p-4 rounded-xl border border-[#E2E8F0] hover:border-[#F97316] hover:bg-orange-50/40 transition-all flex items-center justify-between group"
                                        >
                                            <div className="text-right">
                                                <p className="font-bold text-[#0F172A]">{emp.business_name}</p>
                                                <p className="text-xs text-[#64748B]">{emp.role || emp.access_level}</p>
                                            </div>
                                            <ArrowRight className="text-[#CBD5E1] group-hover:text-[#F97316] transition-colors" size={18} />
                                        </button>
                                    ))}
                                    <button type="button" onClick={() => { setShowSelector(false); setIsLoading(false); }} className="w-full text-center text-xs text-[#94A3B8] mt-2 hover:text-[#0F172A]">
                                        {tr('חזרה')}
                                    </button>
                                </motion.div>
                            ) : passkeyOffered ? (
                                <motion.div key="passkey" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4" data-testid="login-passkey-offer">
                                    {info && <p className="text-sm text-center text-[#0F172A] bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2">{info}</p>}
                                    {error && <p className="text-sm text-center text-red-600">{error}</p>}
                                    <button
                                        type="button"
                                        onClick={handleRegisterPasskey}
                                        disabled={isLoading || !isWebAuthnAvailable()}
                                        data-testid="login-passkey-register"
                                        className="w-full h-[52px] rounded-xl bg-[#F97316] text-white font-semibold shadow-none hover:bg-[#ea580c] disabled:opacity-60"
                                    >
                                        {isLoading ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : tr('כן, לשמור טביעת אצבע או זיהוי פנים')}
                                    </button>
                                    <button type="button" onClick={handleSkipPasskey} className="w-full text-center text-sm text-[#64748B] hover:text-[#0F172A]" data-testid="login-passkey-skip">
                                        {tr('לא עכשיו')}
                                    </button>
                                </motion.div>
                            ) : otpStep ? (
                                <motion.div key="otp" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                                    <PhoneOtpForm testId="login-otp-form" onVerified={handleOtpVerified} />
                                </motion.div>
                            ) : (
                                <motion.div key="google" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                                    <button
                                        type="button"
                                        onClick={handleGoogle}
                                        disabled={isLoading}
                                        data-testid="google-login-button"
                                        className="w-full h-[52px] rounded-xl bg-[#F97316] text-white font-semibold shadow-none hover:bg-[#ea580c] disabled:opacity-60 flex items-center justify-center gap-3 transition-colors"
                                    >
                                        {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <><GoogleMark /><span>{tr('המשך עם')} <bdi>Google</bdi></span></>}
                                    </button>
                                    {error && (
                                        <div
                                            className="flex items-start gap-2 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2"
                                            data-testid="google-provider-unavailable"
                                            role="alert"
                                        >
                                            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                                            <span>{error}</span>
                                        </div>
                                    )}
                                    {isWebAuthnAvailable() && (
                                        <button
                                            type="button"
                                            onClick={handlePasskeyLogin}
                                            disabled={isLoading}
                                            data-testid="login-passkey-assert"
                                            className="w-full h-[52px] rounded-xl border border-[#E2E8F0] text-[#0F172A] font-semibold hover:bg-[#F8FAFC] disabled:opacity-60"
                                        >
                                            {tr('היכנס עם טביעת אצבע או זיהוי פנים')}
                                        </button>
                                    )}
                                    {googleSession?.user?.email && (
                                        <p className="text-xs text-center text-[#64748B]">{googleSession.user.email}</p>
                                    )}
                                </motion.div>
                            )}
                        </AnimatePresence>}

                        {showDevFallback && !booting && !otpStep && !passkeyOffered && !showSelector && (
                            <form onSubmit={handleLogin} className="mt-8 pt-6 border-t border-dashed border-[#E2E8F0] space-y-4" data-testid="dev-admin-fallback">
                                <p className="text-[11px] text-center text-[#94A3B8]">{tr('מצב פיתוח / מנהל מערכת — מוסתר ללא ?dev=1')}</p>
                                <div className="relative">
                                    <User className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" size={16} />
                                    <input
                                        ref={emailRef}
                                        type="email"
                                        value={email}
                                        onFocus={() => setActiveField('email')}
                                        onChange={(e) => setEmail(e.target.value)}
                                        placeholder={tr('אימייל')}
                                        className={`${inputClass} pr-10`}
                                    />
                                </div>
                                <div className="relative">
                                    <KeyRound className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" size={16} />
                                    <input
                                        ref={passwordRef}
                                        type={showPassword ? 'text' : 'password'}
                                        value={password}
                                        onFocus={() => setActiveField('password')}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder={tr('סיסמה')}
                                        className={`${inputClass} pr-10 pl-10`}
                                    />
                                    <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]">
                                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                                <button type="submit" disabled={isLoading} className="w-full h-[44px] rounded-xl border border-[#E2E8F0] text-[#0F172A] text-sm font-medium hover:bg-[#F8FAFC]">
                                    {isLoading ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : tr('כניסת פיתוח')}
                                </button>
                                <button type="button" onClick={() => setShowKeyboard(true)} className="w-full flex items-center justify-center gap-1 text-xs text-[#94A3B8]">
                                    <Keyboard size={14} />
                                    <span>{tr('פתח מקלדת')}</span>
                                </button>
                            </form>
                        )}
                    </div>
                </div>
            </div>

            {showDevFallback && (
                <VirtualKeyboard
                    isOpen={showKeyboard}
                    onClose={() => setShowKeyboard(false)}
                    activeField={activeField}
                    onInput={(char) => {
                        if (activeField === 'email') setEmail((prev) => prev + char);
                        else if (activeField === 'password') setPassword((prev) => prev + char);
                    }}
                    onBackspace={() => {
                        if (activeField === 'email') setEmail((prev) => prev.slice(0, -1));
                        else if (activeField === 'password') setPassword((prev) => prev.slice(0, -1));
                    }}
                    onEnter={() => {
                        if (activeField === 'email') {
                            setActiveField('password');
                            passwordRef.current?.focus();
                        } else {
                            setShowKeyboard(false);
                            handleLogin();
                        }
                    }}
                />
            )}
        </div>
    );
};

export default LoginScreen;
