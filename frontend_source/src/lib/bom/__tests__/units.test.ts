import { describe, it, expect } from 'vitest';
import { normalizeUnit, inferItemBaseUnit, toStock, formatQtyHe, costOfLine } from '../units';

describe('units.ts — normalizeUnit & toStock', () => {
  it('normalizes every unit string found in scarlet-zodiac', () => {
    expect(normalizeUnit('unit')).toBe('unit');
    expect(normalizeUnit('kg')).toBe('g');
    expect(normalizeUnit('גרם')).toBe('g');
    expect(normalizeUnit('grams')).toBe('g');
    expect(normalizeUnit('ק"ג')).toBe('g');
    expect(normalizeUnit('יח׳')).toBe('unit');
    expect(normalizeUnit('liter')).toBe('ml');
    expect(normalizeUnit('L')).toBe('ml');
    expect(normalizeUnit('מ"ל')).toBe('ml');
  });

  it('returns null for package units without explicit base_per_stock_unit', () => {
    for (const pkg of ['חבילה', 'קרטון 2', 'קרטון 300', 'מארז', 'שקית', 'גליל']) {
      expect(normalizeUnit(pkg)).toBeNull();
      expect(toStock(60, 'g', { unit: pkg })).toBeNull();
      expect(toStock(2, 'unit', { unit: pkg })).toBeNull();
    }
  });

  it('converts package units when base_per_stock_unit is set', () => {
    expect(toStock(150, 'unit', { unit: 'קרטון 300', bom_base_unit: 'unit', base_per_stock_unit: 300 })).toBeCloseTo(0.5, 6);
    expect(toStock(250, 'g', { unit: 'חבילה', bom_base_unit: 'g', base_per_stock_unit: 500 })).toBeCloseTo(0.5, 6);
  });

  it('converts metric units accurately', () => {
    expect(toStock(60, 'g', { unit: 'ק"ג' })).toBeCloseTo(0.06, 6);
    expect(toStock(60, 'g', { unit: 'kg' })).toBeCloseTo(0.06, 6);
    expect(toStock(60, 'g', { unit: 'גרם' })).toBe(60);
    expect(toStock(250, 'ml', { unit: 'liter' })).toBeCloseTo(0.25, 6);
    expect(toStock(250, 'ml', { unit: 'מ"ל' })).toBe(250);
    expect(toStock(2, 'unit', { unit: 'יח׳' })).toBe(2);
  });

  it('never converts ml <-> g', () => {
    expect(toStock(100, 'ml', { unit: 'ק"ג' })).toBeNull();
    expect(toStock(100, 'ml', { unit: 'גרם', weight_per_unit: 100 })).toBeNull();
    expect(toStock(100, 'g', { unit: 'liter' })).toBeNull();
    expect(toStock(100, 'g', { unit: 'מ"ל', bom_base_unit: 'ml', base_per_stock_unit: 1 })).toBeNull();
  });

  it('supports weight_per_unit and units_per_kg for grams only', () => {
    expect(toStock(75, 'g', { unit: 'יח׳', weight_per_unit: 150 })).toBeCloseTo(0.5, 6);
    expect(toStock(250, 'g', { unit: 'יח׳', units_per_kg: 4 })).toBeCloseTo(1, 6);
    expect(toStock(75, 'ml', { unit: 'יח׳', weight_per_unit: 150 })).toBeNull();
  });

  it('falls back to legacy Hebrew base_unit column if unit is a package name', () => {
    expect(inferItemBaseUnit({ unit: 'חבילה', base_unit: 'גרם' })).toBe('g');
    expect(toStock(50, 'g', { unit: 'חבילה', base_unit: 'גרם' })).toBe(50);
  });

  it('formats Hebrew quantities with <= 3 decimals and strips trailing zeros', () => {
    expect(formatQtyHe(60, 'g')).toBe('60 גרם');
    expect(formatQtyHe(60.5, 'g')).toBe('60.5 גרם');
    expect(formatQtyHe(0.1259, 'g')).toBe('0.126 גרם');
    expect(formatQtyHe(250, 'ml')).toBe('250 מ״ל');
    expect(formatQtyHe(2, 'unit')).toBe('2 יח׳');
    expect(formatQtyHe(1500, 'g')).toBe('1500 גרם');
    expect(formatQtyHe(1500, 'g', { convertLargeToKg: true })).toBe('1.5 ק״ג');
  });

  it('computes line cost with yield and waste', () => {
    // 100g net with 80% yield and 0% waste => 125g gross => 0.125 kg * 40 NIS/kg = 5 NIS
    const cost = costOfLine(100, 'g', { unit: 'ק"ג', cost_per_unit: 40 }, { yieldPercent: 80, wastePercent: 0 });
    expect(cost).toBeCloseTo(5, 4);
    expect(costOfLine(100, 'g', { unit: 'חבילה', cost_per_unit: 20 })).toBeNull();
  });
});
