import React, { useEffect } from 'react';
import HierarchicalDashboard from './HierarchicalDashboard';
import { useAuth } from '@/context/AuthContext';

const PREVIEW_OWNER = {
    id: 'preview-owner',
    name: 'רני',
    access_level: 'owner',
    role: 'owner',
    is_super_admin: true,
    business_name: 'iCaffe',
    business_id: null,
    visible_apps: null,
};

export default function HomeDesktopPreview() {
    const { login, currentUser } = useAuth();
    useEffect(() => {
        if (currentUser?.id === PREVIEW_OWNER.id && currentUser?.is_super_admin) return;
        login(PREVIEW_OWNER);
    }, [currentUser, login]);
    return <HierarchicalDashboard />;
}
