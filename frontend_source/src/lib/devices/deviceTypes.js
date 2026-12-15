/**
 * Connected-device types (Settings → מכשירים מחוברים).
 * The type only decides the default landing screen and, for `waiter`, the locked shell.
 *
 *   full    קופה מלאה   all options, lands where the app lands today (no redirect)
 *   waiter  מלצר נייד   table map + POS scoped to a table; nothing else is reachable
 *   host    מארחת       table map / seating, keeps every option (can leave the map)
 *   kitchen מטבח        lands on the KDS, keeps every option
 */
export const DEVICE_TYPES = [
  { id: 'full', label: 'קופה מלאה', hint: 'כל האפשרויות. נפתח במסך הראשי כרגיל.', landing: null },
  { id: 'waiter', label: 'מלצר נייד', hint: 'מפת שולחנות ← הזמנה לשולחן. בלי תפריט ראשי ובלי ניווט למסכים אחרים.', landing: '/waiter' },
  { id: 'host', label: 'מארחת', hint: 'נפתח על מפת השולחנות / הושבה. כל האפשרויות זמינות.', landing: '/tables' },
  { id: 'kitchen', label: 'מטבח', hint: 'נפתח על מסך המטבח (KDS). כל האפשרויות זמינות.', landing: '/kds' },
];

export const DEFAULT_DEVICE_TYPE = 'full';
export const isDeviceType = (t) => DEVICE_TYPES.some((d) => d.id === t);
export const normalizeDeviceType = (t) => (isDeviceType(t) ? t : DEFAULT_DEVICE_TYPE);
export const deviceTypeLabel = (t) => DEVICE_TYPES.find((d) => d.id === t)?.label || DEVICE_TYPES[0].label;

export const WAITER_HOME = '/waiter';
// Paths a locked waiter device may still reach (login must work; OAuth callback returns here).
// /pair stays reachable so a device that was just paired as waiter can show its confirmation; a code only exists if staff issued it.
const WAITER_ALLOWED = ['/waiter', '/login', '/auth/callback', '/pair', '/t'];
const underPath = (pathname, base) => pathname === base || pathname.startsWith(`${base}/`);

/** Waiter devices are locked to the waiter shell. Returns the redirect target or null. */
export function lockRedirect(type, pathname) {
  if (normalizeDeviceType(type) !== 'waiter') return null;
  return WAITER_ALLOWED.some((p) => underPath(pathname, p)) ? null : WAITER_HOME;
}

/**
 * First visit of the session to the app root (or the post-login home) goes to the type's landing.
 * `visited` is true once the redirect already happened this session, so "home" buttons are never trapped.
 */
export function landingRedirect(type, pathname, { visited = false, explicitPos = false } = {}) {
  const t = normalizeDeviceType(type);
  if (visited || explicitPos) return null;
  if (pathname !== '/' && pathname !== '/mode-selection') return null;
  if (t === 'host') return '/tables';
  if (t === 'kitchen') return '/kds';
  if (t === 'waiter') return WAITER_HOME;
  return null;
}
