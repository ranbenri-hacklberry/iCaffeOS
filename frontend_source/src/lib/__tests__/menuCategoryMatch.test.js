import { describe, expect, it } from 'vitest';
import { itemMatchesActiveCategory } from '@/lib/menuCategoryMatch';

describe('itemMatchesActiveCategory', () => {
    const hotEn = { id: '10a84c1e-87f6-d182-f45e-931ce3b43bef', name: 'Hot Drinks', name_he: 'שתיה חמה', db_name: 'Hot Drinks' };
    const hotHe = { id: '21a8b6a2-ea32-4109-bf71-9abea8c1a01a', name: 'שתיה חמה', name_he: 'שתיה חמה', db_name: 'שתיה חמה' };
    const map = new Map([
        [hotEn.id, hotEn.id],
        [hotHe.id, hotEn.id],
        ['שתיה חמה', hotEn.id],
        ['Hot Drinks', hotEn.id],
    ]);
    const cats = [hotEn, hotHe];

    it('matches items whose category_id is the Hebrew duplicate when the tab is the English representative', () => {
        const item = { id: 9070, name: 'אספרסו', category: hotHe.id, category_id: hotHe.id, db_category: 'שתיה חמה', displayCategory: hotEn.id };
        expect(itemMatchesActiveCategory(item, hotEn.id, map, cats)).toBe(true);
    });

    it('matches items that only have the Hebrew category name and a null category_id', () => {
        const item = { id: 1, name: 'הפוך', category: 'שתיה חמה', category_id: null, db_category: 'שתיה חמה' };
        expect(itemMatchesActiveCategory(item, hotEn.id, map, cats)).toBe(true);
    });

    it('does not match a cold drink to the hot tab', () => {
        const item = { id: 2, name: 'קפה קר', category: 'שתיה קרה', db_category: 'שתיה קרה' };
        expect(itemMatchesActiveCategory(item, hotEn.id, map, cats)).toBe(false);
    });
});
