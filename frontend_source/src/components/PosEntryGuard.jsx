import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useManagerElevation } from '@/context/ManagerElevationContext';
import LeaveElevationDialog from '@/components/LeaveElevationDialog';

/**
 * Wraps the cashier POS route. If the station is elevated, ask before
 * dropping manager permissions and entering the register.
 */
const PosEntryGuard = ({ children }) => {
    const { isElevated, endElevation } = useManagerElevation();
    const navigate = useNavigate();
    const [busy, setBusy] = useState(false);
    const [confirmed, setConfirmed] = useState(false);

    if (!isElevated || confirmed) {
        return children;
    }

    const handleConfirm = async () => {
        setBusy(true);
        try {
            await endElevation('pos');
            setConfirmed(true);
        } finally {
            setBusy(false);
        }
    };

    const handleCancel = () => {
        navigate('/mode-selection');
    };

    return (
        <LeaveElevationDialog
            isOpen
            busy={busy}
            onConfirm={handleConfirm}
            onCancel={handleCancel}
        />
    );
};

export default PosEntryGuard;
