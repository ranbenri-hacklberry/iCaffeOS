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
import { buildCrashOverlay } from './utils/crashOverlay';

const isStandaloneRanTunes = import.meta.env.VITE_STANDALONE_RANTUNES === 'true';
const isCustomerStampaApp = import.meta.env.VITE_CUSTOMER_STAMPA_APP === 'true' || import.meta.env.VITE_CUSTOMER_LOYALTY_APP === 'true';

function AppContent() {
  const { isDarkMode } = useTheme();
  const { i18n } = useTranslation();

  useEffect(() => {
    const currentLang = i18n.language || 'he';
    const isRtl = currentLang === 'he';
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

      if (typeof window !== 'undefined' && !document.getElementById('crash-overlay')) {
        document.body.appendChild(buildCrashOverlay(errorMsg, errorStack));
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
  const [isInitializing, setIsInitializing] = React.useState(true);

  React.useEffect(() => {
    async function bootApp() {
      // 1. Resolve active endpoint (local or remote)
      await initActiveEndpoint();
      // 2. Set up our global API fetch interceptor
      setupApiInterceptor();
      // 3. Complete boot
      setIsInitializing(false);
    }
    bootApp();
  }, []);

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
