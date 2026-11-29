import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Shield, CheckCircle, AlertCircle, Fingerprint, Loader2 } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { useAuth } from '@/context/AuthContext';
import { fetchApprovalChallenge } from '@/lib/managerApproval';
import { assertPasskey, isWebAuthnAvailable, startAssertOptions, passkeyErrorMessage } from '@/lib/webauthnClient';
import { supabase } from '@/lib/supabase';
import PhoneOtpForm from '@/components/auth/PhoneOtpForm';
import FaceScannerReusable from '@/components/maya/FaceScannerReusable';
import { findEmployeeForAuthUser, linkEmployeeIdentity } from '@/lib/resolveEmployeeSession';
import { isManagerEmployee } from '@/lib/appVisibility';
import { resolveSignedInManager, verifyFaceAgainstManager, approveChallengeWithSession } from '@/lib/managerStepUp';

const ManagerApprovePage = () => {
    const [params] = useSearchParams();
    const token = params.get('c') || '';
    const navigate = useNavigate();
    const { currentUser, login, isLoading: authLoading } = useAuth();
    const [challenge, setChallenge] = useState(null);
    const [error, setError] = useState('');
    const [status, setStatus] = useState('loading');
    const [busy, setBusy] = useState(false);
    const [manager, setManager] = useState(null);
    const [sessionUser, setSessionUser] = useState(null);
    const [booting, setBooting] = useState(true);
    const assertOptionsRef = useRef(null);
    const designPreview = params.get('design') === '1';
    const webauthnOk = designPreview || isWebAuthnAvailable();

    useEffect(() => {
        let cancelled = false;
        (async () => {
            if (designPreview) {
                setChallenge({
                    feature_name: tr('עריכת תפריט'),
                    purpose: 'menu_edit',
                    device_label: 'MacIntel · max.tail9a5357.ts.net',
                    status: 'pending',
                });
                setStatus('pending');
                setManager({ id: 'design-manager', name: 'רני', access_level: 'owner', role: 'owner' });
                setBooting(false);
                return;
            }
            if (authLoading) return;
            if (!token) {
                setStatus('missing');
                setBooting(false);
                return;
            }
            setBooting(true);
            const result = await fetchApprovalChallenge(token);
            if (cancelled) return;
            if (!result.ok) {
                setStatus(result.reason === 'rpc_missing' ? 'rpc_missing' : 'missing');
                setBooting(false);
                return;
            }
            setChallenge(result.challenge);
            setStatus(result.challenge.status || 'pending');

            const resolved = await resolveSignedInManager({ currentUser });
            if (cancelled) return;
            setSessionUser(resolved.sessionUser);

            const employee = resolved.canApproveWithSession ? resolved.manager : null;
            if (employee && resolved.sessionUser) {
                linkEmployeeIdentity(supabase, resolved.sessionUser, employee).catch(() => {});
                if (!employee.auth_user_id) {
                    supabase.from('employees').update({ auth_user_id: resolved.sessionUser.id }).eq('id', employee.id).then(() => {}).catch(() => {});
                }
            }
            if (!cancelled && employee) {
                setManager(employee);
                if (!currentUser) {
                    try { await login(employee); } catch { /* context optional */ }
                }
            } else if (!cancelled) {
                setManager(null);
            }
            if (!cancelled) setBooting(false);
        })();
        return () => { cancelled = true; };
    }, [token, currentUser, authLoading, designPreview]);

    const ensureLinked = async (user, employee) => {
        if (!user?.id || !employee?.id) return;
        await linkEmployeeIdentity(supabase, user, employee).catch(() => {});
        if (!employee.auth_user_id) {
            await supabase.from('employees').update({ auth_user_id: user.id }).eq('id', employee.id);
        }
    };

    useEffect(() => {
        if (!manager || status !== 'pending' || !webauthnOk || designPreview) return undefined;
        let cancelled = false;
        startAssertOptions().then((start) => {
            if (!cancelled) assertOptionsRef.current = start;
        });
        return () => { cancelled = true; };
    }, [manager, status, webauthnOk, designPreview]);

    const completeApproval = async ({ withPasskey = false } = {}) => {
        setBusy(true);
        setError('');
        try {
            if (withPasskey) {
                const prefetched = assertOptionsRef.current;
                assertOptionsRef.current = null;
                const asserted = await assertPasskey(prefetched);
                if (!asserted.ok) {
                    setError(passkeyErrorMessage(asserted, tr, 'assert'));
                    startAssertOptions().then((start) => { assertOptionsRef.current = start; });
                    return;
                }
            }
            const user = sessionUser || (await supabase.auth.getUser()).data?.user;
            if (user && manager) await ensureLinked(user, manager);
            const result = await approveChallengeWithSession(token);
            if (result.ok) {
                setStatus('approved');
                return;
            }
            if (result.reason === 'auth_required') {
                setError(tr('כדי לאשר צריך להיכנס עם המספר של המנהל. נשלח קוד בהודעה.'));
                setManager(null);
            } else if (result.reason === 'forbidden') {
                setError(tr('החשבון הזה אומת, אבל אין לו הרשאת מנהל.'));
            } else {
                setError(tr('לא ניתן לאשר את הבקשה כרגע. נסו שוב.'));
            }
        } finally {
            setBusy(false);
        }
    };

    const handleOtpVerified = async (otpResult) => {
        setError('');
        setBusy(true);
        try {
            const user = otpResult?.user || (await supabase.auth.getUser()).data?.user;
            setSessionUser(user);
            const found = await findEmployeeForAuthUser(supabase, user);
            if (!found.employee || !isManagerEmployee(found.employee)) {
                setError(tr('המספר אומת, אבל לא מצאנו הרשאת מנהל עבורו.'));
                return;
            }
            setManager(found.employee);
            await ensureLinked(user, found.employee);
            try { await login(found.employee); } catch { /* optional */ }
            const result = await approveChallengeWithSession(token);
            if (result.ok) setStatus('approved');
            else if (result.reason === 'forbidden') setError(tr('החשבון הזה אומת, אבל אין לו הרשאת מנהל.'));
            else setError(tr('הקוד התקבל, אבל האישור לא הושלם. נסו ללחוץ אשר שוב.'));
        } finally {
            setBusy(false);
        }
    };

    const handleFaceScan = async (embedding) => {
        if (designPreview) return;
        setError('');
        setBusy(true);
        try {
            const matched = await verifyFaceAgainstManager({
                embedding,
                manager,
                businessId: manager?.business_id,
            });
            if (!matched.ok) {
                const message = matched.reason === 'mismatch'
                    ? tr('הסריקה לא תואמת למנהל שמחובר בחשבון')
                    : matched.reason === 'unavailable'
                        ? tr('זיהוי הפנים לא זמין כרגע. אפשר לאשר עם טביעת אצבע, או שנשלח קוד בהודעה')
                        : tr('לא הצלחנו לזהות את הפנים. נסו שוב');
                setError(message);
                return;
            }
            await completeApproval({ withPasskey: false });
        } finally {
            setBusy(false);
        }
    };

    const initialPhone = manager?.phone || sessionUser?.phone || currentUser?.phone || '';

    return (
        <div className="min-h-screen min-h-[100dvh] bg-[#F8FAFC] flex items-center justify-center p-4 font-heebo" dir={uiDir()} data-testid="manager-approve-page">
            <div className="bg-white rounded-3xl shadow-xl p-6 max-w-md w-full border border-slate-200">
                <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 bg-orange-100 rounded-2xl flex items-center justify-center">
                        <Shield size={22} className="text-[#F97316]" />
                    </div>
                    <div>
                        <h1 className="text-xl font-black text-slate-900">{tr('אישור מנהל')}</h1>
                        <p className="text-xs text-slate-500 font-medium">{tr('אישור חד-פעמי לעמדת עבודה')}</p>
                    </div>
                </div>

                {status === 'loading' || booting ? (
                    <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-[#F97316]" /></div>
                ) : null}
                {status === 'rpc_missing' && (
                    <p className="text-sm font-bold text-amber-700">{tr('אימות מאובטח עדיין לא הופעל בשרת')}</p>
                )}
                {status === 'missing' && (
                    <p className="text-sm font-bold text-red-600">{tr('הקישור פג תוקף או שאינו תקין')}</p>
                )}

                {challenge && status === 'pending' && !booting && (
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

                        {manager ? (
                            <div className="space-y-3" data-testid="approve-one-tap">
                                <p className="text-sm text-center text-slate-600">
                                    {tr('שלום {0}, מספיק לסרוק את הפנים. אין צורך בקוד SMS.', manager.name || tr('מנהל'))}
                                </p>
                                <div data-testid="approve-face-scan">
                                    <FaceScannerReusable
                                        compact
                                        autoStart
                                        showInstructions
                                        appearance="light"
                                        onScanComplete={handleFaceScan}
                                        onError={(message) => setError(message || tr('לא הצלחנו לפתוח את המצלמה'))}
                                        onTimeout={() => setError(tr('לא הצלחנו לזהות את הפנים בזמן. אפשר לנסות שוב, לאשר עם טביעת אצבע, או שנשלח קוד בהודעה'))}
                                    />
                                </div>
                                {webauthnOk && (
                                    <button
                                        type="button"
                                        onClick={() => completeApproval({ withPasskey: true })}
                                        disabled={busy}
                                        className="w-full py-3 rounded-xl bg-[#F97316] hover:bg-[#ea580c] text-white font-bold flex items-center justify-center gap-2 disabled:opacity-40"
                                        data-testid="approve-passkey"
                                    >
                                        {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Fingerprint size={18} />}
                                        {tr('אשר עם טביעת אצבע או זיהוי פנים')}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => completeApproval({ withPasskey: false })}
                                    disabled={busy}
                                    className="w-full py-3 rounded-xl border border-slate-200 text-slate-900 font-bold disabled:opacity-40"
                                    data-testid="approve-one-tap-button"
                                >
                                    {tr('אשר')}
                                </button>
                            </div>
                        ) : (
                            <div data-testid="approve-otp-form">
                                <p className="text-sm text-center text-slate-600 mb-3">
                                    {tr('נשלח לך קוד בהודעה כדי לאשר שזה באמת אתה.')}
                                </p>
                                <PhoneOtpForm
                                    testId="approve-otp-form"
                                    initialPhone={initialPhone}
                                    onVerified={handleOtpVerified}
                                />
                            </div>
                        )}
                    </>
                )}

                {error && (
                    <div className="mt-3 p-2.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2">
                        <AlertCircle size={16} className="text-red-600 shrink-0" />
                        <p className="text-sm font-bold text-red-700">{error}</p>
                    </div>
                )}

                {status === 'approved' && (
                    <div className="text-center py-4" data-testid="approve-success">
                        <CheckCircle size={40} className="text-emerald-500 mx-auto mb-3" />
                        <p className="font-bold text-slate-900">{tr('הבקשה אושרה. אפשר לחזור לעמדה.')}</p>
                    </div>
                )}

                {challenge && status && !['loading', 'pending', 'approved', 'missing', 'rpc_missing'].includes(status) && (
                    <p className="text-sm font-bold text-slate-600">{tr('הקישור כבר נוצל או שפג תוקפו')}</p>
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
