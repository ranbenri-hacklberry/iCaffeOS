import { describe, it, expect } from 'vitest';
import {
  emptyToNull, itemTranslationPayload, categoryTranslationPayload, ITEM_EN, ITEM_AR, CAT_EN, CAT_AR,
} from '../menuTranslations';

describe('column mapping', () => {
  it('uses english_name for items (no menu_items.name_en) and name_en for categories', () => {
    expect(ITEM_EN).toBe('english_name');
    expect(ITEM_AR).toBe('name_ar');
    expect(CAT_EN).toBe('name_en');
    expect(CAT_AR).toBe('name_ar');
  });
});

describe('emptyToNull', () => {
  it('turns blank values into null so the kiosk can fall back to Hebrew', () => {
    expect(emptyToNull('')).toBeNull();
    expect(emptyToNull('   ')).toBeNull();
    expect(emptyToNull(null)).toBeNull();
    expect(emptyToNull(undefined)).toBeNull();
    expect(emptyToNull('Smash')).toBe('Smash');
    expect(emptyToNull('  سماش  ')).toBe('سماش');
  });
});

describe('payloads', () => {
  it('builds an item payload from english_name / name_ar', () => {
    expect(itemTranslationPayload({ english_name: ' Smash ', name_ar: '' }))
      .toEqual({ english_name: 'Smash', name_ar: null });
    expect(itemTranslationPayload({ name_en: 'Classic', name_ar: 'كلاسيك' }))
      .toEqual({ english_name: 'Classic', name_ar: 'كلاسيك' });
  });
  it('builds a category payload from name_en / name_ar', () => {
    expect(categoryTranslationPayload({ name_en: ' Burgers ', name_ar: '  ' }))
      .toEqual({ name_en: 'Burgers', name_ar: null });
  });
});
