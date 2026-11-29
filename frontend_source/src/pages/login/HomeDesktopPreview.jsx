import React from 'react';
import HierarchicalDashboard from './HierarchicalDashboard';
import { useStore } from '@/core/store';

const PREVIEW_OWNER = {
    id: 'preview-owner',
    name: 'רני',
    access_level: 'owner',
    role: 'owner',
    business_name: 'iCaffe',
    business_id: null,
    visible_apps: null,
};

export default function HomeDesktopPreview() {
    if (useStore.getState().currentUser?.id !== PREVIEW_OWNER.id) {
        useStore.setState({ currentUser: PREVIEW_OWNER });
    }
    return <HierarchicalDashboard />;
}
