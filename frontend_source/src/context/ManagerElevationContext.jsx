import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
    clearStoredElevation,
    endElevationSession,
    readStoredElevation,
    validateElevationToken,
    writeStoredElevation,
} from '@/lib/managerElevation';

const ManagerElevationContext = createContext({
    isElevated: false,
    employee: null,
    token: null,
    expiresAt: null,
    beginElevation: async () => false,
    endElevation: async () => {},
    refreshElevation: async () => {},
});

export const ManagerElevationProvider = ({ children }) => {
    const [token, setToken] = useState(null);
    const [expiresAt, setExpiresAt] = useState(null);
    const [employee, setEmployee] = useState(null);

    const applyValid = useCallback((result) => {
        setToken(result.token);
        setExpiresAt(result.expiresAt || null);
        setEmployee(result.employee || null);
        writeStoredElevation({ token: result.token, expiresAt: result.expiresAt || null });
    }, []);

    const clear = useCallback(() => {
        setToken(null);
        setExpiresAt(null);
        setEmployee(null);
        clearStoredElevation();
    }, []);

    const refreshElevation = useCallback(async () => {
        const stored = readStoredElevation();
        const candidate = stored?.token || token;
        if (!candidate) {
            clear();
            return false;
        }
        const result = await validateElevationToken(candidate);
        if (!result.ok) {
            clear();
            return false;
        }
        applyValid(result);
        return true;
    }, [token, applyValid, clear]);

    const beginElevation = useCallback(async ({ elevationToken, elevationExpiresAt, employee: emp }) => {
        if (!elevationToken) return false;
        writeStoredElevation({ token: elevationToken, expiresAt: elevationExpiresAt || null });
        const result = await validateElevationToken(elevationToken);
        if (!result.ok) {
            // Token just issued; if the RPC is not applied, do not fake elevation.
            clear();
            return false;
        }
        applyValid({
            ...result,
            employee: result.employee || emp || null,
            expiresAt: result.expiresAt || elevationExpiresAt,
        });
        return true;
    }, [applyValid, clear]);

    const endElevation = useCallback(async (reason = 'manual') => {
        const current = token || readStoredElevation()?.token;
        if (current) {
            await endElevationSession(current, reason);
        }
        clear();
    }, [token, clear]);

    useEffect(() => {
        refreshElevation();
        const onFocus = () => { refreshElevation(); };
        window.addEventListener('focus', onFocus);
        const interval = setInterval(refreshElevation, 5 * 60 * 1000);
        return () => {
            window.removeEventListener('focus', onFocus);
            clearInterval(interval);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const value = useMemo(() => ({
        isElevated: !!token,
        employee,
        token,
        expiresAt,
        beginElevation,
        endElevation,
        refreshElevation,
    }), [token, employee, expiresAt, beginElevation, endElevation, refreshElevation]);

    return (
        <ManagerElevationContext.Provider value={value}>
            {children}
        </ManagerElevationContext.Provider>
    );
};

export const useManagerElevation = () => useContext(ManagerElevationContext);

export default ManagerElevationContext;
