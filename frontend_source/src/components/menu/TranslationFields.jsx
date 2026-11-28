import React from 'react';

/**
 * English (LTR) + Arabic (RTL) name inputs.
 * Leaving a field empty means the Hebrew name is shown on the kiosk.
 */
const TranslationFields = ({
  english,
  arabic,
  onEnglish,
  onArabic,
  idPrefix = 'tr',
  compact = false,
}) => {
  const box = `w-full rounded-xl border-2 border-slate-200 bg-white px-3 ${compact ? 'py-2 text-[13px]' : 'py-2.5 text-sm'} font-bold text-slate-800 outline-none transition-all focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20`;
  return (
    <div className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${compact ? 'mt-2' : 'mt-3'}`} data-testid="translation-fields">
      <label className="block min-w-0">
        <span className="mb-1 block text-[11px] font-bold text-slate-500">English</span>
        <input
          id={`${idPrefix}-en`}
          data-testid={`${idPrefix}-en`}
          type="text"
          dir="ltr"
          lang="en"
          autoComplete="off"
          value={english || ''}
          onChange={(e) => onEnglish(e.target.value)}
          placeholder="Optional — Hebrew is used if empty"
          className={box}
        />
      </label>
      <label className="block min-w-0">
        <span className="mb-1 block text-[11px] font-bold text-slate-500">العربية</span>
        <input
          id={`${idPrefix}-ar`}
          data-testid={`${idPrefix}-ar`}
          type="text"
          dir="rtl"
          lang="ar"
          autoComplete="off"
          value={arabic || ''}
          onChange={(e) => onArabic(e.target.value)}
          placeholder="اختياري — إذا فُرغ يُعرض الاسم بالعبرية"
          className={box}
        />
      </label>
    </div>
  );
};

export default TranslationFields;
