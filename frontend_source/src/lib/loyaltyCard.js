/**
 * 9+1 drink card: every 10th hot drink is free, at the purchase that completes the card.
 *
 * loyalty_cards.points_balance is not reset by handle_loyalty_purchase, so it grows past 10
 * (and get_exact_loyalty_balance reports points_balance / 10 as "free coffees"). The free drink
 * for each completed card was already given at that purchase, so only the stamps on the
 * current card count; adding the stored "free coffees" on top gave the same drink twice.
 */
export const CARD_SIZE = 10;

const toInt = (value) => Math.trunc(Number(value) || 0);

/** Stamps on the customer's current card (0-9) for a stored points balance. */
export function stampsOnCard(pointsBalance) {
    return Math.max(0, toInt(pointsBalance)) % CARD_SIZE;
}

/**
 * Stamps the card had before an order that was already credited, e.g. when that order is
 * being edited: the order's drinks are taken back off the card, wrapping to the previous card.
 */
export function stampsBeforeOrder(pointsBalance, orderDrinks) {
    const stamps = stampsOnCard(pointsBalance) - Math.max(0, toInt(orderDrinks));
    return ((stamps % CARD_SIZE) + CARD_SIZE) % CARD_SIZE;
}

/** How many drinks in the cart are free, and the stamps left on the card afterwards. */
export function simulateDrinkCard(startStamps, drinksInCart) {
    const total = stampsOnCard(startStamps) + Math.max(0, toInt(drinksInCart));
    return {
        freeDrinks: Math.floor(total / CARD_SIZE),
        stampsAfter: total % CARD_SIZE
    };
}

/** The free drinks are the cheapest drinks in the cart. */
export function freeDrinksDiscount(drinkPrices, freeDrinks) {
    const sorted = drinkPrices.map(price => Number(price) || 0).sort((a, b) => a - b);
    return sorted
        .slice(0, Math.min(Math.max(0, toInt(freeDrinks)), sorted.length))
        .reduce((sum, price) => sum + price, 0);
}

/** Unit prices of the hot drinks in the cart, one entry per drink. */
export function cartDrinkPrices(cartItems = []) {
    const prices = [];
    for (const item of cartItems) {
        if (!item?.is_hot_drink) continue;
        const quantity = Math.max(0, toInt(item.quantity ?? 1));
        for (let i = 0; i < quantity; i++) prices.push(Number(item.price) || 0);
    }
    return prices;
}
