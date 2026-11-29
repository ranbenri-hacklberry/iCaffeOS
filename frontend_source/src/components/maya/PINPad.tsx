// @ts-nocheck
/**
 * PINPad Component - Fallback Authentication
 *
 * Glassmorphism 3x4 numeric grid for PIN entry
 * Anti-Gravity design with cyan glows and weightless animations
 *
 * Usage:
 * <PINPad
 *   onSuccess={(employee, similarity) => {...}}
 *   onError={(error) => {...}}
 *   onSwitchToFace={() => {...}}
 * />
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Lock,
  Delete,
  CheckCircle,
  AlertCircle,
  Camera,
  Loader2,
  Key
} from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import { verifyEmployeePinSecure, pinFailureMessage } from '@/lib/pinAuth';
import {
  createApprovalChallenge,
  pollApprovalStatus,
  consumeApprovalChallenge,
  qrImageUrl,
} from '@/lib/managerApproval';
import { fetchBusinessLoginMethod, resolveBusinessIdFromLocalUser } from '@/lib/loginMethod';

interface PINPadProps {
  onSuccess: (employee: any, similarity: number) => void;
  onError?: (error: string) => void;
  onSwitchToFace?: () => void;
}

export const PINPad: React.FC<PINPadProps> = ({
  onSuccess,
  onError,
  onSwitchToFace
}) => {
  const [pin, setPin] = useState<string>('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string>('');
  const [attempts, setAttempts] = useState<number>(0);
  const [challenge, setChallenge] = useState<{ token: string; url: string } | null>(null);
  const [qrStatus, setQrStatus] = useState<string>('idle');
  const [loginMethod, setLoginMethod] = useState<string | null>(null);

  const MAX_ATTEMPTS = 5;
  const PIN_LENGTH = 4;

  // Handle key press
  const handleNumberPress = (num: number) => {
    if (pin.length < PIN_LENGTH) {
      setPin(prev => prev + num);
      setError('');
    }
  };

  // Handle backspace
  const handleBackspace = () => {
    setPin(prev => prev.slice(0, -1));
    setError('');
  };

  // Handle submit
  const handleSubmit = async (submittedPin?: string) => {
    const targetPin = submittedPin || pin;
    if (targetPin.length !== PIN_LENGTH) {
      setError(tr("יש להזין 4 ספרות"));
      return;
    }

    setIsVerifying(true);
    setError('');

    try {
      const bid = localStorage.getItem('business_id') || localStorage.getItem('businessId') || '22222222-2222-2222-2222-222222222222';
      const result = await verifyEmployeePinSecure(targetPin);

      if (result.ok && result.employee) {
        const employee = result.employee;
        const isSuper = employee.is_super_admin === true || employee.access_level === 'super-admin';

        if (employee.business_id && employee.business_id !== bid) {
          localStorage.setItem('business_id', employee.business_id);
          localStorage.setItem('businessId', employee.business_id);
        }

        if (isSuper) {
          localStorage.setItem('is_super_admin', 'true');
        } else {
          localStorage.removeItem('is_super_admin');
        }

        const enrichedEmployee = {
          id: employee.id,
          name: employee.name,
          accessLevel: employee.access_level,
          access_level: employee.access_level,
          isSuperAdmin: isSuper,
          is_super_admin: isSuper,
          businessId: employee.business_id,
          business_id: employee.business_id,
          elevation_token: result.elevationToken,
          elevation_expires_at: result.elevationExpiresAt,
        };

        onSuccess(enrichedEmployee, 1.0);
        return;
      }

      const newAttempts = attempts + 1;
      setAttempts(newAttempts);

      if (result.reason === 'locked' || newAttempts >= MAX_ATTEMPTS) {
        setAttempts(MAX_ATTEMPTS);
        setError(pinFailureMessage(result.reason === 'locked' ? result : { ...result, reason: 'locked' }, tr));
        onError?.('Too many failed attempts');
      } else {
        setError(pinFailureMessage(result, tr) || tr("PIN שגוי לביז {0}. נותרו {1} ניסיונות", bid.slice(0, 4), MAX_ATTEMPTS - newAttempts));
      }

      setPin('');
    } catch (err) {
      console.error('PIN verification failed');
      setError(tr("שגיאת תקשורת. נסה שוב."));
      onError?.('Network error');
    } finally {
      setIsVerifying(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { supabase } = await import('@/lib/supabase');
      const method = await fetchBusinessLoginMethod(supabase, resolveBusinessIdFromLocalUser());
      if (!cancelled) setLoginMethod(method);
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (loginMethod !== 'qr') return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const start = async () => {
      setQrStatus('loading');
      const created = await createApprovalChallenge({ purpose: 'login', featureName: tr('כניסה למערכת') });
      if (cancelled) return;
      if (!created.ok) {
        setQrStatus(created.reason === 'rpc_missing' ? 'rpc_missing' : 'error');
        return;
      }
      setChallenge({ token: created.token, url: created.url });
      setQrStatus('pending');

      const tick = async () => {
        const status = await pollApprovalStatus(created.token);
        if (cancelled) return;
        if (!status.ok) return;
        if (status.status === 'expired') {
          setQrStatus('expired');
          if (timer) clearInterval(timer);
          return;
        }
        if (status.status === 'approved') {
          if (timer) clearInterval(timer);
          const consumed = await consumeApprovalChallenge(created.token);
          if (cancelled) return;
          if (consumed.ok && consumed.employee) {
            setQrStatus('approved');
            onSuccess({
              ...consumed.employee,
              accessLevel: consumed.employee.access_level,
              isSuperAdmin: false,
              is_super_admin: false,
              businessId: consumed.employee.business_id,
              elevation_token: consumed.elevationToken,
              elevation_expires_at: consumed.elevationExpiresAt,
            }, 1.0);
          }
        }
      };
      timer = setInterval(tick, 1500);
      tick();
    };

    start();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [onSuccess, loginMethod]);

  // Auto-submit when 4 digits entered
  useEffect(() => {
    if (pin.length === PIN_LENGTH && !isVerifying) {
      handleSubmit(pin);
    }
  }, [pin]);

  // Handle physical keyboard input
  useEffect(() => {
    const handlePhysicalKeyDown = (e: KeyboardEvent) => {
      if (isVerifying || attempts >= MAX_ATTEMPTS) return;

      // Numbers 0-9
      if (/^[0-9]$/.test(e.key)) {
        handleNumberPress(parseInt(e.key));
      }
      // Backspace
      else if (e.key === 'Backspace') {
        handleBackspace();
      }
      // Enter
      else if (e.key === 'Enter' && pin.length === PIN_LENGTH) {
        handleSubmit();
      }
    };

    window.addEventListener('keydown', handlePhysicalKeyDown);
    return () => window.removeEventListener('keydown', handlePhysicalKeyDown);
  }, [pin, isVerifying, attempts]);

  // Number pad layout
  const numbers = [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
    ['backspace', 0, 'submit']
  ];

  const buttonVariants = {
    rest: { scale: 1 },
    hover: { scale: 1.05 },
    tap: { scale: 0.95 }
  };

  const glowVariants = {
    rest: { boxShadow: '0 0 0px rgba(249, 115, 22, 0)' },
    tap: { boxShadow: '0 0 20px rgba(249, 115, 22, 0.35)' }
  };

  return (
    <div className="flex flex-col items-center justify-center w-full max-w-sm mx-auto">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-center mb-4"
      >
        <div className="inline-flex items-center justify-center w-12 h-12 bg-orange-50 border border-orange-200 rounded-2xl mb-2">
          <Lock className="w-6 h-6 text-orange-500" />
        </div>
        <h3 className="text-xl font-bold text-slate-900 mb-1">{loginMethod === 'qr' ? tr("אשרו במכשיר המנהל") : tr("הזן PIN")}</h3>
        <p className="text-slate-500 text-xs">
          {loginMethod === 'qr' ? tr("סירקו את הקוד באפליקציה במכשיר שבו אתם מחוברים כמנהל") : (isVerifying ? tr("מאמת...") : tr("הזן 4 ספרות"))}
        </p>
      </motion.div>


      {loginMethod !== 'pin' && (
      <div className="w-full mb-4 p-3 bg-slate-50 rounded-xl border border-slate-200 text-center" data-testid="login-qr-panel">
        <p className="text-sm font-bold text-slate-800 mb-1">{tr("אשרו במכשיר המנהל")}</p>
        <p className="text-xs text-slate-500 mb-2">{tr("סירקו את הקוד באפליקציה במכשיר שבו אתם מחוברים כמנהל")}</p>
        {challenge?.url && qrStatus === 'pending' && (
          <img src={qrImageUrl(challenge.url)} alt={tr("קוד אישור מנהל")} className="w-[160px] h-[160px] mx-auto bg-white rounded-xl" />
        )}
        {qrStatus === 'pending' && (
          <p className="text-xs font-medium text-slate-500 mt-2">{tr("ממתין לאישור מנהל...")}</p>
        )}
        {qrStatus === 'rpc_missing' && (
          <p className="text-xs font-bold text-amber-700">{tr("אימות מאובטח עדיין לא הופעל בשרת")}</p>
        )}
        {qrStatus === 'expired' && (
          <p className="text-xs font-bold text-slate-600">{tr("הקוד פג. רעננו את המסך")}</p>
        )}
      </div>
      )}

      {/* PIN Display */}
      {loginMethod === 'pin' && (<>
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="flex items-center justify-center gap-2 mb-6"
      >
        {[...Array(PIN_LENGTH)].map((_, index) => (
          <motion.div
            key={index}
            initial={{ opacity: 0, scale: 0 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: index * 0.05 }}
            className={`
                w-12 h-12 rounded-xl
                ${pin.length > index
                ? 'bg-orange-500 shadow-sm'
                : 'bg-slate-50 border border-slate-200'
              }
                flex items-center justify-center
                transition-all duration-300
              `}
          >
            {pin.length > index && (
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                className="w-2.5 h-2.5 bg-white rounded-full"
              />
            )}
          </motion.div>
        ))}
      </motion.div>

      {/* Error Message - fixed height container */}
      <div className="h-8 mb-2 w-full flex justify-center">
        <AnimatePresence mode="wait">
          {error && (
            <motion.div
              key="error-msg"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="flex items-center gap-1.5 bg-red-50 border border-red-200 text-red-600 px-3 py-1 rounded-lg"
            >
              <AlertCircle size={14} />
              <span className="text-xs font-medium">{tr(error)}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Number Pad */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        dir="ltr"
        className="grid grid-cols-3 gap-2 w-full mb-4"
      >
        {numbers.map((row, rowIndex) =>
          row.map((item, colIndex) => {
            const key = `${rowIndex}-${colIndex}`;

            // Backspace button
            if (item === 'backspace') {
              return (
                <motion.button
                  key={key}
                  variants={buttonVariants}
                  initial="rest"
                  whileHover="hover"
                  whileTap="tap"
                  onClick={handleBackspace}
                  disabled={pin.length === 0 || isVerifying}
                  className="
                      h-16 rounded-2xl
                      bg-slate-50 border border-slate-200
                      hover:bg-slate-100 hover:border-slate-300
                      disabled:opacity-30 disabled:cursor-not-allowed
                      flex items-center justify-center
                      transition-all duration-200
                    "
                >
                  <Delete className="w-6 h-6 text-slate-400" />
                </motion.button>
              );
            }

            // Submit button
            if (item === 'submit') {
              return (
                <motion.button
                  key={key}
                  variants={{ ...buttonVariants, ...glowVariants }}
                  initial="rest"
                  whileHover="hover"
                  whileTap="tap"
                  onClick={handleSubmit}
                  disabled={pin.length !== PIN_LENGTH || isVerifying}
                  className="
                      h-16 rounded-2xl
                      bg-slate-900
                      border border-slate-900
                      hover:bg-black
                      disabled:opacity-30 disabled:cursor-not-allowed
                      flex items-center justify-center
                      transition-all duration-200
                      shadow-sm
                    "
                >
                  {isVerifying ? (
                    <Loader2 className="w-6 h-6 text-white animate-spin" />
                  ) : (
                    <CheckCircle className="w-6 h-6 text-white" />
                  )}
                </motion.button>
              );
            }

            // Number button
            return (
              <motion.button
                key={key}
                variants={{ ...buttonVariants, ...glowVariants }}
                initial="rest"
                whileHover="hover"
                whileTap="tap"
                onClick={() => handleNumberPress(item as number)}
                disabled={pin.length >= PIN_LENGTH || isVerifying}
                className="
                    h-16 rounded-2xl
                    bg-white border border-slate-200
                    hover:bg-orange-50 hover:border-orange-200
                    disabled:opacity-30 disabled:cursor-not-allowed
                    flex items-center justify-center
                    transition-all duration-200
                    group
                  "
              >
                <span className="text-2xl font-bold text-slate-900 group-hover:text-orange-600 transition-colors">
                  {tr(item)}
                </span>
              </motion.button>
            );
          })
        )}
      </motion.div>

      {/* Switch to Face Recognition */}
      </>)}

      {onSwitchToFace && (
        <motion.button
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3 }}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={onSwitchToFace}
          className="
              flex items-center gap-2
              text-slate-500 hover:text-slate-900
              text-sm font-medium
              transition-colors duration-200
            "
        >
          <Camera size={16} />
          {tr("חזור לזיהוי פנים")}
        </motion.button>
      )}

      {/* Locked State Overlay */}
      <AnimatePresence>
        {attempts >= MAX_ATTEMPTS && (
          <motion.div
            key="lock-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-white/95 backdrop-blur-sm flex items-center justify-center rounded-3xl z-50"
          >
            <div className="text-center">
              <Key className="w-16 h-16 text-red-400 mx-auto mb-4" />
              <h3 className="text-xl font-bold text-slate-900 mb-2">{tr("מערכת נעולה")}</h3>
              <p className="text-slate-500 text-sm">{tr("נסה שוב בעוד 5 דקות")}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default PINPad;
