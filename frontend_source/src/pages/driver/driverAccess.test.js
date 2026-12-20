import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

import { canUseDriverScreen } from './driverAccess';

describe('canUseDriverScreen', () => {
    it('allows drivers and managers', () => {
        expect(canUseDriverScreen({ id: 'e1', access_level: 'staff' }, { is_driver: true })).toBe(true);
        expect(canUseDriverScreen({ id: 'e1', is_driver: true })).toBe(true);
        expect(canUseDriverScreen({ id: 'e2', access_level: 'Manager' })).toBe(true);
        expect(canUseDriverScreen({ id: 'e3', role: 'owner' })).toBe(true);
        expect(canUseDriverScreen({ id: 'e4', is_admin: true })).toBe(true);
    });

    it('refuses other staff and anonymous sessions', () => {
        expect(canUseDriverScreen({ id: 'e5', access_level: 'staff' }, { is_driver: false })).toBe(false);
        expect(canUseDriverScreen({ id: 'e5', role: 'barista' }, null)).toBe(false);
        expect(canUseDriverScreen(null, { is_driver: true })).toBe(false);
    });
});
