import React from 'react';
import { categoryEmoji } from './categoryEmoji';

/**
 * Single horizontally scrolling category row. Pills never wrap to a second line.
 */
const EditorCategoryRail = ({
  categories = [],
  activeCategory,
  onCategoryChange,
  isEditMode = false,
  onEditCategory,
  isDarkMode = false,
}) => (
  <div className={`md:hidden border-b ${isDarkMode ? 'bg-transparent border-slate-800' : 'bg-transparent border-slate-100'}`}>
    <div
      className="flex flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain px-3 py-2 scrollbar-hide"
      style={{ WebkitOverflowScrolling: 'touch' }}
      dir="rtl"
    >
      {categories.map((category) => {
        const isActive = activeCategory === category?.id;
        return (
          <button
            key={category?.id}
            type="button"
            onClick={() => {
              if (isEditMode && onEditCategory) onEditCategory(category);
              else onCategoryChange?.(category?.id);
            }}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full text-[13px] font-bold whitespace-nowrap border transition-colors
              ${isActive
                ? (isDarkMode ? 'bg-slate-100 text-slate-900 border-slate-100' : 'bg-slate-900 text-white border-slate-900')
                : (isDarkMode
                  ? 'bg-slate-800 text-slate-300 border-slate-700'
                  : 'bg-white text-slate-600 border-slate-200')}
              ${isEditMode && !isActive ? 'border-dashed' : ''}
            `}
          >
            <span className="text-sm leading-none">{categoryEmoji(category)}</span>
            <span>{category?.name_he || category?.name}</span>
          </button>
        );
      })}
    </div>
  </div>
);

export default EditorCategoryRail;
