import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const loyalty = vi.hoisted(() => ({ points: 0 }));

vi.mock('../../../lib/loyalty', () => ({
    getLoyaltyCount: vi.fn(async () => ({ points: loyalty.points, freeCoffees: Math.floor(loyalty.points / 10) }))
}));

import { useLoyalty } from './useLoyalty';

const customer = { phone_number: '0501234567', name: 'Dana' };
const user = { business_id: 'biz-1' };
const latte = (quantity = 1) => ({ id: 'latte', is_hot_drink: true, price: 14, quantity });

async function renderLoyalty(points, cartItems) {
    loyalty.points = points;
    const hook = renderHook(() => useLoyalty({ currentCustomer: customer, currentUser: user, cartItems }));
    await waitFor(() => expect(hook.result.current.loyaltyPoints).toBe(points));
    return hook.result;
}

describe('useLoyalty (9+1 card)', () => {
    beforeEach(() => {
        loyalty.points = 0;
    });

    it('gives the 10th drink free', async () => {
        const result = await renderLoyalty(9, [latte()]);
        await waitFor(() => expect(result.current.loyaltyFreeItemsCount).toBe(1));
        expect(result.current.loyaltyDiscount).toBe(14);
        expect(result.current.adjustedLoyaltyPoints).toBe(9);
    });

    it('does not give a free drink at a stored balance of 10', async () => {
        const result = await renderLoyalty(10, [latte()]);
        await waitFor(() => expect(result.current.adjustedLoyaltyPoints).toBe(0));
        expect(result.current.loyaltyFreeItemsCount).toBe(0);
        expect(result.current.loyaltyDiscount).toBe(0);
    });

    it('keeps counting on the current card for balances above 10', async () => {
        const result = await renderLoyalty(19, [latte(2)]);
        await waitFor(() => expect(result.current.loyaltyFreeItemsCount).toBe(1));
        expect(result.current.loyaltyDiscount).toBe(14);
    });
});
