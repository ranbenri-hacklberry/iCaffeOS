import React, { useEffect } from 'react';
import { App as CapApp } from '@capacitor/app';
import { AuthProvider } from './context/AuthContext';
import { initActiveEndpoint } from './services/networkResolver';
import { setupApiInterceptor } from './utils/apiInterceptor';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { MusicProvider } from './context/MusicContext';
import AppRoutes from './Routes';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/auth/Login';
import MusicPage from './pages/music';
import YouTubePage from './pages/youtube';
import StampaPortal from './pages/stampa/StampaPortal';
import { useTranslation } from 'react-i18next';
import './i18n';
import { isHomePreviewMode } from './lib/homePreviewMode';

const isStandaloneRanTunes = import.meta.env.VITE_STANDALONE_RANTUNES === 'true';
const isCustomerStampaApp = import.meta.env.VITE_CUSTOMER_STAMPA_APP === 'true' || import.meta.env.VITE_CUSTOMER_LOYALTY_APP === 'true';

function AppContent() {
  const { isDarkMode } = useTheme();
  const { i18n } = useTranslation();

  useEffect(() => {
    const currentLang = i18n.language || 'he';
    const isRtl = currentLang === 'he' || currentLang === 'ar';
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = currentLang;
  }, [i18n.language]);

  useEffect(() => {
    const handleError = (e) => {
      console.error('🔥 GLOBAL_CRASH:', e);
      const errorMsg = e.message || (e.reason && e.reason.message) || 'Unknown Crash';
      const errorStack = (e.error && e.error.stack) || (e.reason && e.reason.stack) || '';

      if (errorMsg.toLowerCase().includes('resizeobserver')) {
        return;
      }

      if (typeof window !== 'undefined') {
        const overlay = document.createElement('div');
        overlay.id = 'crash-overlay';
        overlay.style.cssText =
          'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(15,23,42,0.95);color:white;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:10000;font-family:Inter,sans-serif;text-align:center;direction:ltr;backdrop-filter:blur(10px);';
        overlay.innerHTML = `
          <div style="background:#1e293b;padding:30px;border-radius:24px;border:1px solid #334155;box-shadow:0 25px 50px -12px rgba(0,0,0,0.5);max-width:90%;max-height:90%;overflow-y:auto;text-align:left;">
            <h3 style="font-size:20px;font-weight:900;margin-bottom:12px;color:#ef4444;text-align:center;">⚠️ Application Error</h3>
            <p style="color:#f1f5f9;margin-bottom:12px;font-weight:bold;font-size:14px;word-break:break-all;">${errorMsg}</p>
            ${errorStack ? `<pre style="background:#0f172a;color:#cbd5e1;padding:12px;border-radius:8px;font-size:10px;overflow-x:auto;max-height:300px;margin-bottom:16px;white-space:pre-wrap;word-break:break-all;">${errorStack}</pre>` : ''}
            <div style="text-align:center;">
              <button onclick="window.location.reload()" style="background:#f97316;color:white;border:none;padding:12px 32px;border-radius:12px;font-weight:bold;cursor:pointer;transition:transform 0.2s;">Reload System</button>
            </div>
          </div>
        `;
        if (!document.getElementById('crash-overlay')) {
          document.body.appendChild(overlay);
        }
      }
    };

    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleError);

    // Capacitor back button handler
    const isCapacitor = window.location.hostname === 'localhost' && /android|iphone|ipad/i.test(navigator.userAgent);
    let backButtonListener;
    if (isCapacitor) {
      CapApp.addListener('backButton', ({ canGoBack }) => {
        if (canGoBack) {
          window.history.back();
        } else {
          CapApp.exitApp();
        }
      }).then(listener => {
        backButtonListener = listener;
      });
    }

    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleError);
      if (backButtonListener) {
        backButtonListener.remove();
      }
    };
  }, []);

  return (
    <div className={`${isDarkMode ? 'dark' : ''} font-inter`} dir="ltr">
      {isCustomerStampaApp ? (
        <StampaPortal />
      ) : isStandaloneRanTunes ? (
        <HashRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={
              <ProtectedRoute>
                <MusicPage />
              </ProtectedRoute>
            } />
            <Route path="/youtube" element={
              <ProtectedRoute>
                <YouTubePage />
              </ProtectedRoute>
            } />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </HashRouter>
      ) : (
        <AppRoutes />
      )}
    </div>
  );
}

function App() {
  const skipBoot = typeof window !== 'undefined' && isHomePreviewMode();
  const [isInitializing, setIsInitializing] = React.useState(!skipBoot);

  React.useEffect(() => {
    if (skipBoot) return undefined;
    async function bootApp() {
      // 1. Resolve active endpoint (local or remote)
      await initActiveEndpoint();
      // 2. Set up our global API fetch interceptor
      setupApiInterceptor();
      // 3. Complete boot
      setIsInitializing(false);
    }
    bootApp();
  }, [skipBoot]);

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center font-inter" dir="rtl">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-cyan-400/30 border-t-cyan-400 rounded-full animate-spin mx-auto mb-6"></div>
          <h3 className="text-lg font-bold text-white mb-2">מתחבר לשרת iCaffeOS...</h3>
          <p className="text-xs text-white/50">מזהה רשת ומאמת הגדרות חיבור</p>
        </div>
      </div>
    );
  }

  return (
    <AuthProvider>
      <ThemeProvider>
        <MusicProvider>
          <AppContent />
        </MusicProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}

export default App;
