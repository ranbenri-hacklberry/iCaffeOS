import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert, X } from 'lucide-react';
import { useManagerElevation } from '@/context/ManagerElevationContext';
import { tr, uiDir } from '@/lib/i18n/tr';

const ManagerModeIndicator = () => {
    const { isElevated, employee, endElevation } = useManagerElevation();
    const navigate = useNavigate();
    const [busy, setBusy] = useState(false);

    if (!isElevated) return null;

    const handleExit = async () => {
        setBusy(true);
        try {
            await endElevation('manual');
            navigate('/mode-selection');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div
            className="fixed top-3 inset-x-0 z-[9000] flex justify-center pointer-events-none px-3"
            dir={uiDir()}
            data-testid="manager-mode-indicator"
        >
            <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-200 shadow-sm rounded-full">
                <ShieldAlert size={14} className="text-amber-600" />
                <span className="text-xs font-bold text-amber-800">
                    {tr('מצב מנהל')}
                    {employee?.name ? `: ${employee.name}` : ''}
                </span>
                <button
                    type="button"
                    onClick={handleExit}
                    disabled={busy}
                    className="ms-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-amber-200 text-[11px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-40"
                    aria-label={tr('יציאה ממצב מנהל')}
                >
                    <X size={12} />
                    {tr('יציאה')}
                </button>
            </div>
        </div>
    );
};

export default ManagerModeIndicator;
