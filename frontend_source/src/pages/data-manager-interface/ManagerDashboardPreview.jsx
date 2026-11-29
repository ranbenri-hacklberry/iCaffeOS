import React, { useEffect } from 'react';
import ManagerDashboard from './index';
import { useAuth } from '@/context/AuthContext';
import ManagerElevationContext from '@/context/ManagerElevationContext';
import { LOCAL_ICAFFE_BUSINESS_ID, PREVIEW_OWNER } from '@/pages/login/HomeDesktopPreview';

function isRealSession(user) {
    if (!user?.id) return false;
    if (user.id === PREVIEW_OWNER.id) return false;
    return true;
}

const PREVIEW_ELEVATION = {
    isElevated: true,
    employee: { name: 'רני', id: 'preview-manager' },
    token: 'preview-elevation',
    expiresAt: null,
    beginElevation: async () => true,
    endElevation: async () => {},
    refreshElevation: async () => true,
};

/** Public layout preview of the manager cockpit header with an elevated-manager pill. */
export default function ManagerDashboardPreview() {
    const { login, currentUser } = useAuth();
    useEffect(() => {
        if (isRealSession(currentUser)) return;
        if (currentUser?.id === PREVIEW_OWNER.id && currentUser?.business_id === LOCAL_ICAFFE_BUSINESS_ID) return;
        login(PREVIEW_OWNER);
    }, [currentUser, login]);

    // Wait until the preview user is in context so ManagerDashboard does not bounce to /login.
    if (!currentUser) {
        return <div data-testid="manager-dashboard-preview-loading" className="min-h-screen bg-slate-50" />;
    }

    return (
        <ManagerElevationContext.Provider value={PREVIEW_ELEVATION}>
            <ManagerDashboard />
        </ManagerElevationContext.Provider>
    );
}
