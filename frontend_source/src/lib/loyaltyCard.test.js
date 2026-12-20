import { describe, it, expect } from 'vitest';
import {
    stampsOnCard,
    stampsBeforeOrder,
    simulateDrinkCard,
    freeDrinksDiscount,
    cartDrinkPrices
} from './loyaltyCard';

describe('9+1 drink card', () => {
    it('reads the stamps on the current card from an ever-growing balance', () => {
        expect(stampsOnCard(0)).toBe(0);
        expect(stampsOnCard(9)).toBe(9);
        expect(stampsOnCard(10)).toBe(0);
        expect(stampsOnCard(23)).toBe(3);
        expect(stampsOnCard(-4)).toBe(0);
        expect(stampsOnCard(undefined)).toBe(0);
    });

    it('gives the 10th drink free and nothing else', () => {
        expect(simulateDrinkCard(9, 1)).toEqual({ freeDrinks: 1, stampsAfter: 0 });
        expect(simulateDrinkCard(8, 1)).toEqual({ freeDrinks: 0, stampsAfter: 9 });
        expect(simulateDrinkCard(5, 15)).toEqual({ freeDrinks: 2, stampsAfter: 0 });
        expect(simulateDrinkCard(0, 0)).toEqual({ freeDrinks: 0, stampsAfter: 0 });
    });

    it('does not hand out a second free drink at a stored balance of 10 (regression)', () => {
        // The purchase that reached 10 already included the free drink.
        expect(simulateDrinkCard(10, 1)).toEqual({ freeDrinks: 0, stampsAfter: 1 });
        // Previously every following drink was free once the balance passed 10.
        expect(simulateDrinkCard(11, 1).freeDrinks).toBe(0);
        expect(simulateDrinkCard(19, 1).freeDrinks).toBe(1);
    });

    it('takes an already-credited order back off the card when it is edited', () => {
        expect(stampsBeforeOrder(5, 3)).toBe(2);
        expect(stampsBeforeOrder(12, 3)).toBe(9);
        expect(stampsBeforeOrder(2, 3)).toBe(9);
        // Re-simulating the edited order reproduces the original free drink.
        expect(simulateDrinkCard(stampsBeforeOrder(12, 3), 3).freeDrinks).toBe(1);
    });

    it('discounts the cheapest drinks', () => {
        expect(freeDrinksDiscount([14, 9, 12], 1)).toBe(9);
        expect(freeDrinksDiscount([14, 9, 12], 2)).toBe(21);
        expect(freeDrinksDiscount([14], 3)).toBe(14);
        expect(freeDrinksDiscount([14, 9], 0)).toBe(0);
    });

    it('expands cart quantities into one price per hot drink', () => {
        const cart = [
            { is_hot_drink: true, price: 12, quantity: 2 },
            { is_hot_drink: false, price: 30, quantity: 1 },
            { is_hot_drink: true, price: 9 }
        ];
        expect(cartDrinkPrices(cart)).toEqual([12, 12, 9]);
    });
});
