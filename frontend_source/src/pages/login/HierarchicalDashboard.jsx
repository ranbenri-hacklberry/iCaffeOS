/**
 * Home launcher (direction 1, light refined): large POS / KDS / iMusic tiles
 * show crisp previews of those screens. Dedicated stacked layout on mobile.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDashboardLiveData } from '../../hooks/useDashboardLiveData';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Package, BarChart3, Palette, ClipboardList, Share2,
    Lock, ShieldAlert, Settings, LogOut, UserCircle,
    Layout, Database, QrCode, ChefHat
} from 'lucide-react';
import PinCodeModal from '../../components/PinCodeModal';
import { useManagerElevation } from '../../context/ManagerElevationContext';
import SmsBalanceWidget from '../../components/SmsBalanceWidget';
import HomeStationTile, { HomeActionCard, HomeAdminRow } from '../../components/HomeStationTile';
import { isAppVisibleForUser, isOwnerOrAdmin } from '@/lib/appVisibility';
import { prefetchMenuSnapshot, prefetchPosChunk } from '@/lib/menuCache';
import { supabase } from '@/lib/supabase';
import { getHomeScreenPreview } from '../../lib/homeScreenPreviews';
import { useTranslation } from 'react-i18next';
import useIsPhone from '@/hooks/useIsPhone';


const HOME_COPY = {
    he: {
        hello: 'שלום',
        posSub: 'הזמנות ותשלום',
        connected: 'מחובר',
        kdsSub: 'מסך מטבח',
        preparing: 'בהכנה',
        loading: 'טוען...',
        musicTitle: 'iMusic',
        musicSub: 'ניהול אווירה ופלייליסטים',
        playing: 'מתנגן',
        ready: 'מוכן',
        activeCount: 'פעילות',
        tasks: 'הכנות/משימות',
        social: 'ניהול סושיאל והודעות',
        socialSub: 'פרסום לרשתות ויתרת הודעות',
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
        chef: 'פאנל שף',
        chefSub: 'עץ מוצר, כמויות והמחשה',
        taskLists: 'רשימות משימות',
        stockProgress: 'אחוז אוזר התקדמות',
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
        manage: 'ניהול',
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
        musicTitle: 'iMusic',
        musicSub: 'RanTunes · ambience and playlists',
        playing: 'Playing',
        ready: 'Ready',
        activeCount: 'active',
        tasks: 'Prep / tasks',
        social: 'Social & messages',
        socialSub: 'Publishing and SMS credits',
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
        chef: 'Chef panel',
        chefSub: 'BOM, grams & plating',
        taskLists: 'Task lists',
        stockProgress: 'Progress share',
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
        manage: 'Manage',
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
        musicTitle: 'iMusic',
        musicSub: 'RanTunes · الأجواء وقوائم التشغيل',
        playing: 'قيد التشغيل',
        ready: 'جاهز',
        activeCount: 'نشطة',
        tasks: 'التحضيرات والمهام',
        social: 'إدارة السوشيال والرسائل',
        socialSub: 'النشر على الشبكات ورصيد الرسائل',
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
        manage: 'إدارة',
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
    const { isElevated, employee: elevatedManager, beginElevation } = useManagerElevation();
    const liveData = useDashboardLiveData(currentUser?.business_id);
    const { i18n } = useTranslation();
    const lang = ((i18n?.language || localStorage.getItem('i18nextLng') || 'he').split('-')[0] || 'he').toLowerCase();
    const loc = ['he', 'en', 'ar'].includes(lang) ? lang : 'he';
    const dir = loc === 'en' ? 'ltr' : 'rtl';
    const t = HOME_COPY[loc];
    const preview = {
        pos: getHomeScreenPreview('pos', loc),
        kds: getHomeScreenPreview('kds', loc),
        music: getHomeScreenPreview('music', loc),
        cockpit: getHomeScreenPreview('cockpit', loc),
    };

    const [pinModal, setPinModal] = useState({ isOpen: false, targetRoute: null, featureName: '' });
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

    const isAppVisible = (appId) => isAppVisibleForUser(currentUser, appId);

    useEffect(() => {
        const biz = currentUser?.business_id || localStorage.getItem('business_id') || localStorage.getItem('businessId');
        prefetchMenuSnapshot(biz, supabase).catch(() => {});
        const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 400));
        const id = idle(() => { prefetchPosChunk().catch(() => {}); });
        return () => {
            if (window.cancelIdleCallback && typeof id === 'number') window.cancelIdleCallback(id);
        };
    }, [currentUser?.business_id]);

    const prefetchPos = () => { prefetchPosChunk().catch(() => {}); };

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
        if (isAdmin || isElevated) {
            handleNavigation(route, modeName);
        } else {
            // Require PIN for non-admin users
            setPinModal({ isOpen: true, targetRoute: route, featureName, modeName });
        }
    };

    const handlePinSuccess = async (manager) => {
        if (manager?.elevation_token) {
            const started = await beginElevation({
                elevationToken: manager.elevation_token,
                elevationExpiresAt: manager.elevation_expires_at,
                employee: manager,
            });
            if (!started) {
                return;
            }
        } else if (!isAdmin) {
            // No server session — do not grant client-only elevation.
            return;
        }

        if (pinModal.targetRoute === 'show_qr') {
            showQrCode();
        } else if (pinModal.targetRoute) {
            handleNavigation(pinModal.targetRoute, pinModal.modeName);
        }
    };

    // Determine display name — filter out placeholder values like 'Main Terminal'
    const GENERIC_PLACEHOLDERS = ['Main Terminal', 'main terminal', 'Terminal', 'Device', 'מסוף'];
    const isPlaceholder = (str) => !str || GENERIC_PLACEHOLDERS.some(p => str.trim() === p) || str.trim().startsWith('מסוף ');

    const rawName =
        currentUser?.user_metadata?.full_name ||
        currentUser?.user_metadata?.name ||
        currentUser?.full_name ||
        currentUser?.name;

    const withoutRescue = (value) => String(value || '').replace(/\s*\(\s*Rescue Mode\s*\)\s*/gi, '').trim();
    const displayName = withoutRescue(!isPlaceholder(rawName)
        ? rawName
        : (currentUser?.business_name || currentUser?.name || 'רני')) || 'רני';



    const inventoryPercent = Number(liveData.inventory?.stockPercent) || 0;
    const inventorySubtitle = t.stockProgress;
    const adminLock = !isAdmin && !isElevated ? <Lock size={12} /> : null;
    const businessLabel = currentUser?.business_name || 'iCaffe';

    const showAdminTools = isSuperAdmin || isOwnerOrAdmin(currentUser) || isAdmin;
    const toolBtn = (key, onClick, IconCmp, extra, title, badge) => (
        <motion.button
            key={key}
            type="button"
            onClick={onClick}
            whileTap={{ scale: 0.95 }}
            title={title}
            className={`relative flex items-center justify-center shrink-0 border ${
                isMobile ? 'w-10 h-10 rounded-full' : 'w-12 h-12 rounded-full'
            } ${extra}`}
        >
            <IconCmp size={isMobile ? 18 : 20} />
            {badge ? (
                <span className="absolute -top-1 -start-1 min-w-[16px] h-4 px-1 rounded-full bg-[#C26A4E] text-white text-[9px] font-bold flex items-center justify-center">{badge}</span>
            ) : null}
        </motion.button>
    );

    const creamBtn = 'bg-white border-[#E8DFD2] text-[#8A7E70] hover:bg-[#F7F1E8]';
    const mintBtn = 'bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A] hover:bg-[#E7EEE9]';
    const tools = (
        <div className={`flex items-center justify-center flex-wrap ${isMobile ? 'gap-2 px-1' : 'gap-3'}`}>
            {toolBtn('profile', () => navigate('/profile-settings'), UserCircle, creamBtn, t.profile)}
            {showAdminTools && toolBtn('super', () => {
                const impersonating = currentUser?.is_impersonating || !!localStorage.getItem('original_super_admin');
                if (impersonating) {
                    logout();
                    return;
                }
                navigate('/super-admin');
            }, ShieldAlert, creamBtn, currentUser?.is_impersonating ? 'חזרה לפורטל הראשי' : t.superAdmin)}
            {showAdminTools && toolBtn('dbsync', () => navigate('/super-admin/db'), Database, creamBtn, t.dbSync)}
            {toolBtn('qr', () => {
                if (isAdmin || isElevated) showQrCode();
                else setPinModal({ isOpen: true, targetRoute: 'show_qr', featureName: t.qr });
            }, QrCode, creamBtn, t.qr)}
            {/* Hotel board hidden on the cafe home bar; /hotel routes stay available. */}
            {isAppVisible('prep') && toolBtn('tasks', () => handleNavigation('/prep', 'prep'), ClipboardList, creamBtn, t.tasks, !liveData.loading && liveData.tasks.openTasks > 0 ? liveData.tasks.openTasks : null)}
            {toolBtn('settings', () => handleAdminFeature('/owner-settings', t.settings, 'owner-settings'), Settings, creamBtn, t.settings)}
            {toolBtn('logout', logout, LogOut, creamBtn, (currentUser?.is_impersonating || localStorage.getItem('original_super_admin')) ? 'חזרה לפורטל הראשי' : t.logout)}
        </div>
    );

    const sudoBanner = null;

    return (
        <div
            className={isMobile
                ? 'min-h-dvh min-h-screen bg-[#F3EEE6] text-[#1C1917] font-heebo overflow-x-hidden'
                : 'min-h-screen bg-[#F3EEE6] text-[#1C1917] flex items-center justify-center p-4 sm:p-6 font-heebo'}
            dir={dir}
        >
            {isMobile ? (
                <div className="w-full max-w-lg mx-auto px-3 pt-3 pb-6 overflow-x-hidden">
                    <header className="flex items-start justify-between gap-2 mb-3 min-w-0">
                        <div className="min-w-0">
                            <h1 className="text-[1.15rem] font-extrabold text-slate-900 leading-tight truncate">
                                {t.hello}, {displayName}
                            </h1>
                            <div className="mt-1 inline-flex items-center gap-1.5 max-w-full px-2.5 py-0.5 bg-emerald-50 border border-emerald-200/80 rounded-full">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                <span className="text-xs font-bold text-emerald-800 truncate">{businessLabel}</span>
                            </div>
                            {sudoBanner}
                        </div>
                        <SmsBalanceWidget variant="light" compact label={t.sms} />
                    </header>

                    <div className="flex flex-col gap-2.5 mb-4">
                        {isAppVisible('kiosk') && (
                            <HomeStationTile
                                layout="mobile"
                                title="POS"
                                tone="pos"
                                imageUrl={preview.pos}
                                previewSrc="/pos-desktop-preview"
                                delay={0.02}
                                dir={dir}
                                onClick={() => handleNavigation('/pos?new=true', 'kiosk')}
                                onMouseEnter={prefetchPos}
                                onFocus={prefetchPos}
                            />
                        )}
                        {isAppVisible('manager') && (
                            <HomeStationTile
                                layout="mobile"
                                title={t.cockpit}
                                subtitle={t.cockpitSub}
                                icon={Layout}
                                tone="cockpit"
                                imageUrl={preview.cockpit}
                                stats={t.connected}
                                delay={0.05}
                                dir={dir}
                                onClick={() => handleNavigation('/data-manager-interface', 'manager')}
                            />
                        )}
                        {isAppVisible('kds') && (
                            <HomeStationTile
                                layout="mobile"
                                title="KDS"
                                tone="kds"
                                imageUrl={preview.kds}
                            previewSrc="/kds-desktop-preview"
                                delay={0.1}
                                dir={dir}
                                onClick={() => { setMode('kds'); navigate('/mobile-kds'); }}
                            />
                        )}
                        {isAppVisible('music') && (
                            <HomeStationTile
                                layout="mobile"
                                title={t.musicTitle}
                                tone="music"
                                imageUrl={preview.music}
                            previewSrc="/music-desktop-preview"
                                delay={0.15}
                                dir={dir}
                                onClick={() => handleNavigation('/music', 'music')}
                            />
                        )}
                    </div>

                    <h2 className="text-xs font-bold text-slate-500 mb-2 px-0.5 tracking-wide">{t.manage}</h2>
                    <div className="rounded-2xl border border-slate-200/90 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,.04)] mb-4">
                        <HomeAdminRow
                            title={t.social}
                            subtitle={t.socialSub}
                            icon={Share2}
                            tone="music"
                            dir={dir}
                            onClick={() => handleNavigation('/social', 'social')}
                        />
                        {isAppVisible('inventory') && (
                            <HomeAdminRow
                                title={t.inventory}
                                subtitle={inventorySubtitle}
                                icon={Package}
                                tone="kds"
                                dir={dir}
                                onClick={() => handleNavigation('/inventory', 'inventory')}
                            />
                        )}
                        {isAppVisible('manager') && (
                            <HomeAdminRow
                                title={t.advanced}
                                subtitle={t.reports}
                                icon={BarChart3}
                                tone="kds"
                                dir={dir}
                                lock={adminLock}
                                onClick={() => handleAdminFeature('/data-manager-interface', t.advanced, 'manager')}
                            />
                        )}
                        {isAppVisible('menu-editor') && (
                            <HomeAdminRow
                                title={t.menu}
                                subtitle={t.menuSub}
                                icon={Palette}
                                tone="pos"
                                dir={dir}
                                lock={adminLock}
                                onClick={() => handleAdminFeature('/menu-editor', t.menu, 'menu-editor')}
                            />
                        )}
                        {isAppVisible('chef-panel') && !isPhone && (
                            <HomeAdminRow
                                title={t.chef}
                                subtitle={t.chefSub}
                                icon={ChefHat}
                                tone="pos"
                                dir={dir}
                                lock={adminLock}
                                onClick={() => handleAdminFeature('/chef-panel', t.chef, 'chef-panel')}
                            />
                        )}
                    </div>

                    {tools}
                </div>
            ) : (
            <div className="relative max-w-7xl w-full">
                <div className="text-center mb-6 sm:mb-8">
                    <h1 className="text-2xl sm:text-[2rem] font-extrabold text-[#1C1917] mb-3">
                        {t.hello}, {displayName}
                    </h1>
                    <div className="flex items-center justify-center flex-wrap gap-2">
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#EEF6F0] border border-[#CDE3D4] rounded-full">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            <span className="text-sm font-bold text-emerald-800">{businessLabel}</span>
                        </div>
                        <SmsBalanceWidget variant="light" compact label={t.sms} />
                    </div>
                    {sudoBanner}
                </div>

                <div className="grid gap-4 sm:gap-6 mb-4 sm:mb-8 grid-cols-1 md:grid-cols-3">
                    {isAppVisible('kiosk') && (
                        <HomeStationTile
                            title="POS"
                            tone="pos"
                            imageUrl={preview.pos}
                            previewSrc="/pos-desktop-preview"
                            delay={0.1}
                            dir={dir}
                            onClick={() => handleNavigation('/?new=true', 'kiosk')} onMouseEnter={prefetchPos} onFocus={prefetchPos}
                        />
                    )}

                    {isAppVisible('kds') && (
                        <HomeStationTile
                            title="KDS"
                            tone="kds"
                            imageUrl={preview.kds}
                            previewSrc="/kds-desktop-preview"
                            delay={0.2}
                            dir={dir}
                            onClick={() => handleNavigation('/kds', 'kds')}
                        />
                    )}

                    {isAppVisible('music') && (
                        <HomeStationTile
                            title={t.musicTitle}
                            tone="music"
                            imageUrl={preview.music}
                            previewSrc="/music-desktop-preview"
                            delay={0.3}
                            dir={dir}
                            onClick={() => handleNavigation('/music', 'music')}
                        />
                    )}
                </div>

                <div className={`grid gap-3 sm:gap-4 mb-4 sm:mb-6 ${[true, isAppVisible('manager'), isAppVisible('inventory'), isAppVisible('advanced'), isAppVisible('menu-editor')].filter(Boolean).length === 1
                    ? 'grid-cols-1'
                    : 'grid-cols-2 md:grid-cols-4'
                    }`}>
                    <HomeActionCard
                        title={t.social}
                        subtitle={t.socialSub}
                        icon={Share2}
                        tone="music"
                        dir={dir}
                        chevron
                        onClick={() => handleNavigation('/social', 'social')}
                    />
                    {isAppVisible('inventory') && (
                        <HomeActionCard
                            title={t.inventory}
                            subtitle={inventorySubtitle}
                            icon={Package}
                            tone="kds"
                            dir={dir}
                            progress={liveData.inventory?.totalCount ? inventoryPercent : undefined}
                            onClick={() => handleNavigation('/inventory', 'inventory')}
                        />
                    )}
                    {isAppVisible('manager') && (
                        <HomeActionCard
                            title={t.advanced}
                            subtitle={t.reports}
                            icon={BarChart3}
                            tone="kds"
                            dir={dir}
                            lock={adminLock}
                            sparkline
                            onClick={() => handleAdminFeature('/data-manager-interface', t.advanced, 'manager')}
                        />
                    )}
                    {isAppVisible('menu-editor') && (
                        <HomeActionCard
                            title={t.menu}
                            subtitle={t.menuSub}
                            icon={Palette}
                            tone="pos"
                            dir={dir}
                            lock={adminLock}
                            onClick={() => handleAdminFeature('/menu-editor', t.menu, 'menu-editor')}
                        />
                    )}
                    {isAppVisible('chef-panel') && !isPhone && (
                        <HomeActionCard
                            title={t.chef}
                            subtitle={t.chefSub}
                            icon={ChefHat}
                            tone="pos"
                            dir={dir}
                            lock={adminLock}
                            onClick={() => handleAdminFeature('/chef-panel', t.chef, 'chef-panel')}
                        />
                    )}
                </div>

                {tools}
            </div>
            )}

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
