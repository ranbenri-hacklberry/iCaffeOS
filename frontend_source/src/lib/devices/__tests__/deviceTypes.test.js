import { describe, it, expect } from 'vitest';
import { DEVICE_TYPES, normalizeDeviceType, lockRedirect, landingRedirect, deviceTypeLabel } from '../deviceTypes';

describe('device types', () => {
  it('has the four types with Hebrew labels', () => {
    expect(DEVICE_TYPES.map((d) => d.id)).toEqual(['full', 'waiter', 'host', 'kitchen']);
    expect(deviceTypeLabel('waiter')).toBe('מלצר נייד');
    expect(deviceTypeLabel('kitchen')).toBe('מטבח');
  });
  it('unknown types fall back to full', () => {
    expect(normalizeDeviceType('x')).toBe('full');
    expect(normalizeDeviceType(undefined)).toBe('full');
  });
});

describe('lockRedirect (waiter is locked, others are not)', () => {
  it('locks waiter to /waiter', () => {
    for (const p of ['/', '/mode-selection', '/owner-settings', '/menu-ordering-interface', '/kds', '/tables', '/kiosk', '/waiter-evil'])
      expect(lockRedirect('waiter', p)).toBe('/waiter');
  });
  it('lets waiter reach the shell, login and auth callback', () => {
    for (const p of ['/waiter', '/waiter/x', '/login', '/auth/callback', '/pair']) expect(lockRedirect('waiter', p)).toBeNull();
  });
  it('never locks full / host / kitchen', () => {
    for (const t of ['full', 'host', 'kitchen', undefined]) expect(lockRedirect(t, '/owner-settings')).toBeNull();
  });
});

describe('landingRedirect', () => {
  it('host lands on the table map, kitchen on KDS, waiter on /waiter, full nowhere', () => {
    expect(landingRedirect('host', '/')).toBe('/tables');
    expect(landingRedirect('kitchen', '/mode-selection')).toBe('/kds');
    expect(landingRedirect('waiter', '/')).toBe('/waiter');
    expect(landingRedirect('full', '/')).toBeNull();
  });
  it('only on the root, only once per session, never over an explicit POS link', () => {
    expect(landingRedirect('host', '/owner-settings')).toBeNull();
    expect(landingRedirect('host', '/', { visited: true })).toBeNull();
    expect(landingRedirect('kitchen', '/', { explicitPos: true })).toBeNull();
  });
});
