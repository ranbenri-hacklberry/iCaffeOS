import { isManagerLevel } from '@/lib/employees/managerPin';

/**
 * The driver screen lists every delivery with customer phones and addresses, so it is for
 * employees flagged is_driver and for managers. The login RPC returns access_level as "role"
 * and does not return is_driver, so the caller passes the employee row when it has one.
 */
export function canUseDriverScreen(user, employeeRecord = null) {
    if (!user?.id) return false;
    if (isManagerLevel(user) || isManagerLevel({ access_level: user.role })) return true;
    return user.is_driver === true || employeeRecord?.is_driver === true;
}
