import { describe, it, expect } from 'vitest';
import {
  buildChefAiTemplate,
  parseChefDishImport,
  extractFirstJsonObject,
  MAX_BYO_AI_PAYLOAD_BYTES,
} from '../byoAi';
import sabichFixture from '../__fixtures__/sabich-bowl.json';

describe('byoAi.ts — schema validation and template builder', () => {
  it('accepts the sabich-bowl fixture', () => {
    const res = parseChefDishImport(JSON.stringify(sabichFixture));
    expect(res.ok).toBe(true);
    expect(res.data?.dish_name_he).toBe('קערת סביח מפורקת');
    expect(res.data?.ingredients).toHaveLength(5);
  });

  it('extracts JSON wrapped in markdown fences and prose', () => {
    const wrapped = `הנה המנה שביקשת:\n\`\`\`json\n${JSON.stringify(sabichFixture)}\n\`\`\`\nבהצלחה!`;
    expect(extractFirstJsonObject(wrapped)).not.toBeNull();
    const res = parseChefDishImport(wrapped);
    expect(res.ok).toBe(true);
  });

  it('coerces "60g" when unit is "g" and rejects "60g" when unit is "ml"', () => {
    const good = structuredClone(sabichFixture) as any;
    good.ingredients[0].quantity = '60g';
    expect(parseChefDishImport(JSON.stringify(good)).ok).toBe(true);

    const bad = structuredClone(sabichFixture) as any;
    bad.ingredients[0].quantity = '60g';
    bad.ingredients[0].unit = 'ml';
    const resBad = parseChefDishImport(JSON.stringify(bad));
    expect(resBad.ok).toBe(false);
    expect(resBad.errors?.[0].path).toContain('ingredients.0.quantity');
  });

  it('rejects unknown keys (.strict), missing fields, negative/NaN qty, >30 ingredients, and >64KB', () => {
    const extraKey = { ...sabichFixture, secret_price: 99 };
    expect(parseChefDishImport(JSON.stringify(extraKey)).ok).toBe(false);

    const missingName = { ...sabichFixture, dish_name_he: undefined };
    expect(parseChefDishImport(JSON.stringify(missingName)).ok).toBe(false);

    const negQty = structuredClone(sabichFixture) as any;
    negQty.ingredients[0].quantity = -5;
    expect(parseChefDishImport(JSON.stringify(negQty)).ok).toBe(false);

    const tooMany = structuredClone(sabichFixture) as any;
    tooMany.ingredients = Array.from({ length: 31 }, (_, i) => ({
      ...sabichFixture.ingredients[0],
      name_he: `רכיב ${i}`,
    }));
    expect(parseChefDishImport(JSON.stringify(tooMany)).ok).toBe(false);

    const huge = 'x'.repeat(MAX_BYO_AI_PAYLOAD_BYTES + 10);
    expect(parseChefDishImport(huge).ok).toBe(false);
  });

  it('builds template with filled placeholders and no prices/stock', () => {
    const tpl = buildChefAiTemplate({
      dishName: 'סביח',
      category: 'ארוחות בוקר',
      inventoryNames: ['טחינה גולמית', 'עלי רוקט'],
    });
    expect(tpl).toContain('Dish: סביח   Category: ארוחות בוקר   Portions: 1');
    expect(tpl).toContain('טחינה גולמית, עלי רוקט');
    expect(tpl).toContain('"schema":"icaffeos.chef_dish.v1"');
    expect(tpl).not.toContain('cost_per_unit');
  });
});
