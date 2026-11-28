// @vitest-environment node
// "Label:+delta|Label:+delta" options format used by the b2b menu CSV exports.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach } from 'vitest';
import { parseMenuBuffer } from '../parse.js';
import { heuristicMapping } from '../mapping.js';
import { buildRows, parseOptions, resetIds, isImportable } from '../rows.js';
import { buildModifiers } from '../importer.js';

beforeEach(() => resetIds());

describe('parseOptions: Label:+delta|Label:+delta', () => {
  it('parses pipe-separated options with deltas', () => {
    expect(parseOptions("ארוחה (צ'יפס+שתייה):+25|קציצה נוספת 200ג:+0|לחמניה ללא גלוטן:+6")).toEqual([
      { name: "ארוחה (צ'יפס+שתייה)", price: 25 }, { name: 'קציצה נוספת 200ג', price: 0 }, { name: 'לחמניה ללא גלוטן', price: 6 },
    ]);
  });
  it('keeps digits inside the label and takes only the explicit delta', () => {
    expect(parseOptions('גודל פס 10-12 פרוסות:+0|קוטר 18:+45|קוטר 24:+145')).toEqual([
      { name: 'גודל פס 10-12 פרוסות', price: 0 }, { name: 'קוטר 18', price: 45 }, { name: 'קוטר 24', price: 145 },
    ]);
  });
  it('supports negative and decimal deltas, English labels and currency', () => {
    expect(parseOptions('Oat milk:+2.5|Discount:-1|Large:+3 ₪')).toEqual([
      { name: 'Oat milk', price: 2.5 }, { name: 'Discount', price: -1 }, { name: 'Large', price: 3 },
    ]);
  });
  it('slashes inside parentheses stay one literal option', () => {
    expect(parseOptions('סוג בייגל (רגיל/שומשום/בצל):+0')).toEqual([{ name: 'סוג בייגל (רגיל/שומשום/בצל)', price: 0 }]);
  });
  it('"Group:a / b / c:+0" becomes one option per choice, grouped', () => {
    const o = parseOptions("רוטב:צ'ילי בוטנים / רוטב הבית / ללא:+0");
    expect(o.map((x) => x.name)).toEqual(["צ'ילי בוטנים", 'רוטב הבית', 'ללא']);
    expect(o.every((x) => x.group === 'רוטב' && x.price === 0)).toBe(true);
  });
  it('legacy formats still work', () => {
    expect(parseOptions('חלב שיבולת +3, שוקולד +4')).toEqual([{ name: 'חלב שיבולת', price: 3 }, { name: 'שוקולד', price: 4 }]);
    expect(parseOptions('חלב סויה')).toEqual([{ name: 'חלב סויה', price: 0 }]);
    expect(parseOptions('')).toEqual([]);
  });
});

describe('buildModifiers with grouped choices', () => {
  it('additive group for priced extras + a single-choice group per label', () => {
    const row = { price: 40, sizes: [], options: [...parseOptions('ארוחה:+16|תוספת קציצה:+15'), ...parseOptions('רוטב:חריף / בלי:+0')] };
    const g = buildModifiers(row);
    expect(g.map((x) => x.name)).toEqual(['תוספות', 'רוטב']);
    expect(g[0].items.map((i) => i.price)).toEqual([16, 15]);
    expect(g[1]).toMatchObject({ type: 'replacement', maxSelection: 1, minSelection: 0 });
    expect(g[1].items.map((i) => i.name)).toEqual(['חריף', 'בלי']);
  });
});

describe('b2b CSV with options column', () => {
  const csv = 'name,category,price,description,options\n'
    + 'אולד סקול,בורגרים,62,"קציצה, חסה",ארוחה (צ\'יפס+שתייה):+16|תוספת קציצה 100ג:+15\n'
    + 'כנפיים,מנות,38,,"רוטב:צ\'ילי / הבית / ללא:+0"\n'
    + 'סלט,סלטים,,"בלי מחיר",\n';
  it('maps all five columns and never invents the missing price', () => {
    const t = parseMenuBuffer(new TextEncoder().encode(csv), 'b.csv').sheets[0];
    const m = heuristicMapping(t.headers, t.rows);
    expect(m.map((x) => x.field)).toEqual(['name', 'category', 'price', 'description', 'options']);
    const { rows } = buildRows(t, m);
    expect(rows[0].options.map((o) => o.price)).toEqual([16, 15]);
    expect(rows[1].options.map((o) => o.name)).toEqual(["צ'ילי", 'הבית', 'ללא']);
    expect(rows[2].price).toBeNull();
    expect(isImportable(rows[2])).toBe(false);
  });
});

// Optional: run against the real b2b exports when a directory is provided (not committed).
const dir = process.env.B2B_MENUS_DIR;
describe.skipIf(!dir || !fs.existsSync(dir || ''))('real b2b menu exports', () => {
  it('every file maps name/category/price/options and imports with no blocked rows', () => {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.csv'))) {
      const t = parseMenuBuffer(new Uint8Array(fs.readFileSync(path.join(dir, f))), f).sheets[0];
      const m = heuristicMapping(t.headers, t.rows);
      expect(m.map((x) => x.field), f).toEqual(['name', 'category', 'price', 'description', 'options']);
      const { rows } = buildRows(t, m);
      expect(rows.length, f).toBeGreaterThan(0);
      expect(rows.filter((r) => !isImportable(r)).length, f).toBe(0);
    }
  });
});
