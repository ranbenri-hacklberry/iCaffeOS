/**
 * Menu name translations for the customer kiosk and the menu editor.
 *
 * Columns that actually exist (do not invent new ones — no migration in this change):
 *   menu_items.english_name  ← English item name (there is NO menu_items.name_en)
 *   menu_items.name_ar       ← Arabic item name
 *   item_category.name_en    ← English category name
 *   item_category.name_ar    ← Arabic category name
 *
 * An empty / whitespace-only value is stored as NULL so the kiosk falls back to Hebrew.
 */
export const ITEM_EN = 'english_name';
export const ITEM_AR = 'name_ar';
export const CAT_EN = 'name_en';
export const CAT_AR = 'name_ar';

export const emptyToNull = (v) => {
  if (v == null) return null;
  const s = String(v).trim();
  return s.length ? s : null;
};

export const itemTranslationPayload = (src = {}) => ({
  english_name: emptyToNull(src.english_name ?? src.name_en),
  name_ar: emptyToNull(src.name_ar),
});

export const categoryTranslationPayload = (src = {}) => ({
  name_en: emptyToNull(src.name_en ?? src.english_name),
  name_ar: emptyToNull(src.name_ar),
});
