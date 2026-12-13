import { supabase } from '@/lib/supabase';

const MANAGER_ACCESS_LEVELS = new Set(['owner', 'admin', 'manager', 'super-admin', 'super_admin']);

/**
 * Whether an employee row may authorize manager-only actions.
 * access_level is stored with inconsistent casing ('Manager', 'owner', ...).
 * @param {object | null | undefined} employee
 * @returns {boolean}
 */
export function isManagerLevel(employee) {
    if (!employee) return false;
    if (employee.is_super_admin === true || employee.is_admin === true) return true;
    return MANAGER_ACCESS_LEVELS.has(String(employee.access_level || '').trim().toLowerCase());
}

/**
 * Business the current session operates on.
 * @param {object | null | undefined} currentUser
 * @returns {string | null}
 */
export function resolveBusinessId(currentUser) {
    if (currentUser?.business_id) return currentUser.business_id;
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem('business_id') || localStorage.getItem('businessId') || null;
}

/**
 * Find a manager-level employee with this PIN inside a single business.
 * Never searches across businesses. Throws when the lookup itself fails so
 * callers can fail closed instead of granting access.
 * @param {string} pin
 * @param {string | null} businessId
 * @returns {Promise<object | null>}
 */
export async function findManagerByPin(pin, businessId) {
    const cleanPin = String(pin ?? '').trim();
    if (!cleanPin || !businessId) return null;

    const { data, error } = await supabase
        .from('employees')
        .select('id, name, access_level, is_admin, is_super_admin')
        .eq('business_id', businessId)
        .eq('pin_code', cleanPin);

    if (error) throw error;
    return (data || []).find(isManagerLevel) || null;
}
