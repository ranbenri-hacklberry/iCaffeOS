import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import {
  isAppVisibleForUser,
  isEmptyAppPreferences,
  isOwnerOrAdmin,
  selectedAppsForEditor,
  visibleAppsForSave,
} from '../appVisibility';

const here = dirname(fileURLToPath(import.meta.url));

describe('app visibility defaults', () => {
  const owner = { name: 'רני', access_level: 'owner', is_admin: true, role: 'MANAGER', visible_apps: ['kiosk', 'kds'] };

  it('treats null and empty arrays as show-everything', () => {
    expect(isEmptyAppPreferences(null)).toBe(true);
    expect(isEmptyAppPreferences([])).toBe(true);
    expect(isEmptyAppPreferences(['kiosk'])).toBe(false);
    expect(isAppVisibleForUser({ visible_apps: null }, 'music')).toBe(true);
    expect(isAppVisibleForUser({ visible_apps: [] }, 'music')).toBe(true);
  });

  it('shows every home module for owners and admins, including music, without checkboxes', () => {
    expect(isOwnerOrAdmin(owner)).toBe(true);
    expect(isAppVisibleForUser(owner, 'music')).toBe(true);
    expect(isAppVisibleForUser(owner, 'kiosk')).toBe(true);
    expect(isAppVisibleForUser({ is_admin: true, visible_apps: [] }, 'menu-editor')).toBe(true);
  });

  it('honors an explicit list for regular staff', () => {
    const staff = { access_level: 'cashier', visible_apps: ['kiosk'] };
    expect(isAppVisibleForUser(staff, 'kiosk')).toBe(true);
    expect(isAppVisibleForUser(staff, 'music')).toBe(false);
  });

  it('maps empty saved prefs to all checkboxes, and saves all/empty as null', () => {
    expect(selectedAppsForEditor(null, ['kiosk', 'music'])).toEqual(['kiosk', 'music']);
    expect(selectedAppsForEditor([], ['kiosk', 'music'])).toEqual(['kiosk', 'music']);
    expect(visibleAppsForSave([], ['kiosk', 'music'])).toBeNull();
    expect(visibleAppsForSave(['kiosk', 'music'], ['kiosk', 'music'])).toBeNull();
    expect(visibleAppsForSave(['kiosk'], ['kiosk', 'music'])).toEqual(['kiosk']);
  });
});

describe('home and approval source', () => {
  it('renders iPad frames and a music card on the home launcher', () => {
    const dash = readFileSync(join(here, '../../pages/login/HierarchicalDashboard.jsx'), 'utf8');
    const tile = readFileSync(join(here, '../../components/HomeStationTile.jsx'), 'utf8');
    expect(dash).toContain('isAppVisibleForUser');
    expect(dash).toContain("isAppVisible('music')");
    expect(dash).toContain('t.musicTitle');
    expect(dash).toContain('prefetchPosChunk');
    expect(tile).toContain('IpadDeviceFrame');
    expect(tile).toContain('ipad-device-frame');
  });

  it('drops the PIN path from manager approval and uses session or SMS OTP', () => {
    const src = readFileSync(join(here, '../../pages/approve/ManagerApprovePage.jsx'), 'utf8');
    expect(src).toContain('PhoneOtpForm');
    expect(src).toContain('approve-one-tap');
    expect(src).toContain('findEmployeeForAuthUser');
    expect(src).not.toContain('needsPin');
    expect(src).not.toContain('pinFailureMessage');
    expect(src).not.toContain('PIN שגוי');
    expect(src).not.toContain('approve-pin-form');
    expect(src).toContain('אשר עם טביעת אצבע או זיהוי פנים');
  });

  it('does not block the POS behind the full-screen menu splash', () => {
    const src = readFileSync(join(here, '../../pages/menu-ordering-interface/index.jsx'), 'utf8');
    expect(src).not.toContain('מכינים את התפריט');
    expect(src).not.toContain('SMART ORDERING');
    expect(src).toContain('pos-menu-skeleton');
    expect(src).toContain('pos-menu-ready');
    const hook = readFileSync(join(here, '../../pages/menu-ordering-interface/hooks/useMenuItems.js'), 'utf8');
    expect(hook).toContain('readMenuSnapshotSync');
    expect(hook).toContain('writeMenuSnapshot');
  });
});
