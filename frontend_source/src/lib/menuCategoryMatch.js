export function itemMatchesActiveCategory(item, activeCategory, representativeMap, categoryList = []) {
    if (!activeCategory) return false;
    const map = representativeMap || new Map();
    const activeRep = map.get(String(activeCategory)) || String(activeCategory);
    const candidates = [
        item?.displayCategory,
        item?.category,
        item?.category_id,
        item?.db_category,
    ].filter((value) => value !== undefined && value !== null && value !== '');
    for (const value of candidates) {
        const rep = map.get(String(value)) || String(value);
        if (rep === activeRep || String(value) === String(activeCategory)) return true;
    }
    const activeCat = (categoryList || []).find((cat) => String(cat.id) === String(activeCategory) || String(cat.id) === String(activeRep));
    if (activeCat) {
        const names = [activeCat.name_he, activeCat.name, activeCat.db_name].filter(Boolean).map((n) => String(n).trim());
        const itemName = String(item?.db_category || item?.categoryName || '').trim();
        if (itemName && names.includes(itemName)) return true;
    }
    return false;
}
