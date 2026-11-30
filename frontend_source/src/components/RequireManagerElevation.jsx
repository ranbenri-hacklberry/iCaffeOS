import React from 'react';
import { useNavigate } from 'react-router-dom';
import PinCodeModal from '@/components/PinCodeModal';
import { useAuth } from '@/context/AuthContext';
import { useManagerElevation } from '@/context/ManagerElevationContext';
import { isOwnerOrAdmin } from '@/lib/appVisibility';
import { tr, uiDir } from '@/lib/i18n/tr';
import useIsPhone from '@/hooks/useIsPhone';
import TabletOnlyBlock from '@/components/common/TabletOnlyBlock';

/**
 * Route-level PIN / Sudo elevation guard (admin/manager/owner or elevated session).
 * Mirrors HierarchicalDashboard's isOwnerOrAdmin || isElevated rule so direct URL navigation is locked.
 */
export default function RequireManagerElevation({ children, featureName, fallbackRoute = '/mode-selection' }) {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { isElevated, beginElevation } = useManagerElevation();
  const isPhone = useIsPhone();

  const isAdmin = isOwnerOrAdmin(currentUser);
  const allowed = isAdmin || isElevated;

  const handlePinSuccess = async (manager) => {
    if (manager?.elevation_token) {
      await beginElevation({
        elevationToken: manager.elevation_token,
        elevationExpiresAt: manager.elevation_expires_at,
        employee: manager,
      });
    }
  };

  const handleClose = () => {
    navigate(fallbackRoute, { replace: true });
  };

  if (isPhone && featureName === 'פאנל שף') {
    return (
      <div className="min-h-screen bg-[#F3EEE6] flex items-center justify-center">
        <TabletOnlyBlock
          title={tr('פאנל השף זמין רק באייפד או במחשב')}
          fallbackRoute={fallbackRoute}
        />
      </div>
    );
  }

  if (allowed) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-[#F3EEE6] flex items-center justify-center p-6 font-heebo" dir={uiDir()} data-testid="require-manager-elevation">
      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-6 max-w-sm w-full text-center">
        <h2 className="text-lg font-extrabold text-[#1C1917] mb-2">
          {featureName || tr('גישה מוגבלת למנהלים')}
        </h2>
        <p className="text-sm text-slate-600">
          {tr('נדרש אימות מנהל כדי לפתוח מסך זה.')}
        </p>
      </div>
      <PinCodeModal
        isOpen={true}
        onClose={handleClose}
        onSuccess={handlePinSuccess}
        featureName={featureName || tr('פאנל שף')}
      />
    </div>
  );
}
