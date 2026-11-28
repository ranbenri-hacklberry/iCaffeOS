// Translated labels for the menu-import wizard. Every string goes through tr() (he is the source language).
import { tr } from '@/lib/i18n/tr';

export const fieldLabel = (f) => ({
  name: tr('שם המוצר'), price: tr('מחיר'), category: tr('קטגוריה'), description: tr('תיאור'), options: tr('תוספות'), sizes: tr('גדלים'),
  imageUrl: tr('קישור לתמונה'), sku: tr('מק"ט'), vat: tr('מע"מ'), cost: tr('עלות'), nameEn: tr('שם באנגלית'), nameAr: tr('שם בערבית'), ignore: tr('התעלמות (לא לייבא)'),
}[f] || f);

export const flagText = (f) => {
  switch (f.code) {
    case 'missing_name': return tr('חסר שם');
    case 'missing_price': return tr('חסר מחיר: חובה להשלים לפני הייבוא');
    case 'price_unparsed': return tr('לא ניתן לקרוא את המחיר: "{0}"', f.text);
    case 'price_zero': return tr('מחיר 0');
    case 'price_very_high': return tr('מחיר גבוה מאוד, אולי טעות הקלדה');
    case 'price_outlier': return tr('מחיר חריג לעומת הקטגוריה (חציון {0})', f.median);
    case 'duplicate_in_file': return f.samePrice ? tr('כפילות בקובץ (אותו מחיר), לא ייובא') : tr('אותו שם מופיע שוב בקובץ');
    case 'duplicate_existing': return tr('כבר קיים בתפריט, יידלג');
    case 'name_long': return tr('שם ארוך מאוד');
    case 'bad_image_url': return tr('קישור התמונה לא תקין');
    case 'price_suspicious': return tr('המודל חושד שהמחיר שגוי');
    case 'duplicate_suspect': return tr('המודל חושד בכפילות');
    case 'name_suspicious': return tr('המודל חושד שזה לא מוצר');
    default: return f.code;
  }
};

export const reasonText = (r) => ({
  rate_limited: tr('הגעת למגבלת הבקשות. נסו שוב בעוד כמה דקות.'), unavailable: tr('השירות המקומי כבוי כרגע.'), network: tr('אין חיבור לשירות המקומי.'),
  timeout: tr('הפעולה לקחה יותר מדי זמן.'), failed: tr('הפעולה נכשלה.'), cancelled: tr('בוטל.'),
}[r] || tr('הפעולה נכשלה.'));

export const fileErrorText = (code) => ({
  too_large: tr('הקובץ גדול מדי (מקסימום 5MB).'), empty: tr('לא נמצאה בקובץ טבלה עם נתונים.'), unsupported: tr('סוג קובץ לא נתמך. השתמשו ב-XLSX, XLS או CSV.'), unreadable: tr('לא ניתן לקרוא את הקובץ.'),
}[code] || tr('לא ניתן לקרוא את הקובץ.'));
