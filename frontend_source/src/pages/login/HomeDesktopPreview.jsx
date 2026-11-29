import React, { useEffect } from 'react';
import HierarchicalDashboard from './HierarchicalDashboard';
import { useAuth } from '@/context/AuthContext';

/** Local Studio iCaffe business — used only on the design preview route. */
export const LOCAL_ICAFFE_BUSINESS_ID = '22222222-2222-2222-2222-222222222222';

export const PREVIEW_OWNER = {
    id: 'preview-owner',
    name: 'רני',
    access_level: 'owner',
    role: 'owner',
    is_super_admin: true,
    is_impersonating: true,
    business_name: 'iCaffe',
    business_id: LOCAL_ICAFFE_BUSINESS_ID,
    visible_apps: null,
};

function isRealSession(user) {
    if (!user?.id) return false;
    if (user.id === PREVIEW_OWNER.id) return false;
    return true;
}

export default function HomeDesktopPreview() {
    const { login, currentUser } = useAuth();
    useEffect(() => {
        if (isRealSession(currentUser)) return;
        if (currentUser?.id === PREVIEW_OWNER.id && currentUser?.business_id === LOCAL_ICAFFE_BUSINESS_ID && currentUser?.is_impersonating) return;
        login(PREVIEW_OWNER);
    }, [currentUser, login]);
    return <HierarchicalDashboard />;
}
