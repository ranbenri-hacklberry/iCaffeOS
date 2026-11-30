import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
    LayoutDashboard,
    FileText,
    LogOut,
    RefreshCcw,
    Reply,
    Settings,
    ShoppingCart,
    Sparkles,
    ChefHat
} from 'lucide-react';
import { initialLoad } from '@/services/syncService';
import { useAuth } from '@/context/AuthContext';
import UnifiedHeader from '@/components/UnifiedHeader';
import ManagerModeIndicator from '@/components/ManagerModeIndicator';
import { tr } from '@/lib/i18n/tr';

const ManagerHeader = ({ activeTab, onTabChange, currentUser, isImpersonating, onLogout }) => {
    const navigate = useNavigate();
    const [isSyncing, setIsSyncing] = useState(false);
    const [syncProgress, setSyncProgress] = useState(0);

    const handleManualSync = async () => {
        if (isSyncing || !currentUser?.business_id) return;
        setIsSyncing(true);
        setSyncProgress(0);
        try {
            await initialLoad(currentUser.business_id, (table, count, progress) => {
                setSyncProgress(progress);
            });
        } catch (err) {
            console.error('Manual sync failed:', err);
        } finally {
            setIsSyncing(false);
            setSyncProgress(0);
        }
    };

    const navItems = [
        { id: 'orders', label: tr("הזמנות"), icon: <ShoppingCart size={16} />, path: '/data-manager-interface' },
        { id: 'reports', label: tr("דוחות"), icon: <FileText size={16} />, path: '/data-manager-interface' },
        { id: 'settings', label: tr("הגדרות"), icon: <Settings size={16} />, path: '/data-manager-interface' },
        { id: 'chef', label: tr("פאנל שף"), icon: <ChefHat size={16} />, path: '/data-manager-interface' }
    ];

    const handleNavClick = (item) => {
        if (item.id === activeTab && window.location.pathname === item.path) return;
        if (onTabChange && item.path === '/data-manager-interface') {
            if (window.location.pathname === '/data-manager-interface') {
                onTabChange(item.id);
            } else {
                navigate(item.path, { state: { initialTab: item.id } });
            }
        } else {
            navigate(item.path);
        }
    };

    const headerTabs = navItems.map(item => ({
        id: item.id,
        label: item.label,
        icon: item.icon,
        isActive: activeTab === item.id,
        onClick: () => handleNavClick(item)
    }));

    return (
        <UnifiedHeader
            title={tr("קוקפיט מנהלים")}
            subtitle={isImpersonating ? tr("מצב התחזות מנהל") : tr("ניהול העסק")}
            headerTabs={headerTabs}
            showMusicPlayer={false}
        >
            <div className="flex items-center gap-2">
                <ManagerModeIndicator variant="inline" />
                <button
                    type="button"
                    data-testid="maya-manager-open"
                    onClick={() => window.dispatchEvent(new Event('maya:open'))}
                    className="group flex items-center justify-center h-9 px-3 rounded-xl transition-all border shadow-sm text-xs font-bold bg-white border-purple-200 text-purple-700 hover:bg-purple-50"
                    title={tr("מאיה")}
                >
                    <Sparkles size={14} />
                    <span className="mr-1.5">{tr("מאיה")}</span>
                </button>
                <button
                    onClick={handleManualSync}
                    disabled={isSyncing}
                    className={`group flex items-center justify-center h-9 px-3 rounded-xl transition-all border shadow-sm text-xs font-bold ${
                        isSyncing
                            ? 'bg-orange-500/10 border-orange-500/50 text-orange-600'
                            : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                    }`}
                    title={tr("סנכרן נתונים מהענן")}
                >
                    <RefreshCcw size={14} className={isSyncing ? 'animate-spin' : 'group-hover:rotate-180 transition-transform duration-500'} />
                    <span className="mr-1.5 hidden sm:inline">
                        {isSyncing ? `${syncProgress}%` : tr("סנכרן מהענן")}
                    </span>
                </button>

                <button
                    onClick={onLogout}
                    className="group flex items-center justify-center w-9 h-9 rounded-xl transition-all bg-white border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-600 hover:border-red-200 shadow-sm"
                    title={isImpersonating ? tr("חזור לסופר אדמין") : tr("התנתק")}
                >
                    {isImpersonating ? <Reply size={16} /> : <LogOut size={14} />}
                </button>
            </div>
        </UnifiedHeader>
    );
};

export default ManagerHeader;
