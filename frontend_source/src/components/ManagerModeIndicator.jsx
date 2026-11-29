import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert, X } from 'lucide-react';
import { useManagerElevation } from '@/context/ManagerElevationContext';
import { tr, uiDir } from '@/lib/i18n/tr';

const isManagerDashboardPath = (location) => {
    const path = `${location?.pathname || ''} ${location?.hash || ''}`;
    return path.includes('data-manager-interface');
};

/**
 * Elevated-manager pill. Exit navigates home only — it must not end the
 * manager session or log the user out.
 *
 * variant="inline": sits in a header at the same height as other pills.
 * variant="fixed" (default, used from Routes): overlay, hidden on the
 * manager dashboard so it cannot overlap that header.
 */
const ManagerModeIndicator = ({ variant = 'fixed' }) => {
    const { isElevated, employee } = useManagerElevation();
    const navigate = useNavigate();
    const location = useLocation();
    const inline = variant === 'inline';

    if (!isElevated) return null;
    if (!inline && isManagerDashboardPath(location)) return null;

    const handleExit = () => {
        navigate('/mode-selection');
    };

    const label = `${tr('מצב מנהל')}${employee?.name ? `: ${employee.name}` : ''}`;

    if (inline) {
        return (
            <div
                className="inline-flex items-center gap-1.5 h-9 px-2.5 md:px-3 rounded-xl border shadow-sm bg-amber-50 border-amber-200 text-amber-800 shrink-0"
                dir={uiDir()}
                data-testid="manager-mode-indicator"
            >
                <ShieldAlert size={14} className="text-amber-600 shrink-0" />
                <span className="text-xs font-bold whitespace-nowrap">{label}</span>
                <button
                    type="button"
                    onClick={handleExit}
                    className="ms-0.5 inline-flex items-center justify-center gap-0.5 h-6 px-1.5 rounded-lg bg-white border border-amber-200 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                    aria-label={tr('חזרה למסך הבית')}
                    title={tr('חזרה למסך הבית')}
                    data-testid="manager-mode-exit-home"
                >
                    <X size={12} />
                    {tr('יציאה')}
                </button>
            </div>
        );
    }

    return (
        <div
            className="fixed top-3 inset-x-0 z-[9000] flex justify-center pointer-events-none px-3"
            dir={uiDir()}
            data-testid="manager-mode-indicator"
        >
            <div className="pointer-events-auto inline-flex items-center gap-2 h-9 px-3 bg-amber-50 border border-amber-200 shadow-sm rounded-xl">
                <ShieldAlert size={14} className="text-amber-600" />
                <span className="text-xs font-bold text-amber-800">{label}</span>
                <button
                    type="button"
                    onClick={handleExit}
                    className="ms-1 inline-flex items-center gap-1 h-6 px-2 rounded-lg bg-white border border-amber-200 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                    aria-label={tr('חזרה למסך הבית')}
                    title={tr('חזרה למסך הבית')}
                    data-testid="manager-mode-exit-home"
                >
                    <X size={12} />
                    {tr('יציאה')}
                </button>
            </div>
        </div>
    );
};

export default ManagerModeIndicator;
