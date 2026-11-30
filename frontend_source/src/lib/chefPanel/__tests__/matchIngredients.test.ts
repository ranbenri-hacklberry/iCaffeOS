import { describe, it, expect } from 'vitest';
import { normalizeIngredientName, matchImportedIngredients } from '../matchIngredients';

describe('matchIngredients.ts', () => {
  it('normalizes niqqud, geresh variants, and final Hebrew letters', () => {
    expect(normalizeIngredientName('טְחִינָה גּוֹלְמִית')).toBe('טחינה גולמית');
    expect(normalizeIngredientName('מלפפון')).toBe('מלפפונ');
    expect(normalizeIngredientName("ג'ינג'ר")).toBe('גינגר');
  });

  it('matches exact and normalized names when units are compatible', () => {
    const inv = [
      { id: 1, name: 'טחינה גולמית', unit: 'ק"ג' },
      { id: 2, name: 'עלי רוקט', unit: 'גרם' },
    ];
    const [r1, r2] = matchImportedIngredients(
      [
        { name_he: 'טחינה גולמית', quantity: 60, unit: 'g' },
        { name_he: 'עֲלֵי רוֹקֶט', quantity: 25, unit: 'g' },
      ],
      inv
    );
    expect(r1.status).toBe('matched');
    expect(r1.bestItem?.id).toBe(1);
    expect(r2.status).toBe('matched');
    expect(r2.bestItem?.id).toBe(2);
  });

  it('blocks auto-match when unit dimension mismatches (ml vs g)', () => {
    const inv = [{ id: 1, name: 'חלב סויה', unit: 'liter' }];
    const [res] = matchImportedIngredients(
      [{ name_he: 'חלב סויה', quantity: 100, unit: 'g' }],
      inv
    );
    expect(res.status).not.toBe('matched');
  });

  it('supports ambiguous fuzzy candidates and saved aliases', () => {
    const inv = [
      { id: 10, name: 'גבינת פטה עיזים', unit: 'ק"ג' },
      { id: 11, name: 'גבינת פטה בקר', unit: 'ק"ג' },
    ];
    const [amb] = matchImportedIngredients([{ name_he: 'גבינת פטה', quantity: 50, unit: 'g' }], inv);
    expect(amb.status).toBe('ambiguous');
    expect(amb.candidates.length).toBeGreaterThanOrEqual(2);

    const [aliased] = matchImportedIngredients(
      [{ name_he: 'פטה', quantity: 50, unit: 'g' }],
      inv,
      { [normalizeIngredientName('פטה')]: 10 }
    );
    expect(aliased.status).toBe('matched');
    expect(aliased.bestItem?.id).toBe(10);
  });
});
