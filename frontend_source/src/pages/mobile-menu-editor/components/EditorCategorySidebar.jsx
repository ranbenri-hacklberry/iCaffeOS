import React from 'react';
import { Plus, Pencil, X } from 'lucide-react';
import { categoryEmoji } from './categoryEmoji';

/** Vertical category sidebar for iPad and desktop. */
const EditorCategorySidebar = ({
  categories = [],
  activeCategory,
  onCategoryChange,
  isEditMode = false,
  onToggleEditMode,
  onEditCategory,
  onAddCategory,
  isDarkMode = false,
}) => (
  <aside
    className={`hidden md:flex flex-col w-60 shrink-0 border-e h-dvh sticky top-0 overflow-y-auto
      ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}
    dir="rtl"
  >
    <div className={`px-4 pt-5 pb-3 border-b ${isDarkMode ? 'border-slate-800' : 'border-slate-100'}`}>
      <div className="text-xs font-bold text-slate-500 mb-3">קטגוריות</div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onAddCategory}
          className={`flex-1 flex items-center justify-center gap-1 px-2 py-2 rounded-xl text-xs font-bold border border-dashed
            ${isDarkMode ? 'border-slate-600 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}
        >
          <Plus size={12} />
          קטגוריה
        </button>
        <button
          type="button"
          onClick={onToggleEditMode}
          className={`flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-bold border
            ${isEditMode
              ? (isDarkMode ? 'bg-slate-100 text-slate-900 border-slate-100' : 'bg-slate-900 text-white border-slate-900')
              : (isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}`}
        >
          {isEditMode ? <X size={12} /> : <Pencil size={12} />}
          {isEditMode ? 'סיום' : 'עריכה'}
        </button>
      </div>
    </div>
    <nav className="flex-1 p-2 space-y-1">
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
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-bold text-start transition-colors
              ${isActive
                ? (isDarkMode ? 'bg-slate-100 text-slate-900' : 'bg-slate-900 text-white')
                : (isDarkMode ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-50')}
              ${isEditMode && !isActive ? 'border border-dashed border-slate-300' : ''}
            `}
          >
            <span className="text-base leading-none shrink-0">{categoryEmoji(category)}</span>
            <span className="truncate flex-1 min-w-0">{category?.name_he || category?.name}</span>
          </button>
        );
      })}
    </nav>
  </aside>
);

export default EditorCategorySidebar;
