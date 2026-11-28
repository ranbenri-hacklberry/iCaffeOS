/**
 * Home launcher (direction 1, light refined): large POS / KDS / iMusic tiles,
 * management actions below, muted pastels, blurred business photos.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDashboardLiveData } from '../../hooks/useDashboardLiveData';
import { motion, AnimatePresence } from 'framer-motion';
import {
    ChefHat, Package, BarChart3, Palette,
    Lock, ShieldAlert, Settings, LogOut, UserCircle,
    Clock, MonitorPlay, Smartphone, Layout, Music, Database, QrCode, Hotel, Building
} from 'lucide-react';
import PinCodeModal from '../../components/PinCodeModal';
import SmsBalanceWidget from '../../components/SmsBalanceWidget';
import HomeStationTile, { HomeActionCard } from '../../components/HomeStationTile';
import { useVenueAtmosphereImages } from '../../hooks/useVenueAtmosphereImages';
import { useTranslation } from 'react-i18next';


const HOME_COPY = {
    he: {
        hello: 'שלום',
        posSub: 'הזמנות ותשלום',
        connected: 'מחובר',
        kdsSub: 'מסך מטבח',
        preparing: 'בהכנה',
        loading: 'טוען...',
        musicSub: 'ניהול אווירה ופלייליסטים',
        playing: 'מתנגן',
        activeCount: 'פעילות',
        tasks: 'הכנות/משימות',
        opening: 'פתיחה',
        preps: 'הכנות',
        closing: 'סגירה',
        inventory: 'ניהול מלאי',
        stockOk: 'מלאי תקין',
        stockLow: 'מתחת למינימום',
        advanced: 'מידע מתקדם',
        reports: 'דוחות וסטטיסטיקות',
        menu: 'עריכת תפריט',
        menuSub: 'פריטים וקטגוריות',
        cockpit: 'הקוקפיט',
        cockpitSub: 'ניהול מלא מהנייד',
        profile: 'הגדרות פרופיל',
        qr: 'QR Code הגדרות רשת',
        hotelStaff: 'לוח בקרה למלון',
        hotelAdmin: 'ניהול מלון (מנהלים)',
        settings: 'הגדרות מערכת',
        logout: 'התנתק',
        dbSync: 'סנכרון מסד נתונים',
        superAdmin: 'Super Admin',
        sms: 'יתרת הודעות',
        qrTitle: 'QR קוד הגדרות מכשיר',
        qrHelp: 'סרוק את ה-QR קוד באמצעות אפליקציית הטאבלט/טלפון כדי להגדיר חיבור רשת אוטומטי לעסק.',
        close: 'סגור',
        sudo: 'מצב מנהל זמני',
        kitchenLine: (active, ready) => `${active} בהכנה`,
        activeLine: (n) => `${n} פעילות`,
        lowStock: (n) => `${n} מתחת למינימום`,
        openCount: (n) => `${n}`,
    },
    en: {
        hello: 'Hello',
        posSub: 'Orders and payment',
        connected: 'Connected',
        kdsSub: 'Kitchen display',
        preparing: 'in prep',
        loading: 'Loading...',
        musicSub: 'Ambience and playlists',
        playing: 'Playing',
        activeCount: 'active',
        tasks: 'Prep / tasks',
        opening: 'opening',
        preps: 'prep',
        closing: 'closing',
        inventory: 'Inventory',
        stockOk: 'Stock is good',
        stockLow: 'below minimum',
        advanced: 'Advanced info',
        reports: 'Reports and stats',
        menu: 'Menu editor',
        menuSub: 'Items and categories',
        cockpit: 'Cockpit',
        cockpitSub: 'Full management on mobile',
        profile: 'Profile settings',
        qr: 'Network QR settings',
        hotelStaff: 'Hotel staff board',
        hotelAdmin: 'Hotel management',
        settings: 'System settings',
        logout: 'Sign out',
        dbSync: 'Database sync',
        superAdmin: 'Super Admin',
        sms: 'SMS balance',
        qrTitle: 'Device setup QR code',
        qrHelp: 'Scan this QR code with the tablet or phone app to set up an automatic network connection for the business.',
        close: 'Close',
        sudo: 'Temporary manager mode',
        kitchenLine: (active, ready) => `${active} in prep`,
        activeLine: (n) => `${n} active`,
        lowStock: (n) => `${n} below minimum`,
        openCount: (n) => `${n}`,
    },
    ar: {
        hello: 'مرحبا',
        posSub: 'الطلبات والدفع',
        connected: 'متصل',
        kdsSub: 'شاشة المطبخ',
        preparing: 'قيد التحضير',
        loading: 'جارٍ التحميل...',
        musicSub: 'الأجواء وقوائم التشغيل',
        playing: 'قيد التشغيل',
        activeCount: 'نشطة',
        tasks: 'التحضيرات والمهام',
        opening: 'افتتاح',
        preps: 'تحضيرات',
        closing: 'إغلاق',
        inventory: 'إدارة المخزون',
        stockOk: 'المخزون سليم',
        stockLow: 'تحت الحد الأدنى',
        advanced: 'معلومات متقدمة',
        reports: 'تقارير وإحصاءات',
        menu: 'تعديل القائمة',
        menuSub: 'أصناف وفئات',
        cockpit: 'لوحة القيادة',
        cockpitSub: 'إدارة كاملة من الجوال',
        profile: 'إعدادات الملف',
        qr: 'إعدادات شبكة QR',
        hotelStaff: 'لوحة الفندق',
        hotelAdmin: 'إدارة الفندق',
        settings: 'إعدادات النظام',
        logout: 'تسجيل الخروج',
        dbSync: 'مزامنة قاعدة البيانات',
        superAdmin: 'Super Admin',
        sms: 'رصيد الرسائل',
        qrTitle: 'رمز QR لإعدادات الجهاز',
        qrHelp: 'امسح رمز QR بتطبيق الجهاز اللوحي أو الهاتف لإعداد اتصال الشبكة تلقائياً للنشاط.',
        close: 'إغلاق',
        sudo: 'وضع مدير مؤقت',
        kitchenLine: (active, ready) => `${active} قيد التحضير`,
        activeLine: (n) => `${n} نشطة`,
        lowStock: (n) => `${n} تحت الحد الأدنى`,
        openCount: (n) => `${n}`,
    },
};

const HierarchicalDashboard = () => {
    const navigate = useNavigate();
    const { currentUser, setMode, logout } = useAuth();
    const liveData = useDashboardLiveData(currentUser?.business_id);
    const photos = useVenueAtmosphereImages(currentUser?.business_id);
    const { i18n } = useTranslation();
    const lang = ((i18n?.language || localStorage.getItem('i18nextLng') || 'he').split('-')[0] || 'he').toLowerCase();
    const loc = ['he', 'en', 'ar'].includes(lang) ? lang : 'he';
    const dir = loc === 'en' ? 'ltr' : 'rtl';
    const t = HOME_COPY[loc];
    const photoAt = (i) => (photos.length ? photos[i % photos.length] : null);


    const [pinModal, setPinModal] = useState({ isOpen: false, targetRoute: null, featureName: '' });
    const [sudoAccess, setSudoAccess] = useState(null); // Temporary admin access
    const [isMobile, setIsMobile] = useState(false);
    const [showQrModal, setShowQrModal] = useState(false);
    const [qrPayload, setQrPayload] = useState('');

    // Detect mobile screen
    useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth < 768);
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, []);

    // User permissions
    const isAdmin = currentUser?.access_level === 'admin' || currentUser?.role === 'admin';
    const isSuperAdmin = currentUser?.is_super_admin || currentUser?.role === 'super_admin' || currentUser?.user_metadata?.is_super_admin || localStorage.getItem('is_super_admin') === 'true';

    // App visibility helpers
    const isAppVisible = (appId) => {
        // Super admins see everything
        if (isSuperAdmin) return true;
        // If no preferences saved, show all
        if (!currentUser?.visible_apps || !Array.isArray(currentUser.visible_apps)) return true;
        return currentUser.visible_apps.includes(appId);
    };

    const showQrCode = async () => {
        try {
            // Fetch the fully resolved QR payload dynamically from the backend server!
            const response = await fetch('/api/system/qr-payload');
            const data = await response.json();
            
            if (data && data.tenant_id && data.local_url && data.remote_url) {
                setQrPayload(JSON.stringify(data));
                setShowQrModal(true);
                return;
            }
        } catch (err) {
            console.error('Failed to fetch dynamic QR payload from server:', err);
        }

        // Fallback in case of server failure
        const tenant_id = localStorage.getItem('business_id') || '11111111-1111-1111-1111-111111111111';
        const savedIp = localStorage.getItem('kds_server_ip') || '192.168.1.10';
        const configPayload = {
            tenant_id,
            local_url: `http://${savedIp}:4028`,
            remote_url: 'https://icaffeos.tail9a5357.ts.net'
        };
        setQrPayload(JSON.stringify(configPayload));
        setShowQrModal(true);
    };

    const getConnectUrl = (payloadStr) => {
        try {
            if (!payloadStr) return '';
            const config = JSON.parse(payloadStr);
            const base = config.remote_url || window.location.origin;
            return `${base}/connect?tenant_id=${encodeURIComponent(config.tenant_id)}&local_url=${encodeURIComponent(config.local_url)}&remote_url=${encodeURIComponent(config.remote_url)}`;
        } catch (e) {
            return payloadStr;
        }
    };

    const handleNavigation = (route, modeName) => {
        setMode(modeName || route.replace('/', ''));
        navigate(route);
    };

    const handleAdminFeature = (route, featureName, modeName) => {
        if (isAdmin || sudoAccess) {
            handleNavigation(route, modeName);
        } else {
            // Require PIN for non-admin users
            setPinModal({ isOpen: true, targetRoute: route, featureName, modeName });
        }
    };

    const handlePinSuccess = (manager) => {
        setSudoAccess(manager);
        
        if (pinModal.targetRoute === 'show_qr') {
            showQrCode();
        } else if (pinModal.targetRoute) {
            handleNavigation(pinModal.targetRoute, pinModal.modeName);
        }
        // Clear sudo access after 5 minutes
        setTimeout(() => setSudoAccess(null), 5 * 60 * 1000);
    };

    // Determine display name — filter out placeholder values like 'Main Terminal'
    const GENERIC_PLACEHOLDERS = ['Main Terminal', 'main terminal', 'Terminal', 'Device', 'מסוף'];
    const isPlaceholder = (str) => !str || GENERIC_PLACEHOLDERS.some(p => str.trim() === p) || str.trim().startsWith('מסוף ');

    const rawName =
        currentUser?.user_metadata?.full_name ||
        currentUser?.user_metadata?.name ||
        currentUser?.full_name ||
        currentUser?.name;

    const displayName = !isPlaceholder(rawName)
        ? rawName
        : (currentUser?.business_name || 'iCaffe');


    const kdsSubtitle = !liveData.loading
        ? `${t.kdsSub} · ${t.kitchenLine(liveData.kds.activeOrders, liveData.kds.readyOrders)}`
        : t.loading;
    const kdsStats = !liveData.loading
        ? t.activeLine(liveData.kds.activeOrders + liveData.kds.readyOrders)
        : t.loading;

    return (
        <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex items-center justify-center p-4 sm:p-6 font-heebo relative overflow-hidden" dir={dir}>
            {photoAt(0) && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                    <img
                        src={photoAt(0)}
                        alt=""
                        className="w-full h-full object-cover scale-110"
                        style={{ filter: 'blur(36px) saturate(0.6) brightness(1.08)', opacity: 0.28 }}
                    />
                    <div className="absolute inset-0 bg-[#F8FAFC]/82" />
                </div>
            )}

            <div className="relative max-w-7xl w-full">
                <div className="text-center mb-4 sm:mb-8">
                    <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-2">
                        {t.hello}, {displayName}
                    </h1>
                    <SmsBalanceWidget variant="light" label={t.sms} />
                    <div className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-50 border border-emerald-200/80 rounded-full">
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        <span className="text-sm font-bold text-emerald-800">
                            {currentUser?.business_name || 'iCaffe'}
                        </span>
                    </div>

                    {sudoAccess && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: 0.4 }}
                            className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-200/80 rounded-full"
                        >
                            <ShieldAlert size={14} className="text-amber-600" />
                            <span className="text-xs font-bold text-amber-800">
                                {t.sudo}: {sudoAccess.name}
                            </span>
                        </motion.div>
                    )}
                </div>

                <div className="grid gap-4 sm:gap-6 mb-4 sm:mb-8 grid-cols-1 md:grid-cols-3">
                    {isMobile && isAppVisible('manager') && (
                        <HomeStationTile
                            title={t.cockpit}
                            subtitle={t.cockpitSub}
                            icon={Layout}
                            tone="cockpit"
                            imageUrl={photoAt(0)}
                            stats={t.connected}
                            delay={0.05}
                            compact={isMobile}
                            dir={dir}
                            onClick={() => handleNavigation('/data-manager-interface', 'manager')}
                        />
                    )}

                    {!isMobile && isAppVisible('kiosk') && (
                        <HomeStationTile
                            title="POS"
                            subtitle={t.posSub}
                            icon={MonitorPlay}
                            tone="pos"
                            imageUrl={photoAt(0)}
                            stats={t.connected}
                            delay={0.1}
                            dir={dir}
                            onClick={() => handleNavigation('/?new=true', 'kiosk')}
                        />
                    )}

                    {isAppVisible('kds') && (
                        <HomeStationTile
                            title="KDS"
                            subtitle={kdsSubtitle}
                            icon={isMobile ? Smartphone : ChefHat}
                            tone="kds"
                            imageUrl={photoAt(1)}
                            stats={kdsStats}
                            delay={0.2}
                            compact={isMobile}
                            dir={dir}
                            onClick={() => {
                                if (isMobile) {
                                    setMode('kds');
                                    navigate('/mobile-kds');
                                } else {
                                    handleNavigation('/kds', 'kds');
                                }
                            }}
                        />
                    )}

                    {isAppVisible('music') && (
                        <HomeStationTile
                            title="iMusic"
                            subtitle={t.musicSub}
                            icon={Music}
                            tone="music"
                            imageUrl={photoAt(2)}
                            stats={t.playing}
                            delay={0.3}
                            compact={isMobile}
                            dir={dir}
                            onClick={() => handleNavigation('/music', 'music')}
                        />
                    )}
                </div>

                <div className={`grid gap-3 sm:gap-4 mb-4 sm:mb-6 ${[isAppVisible('manager'), isAppVisible('prep'), isAppVisible('inventory'), isAppVisible('advanced'), isAppVisible('menu-editor')].filter(Boolean).length === 1
                    ? 'grid-cols-1'
                    : 'grid-cols-2 md:grid-cols-4'
                    }`}>

                    {isAppVisible('prep') && (
                        <HomeActionCard
                            title={t.tasks}
                            subtitle={!liveData.loading && liveData.tasks.openTasks > 0
                                ? [liveData.tasks.opening > 0 ? `${liveData.tasks.opening} ${t.opening}` : null,
                                   liveData.tasks.preps > 0 ? `${liveData.tasks.preps} ${t.preps}` : null,
                                   liveData.tasks.closing > 0 ? `${liveData.tasks.closing} ${t.closing}` : null]
                                    .filter(Boolean).join(' · ')
                                : undefined}
                            icon={ChefHat}
                            tone="music"
                            imageUrl={photoAt(3)}
                            compact={isMobile}
                            dir={dir}
                            badge={!liveData.loading && liveData.tasks.openTasks > 0 ? (
                                <><Clock size={12} />{t.openCount(liveData.tasks.openTasks)}</>
                            ) : null}
                            onClick={() => handleNavigation('/prep', 'prep')}
                        />
                    )}

                    {isAppVisible('inventory') && (
                        <HomeActionCard
                            title={t.inventory}
                            subtitle={!liveData.loading && liveData.inventory.hasAlert
                                ? t.lowStock(liveData.inventory.lowStockCount)
                                : (!liveData.loading ? t.stockOk : undefined)}
                            icon={Package}
                            tone="kds"
                            imageUrl={photoAt(4)}
                            compact={isMobile}
                            dir={dir}
                            onClick={() => handleNavigation('/inventory', 'inventory')}
                        />
                    )}

                    {isAppVisible('manager') && (
                        <HomeActionCard
                            title={t.advanced}
                            subtitle={t.reports}
                            icon={BarChart3}
                            tone="kds"
                            imageUrl={photoAt(5)}
                            compact={isMobile}
                            dir={dir}
                            lock={!isAdmin && !sudoAccess ? <Lock size={12} /> : null}
                            onClick={() => handleAdminFeature('/data-manager-interface', t.advanced, 'manager')}
                        />
                    )}

                    {isAppVisible('menu-editor') && (
                        <HomeActionCard
                            title={t.menu}
                            subtitle={t.menuSub}
                            icon={Palette}
                            tone="pos"
                            imageUrl={photoAt(6)}
                            compact={isMobile}
                            dir={dir}
                            lock={!isAdmin && !sudoAccess ? <Lock size={12} /> : null}
                            onClick={() => handleAdminFeature('/menu-editor', t.menu, 'menu-editor')}
                        />
                    )}
                </div>

                <div className="flex items-center justify-center gap-3">
                    <motion.button
                        type="button"
                        onClick={() => navigate('/profile-settings')}
                        whileTap={{ scale: 0.95 }}
                        className="w-12 h-12 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-50"
                        title={t.profile}
                    >
                        <UserCircle size={20} />
                    </motion.button>

                    {isSuperAdmin && (
                        <motion.button
                            type="button"
                            onClick={() => navigate('/super-admin')}
                            whileTap={{ scale: 0.95 }}
                            className="w-12 h-12 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-center text-rose-500 hover:bg-rose-100"
                            title={t.superAdmin}
                        >
                            <ShieldAlert size={20} />
                        </motion.button>
                    )}

                    {isSuperAdmin && (
                        <motion.button
                            type="button"
                            onClick={() => navigate('/super-admin/db')}
                            whileTap={{ scale: 0.95 }}
                            className="w-12 h-12 bg-teal-50 border border-teal-200 rounded-xl flex items-center justify-center text-teal-600 hover:bg-teal-100"
                            title={t.dbSync}
                        >
                            <Database size={20} />
                        </motion.button>
                    )}

                    <motion.button
                        type="button"
                        onClick={() => {
                            if (isAdmin || sudoAccess) {
                                showQrCode();
                            } else {
                                setPinModal({ isOpen: true, targetRoute: 'show_qr', featureName: t.qr });
                            }
                        }}
                        whileTap={{ scale: 0.95 }}
                        className="w-12 h-12 bg-violet-50 border border-violet-200 rounded-xl flex items-center justify-center text-violet-500 hover:bg-violet-100"
                        title={t.qr}
                    >
                        <QrCode size={20} />
                    </motion.button>

                    <motion.button
                        type="button"
                        onClick={() => navigate('/hotel/staff')}
                        whileTap={{ scale: 0.95 }}
                        className="w-12 h-12 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-center text-emerald-600 hover:bg-emerald-100"
                        title={t.hotelStaff}
                    >
                        <Hotel size={20} />
                    </motion.button>

                    {isAdmin && (
                        <motion.button
                            type="button"
                            onClick={() => navigate('/hotel/admin')}
                            whileTap={{ scale: 0.95 }}
                            className="w-12 h-12 bg-sky-50 border border-sky-200 rounded-xl flex items-center justify-center text-sky-600 hover:bg-sky-100"
                            title={t.hotelAdmin}
                        >
                            <Building size={20} />
                        </motion.button>
                    )}

                    <motion.button
                        type="button"
                        onClick={() => handleAdminFeature('/owner-settings', t.settings, 'owner-settings')}
                        whileTap={{ scale: 0.95 }}
                        className="w-12 h-12 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-50"
                        title={t.settings}
                    >
                        <Settings size={20} />
                    </motion.button>

                    <motion.button
                        type="button"
                        onClick={logout}
                        whileTap={{ scale: 0.95 }}
                        className="w-12 h-12 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-50"
                        title={t.logout}
                    >
                        <LogOut size={20} />
                    </motion.button>
                </div>
            </div>

            {/* PIN Modal */}
            <PinCodeModal
                isOpen={pinModal.isOpen}
                onClose={() => setPinModal({ isOpen: false, targetRoute: null, featureName: '' })}
                onSuccess={handlePinSuccess}
                featureName={pinModal.featureName}
            />

            {/* QR Code Modal */}
            <AnimatePresence>
                {showQrModal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
                        onClick={() => setShowQrModal(false)}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            className="w-full max-w-[400px] bg-slate-900 border border-cyan-500/30 rounded-3xl p-6 text-center shadow-2xl shadow-cyan-500/10"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <h3 className="text-xl font-bold text-white mb-2">{t.qrTitle}</h3>
                            <p className="text-xs text-slate-400 mb-6">{t.qrHelp}</p>
                            
                            <div className="bg-white p-4 rounded-2xl inline-block mb-6 shadow-lg">
                                <img
                                    src={`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(getConnectUrl(qrPayload))}`}
                                    alt="QR Code Settings"
                                    className="w-[200px] h-[200px]"
                                />
                            </div>
                            
                            <div className="bg-slate-950 p-3 rounded-xl text-left font-mono text-[10px] text-cyan-400 overflow-x-auto mb-6" dir="ltr">
                                <pre className="text-cyan-400 text-left">{JSON.stringify(JSON.parse(qrPayload), null, 2)}</pre>
                            </div>
                            
                            <button
                                onClick={() => setShowQrModal(false)}
                                className="w-full py-2.5 bg-cyan-500 hover:bg-cyan-600 text-slate-950 font-bold rounded-xl transition-colors"
                            >
                                {t.close}
                            </button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default HierarchicalDashboard;
