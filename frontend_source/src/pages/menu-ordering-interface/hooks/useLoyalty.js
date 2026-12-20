import { useState, useEffect, useMemo, useCallback } from 'react';
import { getLoyaltyCount } from '../../../lib/loyalty';
import {
    cartDrinkPrices,
    freeDrinksDiscount,
    simulateDrinkCard,
    stampsBeforeOrder,
    stampsOnCard
} from '../../../lib/loyaltyCard';

/**
 * Custom hook for loyalty management (9+1 drink card, see lib/loyaltyCard.js)
 * Handles loyalty points and the free-drink discount for the cart
 */
export const useLoyalty = ({
    currentCustomer,
    currentUser,
    cartItems,
    isEditMode = false,
    editingOrderData = null
}) => {
    const [loyaltyPoints, setLoyaltyPoints] = useState(0);
    const [loyaltyDiscount, setLoyaltyDiscount] = useState(0);
    const [loyaltyFreeItemsCount, setLoyaltyFreeItemsCount] = useState(0);

    // Fetch loyalty count when customer changes
    useEffect(() => {
        const fetchLoyalty = async () => {
            const phoneNumber = currentCustomer?.phone_number || currentCustomer?.phone;
            if (phoneNumber) {
                // OPTIMISTIC: Set points from currentCustomer if available before fetching
                if (currentCustomer.loyalty_coffee_count !== undefined) {
                    setLoyaltyPoints(currentCustomer.loyalty_coffee_count);
                    console.log('✨ Optimistic loyalty set:', currentCustomer.loyalty_coffee_count);
                }

                try {
                    const { points } = await getLoyaltyCount(phoneNumber, currentUser);
                    setLoyaltyPoints(points);
                    console.log('🎁 Fetched loyalty:', { points }, 'for phone:', phoneNumber);
                } catch (error) {
                    console.error('Failed to fetch loyalty:', error);
                    // Don't reset to 0 if we have optimistic points
                    if (currentCustomer.loyalty_coffee_count === undefined) {
                        setLoyaltyPoints(0);
                    }
                }
            } else {
                setLoyaltyPoints(0);
            }
        };
        fetchLoyalty();
    }, [currentCustomer, currentUser]);

    // Stamps on the customer's current card (0-9). In edit mode, coffees of the original order
    // are taken back off the card if the order was already paid (loyalty was already processed).
    const adjustedLoyaltyPoints = useMemo(() => {
        if (!isEditMode || !editingOrderData?.isPaid) return stampsOnCard(loyaltyPoints);

        const originalCoffeeCount = editingOrderData.originalItems
            ?.filter(i => i.is_hot_drink)
            ?.reduce((sum, i) => sum + i.quantity, 0) || 0;

        return stampsBeforeOrder(loyaltyPoints, originalCoffeeCount);
    }, [loyaltyPoints, isEditMode, editingOrderData]);

    const drinkPrices = useMemo(() => cartDrinkPrices(cartItems), [cartItems]);

    // Calculate discount based on cart items and loyalty
    useEffect(() => {
        // In edit mode with original discount, PRESERVE the original discount
        if (isEditMode && editingOrderData?.originalLoyaltyDiscount > 0) {
            setLoyaltyDiscount(editingOrderData.originalLoyaltyDiscount);
            setLoyaltyFreeItemsCount(editingOrderData.originalRedeemedCount || 0);
            console.log('🎁 Preserving original discount in edit mode:', editingOrderData.originalLoyaltyDiscount);
            return;
        }

        const { freeDrinks } = simulateDrinkCard(adjustedLoyaltyPoints, drinkPrices.length);
        setLoyaltyDiscount(freeDrinksDiscount(drinkPrices, freeDrinks));
        setLoyaltyFreeItemsCount(freeDrinks);
    }, [drinkPrices, isEditMode, editingOrderData, adjustedLoyaltyPoints]);

    // Refresh loyalty data
    const refreshLoyalty = useCallback(async (phone) => {
        if (!phone) return { points: 0 };

        try {
            const { points } = await getLoyaltyCount(phone, currentUser);
            setLoyaltyPoints(points);
            return { points };
        } catch (error) {
            console.error('Failed to refresh loyalty:', error);
            return { points: 0 };
        }
    }, [currentUser]);

    return {
        // State
        loyaltyPoints,
        loyaltyDiscount,
        loyaltyFreeItemsCount,
        adjustedLoyaltyPoints,

        // Actions
        setLoyaltyPoints,
        setLoyaltyDiscount,
        setLoyaltyFreeItemsCount,
        refreshLoyalty
    };
};

export default useLoyalty;
