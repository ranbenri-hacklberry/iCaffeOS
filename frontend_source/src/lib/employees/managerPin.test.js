import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
    table: null,
    filters: [],
    response: { data: [], error: null },
}));

vi.mock('@/lib/supabase', () => {
    const builder = {
        select: () => builder,
        eq: (column, value) => {
            state.filters.push([column, value]);
            return builder;
        },
        then: (resolve, reject) => Promise.resolve(state.response).then(resolve, reject),
    };
    return {
        supabase: {
            from: (table) => {
                state.table = table;
                return builder;
            },
        },
    };
});

import { findManagerByPin, isManagerLevel, resolveBusinessId } from './managerPin';

describe('isManagerLevel', () => {
    it('accepts manager-level roles regardless of casing', () => {
        ['Manager', 'manager', 'Owner', 'ADMIN', 'super-admin'].forEach((access_level) => {
            expect(isManagerLevel({ access_level })).toBe(true);
        });
    });

    it('accepts admin and super admin flags', () => {
        expect(isManagerLevel({ access_level: 'Worker', is_admin: true })).toBe(true);
        expect(isManagerLevel({ access_level: 'Worker', is_super_admin: true })).toBe(true);
    });

    it('rejects regular staff and missing rows', () => {
        expect(isManagerLevel({ access_level: 'Worker' })).toBe(false);
        expect(isManagerLevel({ access_level: 'staff' })).toBe(false);
        expect(isManagerLevel({})).toBe(false);
        expect(isManagerLevel(null)).toBe(false);
    });
});

describe('findManagerByPin', () => {
    beforeEach(() => {
        state.table = null;
        state.filters = [];
        state.response = { data: [], error: null };
    });

    it('only searches inside the given business', async () => {
        state.response = { data: [{ id: 'm-1', access_level: 'Manager' }], error: null };

        const manager = await findManagerByPin('1234', 'biz-a');

        expect(manager).toEqual({ id: 'm-1', access_level: 'Manager' });
        expect(state.table).toBe('employees');
        expect(state.filters).toContainEqual(['business_id', 'biz-a']);
        expect(state.filters).toContainEqual(['pin_code', '1234']);
    });

    it('does not authorize a matching PIN that belongs to regular staff', async () => {
        state.response = { data: [{ id: 'w-1', access_level: 'Worker' }], error: null };

        await expect(findManagerByPin('1234', 'biz-a')).resolves.toBeNull();
    });

    it('never queries without a business context', async () => {
        await expect(findManagerByPin('1234', null)).resolves.toBeNull();
        await expect(findManagerByPin('', 'biz-a')).resolves.toBeNull();
        expect(state.table).toBeNull();
    });

    it('throws when the lookup fails so callers can fail closed', async () => {
        state.response = { data: null, error: new Error('network down') };

        await expect(findManagerByPin('1234', 'biz-a')).rejects.toThrow('network down');
    });
});

describe('resolveBusinessId', () => {
    beforeEach(() => localStorage.clear());

    it('prefers the session business', () => {
        localStorage.setItem('business_id', 'stored-biz');
        expect(resolveBusinessId({ business_id: 'session-biz' })).toBe('session-biz');
    });

    it('falls back to the stored device business', () => {
        localStorage.setItem('businessId', 'stored-biz');
        expect(resolveBusinessId(null)).toBe('stored-biz');
    });

    it('returns null when nothing is known', () => {
        expect(resolveBusinessId({})).toBeNull();
    });
});
