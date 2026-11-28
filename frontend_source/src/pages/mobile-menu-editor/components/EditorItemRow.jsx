import React from 'react';
import { Plus, ImageIcon } from 'lucide-react';

const EditorItemRow = ({ item, onOpen, onToggleStock, onEditImage, isDarkMode = false }) => {
  const inStock = item?.is_in_stock !== false;
  const imageUrl = item?.image_url || item?.image;
  const price = Number(item?.price || 0);

  return (
    <div
      className={`w-full min-w-0 flex items-center gap-3 px-3 py-2.5 rounded-2xl border text-start
        ${isDarkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-white border-slate-200'}
        shadow-[0_1px_2px_rgba(15,23,42,.04)]`}
    >
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="flex-1 min-w-0 flex items-center gap-3 text-start"
      >
        <div className={`w-14 h-14 shrink-0 rounded-xl overflow-hidden border ${isDarkMode ? 'border-slate-600 bg-slate-700' : 'border-slate-200 bg-slate-100'}`}>
          {imageUrl ? (
            <img src={imageUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-2xl">🍽️</div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className={`text-[15px] font-extrabold leading-tight line-clamp-2 [overflow-wrap:anywhere] ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
            {item?.name || 'ללא שם'}
          </div>
          <div className={`text-sm font-bold mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            ₪{price}
          </div>
        </div>
      </button>

      {onEditImage && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onEditImage(item); }}
          className={`w-9 h-9 shrink-0 rounded-full border flex items-center justify-center ${isDarkMode ? 'border-slate-600 bg-slate-700 text-slate-200' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          aria-label="עריכת תמונה"
          data-testid="item-image-edit"
        >
          <ImageIcon size={14} />
        </button>
      )}

      <button
        type="button"
        role="switch"
        aria-checked={inStock}
        aria-label={inStock ? 'זמין במלאי' : 'לא זמין במלאי'}
        onClick={() => onToggleStock(item, !inStock)}
        className={`relative w-11 h-6 shrink-0 rounded-full transition-colors ${inStock ? 'bg-slate-900' : (isDarkMode ? 'bg-slate-600' : 'bg-slate-300')}`}
      >
        <span
          className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-[inset-inline-start]"
          style={{ insetInlineStart: inStock ? '1.25rem' : '0.125rem' }}
        />
      </button>
    </div>
  );
};

export const EditorAddItemRow = ({ onClick, isDarkMode = false }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full min-h-[64px] flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-bold transition-colors
      ${isDarkMode
        ? 'border-slate-600 bg-slate-800/30 text-slate-400 hover:border-slate-400'
        : 'border-slate-300 bg-white text-slate-500 hover:border-slate-400 hover:bg-slate-50'}`}
  >
    <Plus size={16} strokeWidth={2.5} />
    הוספת מנה
  </button>
);

export default EditorItemRow;
