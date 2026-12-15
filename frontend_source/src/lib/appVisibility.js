/** Home / profile module visibility. Empty or null preferences mean "show everything". */

export const HOME_APP_IDS = [
  'kiosk',
  'kds',
  'music',
  'host',
  'manager',
  'prep',
  'inventory',
  'menu-editor',
  'chef-panel',
  'mobile-kds',
  'kanban',
  'driver',
  'owner-settings',
];

export function isEmptyAppPreferences(visibleApps) {
  if (visibleApps == null) return true;
  if (Array.isArray(visibleApps)) return visibleApps.length === 0;
  return false;
}

export function isOwnerOrAdmin(user) {
  if (!user) return false;
  if (user.is_super_admin || user.isSuperAdmin || user.is_admin === true) return true;
  const level = String(user.access_level || '').toLowerCase();
  const role = String(user.role || '').toLowerCase();
  return ['owner', 'admin', 'super_admin', 'super-admin'].includes(level)
    || ['owner', 'admin', 'super_admin', 'super-admin'].includes(role);
}

export function isManagerEmployee(user) {
  if (!user) return false;
  if (isOwnerOrAdmin(user)) return true;
  const level = String(user.access_level || user.role || '').toLowerCase();
  return ['manager', 'admin', 'owner'].includes(level);
}

/**
 * Whether a home/profile module should be shown for this employee.
 * Owners/admins always see every module. Null or empty visible_apps shows all.
 */
export function isAppVisibleForUser(user, appId) {
  if (isOwnerOrAdmin(user)) return true;
  if (isEmptyAppPreferences(user?.visible_apps)) return true;
  if (!Array.isArray(user.visible_apps)) return true;
  return user.visible_apps.includes(appId);
}

/** Checkbox state for the profile editor: empty stored prefs → all boxes checked. */
export function selectedAppsForEditor(visibleApps, availableIds) {
  const all = Array.isArray(availableIds) ? availableIds : HOME_APP_IDS;
  if (isEmptyAppPreferences(visibleApps)) return [...all];
  return Array.isArray(visibleApps) ? [...visibleApps] : [...all];
}

/** Persist empty or a full selection as null (meaning "all"). */
export function visibleAppsForSave(selectedIds, availableIds) {
  const all = Array.isArray(availableIds) ? availableIds : HOME_APP_IDS;
  const selected = Array.isArray(selectedIds) ? selectedIds : [];
  if (selected.length === 0) return null;
  if (all.every((id) => selected.includes(id)) && selected.length >= all.length) return null;
  return selected;
}
