/**
 * Login Gateway - Smart Login Router
 * מנתב בין MayaGateway (רשת מקומית) ל-LoginScreen (גישה מרחוק)
 */

import React, { useEffect } from 'react';
import { isLocalNetworkAccess } from '@/utils/networkDetection';
import MayaGateway from '@/components/maya/MayaGatewayComplete';
import LoginScreen from '@/pages/login/LoginScreen';
import { useAuth } from '@/context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { tr, uiDir } from '@/lib/i18n/tr';
import { supabase } from '@/lib/supabase';
import { fetchBusinessLoginMethod, resolveBusinessIdFromLocalUser } from '@/lib/loginMethod';

export const LoginGateway: React.FC = () => {
  const { currentUser, deviceMode } = useAuth();
  const navigate = useNavigate();

  // If already logged in (e.g. via Machine ID auto-login), bypass login gateway
  useEffect(() => {
    if (currentUser) {
      console.log('🚀 [LoginGateway] User already authenticated, redirecting...', currentUser.name);
      // 👑 Super Admin always goes to portal - never to POS
      const isSuperAdmin = currentUser.is_super_admin || currentUser.isSuperAdmin || currentUser.role === 'super_admin';
      if (isSuperAdmin && !currentUser.is_impersonating) {
        navigate('/super-admin');
      } else if (deviceMode === 'music') {
        navigate('/music');
      } else if (deviceMode === 'kds') {
        navigate('/kds');
      } else {
        navigate('/');
      }
    }
  }, [currentUser, deviceMode, navigate]);

  const isLocalNetwork = isLocalNetworkAccess();
  // אם אנחנו ב-Electron, אנחנו תמיד רוצים כניסת PIN כברירת מחדל
  const isElectronApp = window.navigator.userAgent.toLowerCase().includes('electron') ||
    window.location.protocol === 'file:';

  const [useRemoteLogin, setUseRemoteLogin] = React.useState(false);
  const [loginMethod, setLoginMethod] = React.useState('qr');

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const method = await fetchBusinessLoginMethod(supabase, resolveBusinessIdFromLocalUser());
      if (!cancelled) setLoginMethod(method);
    })();
    return () => { cancelled = true; };
  }, []);

  console.log('🔐 LoginGateway:', { isLocalNetwork, isElectronApp, useRemoteLogin, loginMethod });

  if ((isLocalNetwork || isElectronApp) && !useRemoteLogin) {
    // רשת מקומית → כניסה עם PIN (בלבד)
    return (
      <div className="min-h-screen bg-[#F8FAFC] relative" dir={uiDir()}>
        <MayaGateway forceOpen={true} hideClose={true} />
      </div>
    );
  } else {
    // גישה מרחוק או מעבר יזום → לוגין רגיל
    return (
      <div className="relative">
        <LoginScreen />
        {isLocalNetwork && (
          <button
            onClick={() => setUseRemoteLogin(false)}
            className="fixed bottom-4 right-4 text-slate-500 hover:text-slate-900 text-[10px] transition-colors z-[10000]"
          >
            {loginMethod === 'qr' ? tr("חזור לכניסת QR") : tr("חזור לכניסת PIN")}
          </button>
        )}
      </div>
    );
  }
};

export default LoginGateway;
